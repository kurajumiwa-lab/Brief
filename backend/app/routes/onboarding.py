"""Onboarding — your shop page (MySpace) + your market (the radar).

Two ideas, both built on real rows only:

  * MySpace: your profile IS your public page — a handle others can open,
    a completeness bar computed from the fields that actually exist, and a
    top-connections list from real connection rows. No "profile power" that
    a badge could fake.
  * Pokémon GO: the app shows what is REAL within 3 km of your shop — named
    suppliers, public places, open call-ups, rentals, events — each with its
    true distance. Onboarding is walking that list and doing one real thing
    per item: connect, claim, or accept. "Found" means a row was written.

    GET /api/onboarding   steps + my page + the nearby radar, one call.
"""

from datetime import datetime
from typing import Optional
from math import asin, cos, radians, sin, sqrt

from app.services import location_privacy
from app.services.discovery_visibility import active_window, discoverable
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.hustle import HustleContract, HustleJobCall, HustleSquad, HustleSquadMember
from app.models.public_place import PublicPlace
from app.models.stock import StockItem
from app.models.tools import ToolListing
from app.models.events import Event
from app.models.vendor import Vendor, VendorProfile, vendor_connections
from app.routes.auth import get_current_vendor

router = APIRouter()

# ── "What do you do?" (Phase 1). Multi-select; a person can pick several. Keys are stored;
# labels are for display only. Nothing here creates a business or makes anything public.
ACTIVITY_OPTIONS = [
    {"key": "run_business", "label": "Run a business"},
    {"key": "professional_services", "label": "Offer professional services"},
    {"key": "work_for_someone", "label": "Work for someone"},
    {"key": "organize_group", "label": "Organize a group"},
    {"key": "organize_events", "label": "Organize events"},
    {"key": "seeking_services_or_opportunities", "label": "Looking for services or opportunities"},
    {"key": "discover_organize_information", "label": "Discover and organize information"},
]
ACTIVITY_KEYS = {o["key"] for o in ACTIVITY_OPTIONS}


class ActivitiesIn(BaseModel):
    activities: list[str] = Field(..., min_length=1, max_length=len(ACTIVITY_OPTIONS))


async def _profile(db: AsyncSession, vendor: Vendor) -> VendorProfile:
    """The one profile row per account (created on first use if an older account lacks it)."""
    prof = (await db.execute(
        select(VendorProfile).where(VendorProfile.vendor_id == vendor.id)
    )).scalar_one_or_none()
    if prof is None:
        prof = VendorProfile(vendor_id=vendor.id, primary_goods=[], activities=[],
                             onboarding_state="pending")
        db.add(prof)
        await db.flush()
    return prof


def _activities_out(prof: VendorProfile) -> dict:
    return {"state": prof.onboarding_state, "activities": list(prof.activities or []),
            "options": ACTIVITY_OPTIONS}

RADAR_RADIUS_KM = 3.0


def _dist_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    dlat, dlng = radians(lat2 - lat1), radians(lng2 - lng1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlng / 2) ** 2
    return 6371 * 2 * asin(sqrt(a))


def _masked(phone: Optional[str]) -> Optional[str]:
    """+254712345678 -> +25471•••••78 — enough to recognize, not to misuse."""
    if not phone:
        return None
    p = phone.strip()
    if len(p) <= 6:
        return p[:2] + "•••"
    return p[:5] + "•" * (len(p) - 7) + p[-2:]


@router.get("/activities")
async def get_activities(vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    prof = await _profile(db, vendor)
    await db.commit()
    return _activities_out(prof)


@router.put("/activities")
async def save_activities(body: ActivitiesIn, vendor: Vendor = Depends(get_current_vendor),
                          db: AsyncSession = Depends(get_db)):
    """Save what the person does. Any unknown key is refused; duplicates are dropped."""
    unknown = [k for k in body.activities if k not in ACTIVITY_KEYS]
    if unknown:
        raise HTTPException(422, f"Unknown activity: {unknown[0]}")
    chosen = list(dict.fromkeys(body.activities))
    prof = await _profile(db, vendor)
    prof.activities = chosen
    prof.onboarding_state = "done"
    await db.commit()
    return _activities_out(prof)


@router.post("/activities/skip")
async def skip_activities(vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    """Skip for now. Never overwrites an answer already given; finishing later is always allowed."""
    prof = await _profile(db, vendor)
    if prof.onboarding_state != "done":
        prof.onboarding_state = "skipped"
    await db.commit()
    return _activities_out(prof)


@router.get("")
async def onboarding(vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    # ── My page: the fields that exist, and who is connected to you ────────
    conn_rows = (await db.execute(
        select(vendor_connections.c.vendor_b_id, vendor_connections.c.created_at)
        .where(vendor_connections.c.vendor_a_id == vendor.id)
    )).all()
    conn_rows += (await db.execute(
        select(vendor_connections.c.vendor_a_id, vendor_connections.c.created_at)
        .where(vendor_connections.c.vendor_b_id == vendor.id)
    )).all()
    other_ids = [r[0] for r in conn_rows]
    top = []
    if other_ids:
        others = (await db.execute(select(Vendor).where(Vendor.id.in_(other_ids)))).scalars().all()
        by_id = {v.id: v for v in others}
        for other_id, created in sorted(conn_rows, key=lambda r: r[1] or datetime.min, reverse=True)[:5]:
            v = by_id.get(other_id)
            if v:
                top.append({"name": v.business_name, "handle": v.vendor_handle,
                            "since": created.isoformat() if created else None})

    stock_lines = (await db.execute(
        select(func.count(StockItem.id)).where(StockItem.vendor_id == vendor.id)
    )).scalar() or 0
    places_claimed = (await db.execute(
        select(func.count(PublicPlace.id)).where(PublicPlace.claimed_by_vendor_id == vendor.id)
    )).scalar() or 0
    squad_row = (await db.execute(
        select(HustleSquad.name).join(HustleSquadMember, HustleSquadMember.squad_id == HustleSquad.id)
        .where(HustleSquadMember.vendor_id == vendor.id, HustleSquad.status == "active")
    )).first()
    # NOTE: executed as separate awaited statements. The compact
    # `(await db.execute(...)).scalar()` one-liner is a Python precedence trap
    # — attribute access binds tighter than await, and the coroutine reaches
    # .scalar() unawaited. Never do this in one expression again.
    res_a = await db.execute(
        select(func.count(HustleContract.id)).where(
            HustleContract.status == "completed",
            HustleContract.player_vendor_id == vendor.id,
        )
    )
    res_b = await db.execute(
        select(func.count(HustleJobCall.id)).join(
            HustleContract, HustleContract.job_call_id == HustleJobCall.id
        ).where(HustleJobCall.vendor_id == vendor.id, HustleContract.status == "completed")
    )
    first_match = (res_a.scalar() or 0) + (res_b.scalar() or 0)

    # ── Steps — every one is a query over rows, so a step can't be faked ───
    steps = [
        {"key": "located", "label": "Put your shop on the map",
         "done": vendor.geo_lat is not None and vendor.geo_lng is not None,
         "hint": "Your address, geocoded. The radar and 'near you' need it."},
        {"key": "page", "label": "Complete your shop page",
         "done": bool(vendor.business_categories) and bool((vendor.physical_location or "").strip()),
         "hint": "What you trade, and where you trade it. Others open your page by handle."},
        {"key": "neighbors", "label": "Connect with 3 suppliers",
         "done": len(other_ids) >= 3, "have": len(other_ids), "target": 3,
         "hint": "Connections make your stock — and theirs — easier to find."},
        {"key": "shelf", "label": "Put stock on your shelf or claim a place",
         "done": stock_lines > 0 or places_claimed > 0,
         "have": stock_lines + places_claimed,
         "hint": "One real line on your shelf, or claim a nearby public place as yours."},
        {"key": "first_match", "label": "Finish your first job",
         "done": first_match > 0,
         "hint": "Accept a call-up or post one and settle it. The league starts at the first completed match."},
    ]
    completion = round(sum(1 for s in steps if s["done"]) / len(steps), 2)

    # ── The radar: what is REAL within the radius, each with true distance ─
    nearby = None
    if vendor.geo_lat is not None and vendor.geo_lng is not None:
        lat, lng = vendor.geo_lat, vendor.geo_lng

        def keep(items, shown):
            """Nearest first, measured to the point the viewer is shown.

            The origin is the viewer's own point, which they can move at will.
            A distance to a stored point would therefore be a bearing on a door
            its owner hid, so every row is measured to the point the matching
            screen would draw: a vendor's pin, or an area for a listing.
            """
            out = []
            for it in items:
                a, b = shown(it)
                if a is None or b is None:
                    continue
                d = _dist_km(lat, lng, a, b)
                if d <= RADAR_RADIUS_KM:
                    out.append((d, it))
            out.sort(key=lambda t: t[0])
            return out

        def vendor_pin(v):
            pin_lat, pin_lng, _ = location_privacy.vendor_point(
                v.geo_lat, v.geo_lng, hidden=bool(v.hide_exact_location))
            return pin_lat, pin_lng

        def listing(it):
            return location_privacy.area_point(it.geo_lat, it.geo_lng)

        vs = (await db.execute(select(Vendor).where(Vendor.id != vendor.id, discoverable(Vendor), Vendor.fraud_suspended_at.is_(None)))).scalars().all()
        ps = (await db.execute(
            select(PublicPlace).where(PublicPlace.status.in_(["active", "claimed"]))
        )).scalars().all()
        calls = (await db.execute(
            select(HustleJobCall).join(Vendor, Vendor.id == HustleJobCall.vendor_id).where(HustleJobCall.status == "open", HustleJobCall.expires_at > datetime.utcnow(), discoverable(Vendor), Vendor.fraud_suspended_at.is_(None))
        )).scalars().all()
        tools = (await db.execute(select(ToolListing).join(Vendor, Vendor.id == ToolListing.vendor_id).where(ToolListing.is_available.is_(True), active_window(datetime.utcnow(), expires_at=ToolListing.available_until), discoverable(Vendor), Vendor.fraud_suspended_at.is_(None)))).scalars().all()
        events = (await db.execute(select(Event).join(Vendor, Vendor.id == Event.organizer_id).where(Event.start_date >= datetime.utcnow(), Event.status.in_(["upcoming", "active"]), Event.group_id.is_(None), Event.vendor_list_id.is_(None), discoverable(Vendor), Vendor.fraud_suspended_at.is_(None)))).scalars().all()

        nearby = {
            "lat": lat, "lng": lng, "radius_km": RADAR_RADIUS_KM,
            "vendors": [
                {"id": str(v.id), "name": v.business_name, "handle": v.vendor_handle,
                 "location": v.physical_location, "categories": v.business_categories or [],
                 # To the pin the vendor is shown at: their own when they
                 # publish it, their neighbourhood centre when they hide it.
                 "distance_km": round(d, 2), "approximate": bool(v.hide_exact_location)}
                for d, v in keep(vs, vendor_pin)[:20]
            ],
            "places": [
                {"id": str(p.id), "name": p.name, "category": p.category, "zone_name": p.zone_name,
                 "distance_km": round(d, 2), "claimed_by_me": p.claimed_by_vendor_id == vendor.id}
                for d, p in keep(ps, lambda p: (p.lat, p.lng))[:20]
            ],
            "calls": [
                {"id": str(c.id), "title": c.title, "skill": c.skill, "pay_kes": c.pay_kes,
                 "location": c.location, "distance_km": round(d, 2), "squad": bool(c.squad_id),
                 "approximate": True}
                for d, c in keep(calls, listing)[:10]
            ],
            "tools": [
                {"id": str(t.id), "name": t.title,
                 "category": t.category.value if hasattr(t.category, "value") else t.category,
                 "price_per_unit": t.price_per_unit, "price_unit": t.price_unit,
                 "distance_km": round(d, 2), "approximate": True}
                for d, t in keep(tools, listing)[:10]
            ],
            "events": [
                {"id": str(e.id), "name": e.title, "location": e.location,
                 "starts_at": e.start_date.isoformat(), "distance_km": round(d, 2),
                 "approximate": True}
                for d, e in keep(events, listing)[:10]
            ],
        }

    return {
        "completion": completion,
        "steps": steps,
        "my_page": {
            "handle": vendor.vendor_handle,
            "name": vendor.business_name,
            "categories": vendor.business_categories or [],
            "location": vendor.physical_location,
            "description": vendor.business_description,
            "phone": _masked(vendor.phone),
            "top_connections": top,
            "connection_count": len(other_ids),
            "stock_lines": stock_lines,
            "places_claimed": places_claimed,
            "squad": squad_row[0] if squad_row else None,
        },
        "nearby": nearby,
    }
