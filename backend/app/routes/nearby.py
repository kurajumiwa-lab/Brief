"""NEARBY — the B2C heart: businesses and professionals around a point.

    GET /api/nearby?lat&lng&radius_km&group&q&limit

Returns, for a point (default: the signed-in vendor's own location, else the
nearest market zone), the real businesses within the radius:

  * members  — registered vendors on this network (source: "member")
  * open data — OSM-sourced local businesses (source: "open data")

Every entry carries its true haversine distance, its taxonomy group, and its
phone number ONLY when the row actually has one. Group counts are returned so
the home screen's category tree shows real numbers. Nothing is geofenced,
ranked, or padded: an empty radius returns an empty list and says so.

The radius is a filter, not a promise — a business 3.1 km away is not
invented into the 3 km list.
"""

import uuid
import math
from datetime import datetime
from typing import Optional

from app.services.discovery_visibility import discoverable
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, StrictBool
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models.market_locks import MarketZone
from app.models.public_place import PublicPlace
from app.models.vendor import Vendor
from app.routes.auth import get_current_vendor
from app.services import map_viewport, taxonomy
from app.services.geo_box import radius_box

router = APIRouter()


def _dist_km(lat1, lng1, lat2, lng2):
    if None in (lat1, lng1, lat2, lng2):
        return None
    dlat, dlng = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(a))


class FrontDoorSettingIn(BaseModel):
    front_door_visible: StrictBool


@router.get("/front-door")
async def get_front_door_setting(vendor: Vendor = Depends(get_current_vendor)):
    """Whether my door is listed to nearby people. Off until I turn it on."""
    return {"front_door_visible": bool(vendor.front_door_visible)}


@router.put("/front-door")
async def set_front_door_setting(
    body: FrontDoorSettingIn,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Choose whether my door is listed nearby. Only my own row changes; nothing else is written."""
    vendor.front_door_visible = bool(body.front_door_visible)
    await db.commit()
    return {"front_door_visible": bool(vendor.front_door_visible)}


@router.get("/front-doors")
async def front_doors(
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    radius_km: float = Query(3, ge=0.5, le=50),
    kind: Optional[str] = Query(None, pattern="^(goods|service|tool)$"),
    limit: int = Query(40, ge=1, le=100),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Open front doors: people nearby who currently offer something to the network.

    A front door is a registered member with a location, who has at least one
    network-visible offering (goods in stock, an active service or an available tool).
    Read-only and honest: no phone numbers, no scores, no padding. Your own door is
    never listed. With no point and no location of your own, it says so and returns nothing.
    """
    from app.modules.offerings import service as offerings

    center_lat, center_lng, anchor = lat, lng, "point"
    if center_lat is None or center_lng is None:
        if vendor.geo_lat is None or vendor.geo_lng is None:
            return {"anchor": None, "reason": "no_location", "radius_km": radius_km,
                    "total": 0, "front_doors": [], "generated_at": datetime.utcnow().isoformat()}
        center_lat, center_lng, anchor = vendor.geo_lat, vendor.geo_lng, "you"

    # Only doors their owners have chosen to show (Phase 8). Off by default.
    # The box is wider than the radius by the most a hidden pin can move
    # (an r8 cell is under half a kilometre across), because the filter below
    # runs on the pin this viewer is shown.
    min_lat, max_lat, min_lng, max_lng = radius_box(center_lat, center_lng, radius_km + 1.0)
    vres = await db.execute(select(Vendor).where(
        Vendor.geo_lat.is_not(None), Vendor.id != vendor.id, Vendor.front_door_visible.is_(True), discoverable(Vendor),
        Vendor.fraud_suspended_at.is_(None),
        Vendor.geo_lat.between(min_lat, max_lat), Vendor.geo_lng.between(min_lng, max_lng),
    ))
    near = []
    for v in vres.scalars().all():
        # Opening the front door is an invitation to the shop, not to the
        # house behind it: a vendor who hides their exact location is drawn in
        # their neighbourhood here exactly as on the map — and the distance is
        # measured to THAT pin. A distance to the stored point would let
        # anyone who can move their own point triangulate the door.
        pin_lat, pin_lng, moved = map_viewport.vendor_pin(
            v.geo_lat, v.geo_lng, hidden=bool(v.hide_exact_location))
        d = _dist_km(center_lat, center_lng, pin_lat, pin_lng)
        if d is None or d > radius_km:
            continue
        near.append((v, d, pin_lat, pin_lng, moved))

    summary = await offerings.public_summary(
        db, [row[0].id for row in near], services_need_hours=settings.SERVICE_PROFILES_ENABLED)
    doors = []
    for v, d, lat, lng, moved in near:
        s = summary.get(v.id)
        total = sum(s["counts"].values()) if s else 0
        if total == 0:
            continue
        if kind and s["counts"][kind] == 0:
            continue
        doors.append({
            "id": str(v.id),
            "name": v.business_name,
            "handle": v.vendor_handle,
            "distance_km": round(d, 2),
            "offers": {k: n for k, n in s["counts"].items() if n},
            "titles": s["titles"],
            "lat": lat,
            "lng": lng,
            "approximate": moved,
        })

    doors.sort(key=lambda x: x["distance_km"])
    # Phase 7, PR 102. OFF by default. Order by real data completeness and recent client ratings.
    # Distance stays a true number on every door; it only changes the order.
    if settings.DATA_DISCOVERY_RANKING_ENABLED and doors:
        from app.modules.ratings import scoring
        from app.modules.ratings import service as ratings
        from app.modules.schedule.models import AvailabilityRule
        ids = [uuid.UUID(d["id"]) for d in doors]
        with_hours = set((await db.execute(
            select(AvailabilityRule.vendor_id).where(AvailabilityRule.vendor_id.in_(ids)).distinct()
        )).scalars().all())
        stats = await ratings.supplier_stats(db, ids)
        for d in doors:
            vid = uuid.UUID(d["id"])
            st = stats.get(vid, {"rated": 0, "avg_stars": None})
            c = scoring.completeness({
                "has_hours": vid in with_hours,
                "offer_kinds": len(d["offers"]),
                "has_titles": bool(d["titles"]),
                "rated": st["rated"],
                "avg_stars": st["avg_stars"],
            })
            d["data_completeness"] = c
            d["recent_ratings"] = st
            d["_rank"] = scoring.rank_score(c, d["distance_km"], radius_km)
        doors.sort(key=lambda x: (-x["_rank"], x["distance_km"]))
        for d in doors:
            d.pop("_rank", None)
    # Phase 4: public credentials (self_declared or verified only). Credentials never change who
    # appears here; they are only attached to doors already listed. Off by default.
    if settings.CREDENTIALS_ENABLED and doors:
        from app.modules.credentials import service as credentials
        creds = await credentials.public_for_vendors(db, [uuid.UUID(d["id"]) for d in doors[:limit]])
        for d in doors:
            d["credentials"] = creds.get(uuid.UUID(d["id"]), [])
    return {
        "anchor": anchor,
        "reason": None,
        "radius_km": radius_km,
        "total": len(doors),
        "front_doors": doors[:limit],
        "generated_at": datetime.utcnow().isoformat(),
    }


@router.get("")
async def nearby(
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    radius_km: float = Query(3, ge=0.5, le=50),
    group: Optional[str] = None,
    q: Optional[str] = None,
    limit: int = Query(40, ge=1, le=100),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    # Center: explicit point, else the caller's location, else the nearest
    # market zone (a real anchor, not a fabricated "you are here").
    center_lat, center_lng = lat, lng
    anchor = "point"
    if center_lat is None or center_lng is None:
        if vendor.geo_lat is not None and vendor.geo_lng is not None:
            center_lat, center_lng = vendor.geo_lat, vendor.geo_lng
            anchor = "you"
        else:
            zres = await db.execute(select(MarketZone).where(MarketZone.is_active.is_(True), MarketZone.center_lat.is_not(None)))
            zones = zres.scalars().all()
            if zones:
                center_lat, center_lng = zones[0].center_lat, zones[0].center_lng
                anchor = "market"
            else:
                center_lat, center_lng = -1.2867, 36.8172  # Nairobi
                anchor = "market"

    # Nearest market zone name -> "Around you in {area}".
    area = None
    zres = await db.execute(select(MarketZone).where(MarketZone.is_active.is_(True), MarketZone.center_lat.is_not(None)))
    zones = zres.scalars().all()
    best, best_d = None, None
    for z in zones:
        d = _dist_km(center_lat, center_lng, z.center_lat, z.center_lng)
        if d is not None and (best_d is None or d < best_d):
            best, best_d = z, d
    if best is not None and best_d is not None and best_d <= 25:
        area = best.name

    businesses = []

    # Members (registered vendors with a location).
    # Bounding box first (indexed on geo_lat, geo_lng), exact distance on what is left.
    min_lat, max_lat, min_lng, max_lng = radius_box(center_lat, center_lng, radius_km + 1.0)
    vres = await db.execute(select(Vendor).where(
        Vendor.geo_lat.is_not(None), discoverable(Vendor), Vendor.fraud_suspended_at.is_(None),
        Vendor.geo_lat.between(min_lat, max_lat), Vendor.geo_lng.between(min_lng, max_lng),
    ))
    for v in vres.scalars().all():
        # The pin first, then the distance to it — never the other way round.
        lat, lng, moved = map_viewport.vendor_pin(
            v.geo_lat, v.geo_lng, hidden=bool(v.hide_exact_location))
        d = _dist_km(center_lat, center_lng, lat, lng)
        if d is None or d > radius_km:
            continue
        group_id, label = taxonomy.match_vendor(v)
        businesses.append({
            "id": str(v.id),
            "name": v.business_name,
            "group": group_id,
            "label": label,
            "distance_km": round(d, 2),
            "phone": v.phone if v.allow_direct_calls else None,
            "source": "member",
            "handle": v.vendor_handle,
            "categories": list(v.business_categories or [])[:4],
            "lat": lat,
            "lng": lng,
            "approximate": moved,
        })

    # Open-data places (OSM businesses within the radius). Pre-filtered with a
    # rough bounding box in SQL so we don't load the whole place table as the
    # OSM ingest grows; the exact haversine filter runs on the (smaller) box.
    min_lat, max_lat, min_lng, max_lng = radius_box(center_lat, center_lng, radius_km)
    pres = await db.execute(
        select(PublicPlace).where(
            PublicPlace.status.in_(["active", "claimed"]),
            PublicPlace.lat.is_not(None),
            PublicPlace.lat.between(min_lat, max_lat),
            PublicPlace.lng.between(min_lng, max_lng),
        )
    )
    for p in pres.scalars().all():
        d = _dist_km(center_lat, center_lng, p.lat, p.lng)
        if d is None or d > radius_km:
            continue
        group_id, label = taxonomy.map_place(p.category)
        businesses.append({
            "id": str(p.id),
            "name": p.name,
            "group": group_id,
            "label": label,
            "distance_km": round(d, 2),
            "phone": p.phone or None,
            "source": "open data",
            "category": p.category,
            "zone_name": p.zone_name,
            "claimed_by_me": p.claimed_by_vendor_id == vendor.id,
            "lat": p.lat,
            "lng": p.lng,
        })

    # Category counts BEFORE any filter — the tree shows the real spread.
    counts = {}
    for b in businesses:
        counts[b["group"]] = counts.get(b["group"], 0) + 1

    # Search filter.
    if q:
        ql = q.strip().lower()
        businesses = [b for b in businesses
                      if ql in b["name"].lower()
                      or ql in b["label"].lower()
                      or any(ql in (c or "").lower() for c in b.get("categories", []))]

    # Category filter.
    if group:
        businesses = [b for b in businesses if b["group"] == group]

    businesses.sort(key=lambda b: b["distance_km"])
    shown = businesses[:limit]

    groups = [
        {"group": g, "label": label, "count": counts.get(g, 0)}
        for g, label in taxonomy.GROUPS
        if counts.get(g, 0) > 0
    ]
    groups.sort(key=lambda g: g["count"], reverse=True)

    return {
        "center": {"lat": center_lat, "lng": center_lng},
        "anchor": anchor,
        "area": area,
        "radius_km": radius_km,
        "total": len(businesses),
        "businesses": shown,
        "groups": groups,
        "generated_at": datetime.utcnow().isoformat(),
    }
