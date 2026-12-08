"""Soko — what a listing may do, and who may make it do it.

Everything a person can do to a listing goes through this module, so the rules
live in one place:

  · **A kind implies its engine, and an engine implies what is required.**
    Clearance needs a price and a quantity and runs for at most thirty days.
    An artist's rate-card listing takes its price from the cheapest active
    package on a public card, and there is one per owner.
  · **A price belongs to a country.** Kenya, Uganda and Tanzania: KES, UGX,
    TZS. There is no conversion, so a price is never shown in a currency its
    owner did not state it in.
  · **Leaving `active` takes the shares down in the same transaction.**
    A link that opens a paused or withdrawn listing is worse than no link.
    Publishing again restores only the shares that were made unavailable —
    never one somebody withdrew.
  · **Nothing is trusted to the client.** Status, engine, country, currency,
    price basis and ownership are decided here.
  · **A stranger sees an area, not a door.** Points are generalised before
    they are returned, and a distance is measured to the point that is
    returned.
"""

from __future__ import annotations

import csv
import io
import secrets
from datetime import datetime, timedelta, timezone
from typing import Iterable, Optional
from uuid import UUID

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.notification import Notification, NotificationType
from app.models.stock import StockItem
from app.models.vendor import Vendor
from app.modules.shop_reviews.service import five_star
from app.modules.commercial.models import (
    ALL_KINDS, CHANNELS, CLEARANCE_MAX_DAYS, COUNTRY_CURRENCY, DISTRIBUTION_STATUSES,
    ENQUIRY_STATUSES, MARKET_COUNTRY_NAMES, MARKET_COUNTRIES, PRICE_UNITS, REFERENCE_ALPHABET,
    REPORT_REASONS, REPORT_STATUSES, CampaignLicence, CommercialDistribution, CommercialEnquiry,
    CommercialEvent, CommercialListing, CommercialReport, engine_of, normalise_market_country,
)
from app.modules.event_desk.models import RateCardPackage, VendorRateCard
from app.services import location_privacy
from app.services.routing import haversine_km

#: A price is only reported as a market fact when this many owners stand
#: behind it. Below that it is one person's price, and it stays theirs.
MIN_OWNERS_FOR_A_PRICE = 5

#: How long a share code is. Long enough that a code is not guessed, short
#: enough to read out.
SHARE_CODE_LENGTH = 8


class CommercialError(Exception):
    """A rule said no. `status` is the HTTP status the router should answer."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def _now() -> datetime:
    return datetime.utcnow()


def _naive_utc(value: datetime) -> datetime:
    """A datetime from a client, as the naive UTC this schema stores."""
    if value.tzinfo is None:
        return value
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def new_reference() -> str:
    return "WST-" + "".join(secrets.choice(REFERENCE_ALPHABET) for _ in range(6))


def new_share_code() -> str:
    return "".join(secrets.choice(REFERENCE_ALPHABET) for _ in range(SHARE_CODE_LENGTH))


def _money(value) -> Optional[float]:
    return None if value is None else float(value)


def _iso(value: Optional[datetime]) -> Optional[str]:
    return value.isoformat() if value else None


# ── notifications ─────────────────────────────────────────────────────────────


def notify(db: AsyncSession, *, recipient_id: UUID, sender_id: Optional[UUID], kind: NotificationType,
           title: str, body: str, data: dict) -> None:
    db.add(Notification(
        recipient_id=recipient_id, sender_id=sender_id, notification_type=kind,
        title=title[:200], body=body[:500], data=data,
    ))


# ── history ───────────────────────────────────────────────────────────────────


def record_event(db: AsyncSession, listing_id: UUID, actor_id: Optional[UUID],
                 event_type: str, payload: Optional[dict] = None) -> None:
    db.add(CommercialEvent(
        listing_id=listing_id, actor_vendor_id=actor_id, event_type=event_type,
        payload=payload or {},
    ))


# ── expiry ────────────────────────────────────────────────────────────────────


async def _shares_unavailable(db: AsyncSession, listing_ids: Iterable[UUID], now: datetime) -> None:
    ids = list(listing_ids)
    if not ids:
        return
    await db.execute(
        update(CommercialDistribution)
        .where(CommercialDistribution.listing_id.in_(ids),
               CommercialDistribution.status == "active")
        .values(status="unavailable", updated_at=now)
    )


async def expire_due(db: AsyncSession) -> None:
    """End what is past its date. Called at the top of every read.

    A listing nobody opened since its date passed would otherwise still be
    `active`, still be in the browse list and still answer its share links —
    and a licence whose campaign is over would still say `active`. Expiry is a
    fact about time, so it is applied wherever time is read.
    """
    now = _now()
    due = (await db.execute(
        select(CommercialListing.id).where(
            CommercialListing.status.in_(("active", "paused")),
            CommercialListing.expires_at <= now,
        )
    )).scalars().all()
    if due:
        await db.execute(
            update(CommercialListing).where(CommercialListing.id.in_(due))
            .values(status="expired", updated_at=now)
        )
        await _shares_unavailable(db, due, now)
        for listing_id in due:
            record_event(db, listing_id, None, "expired", {"at": now.isoformat()})
    await db.execute(
        update(CampaignLicence)
        .where(CampaignLicence.status.in_(("proposed", "active", "withdrawal_requested")),
               CampaignLicence.duration_end <= now)
        .values(status="expired", updated_at=now)
    )
    await db.commit()


# ── reading ───────────────────────────────────────────────────────────────────


async def get_listing(db: AsyncSession, id_or_reference: str) -> Optional[CommercialListing]:
    key = (id_or_reference or "").strip()
    if not key:
        return None
    if key.upper().startswith("WST-"):
        return (await db.execute(
            select(CommercialListing).where(CommercialListing.reference == key.upper())
        )).scalar_one_or_none()
    try:
        listing_id = UUID(key)
    except (ValueError, AttributeError):
        return None
    return await db.get(CommercialListing, listing_id)


async def require_listing(db: AsyncSession, id_or_reference: str) -> CommercialListing:
    listing = await get_listing(db, id_or_reference)
    if listing is None:
        raise CommercialError("That listing does not exist.", 404)
    return listing


def require_owner(listing: CommercialListing, vendor: Vendor) -> None:
    if listing.owner_vendor_id != vendor.id:
        raise CommercialError("That listing is not yours.", 403)


async def _owners(db: AsyncSession, owner_ids: Iterable[UUID]) -> dict[UUID, dict]:
    ids = {owner_id for owner_id in owner_ids if owner_id is not None}
    if not ids:
        return {}
    rows = (await db.execute(
        select(Vendor.id, Vendor.business_name, Vendor.vendor_handle, Vendor.rating_avg, Vendor.rating_count)
        .where(Vendor.id.in_(ids))
    )).all()
    return {row.id: {"id": str(row.id), "name": row.business_name, "handle": row.vendor_handle,
                     "rating_avg": None if row.rating_avg is None else float(row.rating_avg),
                     "rating_count": int(row.rating_count or 0),
                     "five_star": five_star(row.rating_avg, row.rating_count)}
            for row in rows}


def is_sponsored(listing: CommercialListing, now: Optional[datetime] = None) -> bool:
    return bool(listing.sponsored) and (
        listing.sponsored_until is None or listing.sponsored_until > (now or _now())
    )


def price_text(listing: CommercialListing) -> str:
    if listing.price_amount is None:
        return "Price on request"
    amount = float(listing.price_amount)
    shown = f"{amount:,.0f}" if amount == int(amount) else f"{amount:,.2f}"
    unit = "" if listing.price_unit == "per_item" else f" {listing.price_unit.replace('_', ' ')}"
    return f"{listing.currency} {shown}{unit}"


def quantity_text(listing: CommercialListing) -> str:
    if listing.quantity_available is None:
        return "stock"
    unit = f" {listing.quantity_unit}" if listing.quantity_unit else ""
    return f"{listing.quantity_available}{unit}"


def place_text(listing: CommercialListing) -> str:
    return ", ".join(part for part in (listing.town, MARKET_COUNTRY_NAMES.get(listing.country, listing.country))
                     if part)


def public_point(listing: CommercialListing, viewer: Optional[Vendor]):
    """The point a viewer may receive. A stranger gets the centre of a ~1.1 km
    grid square; the owner gets their own point."""
    authorised = viewer is not None and viewer.id == listing.owner_vendor_id
    if authorised:
        lat, lng = location_privacy.exact_point(listing.latitude, listing.longitude)
        return lat, lng, False
    lat, lng = location_privacy.area_point(listing.latitude, listing.longitude)
    return lat, lng, lat is not None


def listing_out(listing: CommercialListing, owner: Optional[dict], viewer: Optional[Vendor] = None,
                *, origin: Optional[dict] = None) -> dict:
    lat, lng, approximate = public_point(listing, viewer)
    out = {
        "id": str(listing.id),
        "reference": listing.reference,
        "engine": listing.engine,
        "kind": listing.kind,
        "status": listing.status,
        "title": listing.title,
        "description": listing.description,
        "category": listing.category,
        "country": listing.country,
        "country_name": MARKET_COUNTRY_NAMES.get(listing.country, listing.country),
        "currency": listing.currency,
        "price_amount": _money(listing.price_amount),
        "price_unit": listing.price_unit,
        "price_basis": listing.price_basis,
        "price_text": price_text(listing),
        "quantity_available": listing.quantity_available,
        "quantity_unit": listing.quantity_unit,
        "min_order_quantity": listing.min_order_quantity,
        "town": listing.town,
        "county": listing.county,
        "estate": listing.estate,
        "latitude": lat,
        "longitude": lng,
        "approximate": approximate,
        "contact_phone": listing.contact_phone,
        "photos": list(listing.photos or []),
        "audience": dict(listing.audience or {}),
        "sponsored": is_sponsored(listing),
        "sponsored_until": _iso(listing.sponsored_until),
        "price_verified_at": _iso(listing.price_verified_at),
        "owner": owner,
        "published_at": _iso(listing.published_at),
        "expires_at": _iso(listing.expires_at),
        "withdrawn_at": _iso(listing.withdrawn_at),
        "created_at": _iso(listing.created_at),
        "updated_at": _iso(listing.updated_at),
        "path": f"/l/{listing.reference}",
    }
    if origin is not None and lat is not None:
        out["distance_km"] = haversine_km(origin, {"lat": lat, "lng": lng})
    return out


async def browse(db: AsyncSession, viewer: Optional[Vendor], *, engine: Optional[str] = None,
                 kind: Optional[str] = None, country: Optional[str] = None, q: Optional[str] = None,
                 category: Optional[str] = None, currency: Optional[str] = None,
                 max_price: Optional[float] = None, lat: Optional[float] = None,
                 lng: Optional[float] = None, radius_km: Optional[float] = None,
                 owner: Optional[str] = None, limit: int = 24, offset: int = 0) -> dict:
    """The open list: `active` listings only, nearest first when a point is given."""
    if radius_km is not None and (lat is None or lng is None):
        raise CommercialError("A radius needs a point: send lat and lng with radius_km.", 422)
    if engine and engine not in ("clearance", "advert", "artist"):
        raise CommercialError("engine must be clearance, advert or artist", 422)
    if kind and kind not in ALL_KINDS:
        raise CommercialError(f"kind must be one of {', '.join(ALL_KINDS)}", 422)
    if country:
        country = normalise_market_country(country)
        if country is None:
            raise CommercialError("Soko works in Kenya, Uganda and Tanzania.", 422)
    if currency and currency.upper() not in COUNTRY_CURRENCY.values():
        raise CommercialError("currency must be KES, UGX or TZS", 422)

    stmt = select(CommercialListing).where(CommercialListing.status == "active")
    if engine:
        stmt = stmt.where(CommercialListing.engine == engine)
    if kind:
        stmt = stmt.where(CommercialListing.kind == kind)
    if country:
        stmt = stmt.where(CommercialListing.country == country)
    if currency:
        stmt = stmt.where(CommercialListing.currency == currency.upper())
    if category:
        stmt = stmt.where(func.lower(CommercialListing.category) == category.strip().lower())
    if max_price is not None:
        stmt = stmt.where(CommercialListing.price_amount.is_not(None),
                          CommercialListing.price_amount <= max_price)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(CommercialListing.title.ilike(like),
                              CommercialListing.description.ilike(like),
                              CommercialListing.town.ilike(like)))
    if owner:
        stmt = stmt.join(Vendor, Vendor.id == CommercialListing.owner_vendor_id).where(
            Vendor.vendor_handle == owner.strip().lstrip("@").lower()
        )
    rows = (await db.execute(stmt.order_by(CommercialListing.created_at.desc()))).scalars().all()

    origin = {"lat": lat, "lng": lng} if lat is not None and lng is not None else None
    now = _now()
    # A shop whose customers gave it five stars goes first. That is the whole
    # reward for a review: position, never a fee.
    rated = {row.id: (row.rating_avg, row.rating_count) for row in (await db.execute(
        select(Vendor.id, Vendor.rating_avg, Vendor.rating_count)
        .where(Vendor.id.in_({listing.owner_vendor_id for listing in rows}))
    )).all()} if rows else {}
    cards: list[tuple[tuple, CommercialListing, dict]] = []
    for listing in rows:
        card = listing_out(listing, None, viewer, origin=origin)
        if origin is not None and radius_km is not None:
            distance = card.get("distance_km")
            # Measured to the point that is returned, and filtered by the same
            # number that is reported.
            if distance is None or distance > radius_km:
                continue
        rating = rated.get(listing.owner_vendor_id)
        sort_key = (
            0 if rating is not None and five_star(rating[0], rating[1]) else 1,
            0 if is_sponsored(listing, now) else 1,
            card.get("distance_km") if origin is not None and card.get("distance_km") is not None else 1e9,
            -(listing.created_at.timestamp() if listing.created_at else 0),
        )
        cards.append((sort_key, listing, card))
    cards.sort(key=lambda row: row[0])

    window = cards[offset:offset + limit]
    owners = await _owners(db, [listing.owner_vendor_id for _, listing, _ in window])
    items = []
    for _, listing, card in window:
        card["owner"] = owners.get(listing.owner_vendor_id)
        items.append(card)
    return {"items": items, "next_offset": offset + len(items) if len(cards) > offset + len(items) else None}


async def _artist_card(db: AsyncSession, owner_id: UUID):
    """The owner's public rate card and its active packages, cheapest first."""
    card = (await db.execute(
        select(VendorRateCard).where(VendorRateCard.vendor_id == owner_id,
                                     VendorRateCard.is_public.is_(True))
    )).scalar_one_or_none()
    if card is None:
        return None, []
    packages = (await db.execute(
        select(RateCardPackage)
        .where(RateCardPackage.rate_card_id == card.id, RateCardPackage.is_active.is_(True))
        .order_by(RateCardPackage.price_kes, RateCardPackage.sort_order)
    )).scalars().all()
    return card, packages


def _package_out(package: RateCardPackage) -> dict:
    return {
        "id": str(package.id),
        "name": package.name,
        "description": package.description,
        "price_amount": _money(package.price_kes),
        "price_currency": getattr(package, "price_currency", None) or "KES",
        "price_unit": package.price_unit,
        "inclusions": list(package.inclusions or []),
        "add_ons": list(package.add_ons or []),
    }


async def detail(db: AsyncSession, listing: CommercialListing, viewer: Optional[Vendor]) -> dict:
    """One listing, with what the viewer is allowed to see of it.

    A stranger gets an `active` listing, a reference and nothing else for one
    that has ended, and a 404 for a draft or a paused listing. The owner gets
    everything: history, shares, enquiries, open reports and live licences.
    """
    owner = viewer is not None and viewer.id == listing.owner_vendor_id
    if not owner:
        if listing.status in ("draft", "paused"):
            raise CommercialError("That listing does not exist.", 404)
        if listing.status != "active":
            return {"reference": listing.reference, "status": listing.status}

    owners = await _owners(db, [listing.owner_vendor_id])
    out = listing_out(listing, owners.get(listing.owner_vendor_id), viewer)
    out["stock_item_id"] = str(listing.stock_item_id) if listing.stock_item_id else None
    out["rate_card_id"] = str(listing.rate_card_id) if listing.rate_card_id else None

    if listing.kind == "rate_card":
        card, packages = await _artist_card(db, listing.owner_vendor_id)
        out["packages"] = [_package_out(p) for p in packages]
        out["rate_card_url"] = f"/event-desk/public/rate-cards/{owners[listing.owner_vendor_id]['handle']}" \
            if listing.owner_vendor_id in owners else None
        if not out["audience"] and card is not None:
            out["audience"] = {"reach_claims": list(card.reach_claims or []),
                               "event_categories": list(card.event_categories or [])}
    if listing.stock_item_id:
        stock = await db.get(StockItem, listing.stock_item_id)
        if stock is not None:
            out["stock"] = {
                "id": str(stock.id), "name": stock.name, "sku": stock.sku, "category": stock.category,
                "quantity_available": stock.quantity_available,
                "unit_of_measure": stock.unit_of_measure,
                "wholesale_price": stock.wholesale_price, "unit_price": stock.unit_price,
            }

    if owner:
        out["history"] = [
            {"event_type": e.event_type, "actor_vendor_id": str(e.actor_vendor_id) if e.actor_vendor_id else None,
             "payload": dict(e.payload or {}), "created_at": _iso(e.created_at)}
            for e in (await db.execute(
                select(CommercialEvent).where(CommercialEvent.listing_id == listing.id)
                .order_by(CommercialEvent.created_at.desc()).limit(100)
            )).scalars().all()
        ]
        out["distributions"] = [share_out(s) for s in (await db.execute(
            select(CommercialDistribution).where(CommercialDistribution.listing_id == listing.id)
            .order_by(CommercialDistribution.created_at.desc())
        )).scalars().all()]
        out["enquiries"] = [await enquiry_out(db, e, viewer) for e in (await db.execute(
            select(CommercialEnquiry).where(CommercialEnquiry.listing_id == listing.id)
            .order_by(CommercialEnquiry.created_at.desc())
        )).scalars().all()]
        out["reports"] = {"open": (await db.execute(
            select(func.count(CommercialReport.id)).where(
                CommercialReport.listing_id == listing.id, CommercialReport.status == "open")
        )).scalar_one()}
        out["active_licences"] = [
            licence_brief(lic) for lic in (await db.execute(
                select(CampaignLicence).where(
                    or_(CampaignLicence.listing_id == listing.id,
                        CampaignLicence.rate_card_listing_id == listing.id),
                    CampaignLicence.status.in_(("active", "withdrawal_requested")),
                )
            )).scalars().all()
        ]
    return out


def licence_brief(licence: CampaignLicence) -> dict:
    return {
        "id": str(licence.id),
        "status": licence.status,
        "payment_status": licence.payment_status,
        "duration_start": _iso(licence.duration_start),
        "duration_end": _iso(licence.duration_end),
        "fee_amount": _money(licence.fee_amount),
        "currency": licence.currency,
    }


# ── creating and editing ──────────────────────────────────────────────────────


async def _check_expiry(listing_engine: str, expires_at: datetime, now: datetime) -> None:
    if expires_at <= now:
        raise CommercialError("The expiry date is in the past.", 422)
    if listing_engine == "clearance" and expires_at > now + timedelta(days=CLEARANCE_MAX_DAYS):
        raise CommercialError(
            f"Clearance runs for at most {CLEARANCE_MAX_DAYS} days. Pick an earlier date.", 422,
        )


async def _duplicate(db: AsyncSession, owner_id: UUID, kind: str, title: str,
                     category: Optional[str], stock_item_id: Optional[UUID]) -> Optional[CommercialListing]:
    """Something this owner already has open with the same words and category.

    Categories are compared in lower case: "Electronics" and "electronics" are
    one shelf, and a person must not end up with two listings that differ only
    in the case of a letter.
    """
    stmt = select(CommercialListing).where(
        CommercialListing.owner_vendor_id == owner_id,
        CommercialListing.kind == kind,
        CommercialListing.status.in_(("draft", "active", "paused")),
    )
    if stock_item_id is not None:
        stmt = stmt.where(CommercialListing.stock_item_id == stock_item_id)
    else:
        stmt = stmt.where(func.lower(func.trim(CommercialListing.title)) == " ".join(title.split()).lower())
        wanted = (category or "").strip().lower()
        stmt = stmt.where(func.lower(func.coalesce(CommercialListing.category, "")) == wanted)
    return (await db.execute(stmt.limit(1))).scalar_one_or_none()


async def create_listing(db: AsyncSession, owner: Vendor, data) -> CommercialListing:
    kind = (data.kind or "").strip().lower()
    try:
        engine = engine_of(kind)
    except ValueError:
        raise CommercialError(f"kind must be one of {', '.join(ALL_KINDS)}", 422)

    country = normalise_market_country(data.country) if data.country else (owner.country or "KE")
    if country is None:
        raise CommercialError("Soko works in Kenya, Uganda and Tanzania.", 422)
    currency = COUNTRY_CURRENCY[country]
    if data.currency and data.currency.strip().upper() != currency:
        raise CommercialError(
            f"Prices in {MARKET_COUNTRY_NAMES[country]} are in {currency}, and are not converted.", 422,
        )

    price_unit = (data.price_unit or "per_item").strip().lower()
    if price_unit not in PRICE_UNITS:
        raise CommercialError(f"price_unit must be one of {', '.join(PRICE_UNITS)}", 422)

    now = _now()
    expires_at = _naive_utc(data.expires_at)
    await _check_expiry(engine, expires_at, now)

    if (data.latitude is None) != (data.longitude is None):
        raise CommercialError("latitude and longitude come together.", 422)

    price_amount = data.price_amount
    quantity = data.quantity_available
    quantity_unit = (data.quantity_unit or "").strip() or None
    category = (data.category or "").strip() or None
    basis = "submitted"
    stock: Optional[StockItem] = None
    rate_card_id = None

    if data.stock_item_id is not None:
        if engine != "clearance":
            raise CommercialError("Only a clearance listing can be made from stock.", 422)
        stock = await db.get(StockItem, data.stock_item_id)
        if stock is None or stock.vendor_id != owner.id:
            raise CommercialError("That stock item is not yours.", 404)
        taken = stock.wholesale_price if stock.wholesale_price is not None else stock.unit_price
        if taken is None:
            raise CommercialError("That stock item has no price to take. Give the stock a price first.", 422)
        # The stock record is the source. A submitted number is not accepted
        # for a stock-backed listing, because then the listing would claim a
        # price its own evidence does not say.
        price_amount = float(taken)
        quantity = int(stock.quantity_available or 0)
        basis = "stock_record"
        quantity_unit = quantity_unit or stock.unit_of_measure
        category = category or stock.category

    if kind == "rate_card":
        card, packages = await _artist_card(db, owner.id)
        if card is None or not packages:
            raise CommercialError(
                "A rate-card listing needs a public rate card with at least one active package.", 422,
            )
        cheapest = min(packages, key=lambda p: (p.price_kes, p.sort_order))
        package_currency = (getattr(cheapest, "price_currency", None) or "KES").upper()
        if package_currency != currency:
            raise CommercialError(
                f"Your rate card is priced in {package_currency}. Set the package currency to "
                f"{currency} before publishing a rate-card listing in {MARKET_COUNTRY_NAMES[country]}.",
                422,
            )
        price_amount = float(cheapest.price_kes)
        price_unit = cheapest.price_unit if cheapest.price_unit in PRICE_UNITS else "per_package"
        quantity = None
        quantity_unit = None
        rate_card_id = card.id
        existing = (await db.execute(
            select(CommercialListing.id).where(
                CommercialListing.owner_vendor_id == owner.id,
                CommercialListing.kind == "rate_card",
                CommercialListing.status.in_(("draft", "active", "paused", "sold_out")),
            )
        )).scalars().first()
        if existing is not None:
            raise CommercialError("You already have a rate-card listing. Edit that one.", 409)

    if not data.force:
        duplicate = await _duplicate(db, owner.id, kind, data.title, category,
                                     data.stock_item_id if stock else None)
        if duplicate is not None:
            raise CommercialError(
                f"This looks like {duplicate.reference}, which you already have open. "
                "Send force=true to list it anyway.",
                409,
            )

    latitude = data.latitude if data.latitude is not None else owner.geo_lat
    longitude = data.longitude if data.longitude is not None else owner.geo_lng

    reference = new_reference()
    for _ in range(5):
        clash = (await db.execute(
            select(CommercialListing.id).where(CommercialListing.reference == reference)
        )).scalars().first()
        if clash is None:
            break
        reference = new_reference()

    listing = CommercialListing(
        reference=reference,
        owner_vendor_id=owner.id,
        engine=engine,
        kind=kind,
        status="draft",
        title=" ".join(data.title.split()),
        description=(data.description or "").strip(),
        category=category,
        country=country,
        currency=currency,
        price_amount=price_amount,
        price_unit=price_unit,
        price_basis=basis,
        quantity_available=quantity,
        quantity_unit=quantity_unit,
        min_order_quantity=data.min_order_quantity,
        stock_item_id=stock.id if stock else None,
        rate_card_id=rate_card_id,
        town=(data.town or owner.town or "").strip() or None,
        county=(data.county or owner.county or "").strip() or None,
        estate=(data.estate or owner.estate or "").strip() or None,
        latitude=latitude,
        longitude=longitude,
        contact_phone=(data.contact_phone or "").strip() or None,
        photos=[str(p) for p in (data.photos or [])][:8],
        audience=dict(data.audience or {}),
        expires_at=expires_at,
    )
    db.add(listing)
    await db.flush()
    record_event(db, listing.id, owner.id, "created", {"kind": kind, "country": country})
    await db.commit()
    await db.refresh(listing)
    if data.publish:
        listing = await publish(db, owner, listing)
    return listing


async def update_listing(db: AsyncSession, owner: Vendor, listing: CommercialListing, patch) -> CommercialListing:
    require_owner(listing, owner)
    if listing.status in ("withdrawn", "expired"):
        raise CommercialError("This listing has ended, so it cannot be edited.", 409)
    sent = patch.model_dump(exclude_unset=True)
    if not sent:
        raise CommercialError("Nothing to change.", 422)

    price_keys = {"price_amount", "price_currency", "price_unit"}
    if listing.kind == "rate_card" and price_keys & sent.keys():
        raise CommercialError("A rate-card listing takes its price from the card. Edit the card instead.", 422)
    if listing.stock_item_id is not None and {"price_amount", "quantity_available"} & sent.keys():
        raise CommercialError("This listing's price and quantity come from its stock record.", 422)

    now = _now()
    changed: list[str] = []
    if "price_currency" in sent:
        wanted = (sent["price_currency"] or "").strip().upper()
        if wanted != listing.currency:
            raise CommercialError(
                f"This listing is priced in {listing.currency}, and prices are not converted.", 422,
            )
        changed.append("price_currency")
    if "price_unit" in sent:
        unit = (sent["price_unit"] or "").strip().lower()
        if unit not in PRICE_UNITS:
            raise CommercialError(f"price_unit must be one of {', '.join(PRICE_UNITS)}", 422)
        listing.price_unit = unit
        changed.append("price_unit")
    if "price_amount" in sent:
        listing.price_amount = sent["price_amount"]
        # A price somebody changed is their statement again, not a checked one.
        listing.price_basis = "submitted"
        listing.price_verified_at = None
        listing.price_verified_by = None
        changed.append("price_amount")
    if "quantity_available" in sent:
        listing.quantity_available = sent["quantity_available"]
        changed.append("quantity_available")
    for field in ("title", "category", "town", "county", "estate", "contact_phone", "quantity_unit"):
        if field in sent:
            value = sent[field]
            if isinstance(value, str):
                value = value.strip() or None
            setattr(listing, field, value)
            changed.append(field)
    if "description" in sent:
        listing.description = (sent["description"] or "").strip()
        changed.append("description")
    if "min_order_quantity" in sent:
        listing.min_order_quantity = sent["min_order_quantity"]
        changed.append("min_order_quantity")
    if "photos" in sent:
        listing.photos = [str(p) for p in (sent["photos"] or [])][:8]
        changed.append("photos")
    if "audience" in sent:
        listing.audience = dict(sent["audience"] or {})
        changed.append("audience")
    if "latitude" in sent or "longitude" in sent:
        lat = sent.get("latitude", listing.latitude)
        lng = sent.get("longitude", listing.longitude)
        if (lat is None) != (lng is None):
            raise CommercialError("latitude and longitude come together.", 422)
        listing.latitude, listing.longitude = lat, lng
        changed.extend(["latitude", "longitude"])
    if "expires_at" in sent:
        if sent["expires_at"] is None:
            raise CommercialError("A listing needs an expiry date.", 422)
        expires_at = _naive_utc(sent["expires_at"])
        await _check_expiry(listing.engine, expires_at, now)
        listing.expires_at = expires_at
        changed.append("expires_at")

    listing.updated_at = now
    record_event(db, listing.id, owner.id, "edited", {"fields": sorted(set(changed))})
    await db.commit()
    await db.refresh(listing)
    return listing


async def _leave_active(db: AsyncSession, listing: CommercialListing, now: datetime) -> None:
    """Any move away from `active` takes the shares down with it, at once."""
    await _shares_unavailable(db, [listing.id], now)


async def publish(db: AsyncSession, owner: Vendor, listing: CommercialListing) -> CommercialListing:
    require_owner(listing, owner)
    if listing.status in ("withdrawn", "expired"):
        raise CommercialError("This listing has ended and cannot be published again.", 409)
    now = _now()
    if listing.expires_at <= now:
        raise CommercialError("The expiry date has passed. Extend it before publishing.", 409)
    if listing.engine == "clearance":
        if listing.price_amount is None or listing.quantity_available is None:
            raise CommercialError("Clearance needs a price and a quantity before it is published.", 422)
    if listing.kind == "rate_card":
        card, packages = await _artist_card(db, owner.id)
        if card is None or not packages:
            raise CommercialError("Your rate card has no active package, so there is no price to publish.", 422)
        cheapest = min(packages, key=lambda p: (p.price_kes, p.sort_order))
        listing.price_amount = float(cheapest.price_kes)
        listing.rate_card_id = card.id
    was_active = listing.status == "active"
    previous = listing.status
    listing.status = "active"
    if listing.published_at is None:
        listing.published_at = now
    listing.updated_at = now
    if not was_active:
        # Only what was made unavailable comes back. A share somebody
        # withdrew stays withdrawn.
        await db.execute(
            update(CommercialDistribution)
            .where(CommercialDistribution.listing_id == listing.id,
                   CommercialDistribution.status == "unavailable")
            .values(status="active", updated_at=now)
        )
        record_event(db, listing.id, owner.id, "published", {"from": previous})
    await db.commit()
    await db.refresh(listing)
    return listing


async def pause(db: AsyncSession, owner: Vendor, listing: CommercialListing) -> CommercialListing:
    require_owner(listing, owner)
    if listing.status != "active":
        raise CommercialError("Only an active listing can be paused.", 409)
    now = _now()
    listing.status = "paused"
    listing.updated_at = now
    await _leave_active(db, listing, now)
    record_event(db, listing.id, owner.id, "paused")
    await db.commit()
    await db.refresh(listing)
    return listing


async def withdraw(db: AsyncSession, owner: Vendor, listing: CommercialListing) -> CommercialListing:
    require_owner(listing, owner)
    if listing.status in ("withdrawn", "expired"):
        raise CommercialError("This listing has already ended.", 409)
    now = _now()
    listing.status = "withdrawn"
    listing.withdrawn_at = now
    listing.updated_at = now
    await _leave_active(db, listing, now)
    record_event(db, listing.id, owner.id, "withdrawn")
    await db.commit()
    await db.refresh(listing)
    return listing


async def mark_sold_out(db: AsyncSession, owner: Vendor, listing: CommercialListing) -> CommercialListing:
    require_owner(listing, owner)
    if listing.status != "active":
        raise CommercialError("Only an active listing can be marked sold out.", 409)
    now = _now()
    listing.status = "sold_out"
    listing.sold_out_at = now
    if listing.quantity_available is not None:
        listing.quantity_available = 0
    listing.updated_at = now
    await _leave_active(db, listing, now)
    record_event(db, listing.id, owner.id, "sold_out")
    await db.commit()
    await db.refresh(listing)
    return listing


# ── shares ────────────────────────────────────────────────────────────────────


def share_out(share: CommercialDistribution) -> dict:
    return {
        "id": str(share.id),
        "code": share.code,
        "channel": share.channel,
        "status": share.status,
        "material_title": share.material_title,
        "destination_path": share.destination_path,
        "tracked_visits": share.tracked_visits,
        "last_visited_at": _iso(share.last_visited_at),
        "created_at": _iso(share.created_at),
        "share_path": f"/s/{share.code}",
        "tracking_path": f"/t/{share.code}",
    }


def share_text(listing: CommercialListing, base_url: str, share_path: str) -> str:
    """What a person pastes into WhatsApp.

    The listing in one line, then the link. Nothing that reads like an
    advertisement this platform wrote: the title, the price, the quantity and
    the place are the owner's own.
    """
    parts = [listing.title, price_text(listing)]
    # Clearance always has a quantity. An advert that is not about stock does
    # not, and "stock available" would be a sentence nobody wrote.
    if listing.quantity_available is not None:
        parts.append(f"{quantity_text(listing)} available")
    parts.append(place_text(listing))
    return f"{' — '.join(parts)}.\n{base_url}/l/{listing.reference} ({share_path})"


async def create_share(db: AsyncSession, member: Vendor, listing: CommercialListing,
                       channel: str, material_title: str, base_url: str) -> dict:
    channel = (channel or "whatsapp").strip().lower()
    if channel not in CHANNELS:
        raise CommercialError(f"channel must be one of {', '.join(CHANNELS)}", 422)
    is_owner = listing.owner_vendor_id == member.id
    if not is_owner and listing.status != "active":
        raise CommercialError("Only an active listing can be shared.", 409)
    if is_owner and listing.status in ("withdrawn", "expired"):
        raise CommercialError("This listing has ended, so there is nothing to share.", 409)

    code = new_share_code()
    for _ in range(5):
        clash = (await db.execute(
            select(CommercialDistribution.id).where(CommercialDistribution.code == code)
        )).scalars().first()
        if clash is None:
            break
        code = new_share_code()

    share = CommercialDistribution(
        listing_id=listing.id,
        code=code,
        channel=channel,
        status="active",
        created_by_vendor_id=member.id,
        material_title=(material_title or "").strip() or listing.title,
        destination_path=f"/l/{listing.reference}",
    )
    db.add(share)
    await db.flush()
    record_event(db, listing.id, member.id, "shared", {"channel": channel, "code": code})
    await db.commit()
    await db.refresh(share)
    share_path = f"/s/{share.code}"
    return {
        "share": share_out(share),
        "text": share_text(listing, base_url, share_path),
        "link": f"{base_url}/l/{listing.reference}",
        "share_path": share_path,
    }


async def _share_availability(db: AsyncSession, share: CommercialDistribution):
    """Why a tapped link works, or the one reason it does not.

    The listing is asked first. When a listing leaves `active` its shares are
    made unavailable in the same transaction, so "share_unavailable" would be
    true of every link to a paused, sold-out, withdrawn or expired listing and
    would tell the person nothing. "listing_paused" tells them what happened.
    A share that was withdrawn on its own is still "share_unavailable", and
    only once the listing it points at is live again.
    """
    listing = await db.get(CommercialListing, share.listing_id)
    if listing is None:
        return None, "not_found"
    if listing.status != "active":
        return listing, f"listing_{listing.status}"
    if share.status != "active":
        return listing, "share_unavailable"
    return listing, None


async def open_share(db: AsyncSession, code: str) -> dict:
    """`/s/{code}` — the landing a shared link opens. Public, and counted."""
    await expire_due(db)
    share = (await db.execute(
        select(CommercialDistribution).where(CommercialDistribution.code == (code or "").strip().upper())
    )).scalar_one_or_none()
    if share is None:
        raise CommercialError("That link does not exist.", 404)
    listing, reason = await _share_availability(db, share)
    now = _now()
    if reason is None:
        share.tracked_visits = (share.tracked_visits or 0) + 1
        share.last_visited_at = now
        await db.commit()
    owners = await _owners(db, [listing.owner_vendor_id]) if listing else {}
    return {
        "share": {**share_out(share), "available": reason is None, "reason": reason},
        "listing": listing_out(listing, owners.get(listing.owner_vendor_id), None) if listing else None,
        "destination_path": share.destination_path,
    }


async def track_share(db: AsyncSession, code: str) -> dict:
    """`/t/{code}` — the tracked link. Says whether it still works, and counts the tap."""
    # Time first: a link whose listing or licence ran out last night must not
    # answer "available" this morning.
    await expire_due(db)
    share = (await db.execute(
        select(CommercialDistribution).where(CommercialDistribution.code == (code or "").strip().upper())
    )).scalar_one_or_none()
    if share is None:
        raise CommercialError("That link does not exist.", 404)
    listing, reason = await _share_availability(db, share)
    if reason is None:
        share.tracked_visits = (share.tracked_visits or 0) + 1
        share.last_visited_at = _now()
        await db.commit()
    return {
        "available": reason is None,
        "reason": reason,
        "material_title": share.material_title,
        "destination": share.destination_path,
        "tracked_visits": share.tracked_visits,
        "listing_reference": listing.reference if listing else None,
        "listing_status": listing.status if listing else None,
    }


async def withdraw_share(db: AsyncSession, member: Vendor, code: str) -> dict:
    share = (await db.execute(
        select(CommercialDistribution).where(CommercialDistribution.code == (code or "").strip().upper())
    )).scalar_one_or_none()
    if share is None:
        raise CommercialError("That link does not exist.", 404)
    listing = await db.get(CommercialListing, share.listing_id)
    allowed = share.created_by_vendor_id == member.id or (listing is not None and listing.owner_vendor_id == member.id)
    if not allowed:
        raise CommercialError("That link is not yours to withdraw.", 403)
    if share.status == "withdrawn":
        raise CommercialError("That link is already withdrawn.", 409)
    now = _now()
    share.status = "withdrawn"
    share.withdrawn_at = now
    share.updated_at = now
    if listing is not None:
        record_event(db, listing.id, member.id, "share_withdrawn", {"code": share.code})
    await db.commit()
    await db.refresh(share)
    return {"share": share_out(share)}


# ── enquiries ─────────────────────────────────────────────────────────────────


async def enquiry_out(db: AsyncSession, enquiry: CommercialEnquiry, viewer: Vendor) -> dict:
    """An enquiry, with the contact details only the two parties may read."""
    listing = await db.get(CommercialListing, enquiry.listing_id)
    is_owner = listing is not None and listing.owner_vendor_id == viewer.id
    is_member = enquiry.member_vendor_id == viewer.id
    if not (is_owner or is_member):
        raise CommercialError("That enquiry is not yours.", 403)
    # Both parties are named: the owner needs to know who asked, and the
    # member needs to know whose listing they asked about.
    people = await _owners(db, [enquiry.member_vendor_id, listing.owner_vendor_id if listing else None])
    out = {
        "id": str(enquiry.id),
        "listing_id": str(enquiry.listing_id),
        "listing_reference": listing.reference if listing else None,
        "listing_title": listing.title if listing else None,
        "member_vendor_id": str(enquiry.member_vendor_id),
        "member": people.get(enquiry.member_vendor_id),
        "owner": people.get(listing.owner_vendor_id) if listing else None,
        "distribution_code": enquiry.distribution_code,
        "message": enquiry.message,
        "quantity_requested": enquiry.quantity_requested,
        "status": enquiry.status,
        "owner_reply": enquiry.owner_reply,
        "answered_at": _iso(enquiry.answered_at),
        "converted_at": _iso(enquiry.converted_at),
        "closed_at": _iso(enquiry.closed_at),
        "created_at": _iso(enquiry.created_at),
    }
    if enquiry.contact_phone or enquiry.contact_email:
        out["contact_phone"] = enquiry.contact_phone
        out["contact_email"] = enquiry.contact_email
        out["contact_consent_at"] = _iso(enquiry.contact_consent_at)
    return out


async def enquire(db: AsyncSession, member: Vendor, listing: CommercialListing, data) -> CommercialEnquiry:
    if listing.status != "active":
        raise CommercialError("Only an active listing can be asked about.", 409)
    if listing.owner_vendor_id == member.id:
        raise CommercialError("That is your own listing.", 422)
    phone = (data.contact_phone or "").strip() or None
    email = (data.contact_email or "").strip().lower() or None
    if (phone or email) and not data.contact_consent:
        raise CommercialError(
            "A contact detail can only be sent with consent. Send contact_consent=true, or leave it out.",
            422,
        )
    code = (data.code or "").strip().upper() or None
    if code is not None:
        share = (await db.execute(
            select(CommercialDistribution.id).where(
                CommercialDistribution.code == code,
                CommercialDistribution.listing_id == listing.id,
            )
        )).scalars().first()
        if share is None:
            raise CommercialError("That share link is not for this listing.", 422)
    now = _now()
    enquiry = CommercialEnquiry(
        listing_id=listing.id,
        member_vendor_id=member.id,
        distribution_code=code,
        message=data.message.strip(),
        contact_phone=phone,
        contact_email=email,
        contact_consent_at=now if (phone or email) else None,
        quantity_requested=data.quantity_requested,
        status="open",
    )
    db.add(enquiry)
    await db.flush()
    record_event(db, listing.id, member.id, "enquiry_received", {"enquiry_id": str(enquiry.id)})
    notify(db, recipient_id=listing.owner_vendor_id, sender_id=member.id,
           kind=NotificationType.LISTING_ENQUIRY,
           title=f"Someone asked about {listing.reference}",
           body=f"{member.business_name}: {enquiry.message[:160]}",
           data={"listing_reference": listing.reference, "enquiry_id": str(enquiry.id),
                 "to": f"/l/{listing.reference}"})
    await db.commit()
    await db.refresh(enquiry)
    return enquiry


async def _require_enquiry(db: AsyncSession, enquiry_id: UUID) -> CommercialEnquiry:
    enquiry = await db.get(CommercialEnquiry, enquiry_id)
    if enquiry is None:
        raise CommercialError("That enquiry does not exist.", 404)
    return enquiry


async def _enquiry_listing(db: AsyncSession, enquiry: CommercialEnquiry) -> CommercialListing:
    listing = await db.get(CommercialListing, enquiry.listing_id)
    if listing is None:
        raise CommercialError("That listing does not exist.", 404)
    return listing


async def respond_to_enquiry(db: AsyncSession, owner: Vendor, enquiry_id: UUID, reply: str) -> CommercialEnquiry:
    enquiry = await _require_enquiry(db, enquiry_id)
    listing = await _enquiry_listing(db, enquiry)
    require_owner(listing, owner)
    if enquiry.status in ("closed", "converted"):
        raise CommercialError("This enquiry is closed.", 409)
    now = _now()
    enquiry.owner_reply = reply.strip()
    enquiry.status = "answered"
    enquiry.answered_at = now
    enquiry.updated_at = now
    record_event(db, listing.id, owner.id, "enquiry_answered", {"enquiry_id": str(enquiry.id)})
    notify(db, recipient_id=enquiry.member_vendor_id, sender_id=owner.id,
           kind=NotificationType.LISTING_ENQUIRY,
           title=f"{listing.reference} answered your question",
           body=enquiry.owner_reply[:160],
           data={"listing_reference": listing.reference, "enquiry_id": str(enquiry.id),
                 "to": f"/l/{listing.reference}"})
    await db.commit()
    await db.refresh(enquiry)
    return enquiry


async def convert_enquiry(db: AsyncSession, owner: Vendor, enquiry_id: UUID) -> CommercialEnquiry:
    enquiry = await _require_enquiry(db, enquiry_id)
    listing = await _enquiry_listing(db, enquiry)
    require_owner(listing, owner)
    if enquiry.status == "closed":
        raise CommercialError("This enquiry is closed.", 409)
    now = _now()
    enquiry.status = "converted"
    enquiry.converted_at = now
    enquiry.updated_at = now
    record_event(db, listing.id, owner.id, "enquiry_converted", {"enquiry_id": str(enquiry.id)})
    await db.commit()
    await db.refresh(enquiry)
    return enquiry


async def close_enquiry(db: AsyncSession, member: Vendor, enquiry_id: UUID) -> CommercialEnquiry:
    enquiry = await _require_enquiry(db, enquiry_id)
    listing = await _enquiry_listing(db, enquiry)
    if member.id not in (enquiry.member_vendor_id, listing.owner_vendor_id):
        raise CommercialError("That enquiry is not yours.", 403)
    if enquiry.status == "closed":
        raise CommercialError("This enquiry is already closed.", 409)
    now = _now()
    enquiry.status = "closed"
    enquiry.closed_at = now
    enquiry.updated_at = now
    record_event(db, listing.id, member.id, "enquiry_closed", {"enquiry_id": str(enquiry.id)})
    await db.commit()
    await db.refresh(enquiry)
    return enquiry


async def my_enquiries(db: AsyncSession, member: Vendor) -> dict:
    received = (await db.execute(
        select(CommercialEnquiry).join(CommercialListing, CommercialListing.id == CommercialEnquiry.listing_id)
        .where(CommercialListing.owner_vendor_id == member.id)
        .order_by(CommercialEnquiry.created_at.desc()).limit(200)
    )).scalars().all()
    sent = (await db.execute(
        select(CommercialEnquiry).where(CommercialEnquiry.member_vendor_id == member.id)
        .order_by(CommercialEnquiry.created_at.desc()).limit(200)
    )).scalars().all()
    return {
        "received": [await enquiry_out(db, e, member) for e in received],
        "sent": [await enquiry_out(db, e, member) for e in sent],
    }


# ── reports ───────────────────────────────────────────────────────────────────


def report_out(report: CommercialReport) -> dict:
    return {
        "id": str(report.id),
        "listing_id": str(report.listing_id),
        "reporter_vendor_id": str(report.reporter_vendor_id),
        "reason": report.reason,
        "detail": report.detail,
        "status": report.status,
        "resolved_at": _iso(report.resolved_at),
        "resolution_note": report.resolution_note,
        "created_at": _iso(report.created_at),
    }


async def report_listing(db: AsyncSession, member: Vendor, listing: CommercialListing, data) -> CommercialReport:
    reason = (data.reason or "").strip().lower()
    if reason not in REPORT_REASONS:
        raise CommercialError(f"reason must be one of {', '.join(REPORT_REASONS)}", 422)
    if listing.owner_vendor_id == member.id:
        raise CommercialError("You cannot report your own listing.", 422)
    existing = (await db.execute(
        select(CommercialReport.id).where(CommercialReport.listing_id == listing.id,
                                          CommercialReport.reporter_vendor_id == member.id)
    )).scalars().first()
    if existing is not None:
        raise CommercialError("You have already reported this listing.", 409)
    report = CommercialReport(
        listing_id=listing.id, reporter_vendor_id=member.id, reason=reason,
        detail=(data.detail or "").strip(), status="open",
    )
    db.add(report)
    await db.flush()
    record_event(db, listing.id, member.id, "reported", {"reason": reason})
    await db.commit()
    await db.refresh(report)
    return report


def require_ops(vendor: Vendor) -> None:
    if settings.market_ops_role(vendor.vendor_handle) not in ("admin", "clerk"):
        raise CommercialError("This is reviewed by operations staff.", 403)


async def open_reports(db: AsyncSession, staff: Vendor) -> dict:
    require_ops(staff)
    rows = (await db.execute(
        select(CommercialReport, CommercialListing.reference, CommercialListing.title, CommercialListing.status)
        .join(CommercialListing, CommercialListing.id == CommercialReport.listing_id)
        .where(CommercialReport.status == "open")
        .order_by(CommercialReport.created_at.asc()).limit(200)
    )).all()
    return {"reports": [
        {**report_out(report), "listing_reference": reference, "listing_title": title,
         "listing_status": status}
        for report, reference, title, status in rows
    ]}


async def resolve_report(db: AsyncSession, staff: Vendor, report_id: UUID, data) -> dict:
    require_ops(staff)
    report = await db.get(CommercialReport, report_id)
    if report is None:
        raise CommercialError("That report does not exist.", 404)
    if report.status != "open":
        raise CommercialError("That report is already resolved.", 409)
    status = (data.status or "").strip().lower()
    if status not in ("upheld", "dismissed"):
        raise CommercialError("status must be upheld or dismissed", 422)
    now = _now()
    report.status = status
    report.resolved_by_vendor_id = staff.id
    report.resolved_at = now
    report.resolution_note = (data.note or "").strip() or None
    listing = await db.get(CommercialListing, report.listing_id)
    if status == "upheld" and listing is not None and listing.status not in ("withdrawn", "expired"):
        # A listing that was found misleading or prohibited does not stay up
        # while somebody reads the note.
        listing.status = "withdrawn"
        listing.withdrawn_at = now
        listing.updated_at = now
        await _leave_active(db, listing, now)
        record_event(db, listing.id, staff.id, "withdrawn_by_operations",
                     {"report_id": str(report.id), "reason": report.reason})
    await db.commit()
    await db.refresh(report)
    return {"report": report_out(report)}


# ── operations on a listing ───────────────────────────────────────────────────


async def sponsor(db: AsyncSession, staff: Vendor, listing: CommercialListing, days: int) -> CommercialListing:
    require_ops(staff)
    now = _now()
    listing.sponsored = True
    listing.sponsored_until = now + timedelta(days=days)
    listing.updated_at = now
    record_event(db, listing.id, staff.id, "sponsored", {"days": days})
    await db.commit()
    await db.refresh(listing)
    return listing


async def verify_price(db: AsyncSession, staff: Vendor, listing: CommercialListing) -> CommercialListing:
    require_ops(staff)
    if listing.price_amount is None:
        raise CommercialError("There is no price to check on this listing.", 422)
    now = _now()
    listing.price_basis = "verified"
    listing.price_verified_at = now
    listing.price_verified_by = staff.id
    listing.updated_at = now
    record_event(db, listing.id, staff.id, "price_verified", {"price_amount": _money(listing.price_amount)})
    await db.commit()
    await db.refresh(listing)
    return listing


# ── the owner's own book ──────────────────────────────────────────────────────


async def my_listings(db: AsyncSession, owner: Vendor) -> dict:
    rows = (await db.execute(
        select(CommercialListing).where(CommercialListing.owner_vendor_id == owner.id)
        .order_by(CommercialListing.created_at.desc())
    )).scalars().all()
    open_enquiries = dict((await db.execute(
        select(CommercialEnquiry.listing_id, func.count(CommercialEnquiry.id))
        .join(CommercialListing, CommercialListing.id == CommercialEnquiry.listing_id)
        .where(CommercialListing.owner_vendor_id == owner.id, CommercialEnquiry.status == "open")
        .group_by(CommercialEnquiry.listing_id)
    )).all())
    active_shares = dict((await db.execute(
        select(CommercialDistribution.listing_id, func.count(CommercialDistribution.id))
        .join(CommercialListing, CommercialListing.id == CommercialDistribution.listing_id)
        .where(CommercialListing.owner_vendor_id == owner.id, CommercialDistribution.status == "active")
        .group_by(CommercialDistribution.listing_id)
    )).all())
    visits = dict((await db.execute(
        select(CommercialDistribution.listing_id, func.coalesce(func.sum(CommercialDistribution.tracked_visits), 0))
        .join(CommercialListing, CommercialListing.id == CommercialDistribution.listing_id)
        .where(CommercialListing.owner_vendor_id == owner.id)
        .group_by(CommercialDistribution.listing_id)
    )).all())
    items = []
    for listing in rows:
        card = listing_out(listing, {"id": str(owner.id), "name": owner.business_name,
                                     "handle": owner.vendor_handle}, owner)
        card["open_enquiries"] = int(open_enquiries.get(listing.id, 0))
        card["active_shares"] = int(active_shares.get(listing.id, 0))
        card["tracked_visits"] = int(visits.get(listing.id, 0))
        items.append(card)
    return {"items": items}


def _csv(header: list[str], rows: Iterable[Iterable]) -> str:
    return _csv_lines([header, *rows])


def _csv_lines(lines: Iterable[Iterable]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    for row in lines:
        writer.writerow(["" if value is None else value for value in row])
    return buffer.getvalue()


async def export_listing(db: AsyncSession, owner: Vendor, listing: CommercialListing) -> dict:
    """The owner's record of one listing, as CSV text."""
    require_owner(listing, owner)
    enquiries = (await db.execute(
        select(CommercialEnquiry).where(CommercialEnquiry.listing_id == listing.id)
        .order_by(CommercialEnquiry.created_at.asc())
    )).scalars().all()
    shares = (await db.execute(
        select(CommercialDistribution).where(CommercialDistribution.listing_id == listing.id)
        .order_by(CommercialDistribution.created_at.asc())
    )).scalars().all()
    lines = [
        ["listing", listing.reference, listing.title, listing.status, listing.engine, listing.kind,
         listing.country, listing.currency, _money(listing.price_amount), listing.price_unit,
         listing.quantity_available, listing.expires_at.isoformat()],
        [],
        ["enquiry_id", "created_at", "status", "message", "quantity_requested", "contact_phone",
         "contact_email", "contact_consent_at", "owner_reply", "answered_at", "converted_at", "closed_at"],
    ]
    for e in enquiries:
        lines.append([str(e.id), _iso(e.created_at), e.status, e.message, e.quantity_requested,
                      e.contact_phone, e.contact_email, _iso(e.contact_consent_at), e.owner_reply,
                      _iso(e.answered_at), _iso(e.converted_at), _iso(e.closed_at)])
    lines.append([])
    lines.append(["share_code", "channel", "status", "material_title", "tracked_visits", "created_at"])
    for s in shares:
        lines.append([s.code, s.channel, s.status, s.material_title, s.tracked_visits, _iso(s.created_at)])
    return {"filename": f"{listing.reference}.csv", "csv": _csv_lines(lines)}


async def export_all(db: AsyncSession, owner: Vendor) -> dict:
    rows = (await db.execute(
        select(CommercialListing).where(CommercialListing.owner_vendor_id == owner.id)
        .order_by(CommercialListing.created_at.asc())
    )).scalars().all()
    header = ["reference", "engine", "kind", "status", "title", "country", "currency", "price_amount",
              "price_unit", "price_basis", "quantity_available", "quantity_unit", "town", "county",
              "published_at", "expires_at", "withdrawn_at", "created_at"]
    body = ([listing.reference, listing.engine, listing.kind, listing.status, listing.title,
             listing.country, listing.currency, _money(listing.price_amount), listing.price_unit,
             listing.price_basis, listing.quantity_available, listing.quantity_unit, listing.town,
             listing.county, _iso(listing.published_at), _iso(listing.expires_at),
             _iso(listing.withdrawn_at), _iso(listing.created_at)] for listing in rows)
    return {"filename": "soko-listings.csv", "csv": _csv(header, body)}


__all__ = [
    "CommercialError", "MIN_OWNERS_FOR_A_PRICE", "browse", "close_enquiry", "convert_enquiry",
    "create_listing", "create_share", "detail", "enquire", "enquiry_out", "expire_due", "export_all",
    "export_listing", "get_listing", "is_sponsored", "listing_out", "mark_sold_out", "my_enquiries",
    "my_listings", "new_reference", "new_share_code", "notify", "open_reports", "open_share", "pause",
    "price_text", "publish", "record_event", "report_listing", "require_listing", "require_ops",
    "require_owner", "resolve_report", "respond_to_enquiry", "share_out", "share_text", "sponsor",
    "track_share", "update_listing", "verify_price", "withdraw", "withdraw_share",
]
