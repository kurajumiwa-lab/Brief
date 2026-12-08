"""Rules for follows, statuses, reach and the radar.

Rules that matter, in one place:
  · a business can follow another business, never itself;
  · a status is public: a stranger reads it, a follower sees it first;
  · a status ends when the seller said it would — 24 hours, 3 days or 7 days —
    unless it is pinned, in which case it stays on the shop's page;
  · a price is stated in the currency of the shop's country and is never
    converted, and a status is about at most one product;
  · the seller can stamp a status out of stock, and the stamp is never deleted;
  · only the author sees who viewed a status, and a customer with no account is
    counted by a hash of their device key, never by a name;
  · a follow notifies the followed business once, through the one notification
    system (`notification_service`). Statuses themselves do not notify anyone:
    the radar counts what is new instead, so a busy supplier cannot flood buyers.
"""

import hashlib
import math
import uuid
from datetime import datetime, timedelta
from typing import Optional

from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.notification import Notification, NotificationType
from app.models.stock import StockItem
from app.models.vendor import Vendor
from app.modules.commercial.models import CommercialListing
from app.modules.outside.ranking import haversine_km
from app.modules.statuses.models import BusinessFollow, BusinessStatus, StatusTouch, StatusView
from app.services.geo_box import radius_box
from app.services.notification_service import create_notification

STATUS_TTL = timedelta(hours=24)
#: The periods a seller may ask for. A status that never ends is a status
#: nobody can trust, so there is no "forever".
PERIODS = (24, 72, 168)
PERIOD_LABELS = {24: "24 hours", 72: "3 days", 168: "7 days"}
#: What a status is for. `kind` says what it carries; `purpose` says why.
PURPOSES = ("note", "offer", "reminder", "price", "merch")
#: A shop pins at most this many, so the page is a shelf and not a wall.
PIN_LIMIT = 3
TEXT_MAX = 500
KINDS = ("text", "photo", "video")
CURRENCIES = ("KES", "UGX", "TZS")
COUNTRY_CURRENCY = {"KE": "KES", "UG": "UGX", "TZ": "TZS"}
SUGGESTION_LIMIT = 8
FEED_GROUP_LIMIT = 50
PER_GROUP_LIMIT = 20
#: How far "nearby" reaches when the reader has not chosen a radius.
DEFAULT_RADIUS_KM = 15.0
#: The most statuses the nearby search will look at before it groups them.
NEARBY_SCAN_LIMIT = 300
MIN_DEVICE_KEY_LEN = 16
MAX_DEVICE_KEY_LEN = 200

# Notifications that mean "trade needs you" on the radar.
TRADE_TYPES = (
    NotificationType.SOURCE_REQUEST, NotificationType.SOURCE_ACCEPTED, NotificationType.SOURCE_SHIPPED,
    NotificationType.SOURCE_RECEIVED, NotificationType.SOURCE_CANCELLED, NotificationType.DEAL_PROPOSAL,
    NotificationType.DEAL_ACCEPTED, NotificationType.DEAL_COUNTERED, NotificationType.DEAL_DECLINED,
    NotificationType.PAYMENT_UPDATE, NotificationType.SHIPMENT_UPDATE, NotificationType.DELIVERY_QUOTE_REQUEST,
)


class StatusError(Exception):
    """A rule was broken. `status` is the HTTP code the router should return."""

    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.status = status


def now() -> datetime:
    # Naive UTC, the same convention the models use.
    return datetime.utcnow()


def is_our_media(url: Optional[str]) -> bool:
    """Only files this platform stored may be attached to a status.

    Uploads are served from /static/ (database or local storage) or from the
    configured S3-compatible bucket. Anything else would let a status point a
    buyer's browser at an arbitrary host.
    """
    if not url or len(url) > 600:
        return False
    if url.startswith("/static/") and ".." not in url:
        return True
    for base in (settings.S3_PUBLIC_URL, settings.S3_ENDPOINT):
        if base and url.startswith(base.rstrip("/") + "/"):
            return True
    if settings.S3_BUCKET and url.startswith(f"https://{settings.S3_BUCKET}.s3."):
        return True
    return False


def validate_new_status(kind: str, body: Optional[str], media_url: Optional[str]) -> tuple[Optional[str], Optional[str]]:
    """Check a status before it is stored. Returns the cleaned (body, media_url)."""
    if kind not in KINDS:
        raise StatusError("A status must be text, photo or video.")
    body = (body or "").strip() or None
    if body and len(body) > TEXT_MAX:
        raise StatusError(f"A status can be at most {TEXT_MAX} characters.")
    if kind == "text":
        if not body:
            raise StatusError("Write something for a text status.")
        if media_url:
            raise StatusError("A text status cannot carry a picture or video.")
        return body, None
    if kind == "video" and not settings.STATUS_VIDEO_ENABLED:
        raise StatusError("Video statuses are not switched on yet. Post a photo or text.", status=422)
    if not media_url:
        raise StatusError(f"A {kind} status needs the {kind} to be uploaded first.")
    if not is_our_media(media_url):
        raise StatusError("That picture or video was not uploaded to Brief.")
    return body, media_url


def _money(value) -> Optional[float]:
    if value is None:
        return None
    number = float(value)
    return None if math.isnan(number) or math.isinf(number) else number


def validate_purpose(purpose: str, *, price_amount, price_currency, was_amount, discount_percent,
                     has_product: bool, author: Vendor) -> dict:
    """Check what a status is for and the facts it carries. Returns clean values.

    A price is never converted: it is in the currency of the shop's country,
    and a currency the shop does not trade in is refused rather than converted.
    """
    if purpose not in PURPOSES:
        raise StatusError(f"A status is one of: {', '.join(PURPOSES)}.")
    price = _money(price_amount)
    was = _money(was_amount)
    discount = None if discount_percent is None else int(discount_percent)
    if price is not None and price < 0:
        raise StatusError("A price cannot be negative.")
    if was is not None and (price is None or was <= price):
        raise StatusError("The old price has to be higher than the price now.")
    if discount is not None and not 1 <= discount <= 90:
        raise StatusError("A discount is between 1 and 90 percent.")
    if purpose in ("note", "reminder") and any(v is not None for v in (price, was, discount)):
        raise StatusError("A reminder or a note carries no price. Post an offer or a price.")
    if purpose == "price" and price is None and not has_product:
        raise StatusError("A pinned price needs a price, or a product to take it from.")
    if purpose == "offer" and price is None and discount is None and not has_product:
        raise StatusError("An offer needs a price, a discount, or a product.")
    if purpose == "merch" and not has_product:
        raise StatusError("A merch status is about a product. Pick one from your shelf or your Soko listings.")
    currency = None
    if price is not None or was is not None:
        currency = (price_currency or COUNTRY_CURRENCY.get(getattr(author, "country", None) or "KE", "KES")).upper()
        if currency not in CURRENCIES:
            raise StatusError(f"A price is in {', '.join(CURRENCIES)}.")
    return {"price_amount": price, "price_currency": currency, "was_amount": was, "discount_percent": discount}


def device_key_hash(raw_key: Optional[str]) -> str:
    """The same hash the review system uses for a customer's device key."""
    if not raw_key or not (MIN_DEVICE_KEY_LEN <= len(raw_key) <= MAX_DEVICE_KEY_LEN):
        raise StatusError("Your device key is missing. Reload the page and try again.", status=400)
    return hashlib.sha256(raw_key.encode()).hexdigest()


async def _business_or_none(db: AsyncSession, vendor_id: uuid.UUID) -> Optional[Vendor]:
    vendor = await db.get(Vendor, vendor_id)
    if vendor is None or vendor.fraud_suspended_at is not None:
        return None
    return vendor


async def following_ids(db: AsyncSession, viewer_id: uuid.UUID) -> list[uuid.UUID]:
    rows = await db.execute(select(BusinessFollow.followed_id).where(BusinessFollow.follower_id == viewer_id))
    return list(rows.scalars().all())


async def follow(db: AsyncSession, follower: Vendor, target_id: uuid.UUID) -> bool:
    """Follow a business. Returns True when a new follow was created."""
    if target_id == follower.id:
        raise StatusError("A business cannot follow itself.", status=400)
    target = await _business_or_none(db, target_id)
    if target is None:
        raise StatusError("That business is not on the network.", status=404)
    exists = await db.execute(
        select(BusinessFollow.id).where(
            BusinessFollow.follower_id == follower.id, BusinessFollow.followed_id == target_id
        )
    )
    if exists.scalar_one_or_none():
        return False
    db.add(BusinessFollow(follower_id=follower.id, followed_id=target_id))
    await db.flush()
    await create_notification(
        db,
        recipient_id=target_id,
        notification_type=NotificationType.BUSINESS_FOLLOW,
        title=f"{follower.business_name} started following you",
        body="Their updates will now reach you first in the status row.",
        sender_id=follower.id,
        data={"follower_id": follower.id, "follower_handle": follower.vendor_handle},
    )
    return True


async def unfollow(db: AsyncSession, follower: Vendor, target_id: uuid.UUID) -> bool:
    """Stop following a business. Idempotent: returns False when there was nothing to remove."""
    result = await db.execute(
        BusinessFollow.__table__.delete().where(
            BusinessFollow.follower_id == follower.id, BusinessFollow.followed_id == target_id
        )
    )
    return (result.rowcount or 0) > 0


async def follow_state(db: AsyncSession, viewer: Vendor, target_id: uuid.UUID) -> dict:
    following = await db.execute(
        select(BusinessFollow.id).where(
            BusinessFollow.follower_id == viewer.id, BusinessFollow.followed_id == target_id
        )
    )
    followers = await db.execute(
        select(func.count(BusinessFollow.id)).where(BusinessFollow.followed_id == target_id)
    )
    return {
        "vendor_id": str(target_id),
        "following": following.scalar_one_or_none() is not None,
        "followers": int(followers.scalar() or 0),
    }


async def suggestions(db: AsyncSession, viewer: Vendor, limit: int = SUGGESTION_LIMIT) -> list[dict]:
    """Businesses worth following: not me, not already followed, not suspended.

    Ranked by how many live statuses they have, then by how many follow them,
    so a new shop is shown the businesses that are actually posting.
    """
    followed = select(BusinessFollow.followed_id).where(BusinessFollow.follower_id == viewer.id)
    live = (
        select(BusinessStatus.vendor_id, func.count(BusinessStatus.id).label("live"))
        .where(BusinessStatus.removed_at.is_(None), BusinessStatus.expires_at > now())
        .group_by(BusinessStatus.vendor_id)
        .subquery()
    )
    query = (
        select(Vendor, func.coalesce(live.c.live, 0))
        .outerjoin(live, live.c.vendor_id == Vendor.id)
        .where(
            Vendor.id != viewer.id,
            Vendor.id.not_in(followed),
            Vendor.fraud_suspended_at.is_(None),
        )
        .order_by(func.coalesce(live.c.live, 0).desc(), Vendor.business_name.asc())
        .limit(limit)
    )
    rows = (await db.execute(query)).all()
    return [
        {
            "vendor_id": str(v.id),
            "handle": v.vendor_handle,
            "business_name": v.business_name,
            "categories": list(v.business_categories or []),
            "live_statuses": int(n),
        }
        for v, n in rows
    ]


async def _product_for(db: AsyncSession, author: Vendor, stock_item_id, listing_id):
    """The one product a status is about, and it must be the author's own."""
    if stock_item_id is not None and listing_id is not None:
        raise StatusError("A status is about one product. Pick a shelf item or a Soko listing, not both.")
    if stock_item_id is not None:
        item = await db.get(StockItem, stock_item_id)
        if item is None or item.vendor_id != author.id:
            raise StatusError("That product is not on your shelf.", status=404)
        return item, None
    if listing_id is not None:
        listing = await db.get(CommercialListing, listing_id)
        if listing is None or listing.owner_vendor_id != author.id:
            raise StatusError("That Soko listing is not yours.", status=404)
        if listing.status in ("withdrawn", "expired"):
            raise StatusError("That listing has ended, so there is nothing to post about it.", status=409)
        return None, listing
    return None, None


async def post_status(db: AsyncSession, author: Vendor, kind: str, body: Optional[str],
                      media_url: Optional[str], *, purpose: str = "note", price_amount=None,
                      price_currency: Optional[str] = None, was_amount=None, discount_percent=None,
                      stock_item_id=None, listing_id=None, hours: int = 24,
                      pinned: bool = False) -> BusinessStatus:
    body, media_url = validate_new_status(kind, body, media_url)
    if hours not in PERIODS:
        raise StatusError("A status can run for 24 hours, 3 days or 7 days.")
    item, listing = await _product_for(db, author, stock_item_id, listing_id)
    facts = validate_purpose(
        purpose, price_amount=price_amount, price_currency=price_currency, was_amount=was_amount,
        discount_percent=discount_percent, has_product=item is not None or listing is not None,
        author=author,
    )
    if pinned:
        await _assert_pin_room(db, author)
    created = now()
    status = BusinessStatus(
        vendor_id=author.id,
        kind=kind,
        body=body,
        media_url=media_url,
        created_at=created,
        expires_at=created + timedelta(hours=hours),
        purpose=purpose,
        stock_item_id=item.id if item is not None else None,
        listing_id=listing.id if listing is not None else None,
        pinned_at=created if pinned else None,
        **facts,
    )
    db.add(status)
    await db.flush()
    return status


async def _assert_pin_room(db: AsyncSession, author: Vendor) -> None:
    pinned = await db.execute(
        select(func.count(BusinessStatus.id)).where(
            BusinessStatus.vendor_id == author.id,
            BusinessStatus.removed_at.is_(None),
            BusinessStatus.pinned_at.is_not(None),
        )
    )
    if int(pinned.scalar() or 0) >= PIN_LIMIT:
        raise StatusError(f"You already have {PIN_LIMIT} pinned. Unpin one to pin another.", status=409)


async def _owned(db: AsyncSession, owner: Vendor, status_id: uuid.UUID) -> BusinessStatus:
    status = await db.get(BusinessStatus, status_id)
    if status is None or status.vendor_id != owner.id or status.removed_at is not None:
        raise StatusError("That status was not found.", status=404)
    return status


async def delete_status(db: AsyncSession, owner: Vendor, status_id: uuid.UUID) -> None:
    status = await _owned(db, owner, status_id)
    status.removed_at = now()


async def set_pinned(db: AsyncSession, owner: Vendor, status_id: uuid.UUID, pinned: bool) -> BusinessStatus:
    """Pin a status to the shop's page, or take the pin off.

    A pinned status outlives its expiry — that is what a pin is for — so the
    page can still say what a shop is known for. Everything else about it is
    unchanged, including the out-of-stock stamp.
    """
    status = await _owned(db, owner, status_id)
    if pinned and status.pinned_at is None:
        await _assert_pin_room(db, owner)
        status.pinned_at = now()
    elif not pinned:
        status.pinned_at = None
    await db.flush()
    return status


async def set_in_stock(db: AsyncSession, owner: Vendor, status_id: uuid.UUID, in_stock: bool) -> BusinessStatus:
    """Stamp a status out of stock, or say it is back.

    The stamp is never a delete: a buyer who saw the offer learns why it is
    gone, and the shop's page keeps the small mark beside the pinned status.
    """
    status = await _owned(db, owner, status_id)
    status.out_of_stock_at = None if in_stock else now()
    await db.flush()
    return status


def _live_filter():
    return and_(BusinessStatus.removed_at.is_(None), BusinessStatus.expires_at > now())


def _kept_filter():
    """Live, or pinned. What a shop's own page and its owner's list keep."""
    return and_(BusinessStatus.removed_at.is_(None),
                or_(BusinessStatus.expires_at > now(), BusinessStatus.pinned_at.is_not(None)))


async def _viewed_ids(db: AsyncSession, viewer_id: uuid.UUID, status_ids: list[uuid.UUID]) -> set[uuid.UUID]:
    if not status_ids:
        return set()
    rows = await db.execute(
        select(StatusView.status_id).where(StatusView.viewer_id == viewer_id, StatusView.status_id.in_(status_ids))
    )
    return set(rows.scalars().all())


async def _products(db: AsyncSession, statuses: list[BusinessStatus]) -> dict[uuid.UUID, dict]:
    """The product behind each status that names one. Two queries for the page."""
    stock_ids = {s.stock_item_id for s in statuses if s.stock_item_id is not None}
    listing_ids = {s.listing_id for s in statuses if s.listing_id is not None}
    stock: dict = {}
    listings: dict = {}
    if stock_ids:
        for it in (await db.execute(select(StockItem).where(StockItem.id.in_(stock_ids)))).scalars():
            price = it.unit_price if it.unit_price is not None else it.wholesale_price
            images = it.images if isinstance(it.images, list) else []
            stock[it.id] = {
                "type": "stock", "id": str(it.id), "name": it.name,
                "price": _money(price), "currency": "KES", "unit": it.unit_of_measure,
                "available": int(it.quantity_available or 0), "to": f"/listing/{it.id}",
                "image": next((i for i in images if isinstance(i, str) and i), None),
            }
    if listing_ids:
        for row in (await db.execute(select(CommercialListing).where(CommercialListing.id.in_(listing_ids)))).scalars():
            listings[row.id] = {
                "type": "soko", "id": str(row.id), "reference": row.reference, "name": row.title,
                "price": _money(row.price_amount), "currency": row.currency, "unit": row.price_unit,
                "available": None if row.quantity_available is None else int(row.quantity_available),
                "to": f"/l/{row.reference}", "status": row.status,
                "image": next((i for i in (row.photos or []) if isinstance(i, str) and i), None),
            }
    out = {}
    for s in statuses:
        product = stock.get(s.stock_item_id) if s.stock_item_id is not None else listings.get(s.listing_id)
        if product is not None:
            out[s.id] = product
    return out


def _public_status(s: BusinessStatus, viewed: bool, product: Optional[dict] = None) -> dict:
    """One status as a reader sees it. The seller's stamps are part of it."""
    price = _money(s.price_amount)
    currency = s.price_currency
    if price is None and product is not None:
        price, currency = product.get("price"), product.get("currency")
    return {
        "id": str(s.id),
        "kind": s.kind,
        "purpose": s.purpose,
        "body": s.body,
        "media_url": s.media_url,
        "created_at": s.created_at.isoformat(),
        "expires_at": s.expires_at.isoformat(),
        "viewed": viewed,
        "price_amount": price,
        "price_currency": currency,
        "was_amount": _money(s.was_amount),
        "discount_percent": s.discount_percent,
        "pinned": s.pinned_at is not None,
        "out_of_stock": s.out_of_stock_at is not None,
        "product": product,
    }


def _shop(vendor: Vendor) -> dict:
    return {
        "id": str(vendor.id),
        "handle": vendor.vendor_handle,
        "business_name": vendor.business_name,
        "rating_avg": _money(getattr(vendor, "rating_avg", None)),
        "rating_count": int(getattr(vendor, "rating_count", 0) or 0),
    }


def _place(vendor: Vendor) -> Optional[str]:
    parts: list[str] = []
    for part in (getattr(vendor, "estate", None), getattr(vendor, "town", None), getattr(vendor, "county", None)):
        if part and part.strip().lower() not in {p.lower() for p in parts}:
            parts.append(part.strip())
    return ", ".join(parts) or (vendor.physical_location or None)


def _group(vendor: Vendor, statuses: list[BusinessStatus], viewed: set, products: dict, *,
           following: bool, distance_km: Optional[float]) -> dict:
    items = [_public_status(s, s.id in viewed, products.get(s.id)) for s in statuses]
    latest = max(s.created_at for s in statuses)
    return {
        "vendor": {**_shop(vendor), "place": _place(vendor)},
        "statuses": items,
        "latest_at": latest.isoformat(),
        "unseen": any(not item["viewed"] for item in items),
        "following": following,
        "distance_km": distance_km,
    }


async def feed(db: AsyncSession, viewer: Optional[Vendor], *, lat: Optional[float] = None,
               lng: Optional[float] = None, radius_km: float = DEFAULT_RADIUS_KM) -> list[dict]:
    """One group per shop with something live: the shops you follow, then the
    shops near the point you are looking from.

    Followed first, because a follow is a promise. Inside a shop the statuses
    run oldest first, as people expect from a story row; a shop with something
    unseen comes before a followed shop you have already seen.

    A reader with no account sees exactly the same statuses — they simply have
    no follows, so everything is "nearby" and nothing is marked seen.
    """
    followed = set(await following_ids(db, viewer.id)) if viewer is not None else set()
    own_id = viewer.id if viewer is not None else None
    statuses: list[BusinessStatus] = []
    vendors: dict[uuid.UUID, Vendor] = {}

    if followed:
        rows = (await db.execute(
            select(BusinessStatus, Vendor)
            .join(Vendor, Vendor.id == BusinessStatus.vendor_id)
            .where(BusinessStatus.vendor_id.in_(followed), _live_filter(),
                   Vendor.fraud_suspended_at.is_(None))
            .order_by(BusinessStatus.created_at.asc())
        )).all()
        statuses.extend(s for s, _ in rows)
        vendors.update({v.id: v for _, v in rows})

    if lat is not None and lng is not None:
        radius = max(1.0, min(float(radius_km or DEFAULT_RADIUS_KM), 200.0))
        min_lat, max_lat, min_lng, max_lng = radius_box(lat, lng, radius)
        nearby_query = (
            select(BusinessStatus, Vendor)
            .join(Vendor, Vendor.id == BusinessStatus.vendor_id)
            .where(
                _live_filter(),
                Vendor.fraud_suspended_at.is_(None),
                Vendor.geo_lat.is_not(None),
                Vendor.geo_lng.is_not(None),
                Vendor.geo_lat.between(min_lat, max_lat),
                Vendor.geo_lng.between(min_lng, max_lng),
            )
            .order_by(BusinessStatus.created_at.desc())
            .limit(NEARBY_SCAN_LIMIT)
        )
        if followed:
            nearby_query = nearby_query.where(Vendor.id.not_in(followed))
        near = (await db.execute(nearby_query)).all()
        for status, vendor in near:
            if own_id is not None and vendor.id == own_id:
                continue
            if haversine_km(lat, lng, vendor.geo_lat, vendor.geo_lng) > radius:
                continue
            statuses.append(status)
            vendors[vendor.id] = vendor

    if not statuses:
        return []
    viewed = await _viewed_ids(db, viewer.id, [s.id for s in statuses]) if viewer is not None else set()
    products = await _products(db, statuses)

    groups: dict[uuid.UUID, dict] = {}
    for status in statuses:
        vendor = vendors[status.vendor_id]
        group = groups.get(vendor.id)
        if group is None:
            distance = haversine_km(lat, lng, vendor.geo_lat, vendor.geo_lng) if lat is not None else None
            group = groups[vendor.id] = {
                "vendor": vendor, "statuses": [], "following": vendor.id in followed,
                "distance_km": None if distance is None else round(distance, 1),
            }
        group["statuses"].append(status)

    out = []
    for group in groups.values():
        ordered = sorted(group["statuses"], key=lambda s: s.created_at)[-PER_GROUP_LIMIT:]
        out.append(_group(group["vendor"], ordered, viewed, products,
                          following=group["following"], distance_km=group["distance_km"]))

    def key(g: dict):
        newest = -datetime.fromisoformat(g["latest_at"]).timestamp()
        if g["following"]:
            # Followed shops first; among them, something unseen comes first.
            return (0, not g["unseen"], 0.0, newest)
        # Then the nearest shop, and the freshest when two are equally near.
        return (1, False, g["distance_km"] if g["distance_km"] is not None else 1e9, newest)

    out.sort(key=key)
    return out[:FEED_GROUP_LIMIT]


async def shop_statuses(db: AsyncSession, handle: str) -> dict:
    """What a shop's page shows: what is live, and what it has pinned.

    A pinned status stays after its expiry, because a pin is the shop saying
    "this is what I am known for". An out-of-stock stamp stays with it.
    """
    vendor = (await db.execute(
        select(Vendor).where(func.lower(Vendor.vendor_handle) == (handle or "").strip().lower())
    )).scalars().first()
    if vendor is None or vendor.fraud_suspended_at is not None:
        raise StatusError("That shop is not on the network.", status=404)
    rows = list((await db.execute(
        select(BusinessStatus)
        .where(BusinessStatus.vendor_id == vendor.id, _kept_filter())
        .order_by(BusinessStatus.pinned_at.desc().nullslast(), BusinessStatus.created_at.asc())
    )).scalars().all())
    products = await _products(db, rows)
    return {
        "shop": {**_shop(vendor), "place": _place(vendor)},
        "statuses": [_public_status(s, False, products.get(s.id)) for s in rows],
    }


async def _live_status(db: AsyncSession, status_id: uuid.UUID) -> BusinessStatus:
    status = await db.get(BusinessStatus, status_id)
    if status is None or status.removed_at is not None or status.expires_at <= now():
        raise StatusError("That status is no longer available.", status=404)
    return status


async def mark_viewed(db: AsyncSession, viewer: Vendor, status_id: uuid.UUID) -> bool:
    """Record that a member saw a status. Returns True when it is a new view.

    A status is public, so any member may open one; a follow decides what is
    shown first, never what exists. An author's own view is not a view.
    """
    status = await _live_status(db, status_id)
    if status.vendor_id == viewer.id:
        return False
    result = await db.execute(
        pg_insert(StatusView)
        .values(id=uuid.uuid4(), status_id=status_id, viewer_id=viewer.id, viewed_at=now())
        .on_conflict_do_nothing(constraint="uq_status_view_pair")
    )
    if (result.rowcount or 0) > 0:
        status.view_count = (status.view_count or 0) + 1
        return True
    return False


async def touch(db: AsyncSession, status_id: uuid.UUID, kind: str, *,
                viewer: Optional[Vendor] = None, device_key: Optional[str] = None) -> bool:
    """Record a tap, or a view by a customer with no account.

    One row per person per status per kind, so a shop's numbers answer "how
    many people", not "how many times the same person pressed". A member is
    their account; a customer is a hash of their device key.
    """
    if kind not in ("view", "tap"):
        raise StatusError("A reach is a view or a tap.")
    if (viewer is None) == (device_key is None):
        raise StatusError("A reach needs exactly one of a member and a device.", status=400)
    status = await _live_status(db, status_id)
    if viewer is not None and status.vendor_id == viewer.id:
        return False
    values = {"id": uuid.uuid4(), "status_id": status_id, "kind": kind, "at": now()}
    if viewer is not None:
        values["viewer_id"] = viewer.id
        conflict = {"index_elements": ["status_id", "kind", "viewer_id"],
                    "index_where": text("viewer_id IS NOT NULL")}
    else:
        values["device_key_hash"] = device_key_hash(device_key)
        conflict = {"index_elements": ["status_id", "kind", "device_key_hash"],
                    "index_where": text("device_key_hash IS NOT NULL")}
    result = await db.execute(pg_insert(StatusTouch).values(**values).on_conflict_do_nothing(**conflict))
    if (result.rowcount or 0) > 0:
        if kind == "view":
            status.view_count = (status.view_count or 0) + 1
        else:
            status.tap_count = (status.tap_count or 0) + 1
        return True
    return False


async def viewers(db: AsyncSession, owner: Vendor, status_id: uuid.UUID) -> list[dict]:
    """Who viewed one of my statuses. Only the author ever gets this list."""
    await _owned(db, owner, status_id)
    rows = await db.execute(
        select(StatusView, Vendor)
        .join(Vendor, Vendor.id == StatusView.viewer_id)
        .where(StatusView.status_id == status_id)
        .order_by(StatusView.viewed_at.desc())
    )
    return [
        {"vendor_id": str(v.id), "handle": v.vendor_handle, "business_name": v.business_name,
         "viewed_at": sv.viewed_at.isoformat()}
        for sv, v in rows.all()
    ]


async def mine(db: AsyncSession, owner: Vendor) -> list[dict]:
    """My statuses that are still doing something, each with its reach.

    Live ones, and pinned ones even after their expiry — a pin keeps a status
    on the page, so the owner has to be able to find it and unpin it.
    """
    rows = list((await db.execute(
        select(BusinessStatus)
        .where(BusinessStatus.vendor_id == owner.id, _kept_filter())
        .order_by(BusinessStatus.created_at.asc())
    )).scalars().all())
    products = await _products(db, rows)
    return [{
        **_public_status(s, False, products.get(s.id)),
        "view_count": int(s.view_count or 0),
        "tap_count": int(s.tap_count or 0),
        "live": s.expires_at > now(),
    } for s in rows]


async def radar(db: AsyncSession, viewer: Vendor) -> dict:
    """Counts for the quick-glance row. Read-only: it never marks anything seen."""
    followed = await following_ids(db, viewer.id)
    unseen_statuses = 0
    unseen_businesses = 0
    if followed:
        rows = await db.execute(
            select(BusinessStatus.id, BusinessStatus.vendor_id).where(
                BusinessStatus.vendor_id.in_(followed), _live_filter()
            )
        )
        pairs = rows.all()
        viewed = await _viewed_ids(db, viewer.id, [sid for sid, _ in pairs])
        unseen = [vid for sid, vid in pairs if sid not in viewed]
        unseen_statuses = len(unseen)
        unseen_businesses = len(set(unseen))

    unread = await db.execute(
        select(Notification.notification_type, func.count(Notification.id))
        .where(Notification.recipient_id == viewer.id, Notification.is_read.is_(False))
        .group_by(Notification.notification_type)
    )
    by_type = {t: int(n) for t, n in unread.all()}
    trade = sum(n for t, n in by_type.items() if t in TRADE_TYPES)
    follows = by_type.get(NotificationType.BUSINESS_FOLLOW, 0)
    return {
        "unseen_statuses": unseen_statuses,
        "unseen_businesses": unseen_businesses,
        "unread_trade": trade,
        "unread_follows": follows,
        "unread_total": sum(by_type.values()),
    }
