"""Outside feed — one read contract over content that already exists.

This file is the answer to "avoid creating an entirely separate database or
service for each new feature". There is no shadow copy and no sync job: each
source adapter runs a small, bounded query against the table that already owns
the record and maps it onto ONE normalised shape.

    events            → kind "event"
    stock_items       → kind "listing"
    tool_listings     → kind "service" / "rental"
    business_requests → kind "opportunity"      (+ open hustle call-ups)
    market_runs       → kind "run"               (taking orders, before the trip)
    vendor_groups     → kind "community"
    vendor_lists      → kind "collection"
    vendors           → kind "person"
    outside_posts     → kind "post"

Three properties are deliberate:

* **Bounded.** Every adapter takes `limit` and asks the database for at most
  that many rows, ordered by `created_at DESC`. No adapter selects a table.
* **Cursor-stable.** A deadline / creation / UUID key is applied in every
  source before limits, and merged in that order. Scores remain explanatory.
* **Dedupe.** `(kind, id)` is the identity, so an item reachable from two
  sources appears once.

Privacy is enforced here, at the read boundary, not in the UI: private and
community-scoped posts are never selected for a viewer who is not in the
audience, blocked authors are filtered out, and an `approximate` location never
ships exact coordinates it does not have.
"""

import base64
import binascii
import json
from datetime import datetime, timedelta
from typing import Optional, Sequence

from sqlalchemy import and_, or_, select, func, literal, cast, DateTime, Text
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession

from app.services import location_privacy
from app.services.discovery_visibility import active_window, discoverable, scheduled_event_window
from app.models.events import Event
from app.modules.runs.models import MarketRun
from app.models.groups import VendorGroup
from app.models.hustle import HustleJobCall
from app.models.stock import StockItem
from app.models.tools import ToolListing
from app.models.vendor import Vendor
from app.models.vendor_list import VendorList
from app.modules.outside.models import (
    OutsideDiscoveryPref, OutsidePost, OutsideReaction,
)
from app.modules.outside.ranking import haversine_km
from app.modules.shop_reviews.service import five_star
from app.modules.trade.models import BusinessRequest

# Tool categories that are a rental of a thing rather than a service performed.
RENTAL_CATEGORIES = {"warehouse", "cold_storage", "popup_shop", "equipment"}

# How many candidates each source contributes per page, relative to the
# requested page size. Bounded on both ends: too low and a page comes back
# thin, too high and the query is a table scan wearing a limit.
PER_SOURCE_FACTOR = 4
PER_SOURCE_MAX = 60

MAX_PAGE = 50


# ── cursor ────────────────────────────────────────────────────────────────────

def encode_cursor(item: dict) -> str:
    """Composite key in the exact same order as source SQL and the merge."""
    deadline = item.get("expires_at") or item.get("starts_at")
    raw = json.dumps({"v": 2, "b": deadline is not None, "d": deadline.isoformat() if deadline else None,
                      "t": item["created_at"].isoformat(), "i": str(item["id"]), "s": item["__source"]}, separators=(",", ":"))
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode_cursor(cursor: Optional[str]) -> Optional[tuple]:
    if not cursor: return None
    try:
        raw = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)).decode())
        if raw.get("v") != 2 or not isinstance(raw["b"], bool): return None
        deadline = datetime.fromisoformat(raw["d"]) if raw["d"] else None
        created = datetime.fromisoformat(raw["t"])
        ident = UUID(raw["i"])
        if (deadline is not None) != raw["b"] or created.tzinfo or (deadline and deadline.tzinfo) or not isinstance(raw["s"], str): return None
        return deadline, created, ident, raw["s"]
    except (ValueError, KeyError, TypeError, AttributeError, json.JSONDecodeError, UnicodeDecodeError, binascii.Error):
        return None


def _page_query(query, created, ident, pair, limit, deadline=None):
    deadline = deadline if deadline is not None else literal(None, type_=DateTime())
    if pair is not None:
        after_deadline, after_created, after_id, after_source = pair
        older = or_(created < after_created, and_(created == after_created, or_(ident < after_id, and_(ident == after_id, literal(created.table.name > after_source)))))
        if after_deadline is None:
            condition = and_(deadline.is_(None), older)
        else:
            condition = or_(deadline.is_(None), deadline > after_deadline,
                            and_(deadline == after_deadline, older))
        query = query.where(condition)
    return query.order_by(None).order_by(deadline.asc().nullslast(), created.desc(), ident.desc()).limit(limit)


#: The kinds a five-star shop is listed first in.
PRIORITY_KINDS = ("listing", "service", "rental")


def _owner_id(item) -> str:
    return str((item.get("meta") or {}).get("owner_id") or (item.get("owner") or {}).get("id") or "")


def urgency_key(item):
    deadline = item.get("expires_at") or item.get("starts_at")
    created = item.get("created_at") or datetime.min
    delta = created - datetime.min
    micros = (delta.days * 86400 + delta.seconds) * 1000000 + delta.microseconds
    return (deadline is None, deadline or datetime.max, -micros,
            -UUID(str(item["id"])).int, item["__source"])


# ── normalisation ─────────────────────────────────────────────────────────────

def _first_image(value) -> Optional[str]:
    if isinstance(value, list) and value:
        first = value[0]
        return first if isinstance(first, str) and first else None
    if isinstance(value, str) and value:
        return value
    return None


def _place_label(vendor) -> Optional[str]:
    """Where a vendor says it is, in the words a customer would use.

    The free-text line wins when there is one; otherwise the structured
    estate / town / county are joined, so a vendor who filled in the parts
    never has to type the same place twice.
    """
    if vendor is None:
        return None
    text = (vendor.physical_location or "").strip()
    if text:
        return text
    # "Kondele, Kisumu" — not "Kondele, Kisumu, Kisumu" when the town and the
    # county carry the same name.
    parts: list[str] = []
    for part in (getattr(vendor, "estate", None), getattr(vendor, "town", None),
                 getattr(vendor, "county", None)):
        if part and part.strip().lower() not in {p.lower() for p in parts}:
            parts.append(part.strip())
    return ", ".join(parts) or None


def _owner(vendor) -> Optional[dict]:
    """The public facts behind a card, enough to derive the same rank the
    profile uses — never the phone number, only whether a route is exposed."""
    if vendor is None:
        return None
    return {
        "id": str(vendor.id),
        "handle": vendor.vendor_handle,
        "name": vendor.business_name,
        "physical_location": vendor.physical_location,
        "place": _place_label(vendor),
        "county": getattr(vendor, "county", None),
        "town": getattr(vendor, "town", None),
        "estate": getattr(vendor, "estate", None),
        # How far they say they serve. Shown on the card; it never widens the
        # radius the person chose.
        "service_radius_km": getattr(vendor, "service_radius_km", None),
        "business_description": vendor.business_description,
        "movements_completed": int(vendor.movements_completed or 0),
        "confirmed_trade_proofs": int(vendor.confirmed_trade_proofs or 0),
        "is_verified": bool(vendor.is_verified),
        "contact_exposed": bool(
            vendor.phone_verified_at
            or (vendor.phone and vendor.allow_direct_calls)
            or getattr(vendor, "email_verified_at", None)
        ),
        "page_live": bool(vendor.vendor_handle and vendor.business_name),
        # WHAT CUSTOMERS SAID. A card shows it; a five-star shop is listed first.
        "rating_avg": None if getattr(vendor, "rating_avg", None) is None else float(vendor.rating_avg),
        "rating_count": int(getattr(vendor, "rating_count", 0) or 0),
        "five_star": five_star(getattr(vendor, "rating_avg", None), getattr(vendor, "rating_count", 0)),
        # WHEN THE ACCOUNT JOINED. A card may say "On Wasta since …" from this
        # and from nothing else — a missing value means the card says nothing
        # rather than guessing from a first listing.
        "created_at": vendor.created_at.isoformat() if getattr(vendor, "created_at", None) else None,
    }


def _item(**kw) -> dict:
    """The one shape every card knows. Missing keys are None, never absent."""
    base = {
        "id": None, "kind": None, "to": None, "title": None, "summary": None,
        "image": None, "category": None, "tags": [], "location": None,
        "geo_lat": None, "geo_lng": None, "distance_km": None,
        # True/false when the owner states how far they serve and the point is
        # known; null when there is nothing to compare.
        "covers_point": None,
        "created_at": None, "starts_at": None, "expires_at": None,
        "status": None, "visibility": "public", "price_kes": None,
        "is_commercial": False, "owner": None, "counts": {}, "meta": {},
    }
    base.update({k: v for k, v in kw.items() if v is not None})
    # The card's point is generalised HERE, before anything measures against
    # it: the radius filter, the proximity score and `distance_km` all run on
    # the point the viewer is shown. Rounding only on the way out would leave
    # an exact distance beside a rounded coordinate.
    if base["geo_lat"] is not None or base["geo_lng"] is not None:
        base["geo_lat"], base["geo_lng"] = _card_point(
            base["geo_lat"], base["geo_lng"], base["kind"])
    return base


# ── source adapters ───────────────────────────────────────────────────────────

async def _posts(db, viewer, pair, limit, now):
    # The author is joined in, not looked up per card: a card has to be able to
    # say where its author is ("Kondele, Kisumu") and how far they serve,
    # without ever carrying the author's coordinates.
    q = (
        select(OutsidePost, Vendor)
        .join(Vendor, Vendor.id == OutsidePost.author_vendor_id)
        .where(OutsidePost.status == "published", OutsidePost.moderation_status == "approved",
               active_window(now, starts_at=OutsidePost.starts_at, expires_at=OutsidePost.expires_at))
        # Community and private posts reach only their audience; the author
        # always sees their own. Everyone else gets public content only.
        .where(or_(
            OutsidePost.visibility == "public",
            OutsidePost.author_vendor_id == viewer.id,
        ))
        .order_by(OutsidePost.created_at.desc())
        .limit(limit)
    )
    q = _page_query(q, OutsidePost.created_at, OutsidePost.id, pair, limit, func.coalesce(OutsidePost.expires_at, OutsidePost.starts_at))
    rows = (await db.execute(q)).all()

    out = []
    for row, author in rows:
        out.append(_item(
            id=str(row.id), kind="post", to=f"/post/{row.id}",
            title=row.title, summary=row.body,
            image=_first_image(row.media), category=row.category, tags=list(row.tags or []),
            location=row.location or _place_label(author), geo_lat=row.geo_lat, geo_lng=row.geo_lng,
            created_at=row.created_at, starts_at=row.starts_at, expires_at=row.expires_at,
            status=row.status, visibility=row.visibility,
            price_kes=row.price_kes, is_commercial=bool(row.is_commercial),
            owner=_owner(author),
            counts={"like": row.like_count, "save": row.save_count,
                    "interest": row.interest_count, "reply": row.reply_count},
            meta={"content_type": row.content_type, "audience": row.audience,
                  "response_kind": row.response_kind, "geo_precision": row.geo_precision,
                  "owner_id": str(row.author_vendor_id)},
        ))
    return out


def _run_item(run, org) -> dict:
    """A run through the feed contract — the "taking orders" moment
    (docs/market-read-sharkninja.md, roadmap 2: "a traveller accepts orders
    before the trip"). Market information, like the corridor ranges: the card
    never carries who ordered."""
    deadline = run.order_deadline
    return _item(
        id=str(run.id), kind="run", to="/locks",
        title=run.title,
        summary=f"{run.market_name} · {run.market_city} · buying on {run.run_date}",
        category=run.run_kind,
        location=run.market_city,
        created_at=run.created_at,
        starts_at=datetime.combine(run.run_date, datetime.min.time()) if run.run_date else None,
        expires_at=deadline,
        status=run.status,
        owner=_owner(org) if org is not None else None,
        meta={"market_name": run.market_name, "market_city": run.market_city,
              "run_date": run.run_date.isoformat() if run.run_date else None,
              "order_deadline": deadline.isoformat() if deadline else None,
              "taking_orders": True},
    )


async def _runs(db, viewer, pair, limit, now):
    """Open runs whose order deadline has not passed — literally taking
    orders before the trip. The deadline is the card's expiry, so a run whose
    orders have closed falls out of the feed by itself."""
    q = (
        select(MarketRun, Vendor)
        .outerjoin(Vendor, Vendor.id == MarketRun.created_by_vendor_id)
        .where(MarketRun.status == "open", MarketRun.order_deadline > now,
               or_(Vendor.id.is_(None), Vendor.fraud_suspended_at.is_(None)))
        .order_by(MarketRun.created_at.desc())
        .limit(limit)
    )
    q = _page_query(q, MarketRun.created_at, MarketRun.id, pair, limit, MarketRun.order_deadline)
    rows = (await db.execute(q)).all()
    return [_run_item(run, org) for run, org in rows]


def _event_item(ev, org) -> dict:
    """One event through the feed contract.

    Shared by the list adapter and by `_load_specific`, so a *cancelled* event
    still renders as itself on its detail screen instead of 404ing: the
    discovery feed only shows upcoming and active events, but a record that
    someone registered for must survive its own cancellation.
    """
    seats = max(int(ev.max_vendors or 0) - int(ev.registered_count or 0), 0)
    return _item(
        id=str(ev.id), kind="event", to=f"/events?event={ev.id}",
        title=ev.title, summary=ev.description, image=_first_image(ev.images),
        category=ev.event_type,
        location=ev.location, geo_lat=ev.geo_lat, geo_lng=ev.geo_lng,
        created_at=ev.created_at, starts_at=ev.start_date, expires_at=ev.start_date + timedelta(hours=6),
        status=ev.status,
        # An entry fee is optional information, not a gate: `price_kes` is
        # only ever set when the organiser actually charged one.
        price_kes=int(ev.entry_fee) if (ev.entry_fee or 0) > 0 else None,
        is_commercial=bool((ev.entry_fee or 0) > 0),
        owner=_owner(org),
        counts={"attending": ev.registered_count or 0},
        meta={"capacity": ev.max_vendors, "seats_left": seats,
              "is_virtual": bool(ev.is_virtual), "full": seats == 0,
              "owner_id": str(ev.organizer_id)},
    )


async def _events(db, viewer, pair, limit, now):
    q = (
        select(Event, Vendor)
        .join(Vendor, Vendor.id == Event.organizer_id)
        .where(Event.status.in_(["upcoming", "active"]), Vendor.fraud_suspended_at.is_(None), Event.group_id.is_(None), Event.vendor_list_id.is_(None), scheduled_event_window(now, Event.start_date))
        .order_by(Event.created_at.desc())
        .limit(limit)
    )
    q = _page_query(q, Event.created_at, Event.id, pair, limit, Event.start_date + timedelta(hours=6))
    rows = (await db.execute(q)).all()
    return [_event_item(ev, org) for ev, org in rows]


async def _listings(db, viewer, pair, limit, now):
    q = (
        select(StockItem, Vendor)
        .join(Vendor, Vendor.id == StockItem.vendor_id)
        .where(
            StockItem.visible_to_network.is_(True),
            StockItem.vendor_id != viewer.id,   # your own shelf is not discovery
            StockItem.quantity_available > 0,
        )
        .order_by(StockItem.created_at.desc())
        .limit(limit)
    )
    q = _page_query(q, StockItem.created_at, StockItem.id, pair, limit, None)
    rows = (await db.execute(q)).all()

    out = []
    for it, owner in rows:
        price = it.unit_price if it.unit_price is not None else it.wholesale_price
        out.append(_item(
            id=str(it.id), kind="listing", to=f"/listing/{it.id}",
            title=it.name, summary=it.description, image=_first_image(it.images),
            category=it.category,
            location=_place_label(owner), geo_lat=owner.geo_lat, geo_lng=owner.geo_lng,
            created_at=it.created_at, status="published",
            price_kes=int(price) if price is not None else None,
            is_commercial=True,
            owner=_owner(owner),
            counts={"available": it.quantity_available or 0},
            meta={"unit": it.unit_of_measure, "moq": it.min_order_quantity,
                  "quality": it.quality_status, "owner_id": str(it.vendor_id)},
        ))
    return out


async def _tools(db, viewer, pair, limit, now):
    q = (
        select(ToolListing, Vendor)
        .join(Vendor, Vendor.id == ToolListing.vendor_id)
        .where(ToolListing.is_available.is_(True), ToolListing.vendor_id != viewer.id, active_window(now, expires_at=ToolListing.available_until))
        .order_by(ToolListing.created_at.desc())
        .limit(limit)
    )
    q = _page_query(q, ToolListing.created_at, ToolListing.id, pair, limit, ToolListing.available_until)
    rows = (await db.execute(q)).all()

    out = []
    for tl, owner in rows:
        category = getattr(tl.category, "value", str(tl.category))
        kind = "rental" if category in RENTAL_CATEGORIES else "service"
        out.append(_item(
            id=str(tl.id), kind=kind, to=f"/tools?listing={tl.id}",
            title=tl.title, summary=tl.description, image=_first_image(tl.images),
            category=category,
            location=tl.location or _place_label(owner),
            geo_lat=tl.geo_lat or owner.geo_lat, geo_lng=tl.geo_lng or owner.geo_lng,
            created_at=tl.created_at, expires_at=tl.available_until, status="published",
            price_kes=int(tl.price_per_unit) if tl.price_per_unit is not None else None,
            is_commercial=True,
            owner=_owner(owner),
            counts={},
            meta={"price_unit": tl.price_unit, "deposit": tl.deposit_required,
                  "owner_id": str(tl.vendor_id)},
        ))
    return out


async def _opportunities(db, viewer, pair, limit, now):
    """Requests for help, workers, goods or rides — with or without money.

    `business_requests.budget_kes` has always been nullable ("open to quotes"
    is a real answer), so an unpaid need is a first-class opportunity here.
    """
    q = (
        select(BusinessRequest, Vendor)
        .join(Vendor, Vendor.id == BusinessRequest.requester_vendor_id)
        .where(BusinessRequest.status == "open",
               BusinessRequest.requester_vendor_id != viewer.id)
        .order_by(BusinessRequest.created_at.desc())
        .limit(limit)
    )
    q = _page_query(q, BusinessRequest.created_at, BusinessRequest.id, pair, limit, None)
    rows = (await db.execute(q)).all()

    out = []
    for rq, owner in rows:
        rtype = getattr(rq.request_type, "value", str(rq.request_type))
        urgency = getattr(rq.needed_by, "value", str(rq.needed_by))
        out.append(_item(
            id=str(rq.id), kind="opportunity", to=f"/work?request={rq.id}",
            title=f"{rtype.replace('_', ' ').title()} needed", summary=rq.description,
            category=rtype,
            location=rq.location, geo_lat=rq.geo_lat, geo_lng=rq.geo_lng,
            created_at=rq.created_at, status="open",
            price_kes=rq.budget_kes,                       # None is a real answer
            is_commercial=rq.budget_kes is not None,
            owner=_owner(owner),
            counts={"offers": len(rq.offers or [])},
            meta={"request_type": rtype, "urgency": urgency, "owner_id": str(rq.requester_vendor_id)},
        ))
    return out


async def _callups(db, viewer, pair, limit, now):
    """Open hustle call-ups — paid work, but still an opportunity, not a shelf."""
    q = (
        select(HustleJobCall, Vendor)
        .join(Vendor, Vendor.id == HustleJobCall.vendor_id)
        .where(HustleJobCall.status == "open", HustleJobCall.expires_at > now,
               HustleJobCall.vendor_id != viewer.id)
        .order_by(HustleJobCall.created_at.desc())
        .limit(limit)
    )
    q = _page_query(q, HustleJobCall.created_at, HustleJobCall.id, pair, limit, HustleJobCall.expires_at)
    rows = (await db.execute(q)).all()

    out = []
    for jc, owner in rows:
        out.append(_item(
            id=str(jc.id), kind="opportunity", to=f"/tasks/squad?call={jc.id}",
            title=jc.title, summary=f"{jc.skill.replace('_', ' ')} · {jc.task_type}",
            category=jc.skill,
            location=jc.location, geo_lat=jc.geo_lat, geo_lng=jc.geo_lng,
            created_at=jc.created_at, expires_at=jc.expires_at, status="open",
            price_kes=int(jc.pay_kes) if jc.pay_kes is not None else None,
            is_commercial=True,
            owner=_owner(owner),
            counts={},
            meta={"source": "hustle", "owner_id": str(jc.vendor_id)},
        ))
    return out


async def _communities(db, viewer, pair, limit, now):
    q = (
        select(VendorGroup)
        .where(VendorGroup.is_public.is_(True))
        .order_by(VendorGroup.created_at.desc())
        .limit(limit)
    )
    q = _page_query(q, VendorGroup.created_at, VendorGroup.id, pair, limit, None)
    rows = (await db.execute(q)).scalars().all()

    out = []
    for g in rows:
        gtype = getattr(g.group_type, "value", str(g.group_type))
        out.append(_item(
            id=str(g.id), kind="community", to=f"/groups?group={g.id}",
            title=g.name, summary=g.description, image=g.logo_url,
            category=g.category or gtype, tags=list(g.tags or []),
            location=g.region, created_at=g.created_at, status="published",
            counts={"members": g.member_count or 0},
            meta={"group_type": gtype, "requires_approval": bool(g.requires_approval),
                  "owner_id": str(g.created_by_vendor_id)},
        ))
    return out


async def _collections(db, viewer, pair, limit, now):
    q = (
        select(VendorList)
        .where(VendorList.is_open.is_(True))
        .order_by(VendorList.created_at.desc())
        .limit(limit)
    )
    q = _page_query(q, VendorList.created_at, VendorList.id, pair, limit, None)
    rows = (await db.execute(q)).scalars().all()

    out = []
    for vl in rows:
        out.append(_item(
            id=str(vl.id), kind="collection", to=f"/lists?list={vl.id}",
            title=vl.name, summary=vl.description, category=vl.category,
            location=vl.region, created_at=vl.created_at, status="published",
            counts={"members": vl.member_count or 0},
            meta={"rating": vl.avg_rating, "reviews": vl.review_count,
                  "capacity": vl.max_vendors},
        ))
    return out


async def _people(db, viewer, pair, limit, now):
    """People are not a directory — but a half-written page is not a reason to hide.

    The first version of this adapter listed EVERY account in the database to
    every viewer, in join order, safe only because nothing filtered it. The
    effect was exactly the one the owner reported: accounts he had never met,
    most of them with nothing on their page, all "exposed" to him, and no way
    to know what he was about to meet.

    The second version fixed that with completeness: a niche AND a description
    AND a connection or a shared niche. That removed the noise, and replaced it
    with a different defect — a person with a verified phone number and three
    completed trades, who had not written an About, was invisible. Completeness
    is not a fact about a person; it is how much of a form they filled in.

    A person is listed when there is a reason to meet them:

      · a populated niche page that shares the viewer's niche (the old rule), OR
      · a connection already made with the viewer, OR
      · enough verified information, whatever the page looks like:
          - a verified phone number or a verified account,
          - a credential an operator checked,
          - a real track record (a completed movement, a confirmed trade proof,
            a completed hand-over).

    The card says which of these applies (`meta.meet_because`), so a viewer
    never has to guess what they are about to meet. The account's own
    "discoverable" switch and a dormant role still hide a person completely —
    that is the owner's choice, and it is applied to every source.
    """
    from sqlalchemy import exists

    from app.models.credential import VendorCredential
    from app.models.vendor import vendor_connections

    populated = and_(
        Vendor.business_categories.isnot(None),
        cast(Vendor.business_categories, Text) != "[]",
        func.coalesce(Vendor.business_description, "") != "",
    )
    connected = exists().where(or_(
        and_(vendor_connections.c.vendor_a_id == Vendor.id,
             vendor_connections.c.vendor_b_id == viewer.id),
        and_(vendor_connections.c.vendor_a_id == viewer.id,
             vendor_connections.c.vendor_b_id == Vendor.id),
    ))
    mine = [c for c in (viewer.business_categories or []) if c]
    shares_my_niche = (
        cast(Vendor.business_categories, Text).contains(mine[0]) if mine else literal(False)
    )
    verified_identity = or_(Vendor.is_verified.is_(True), Vendor.phone_verified_at.is_not(None))
    track_record = or_(
        Vendor.movements_completed > 0,
        Vendor.confirmed_trade_proofs > 0,
        Vendor.resale_trades > 0,
    )
    verified_credential = exists().where(and_(
        VendorCredential.vendor_id == Vendor.id,
        VendorCredential.status == "verified",
    ))
    enough_verified = or_(verified_identity, track_record, verified_credential)

    q = (
        select(Vendor)
        .where(
            Vendor.id != viewer.id,
            Vendor.fraud_suspended_at.is_(None),
            # The owner's own switches: a dormant account is not trading, and a
            # page switched to private stays private whatever is verified.
            discoverable(Vendor),
            or_(connected, enough_verified, and_(populated, shares_my_niche)),
        )
        .order_by(Vendor.joined_at.desc())
        .limit(limit)
    )
    q = _page_query(q, Vendor.joined_at, Vendor.id, pair, limit, None)
    rows = (await db.execute(q)).scalars().all()
    ids = [v.id for v in rows]

    connected_ids: set = set()
    credential_ids: set = set()
    if ids:
        links = (await db.execute(
            select(vendor_connections.c.vendor_a_id, vendor_connections.c.vendor_b_id)
            .where(or_(vendor_connections.c.vendor_a_id.in_(ids),
                       vendor_connections.c.vendor_b_id.in_(ids)))
        )).all()
        connected_ids = {b if a == viewer.id else a for a, b in links if viewer.id in (a, b)}
        credential_ids = {r[0] for r in (await db.execute(
            select(VendorCredential.vendor_id)
            .where(VendorCredential.vendor_id.in_(ids), VendorCredential.status == "verified")
        )).all()}

    out = []
    for v in rows:
        why = []
        if v.id in connected_ids:
            why.append("connected")
        if v.phone_verified_at:
            why.append("verified_phone")
        if v.is_verified:
            why.append("verified_account")
        if v.id in credential_ids:
            why.append("verified_credential")
        if (v.movements_completed or 0) > 0 or (v.confirmed_trade_proofs or 0) > 0 or (v.resale_trades or 0) > 0:
            why.append("track_record")
        if populated_python(v) and mine and mine[0] in (v.business_categories or []):
            why.append("shared_niche")
        out.append(_item(
            id=str(v.id), kind="person", to=f"/p/{v.vendor_handle}",
            title=v.business_name, summary=(v.public_page or {}).get("tagline") or (v.public_page or {}).get("about") or v.business_description,
            category=(v.business_categories or [None])[0] if v.business_categories else None,
            tags=[*list(v.business_categories or []), v.vendor_handle],
            # A person's location is only shown at the level they chose to
            # share; the exact pin never travels in a public card.
            location=_place_label(v), geo_lat=v.geo_lat, geo_lng=v.geo_lng,
            created_at=v.joined_at, status="published", owner=_owner(v),
            meta={"handle": v.vendor_handle, "role": getattr(v.current_role, "value", None),
                  "owner_id": str(v.id), "meet_because": why},
        ))
    return out


def populated_python(vendor) -> bool:
    """The SQL `populated` predicate, for the reason shown on the card."""
    return bool(vendor.business_categories) and bool((vendor.business_description or "").strip())


def _primary_offer_category(act) -> Optional[str]:
    """The good/service/rental an offer hangs off.

    Rows written before the anchor existed are read through the same rule the
    publisher now sees, so old offers land under one category instead of
    floating as a standalone "Available".
    """
    from app.modules.ledger.service import PRIMARY_BY_TEMPLATE

    primary = (act.template_fields or {}).get("primary_category")
    if primary:
        return primary
    if act.posting_type == "available":
        return PRIMARY_BY_TEMPLATE.get(act.inferred_template, "goods")
    return None


async def _local_activities(db, viewer, pair, limit, now):
    from app.modules.ledger.models import LocalActivity
    from app.modules.ledger.privacy import public_coordinates
    from app.modules.ledger.service import can_view_activity

    q = (
        select(LocalActivity, Vendor)
        .join(Vendor, Vendor.id == LocalActivity.organizer_vendor_id)
        .where(LocalActivity.lifecycle_status.not_in(["cancelled", "expired"]),
               active_window(now, starts_at=LocalActivity.starts_at, expires_at=LocalActivity.expires_at))
        .order_by(LocalActivity.created_at.desc())
        .limit(limit)
    )
    q = _page_query(q, LocalActivity.created_at, LocalActivity.id, pair, limit, func.coalesce(LocalActivity.expires_at, LocalActivity.starts_at))
    rows = (await db.execute(q)).all()

    out = []
    for act, org in rows:
        if not await can_view_activity(db, act, viewer):
            # Advance over inaccessible rows without ever returning their data.
            out.append(_item(id=str(act.id), kind=act.posting_type, created_at=act.created_at,
                             starts_at=act.starts_at, expires_at=act.expires_at, __excluded=True))
            continue
        pub_lat, pub_lng = public_coordinates(act.geo_lat, act.geo_lng, act.geo_precision, authorized_exact=False)
        out.append(_item(
            id=str(act.id),
            kind=act.posting_type,
            to=f"/activities/{act.id}",
            title=act.title,
            summary=act.body,
            image=_first_image(act.media),
            category=act.category,
            tags=list(act.tags or []),
            location=act.area_name,
            geo_lat=pub_lat,
            geo_lng=pub_lng,
            created_at=act.created_at,
            starts_at=act.starts_at,
            expires_at=act.expires_at,
            status=act.lifecycle_status,
            visibility=act.visibility,
            price_kes=act.price_kes,
            is_commercial=bool(act.price_kes is not None and act.price_kes > 0),
            owner={
                **_owner(org),
                "account_kind": getattr(org, "account_kind", None) or "business",
            },
            counts={"responses": act.response_count or 0, "booked": act.spots_confirmed or 0},
            meta={
                "posting_type": act.posting_type,
                # An offer is never its own category: it belongs to a Good, a
                # Service or a Rental. Old rows simply have no value here.
                "primary_category": _primary_offer_category(act),
                "inferred_template": act.inferred_template,
                "lifecycle_status": act.lifecycle_status,
                "schedule_label": act.schedule_label,
                "location_scope": act.location_scope,
                "capacity": act.capacity,
                "spots_left": (
                    max(0, int(act.capacity) - int(act.spots_confirmed or 0))
                    if act.capacity is not None else None
                ),
                "is_youth_opportunity": bool((act.permission_rules or {}).get("is_youth_opportunity")),
                # 0067: a card can say "Weekly • Every Sat" without a join.
                "recurring_label": act.recurrence_label,
                "recurring_routine_id": (str(act.recurring_routine_id)
                                         if act.recurring_routine_id else None),
                "custody_mode": "non_custodial",
                "owner_id": str(org.id),
            },
        ))
    return out


SOURCES = {
    "local_activity": _local_activities,
    "post": _posts,
    "event": _events,
    "listing": _listings,
    "service": _tools,
    "rental": _tools,          # one query, split by category downstream
    "opportunity": _opportunities,
    "callup": _callups,
    "community": _communities,
    "collection": _collections,
    "person": _people,
    "run": _runs,
}

# Which source keys a requested `kind` needs. `service` and `rental` share the
# tools query and are separated after it.
KIND_TO_SOURCE = {
    "available": ["local_activity"],
    "wanted": ["local_activity"],
    "scheduled": ["local_activity"],
    "post": ["post"],
    "event": ["event"],
    "listing": ["listing", "local_activity"],
    "service": ["service", "local_activity"],
    "rental": ["rental", "local_activity"],
    "opportunity": ["local_activity", "opportunity", "callup"],
    "community": ["community"],
    "collection": ["collection"],
    "person": ["person"],
    "run": ["run"],
}

DEFAULT_KINDS = ("available", "wanted", "scheduled", "post", "event",
                 "opportunity", "community", "listing", "service", "rental", "collection", "run")


# ── assembly ──────────────────────────────────────────────────────────────────

async def blocked_author_ids(db, viewer) -> set:
    """Authors this viewer has blocked. One small query, applied to every page."""
    from app.modules.outside.models import OutsideContentReport

    rows = (await db.execute(
        select(OutsideContentReport.target_vendor_id).where(
            OutsideContentReport.reporter_vendor_id == viewer.id,
            OutsideContentReport.is_block.is_(True),
            OutsideContentReport.target_vendor_id.is_not(None),
        )
    )).scalars().all()
    return {str(r) for r in rows}


async def viewer_reactions(db, viewer, keys: Sequence[tuple]) -> dict:
    """→ {(kind, id): {reaction: True}} for the items on this page only."""
    if not keys:
        return {}
    kinds = {k for k, _ in keys}
    ids = {i for _, i in keys}
    rows = (await db.execute(
        select(OutsideReaction).where(
            OutsideReaction.vendor_id == viewer.id,
            OutsideReaction.content_kind.in_(kinds),
            OutsideReaction.content_id.in_(ids),
        )
    )).scalars().all()
    out: dict = {}
    for r in rows:
        out.setdefault((r.content_kind, str(r.content_id)), {})[r.reaction] = True
    return out


PRIMARY_CATEGORY_TO_KIND = {"goods": "listing", "service": "service", "rental": "rental"}


def _item_matches_kinds(item: dict, kinds) -> bool:
    if item.get("kind") in kinds:
        return True
    primary = (item.get("meta") or {}).get("primary_category")
    mapped = PRIMARY_CATEGORY_TO_KIND.get(str(primary or "").lower())
    return bool(mapped and mapped in kinds)


async def collect(db, viewer, *, kinds, pair, limit, now) -> list:
    """Run the requested source adapters and return one deduped candidate list.

    A source that does not exist in this deployment (or raises for any reason)
    contributes nothing. One broken module cannot take the feed down — the same
    rule the frontend shelf store already applies.
    """
    per_source = min(max(limit * PER_SOURCE_FACTOR, limit), PER_SOURCE_MAX)
    wanted_sources: list = []
    for kind in kinds:
        for src in KIND_TO_SOURCE.get(kind, []):
            if src not in wanted_sources:
                wanted_sources.append(src)

    items: list = []
    seen: set = set()
    for src in wanted_sources:
        try:
            rows = await SOURCES[src](db, viewer, pair, per_source, now)
        except Exception:  # noqa: BLE001 — a broken source degrades to empty
            continue
        source_tables = {"local_activity": "local_activities", "post": OutsidePost.__tablename__,
                         "event": Event.__tablename__, "listing": StockItem.__tablename__,
                         "service": ToolListing.__tablename__, "rental": ToolListing.__tablename__,
                         "opportunity": BusinessRequest.__tablename__, "callup": HustleJobCall.__tablename__,
                         "community": VendorGroup.__tablename__, "collection": VendorList.__tablename__,
                         "person": Vendor.__tablename__, "run": MarketRun.__tablename__}
        for item in rows or []:
            item["__source"] = source_tables[src]
            # `service`/`rental` come from one query; keep only what was asked
            # for. An Available offer also matches the primary category it is
            # attached to (good → listing, service → service, rental → rental).
            if not _item_matches_kinds(item, kinds):
                item["__excluded"] = True
            key = (item["kind"], item["id"])
            if key in seen:
                continue
            seen.add(key)
            items.append(item)
    return items


def apply_radius(items: list, lat: Optional[float], lng: Optional[float],
                 radius_km: Optional[float]) -> list:
    """Fill in `distance_km`, and drop what is genuinely out of range.

    A missing location is never a disqualifier — national content, online
    events and unlocated communities all stay. Only content with a *known*
    position outside the radius is filtered out, which keeps the radius a
    filter rather than a wall.

    The position is the card's own point — an area, or nothing for a person —
    because `_item` generalised it when the card was built. The caller chooses
    `lat` and `lng`, so measuring against a stored point here would let anyone
    walk a hidden door out of its area with a few circles.
    """
    if lat is None or lng is None or radius_km is None:
        return items
    out = []
    for item in items:
        d = haversine_km(lat, lng, item.get("geo_lat"), item.get("geo_lng"))
        item["distance_km"] = d
        if d is not None and d > radius_km:
            continue
        reach = (item.get("owner") or {}).get("service_radius_km")
        if d is not None and reach is not None:
            item["covers_point"] = d <= float(reach)
        out.append(item)
    return out


def filter_blocked(items: list, blocked: set) -> list:
    if not blocked:
        return items
    return [i for i in items
            if str((i.get("meta") or {}).get("owner_id") or "") not in blocked]


def search_filter(items: list, q: Optional[str], category: Optional[str],
                  has_price: Optional[bool]) -> list:
    """Text + facet filter applied after collection.

    Free-text search runs here rather than in each adapter so one query string
    behaves identically across every content type — which is the whole point of
    a unified search.
    """
    needle = (q or "").strip().lower()
    out = []
    for item in items:
        if needle:
            hay = " ".join(str(x) for x in (
                item.get("title"), item.get("summary"), item.get("category"),
                item.get("location"), *(item.get("tags") or []),
            ) if x).lower()
            if needle not in hay:
                continue
        if category and str(item.get("category") or "").lower() != category.lower():
            continue
        if has_price is True and item.get("price_kes") is None:
            continue
        if has_price is False and item.get("price_kes") is not None:
            continue
        out.append(item)
    return out


async def build_feed(db, viewer, *, kinds=DEFAULT_KINDS, lat=None, lng=None,
                     radius_km=None, cursor=None, limit=20, now=None,
                     query=None, category=None, has_price=None,
                     center_source="unset") -> dict:
    """One page of the Outside feed: ranked, deduped, cursor-paged."""
    now = now or datetime.utcnow()
    limit = max(1, min(int(limit), MAX_PAGE))
    pair = decode_cursor(cursor)

    # Scan successive ordered windows when radius/search/block filters remove
    # candidates. Advancing the scan cursor only after consuming a whole window
    # avoids skipping matching rows hidden behind filtered candidates.
    items = []
    scan_pair = pair
    scan_marker = None
    possibly_more = False
    blocked = await blocked_author_ids(db, viewer)
    for _ in range(20):
        raw = await collect(db, viewer, kinds=kinds, pair=scan_pair, limit=limit, now=now)
        if not raw:
            possibly_more = False
            break
        raw.sort(key=urgency_key)
        # Only consume a globally safe prefix. Items past this boundary may
        # have unseen predecessors in a source whose own query hit its limit.
        per_source = min(max(limit * PER_SOURCE_FACTOR, limit), PER_SOURCE_MAX)
        raw = raw[:per_source]
        owner_ids = {str((item.get("meta") or {}).get("owner_id") or (item.get("owner") or {}).get("id") or "") for item in raw}
        owner_ids.discard("")
        hidden_ids = {str(v.id) for v in (await db.execute(select(Vendor).where(Vendor.id.in_(owner_ids)))).scalars() if (v.public_page or {}).get("discoverable", True) is False} if owner_ids else set()
        visible = [item for item in raw if not item.get("__excluded") and str((item.get("meta") or {}).get("owner_id") or (item.get("owner") or {}).get("id") or "") not in hidden_ids]
        visible = apply_radius(filter_blocked(visible, blocked), lat, lng, radius_km)
        if query or category or has_price is not None:
            visible = search_filter(visible, query, category, has_price)
        items.extend(visible)
        scan_marker = raw[-1]
        scan_pair = decode_cursor(encode_cursor(scan_marker))
        per_source = min(max(limit * PER_SOURCE_FACTOR, limit), PER_SOURCE_MAX)
        possibly_more = len(raw) >= per_source
        if len(items) > limit or not possibly_more:
            break

    from app.modules.outside.ranking import RankContext, rank

    prefs = (await db.execute(
        select(OutsideDiscoveryPref).where(OutsideDiscoveryPref.vendor_id == viewer.id)
    )).scalar_one_or_none()

    ctx = RankContext(
        now=now, lat=lat, lng=lng,
        radius_km=radius_km if radius_km is not None else (prefs.search_radius_km if prefs else 15.0),
        layer=prefs.layer if prefs else "town",
        interests=tuple(prefs.interests or []) if prefs else (),
        connected_vendor_ids=await _connected_ids(db, viewer),
    )

    # Commercial-flood accounting: count each author's commercial items in this
    # candidate set so the decay in `ranking.promotion_decay` has something to
    # work with. Computed once per page, not per item.
    window_start = now - timedelta(hours=24)
    commercial_by_author: dict = {}
    for item in items:
        if not item.get("is_commercial"):
            continue
        created = item.get("created_at")
        if created is None or created < window_start:
            continue
        author = str((item.get("meta") or {}).get("owner_id") or "")
        if author:
            commercial_by_author[author] = commercial_by_author.get(author, 0) + 1
    # 0083: the trust term. One query for the whole page, from stored daily
    # snapshots, capped at 5% of relevance in `ranking.trust_signal`. A business
    # with no record is absent here and scores zero — not a penalty.
    from app.modules.merit import service as merit_service
    trust_by_author = await merit_service.scores_for(
        db, {str((i.get("meta") or {}).get("owner_id") or "") for i in items} - {""}
    )
    ctx = RankContext(
        now=ctx.now, lat=ctx.lat, lng=ctx.lng, radius_km=ctx.radius_km,
        layer=ctx.layer, interests=ctx.interests,
        connected_vendor_ids=ctx.connected_vendor_ids,
        recent_commercial_by_author=commercial_by_author,
        trust_by_author=trust_by_author,
    )

    ranked = rank(items, ctx)
    ranked.sort(key=lambda r: urgency_key(r.item))
    page = ranked[:limit]

    # A shop whose customers gave it five stars is listed first. Only the
    # things that are for sale — a listing, a service, a rental — move; a
    # community post or an event keeps the order it had.
    #
    # The page is chosen first and reordered second, and the cursor is taken
    # from the page before the reorder: what a page contains never changes, so
    # paging can neither repeat a row nor skip one because of a review.
    five_star_ids = set()
    page_owners = {_owner_id(r.item) for r in page} - {""}
    if page_owners:
        for owner_id, avg, count in (await db.execute(
            select(Vendor.id, Vendor.rating_avg, Vendor.rating_count).where(Vendor.id.in_(page_owners))
        )).all():
            if five_star(avg, count):
                five_star_ids.add(str(owner_id))

    reactions = await viewer_reactions(db, viewer, [(r.item["kind"], r.item["id"]) for r in page])
    payload = []
    for r in page:
        entry = {k: v for k, v in r.item.items() if not k.startswith("__")}
        entry["geo_lat"], entry["geo_lng"] = _card_point(
            entry.get("geo_lat"), entry.get("geo_lng"), entry.get("kind"))
        entry["score"] = r.score
        entry["reasons"] = r.reasons
        entry["reactions"] = reactions.get((r.item["kind"], r.item["id"]), {})
        entry["created_at"] = _iso(r.item.get("created_at"))
        entry["starts_at"] = _iso(r.item.get("starts_at"))
        entry["expires_at"] = _iso(r.item.get("expires_at"))
        payload.append(entry)

    # 0069: a Fair Corridor Price badge is a read-time decoration from the
    # hourly snapshot, never a stored property of the listing.
    from app.modules.price_index import service as price_index_service
    await price_index_service.decorate_items(db, payload)

    # Five-star shops first, then everything else in the order it had.
    payload.sort(key=lambda entry: (
        0 if entry["kind"] in PRIORITY_KINDS and _owner_id(entry) in five_star_ids else 1,
    ))

    next_cursor = None
    if len(ranked) > limit:
        next_cursor = encode_cursor(page[-1].item)
    elif possibly_more and scan_marker:
        # A long run of filtered records can exceed the scan budget. The
        # continuation advances past only records already examined.
        next_cursor = encode_cursor(scan_marker)


    return {
        "items": payload,
        "next_cursor": next_cursor,
        "requested_kinds": list(kinds),
        # `center_source` comes from `resolve_location`, which is the only
        # place that knows why the point is what it is. Inferring it here from
        # "was a lat supplied" is always wrong: the router passes a resolved
        # point even when it came from a saved preference.
        "center": {"lat": lat, "lng": lng, "radius_km": radius_km,
                   "source": center_source},
    }


def _card_point(lat, lng, kind) -> tuple:
    """The point a card may carry: an area, never a door.

    Exact coordinates rank a card and measure its distance. They are not what
    another member receives. A card says "2.1 km away" and, when it carries a
    point at all, the centre of a ~1.1 km grid square — the same approximation
    the ledger publishes for homesteads, and far from what
    `hide_exact_location` promises a vendor. A person card carries nothing:
    their area is theirs to share.

    The rounding itself is `location_privacy.area_point`, shared with every
    other listing payload, so a card and a listing cannot disagree about how
    precise "an area" is.

    The detail and map screens are where an exact pin can appear, and only for
    an owner who has not hidden it.
    """
    if kind == "person" or lat is None or lng is None:
        return None, None
    return location_privacy.area_point(lat, lng)


def _iso(value):
    return value.isoformat() if isinstance(value, datetime) else None


async def _connected_ids(db, viewer) -> tuple:
    from app.models.vendor import vendor_connections

    rows = (await db.execute(
        select(vendor_connections.c.vendor_b_id).where(vendor_connections.c.vendor_a_id == viewer.id)
    )).scalars().all()
    return tuple(str(r) for r in rows)
