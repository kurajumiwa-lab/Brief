"""Soko — what the network's own listings say about a market.

This is a reading of what members published, not a forecast. It answers three
questions a person standing in a town actually has:

    clearance    how much stock is being cleared there, and at what price
    advertising  what businesses are asking for, and what is being offered
    enquiries    whether any of it is being asked about

Two rules keep it honest:

  · **A price needs five owners behind it.** Below that, a median is one or
    two people's price wearing a market's clothes, so it is not published —
    the count is, and `min_owners_for_a_price` says why.
  · **No conversion.** KES, UGX and TZS are three different numbers. A median
    is computed per currency and never across them.

Everything is scoped: a region (town or county), a category, and a window of
1–90 days. Nothing here is a person's data — only counts and medians.
"""

from __future__ import annotations

from datetime import timedelta
from statistics import median
from typing import Optional

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.vendor import Vendor
from app.modules.commercial.models import (
    ENQUIRY_STATUSES, MARKET_COUNTRY_NAMES, CommercialEnquiry, CommercialListing,
    normalise_market_country,
)
from app.modules.commercial.service import MIN_OWNERS_FOR_A_PRICE, CommercialError, _now


def _median_by_currency(rows: list[tuple[str, float, object]]) -> dict:
    """`{currency: {"median": …, "owners": n}}` for currencies with enough owners."""
    by_currency: dict[str, list[tuple[float, object]]] = {}
    for currency, amount, owner_id in rows:
        by_currency.setdefault(currency, []).append((float(amount), owner_id))
    out = {}
    for currency, entries in by_currency.items():
        owners = {owner_id for _, owner_id in entries}
        out[currency] = {
            "listings": len(entries),
            "owners": len(owners),
            "median": round(median(amount for amount, _ in entries), 2)
            if len(owners) >= MIN_OWNERS_FOR_A_PRICE else None,
        }
    return out


async def intelligence(db: AsyncSession, member: Vendor, *, region: Optional[str] = None,
                       category: Optional[str] = None, country: Optional[str] = None,
                       window_days: int = 7) -> dict:
    if not 1 <= window_days <= 90:
        raise CommercialError("The window is 1 to 90 days.", 422)
    if country:
        country = normalise_market_country(country)
        if country is None:
            raise CommercialError("Soko works in Kenya, Uganda and Tanzania.", 422)

    now = _now()
    since = now - timedelta(days=window_days)
    stmt = select(CommercialListing).where(CommercialListing.created_at >= since)
    if region:
        wanted = region.strip().lower()
        stmt = stmt.where(or_(func.lower(CommercialListing.town) == wanted,
                              func.lower(CommercialListing.county) == wanted))
    if category:
        stmt = stmt.where(func.lower(CommercialListing.category) == category.strip().lower())
    if country:
        stmt = stmt.where(CommercialListing.country == country)
    listings = (await db.execute(stmt)).scalars().all()

    active = [listing for listing in listings if listing.status == "active"]
    clearance = [listing for listing in listings if listing.engine == "clearance"]
    adverts = [listing for listing in listings if listing.engine == "advert"]
    artists = [listing for listing in listings if listing.engine == "artist"]
    # Only what is on offer now says anything about the market. A withdrawn or
    # expired listing is a record of something that was.
    live_clearance = [listing for listing in clearance if listing.status == "active"]
    live_adverts = [listing for listing in adverts if listing.status == "active"]
    live_artists = [listing for listing in artists if listing.status == "active"]

    enquiry_rows = (await db.execute(
        select(CommercialEnquiry.status, func.count(CommercialEnquiry.id))
        .join(CommercialListing, CommercialListing.id == CommercialEnquiry.listing_id)
        .where(CommercialListing.id.in_([listing.id for listing in listings] or [None]),
               CommercialEnquiry.created_at >= since)
        .group_by(CommercialEnquiry.status)
    )).all()
    by_status = {status: int(count) for status, count in enquiry_rows}
    total_enquiries = sum(by_status.values())

    # What is being asked for with nothing on offer, and what is on offer with
    # nobody asking. Both are read from the same rows; neither is a prediction.
    wanted_by_category: dict[str, int] = {}
    supply_by_category: dict[str, int] = {}
    for listing in active:
        key = (listing.category or "").strip().lower()
        if not key:
            continue
        if listing.kind in ("wanted", "tender"):
            wanted_by_category[key] = wanted_by_category.get(key, 0) + 1
        if listing.engine == "clearance":
            supply_by_category[key] = supply_by_category.get(key, 0) + 1
    asked_about = set((await db.execute(
        select(func.lower(CommercialListing.category))
        .join(CommercialEnquiry, CommercialEnquiry.listing_id == CommercialListing.id)
        .where(CommercialListing.id.in_([listing.id for listing in clearance] or [None]),
               CommercialEnquiry.created_at >= since)
    )).scalars().all())

    opportunities = []
    for key, count in sorted(wanted_by_category.items(), key=lambda row: -row[1]):
        if key not in supply_by_category:
            opportunities.append({
                "kind": "unmet_demand", "category": key, "wanted": count,
                "note": f"{count} wanted or tender listing{'s' if count != 1 else ''} and no clearance "
                        "stock in this category for the window.",
            })
    for key, count in sorted(supply_by_category.items(), key=lambda row: -row[1]):
        if key not in asked_about:
            opportunities.append({
                "kind": "quiet_clearance", "category": key, "listings": count,
                "note": f"{count} clearance listing{'s' if count != 1 else ''} with no enquiry in the window.",
            })

    return {
        "scope": {
            "region": region.strip() if region else None,
            "category": category.strip().lower() if category else None,
            "country": country,
            "window_days": window_days,
            "since": since.isoformat(),
        },
        "clearance": {
            "listings": len(clearance),
            "active": len(live_clearance),
            "owners": len({listing.owner_vendor_id for listing in live_clearance}),
            "units": sum(int(listing.quantity_available or 0) for listing in live_clearance),
            "prices": _median_by_currency([
                (listing.currency, listing.price_amount, listing.owner_vendor_id)
                for listing in live_clearance if listing.price_amount is not None
            ]),
        },
        "advertising": {
            "listings": len(adverts),
            "active": len(live_adverts),
            "owners": len({listing.owner_vendor_id for listing in live_adverts}),
            "by_kind": {
                kind: sum(1 for listing in live_adverts if listing.kind == kind)
                for kind in ("offer", "wanted", "tender", "partnership", "event")
            },
            "sponsored": sum(1 for listing in live_adverts if listing.sponsored),
        },
        "artists": {
            "rate_cards": len(artists),
            "active": len(live_artists),
            "owners": len({listing.owner_vendor_id for listing in live_artists}),
        },
        "enquiries": {
            "total": total_enquiries,
            "by_status": {status: by_status.get(status, 0) for status in ENQUIRY_STATUSES},
            "conversion_rate": round(by_status.get("converted", 0) / total_enquiries, 3)
            if total_enquiries else None,
        },
        "opportunities": opportunities[:20],
        "min_owners_for_a_price": MIN_OWNERS_FOR_A_PRICE,
        "countries": MARKET_COUNTRY_NAMES,
    }


__all__ = ["intelligence"]
