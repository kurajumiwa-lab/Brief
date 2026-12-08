"""Geo + open-data endpoints (free sources only).

    POST /api/geo/geocode                    place name → lat/lng (Nominatim)
    POST /api/geo/places                     place name → candidates to choose from
    POST /api/geo/reverse                    lat/lng → a readable name and its parts
    GET  /api/geo/nearest?lat&lng            lat/lng → the offline name, no network
    GET  /api/geo/nearby?lat&lng&radius_km   vendors / rentals / events /
                                             public places with real distances
    GET  /api/geo/zones                      market zones with location +
                                             last ingest stats
    POST /api/geo/zones/{zone_id}/ingest     refresh one zone from OSM (1h)
    POST /api/geo/ingest-all                 refresh every active zone
    GET  /api/geo/public-places              the open-data directory rows
    POST /api/geo/public-places/{id}/claim   link a public place to MY account

`geocode` answers with one match, which is what a background job wants.
`places` answers with a list, which is what a person choosing where to look
needs: the offline county-and-town list first, streets and landmarks from
OpenStreetMap on top. `reverse` turns a device fix or a dropped pin into a
name a person can read.

Every public place row answers for itself: its source, its OSM id, and when
the source last confirmed it. Nothing here is presented as verified — that
status belongs to claimed, vendor-owned rows.
"""

from datetime import datetime
from typing import Optional
from uuid import UUID

from app.services import location_privacy, map_viewport
from app.services.discovery_visibility import active_window, discoverable
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.events import Event
from app.models.market_locks import MarketZone
from app.models.public_place import PublicPlace
from app.models.tools import ToolListing
from app.models.vendor import Vendor
from app.routes.auth import get_current_vendor
from app.services import geo_data
from app.services.geo_data import GeoError, GeoUnavailable
from app.services.routing import haversine_km

router = APIRouter()

STALE_AFTER_DAYS = 30


def _stale_days(iso: Optional[str]) -> Optional[int]:
    if not iso:
        return None
    try:
        d = datetime.fromisoformat(iso)
    except ValueError:
        return None
    return max(0, (datetime.utcnow() - d).days)


def _place_out(p: PublicPlace, me: Vendor) -> dict:
    checked = _stale_days(p.last_checked_at.isoformat())
    return {
        "id": str(p.id),
        "source": p.source,
        "external_id": p.external_id,
        "name": p.name,
        "category": p.category,
        "detail": p.detail,
        "phone": p.phone,
        "opening_hours": p.opening_hours,
        "website": p.website,
        "address": p.address,
        "lat": p.lat,
        "lng": p.lng,
        "zone_name": p.zone_name,
        "first_seen_at": p.first_seen_at.isoformat() if p.first_seen_at else None,
        "last_checked_at": p.last_checked_at.isoformat() if p.last_checked_at else None,
        "checked_days_ago": checked,
        "stale": checked is not None and checked > STALE_AFTER_DAYS,
        "status": p.status,
        "claimed_by_me": p.claimed_by_vendor_id == me.id,
    }


def _zone_out(z: MarketZone, place_count: int, claimed_count: int) -> dict:
    return {
        "id": str(z.id),
        "name": z.name,
        "city": z.city,
        "center_lat": z.center_lat,
        "center_lng": z.center_lng,
        "radius_km": z.radius_km,
        "located": z.center_lat is not None and z.center_lng is not None,
        "last_ingest_at": z.last_ingest_at.isoformat() if z.last_ingest_at else None,
        "last_ingest_count": z.last_ingest_count,
        "places": place_count,
        "claimed": claimed_count,
    }


class GeocodeRequest(BaseModel):
    query: str = Field(min_length=2, max_length=200)


class PlacesRequest(BaseModel):
    query: str = Field(min_length=2, max_length=200)
    limit: int = Field(8, ge=1, le=20)


class ReverseRequest(BaseModel):
    latitude: float
    longitude: float


@router.post("/geocode")
async def geocode(req: GeocodeRequest, vendor: Vendor = Depends(get_current_vendor)):
    try:
        return await geo_data.geocode(req.query)
    except GeoUnavailable as exc:
        raise HTTPException(503, str(exc))
    except GeoError as exc:
        raise HTTPException(404, str(exc))


@router.post("/places")
async def search_places(req: PlacesRequest, vendor: Vendor = Depends(get_current_vendor)):
    """Place name → candidates, best first.

    The offline list answers first, so a county or a town needs no network at
    all; OpenStreetMap adds streets, landmarks and estates on top. `remote`
    says what the geocoder did, so the screen can be honest when it could not
    be reached instead of quietly offering fewer places.
    """
    return await geo_data.search_places(req.query, req.limit)


@router.post("/reverse")
async def reverse_geocode(req: ReverseRequest, vendor: Vendor = Depends(get_current_vendor)):
    """A point → a readable name, plus the county, town and estate behind it."""
    if not (-90 <= req.latitude <= 90 and -180 <= req.longitude <= 180):
        raise HTTPException(422, "latitude and longitude must be real coordinates")
    try:
        return await geo_data.reverse_details(req.latitude, req.longitude)
    except GeoUnavailable as exc:
        # Could not look is not the same as looked and found nothing: a 503
        # says "the point is still yours, we just cannot name it right now".
        raise HTTPException(503, str(exc))
    except GeoError as exc:
        raise HTTPException(404, str(exc))


@router.get("/nearest")
async def nearest_place(
    lat: float = Query(...),
    lng: float = Query(...),
    vendor: Vendor = Depends(get_current_vendor),
):
    """The offline name of a point, and nothing else.

    `reverse` asks OpenStreetMap first and falls back to the gazetteer only
    after the network has failed, so on a poor connection a device fix can sit
    unnamed for as long as the geocoder takes to give up — which is exactly
    when a person most needs a name. This route never leaves the process: it
    answers in milliseconds from the bundled list, and `label: null` is an
    honest answer for a point the list does not know.

    The caller uses it for the first name and lets `reverse` refine it.
    """
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise HTTPException(422, "latitude and longitude must be real coordinates")
    answer = geo_data.offline_reverse(lat, lng)
    if answer is None:
        return {"label": None, "county": None, "town": None, "estate": None,
                "street": None, "country": None, "source": "gazetteer", "distance_km": None}
    return answer


@router.get("/zones")
async def list_zones(vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    zones = (await db.execute(select(MarketZone).order_by(MarketZone.name))).scalars().all()
    counts = dict((await db.execute(
        select(PublicPlace.zone_id, func.count(PublicPlace.id)).where(
            PublicPlace.status == "active"
        ).group_by(PublicPlace.zone_id)
    )).all())
    claimed = dict((await db.execute(
        select(PublicPlace.zone_id, func.count(PublicPlace.id)).where(
            PublicPlace.status == "claimed"
        ).group_by(PublicPlace.zone_id)
    )).all())
    return {"zones": [_zone_out(z, counts.get(z.id, 0), claimed.get(z.id, 0)) for z in zones]}


@router.post("/zones/{zone_id}/ingest")
async def ingest_zone(zone_id: UUID, vendor: Vendor = Depends(get_current_vendor)):
    result = await geo_data.ingest_zone_guarded(str(zone_id))
    if not result.get("ok"):
        raise HTTPException(409, result.get("reason", "ingest refused"))
    return result


@router.post("/ingest-all")
async def ingest_all(vendor: Vendor = Depends(get_current_vendor)):
    results = await geo_data.ingest_all_zones()
    ok = [r for r in results if r.get("ok")]
    return {
        "zones": len(results),
        "ok": len(ok),
        "new_places": sum(r.get("new", 0) for r in ok),
        "results": results,
    }


@router.get("/public-places")
async def list_public_places(
    zone_id: Optional[UUID] = None,
    q: Optional[str] = None,
    category: Optional[str] = None,
    limit: int = Query(100, ge=1, le=500),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(PublicPlace).where(PublicPlace.status.in_(["active", "claimed"]))
    if zone_id:
        stmt = stmt.where(PublicPlace.zone_id == zone_id)
    if category:
        stmt = stmt.where(PublicPlace.category == category)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(PublicPlace.name.ilike(like), PublicPlace.category.ilike(like), PublicPlace.address.ilike(like)))
    rows = (await db.execute(stmt.order_by(PublicPlace.last_checked_at.desc()).limit(limit))).scalars().all()
    categories = sorted({r.category for r in rows if r.category})
    return {"places": [_place_out(p, vendor) for p in rows], "categories": categories}


@router.post("/public-places/{place_id}/claim")
async def claim_place(place_id: UUID, vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    place = await db.get(PublicPlace, place_id)
    if not place:
        raise HTTPException(404, "Place not found")
    if place.status == "claimed" and place.claimed_by_vendor_id != vendor.id:
        raise HTTPException(409, "Already claimed by another business")
    if place.status == "claimed":
        return {"place": _place_out(place, vendor), "changed": False}

    place.claimed_by_vendor_id = vendor.id
    place.status = "claimed"
    place.updated_at = datetime.utcnow()
    # Claiming locates the vendor if they were never located — the place's
    # coordinates are the source's, not a guess. Existing values are kept.
    if vendor.geo_lat is None or vendor.geo_lng is None:
        vendor.geo_lat, vendor.geo_lng = place.lat, place.lng
    if not (vendor.physical_location or "").strip():
        vendor.physical_location = place.address or f"{place.name}, {place.zone_name or ''}".rstrip(", ")
    await db.commit()
    return {"place": _place_out(place, vendor), "changed": True}


@router.get("/nearby")
async def nearby(
    lat: float,
    lng: float,
    radius_km: float = Query(5, ge=0.2, le=50),
    category: Optional[str] = None,
    limit: int = Query(25, ge=1, le=100),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Everything with coordinates inside the circle, with real haversine km.

    Vendors, rentals (tool listings), events and public places. Each list is
    capped; a category filter narrows vendors (business categories) and
    places (OSM categories).
    """
    def keep(item, dist):
        return dist is not None and dist <= radius_km

    out = {"radius_km": radius_km, "lat": lat, "lng": lng}

    vendors = (await db.execute(select(Vendor).where(discoverable(Vendor), Vendor.fraud_suspended_at.is_(None)))).scalars().all()
    vrows = []
    for v in vendors:
        if category and category not in (v.business_categories or []):
            continue
        # A vendor who hides their door is listed by distance, never by pin.
        # The owner looking at their own row gets their own point back.
        pin_lat, pin_lng, moved = map_viewport.vendor_pin(
            v.geo_lat, v.geo_lng, hidden=bool(v.hide_exact_location),
            authorised=v.id == vendor.id)
        # The distance is measured to the pin that is returned. `lat` and `lng`
        # are the caller's to choose, so a number computed from the stored
        # point would let anyone walk a hidden door out of its neighbourhood,
        # one circle at a time.
        d = haversine_km({"lat": lat, "lng": lng}, {"lat": pin_lat, "lng": pin_lng})
        if not keep(v, d):
            continue
        vrows.append({
            "id": str(v.id), "name": v.business_name, "handle": v.vendor_handle,
            "location": v.physical_location or ", ".join(
                part for part in (v.estate, v.town, v.county) if part) or None,
            "county": v.county, "town": v.town, "estate": v.estate,
            "service_radius_km": v.service_radius_km,
            "distance_km": round(d, 2),
            "lat": pin_lat, "lng": pin_lng, "approximate": moved,
        })
    vrows.sort(key=lambda r: r["distance_km"])
    out["vendors"] = vrows[:limit]

    tool_rows = (await db.execute(
        select(ToolListing, Vendor.id, Vendor.hide_exact_location)
        .join(Vendor, Vendor.id == ToolListing.vendor_id)
        .where(ToolListing.is_available.is_(True), active_window(datetime.utcnow(), expires_at=ToolListing.available_until), discoverable(Vendor), Vendor.fraud_suspended_at.is_(None))
    )).all()
    trows = []
    for t, owner_id, owner_hidden in tool_rows:
        # A listing's point is where somebody keeps their equipment. The owner
        # gets it exactly; everyone else gets the neighbourhood when the owner
        # hides their door and an area otherwise — and the distance is measured
        # to that point, not to the stored one.
        t_lat, t_lng, t_moved = location_privacy.point_for(
            t.geo_lat, t.geo_lng, authorised=owner_id == vendor.id, hidden=bool(owner_hidden))
        d = haversine_km({"lat": lat, "lng": lng}, {"lat": t_lat, "lng": t_lng})
        if not keep(t, d):
            continue
        trows.append({
            "id": str(t.id), "name": t.title, "category": t.category.value if hasattr(t.category, "value") else t.category,
            "price_per_unit": t.price_per_unit, "price_unit": t.price_unit,
            "location": t.location, "distance_km": round(d, 2),
            "lat": t_lat, "lng": t_lng, "approximate": t_moved,
        })
    trows.sort(key=lambda r: r["distance_km"])
    out["tools"] = trows[:limit]

    event_rows = (await db.execute(
        select(Event, Vendor.id, Vendor.hide_exact_location)
        .join(Vendor, Vendor.id == Event.organizer_id)
        .where(Event.start_date >= datetime.utcnow(), Event.status.in_(["upcoming", "active"]), Event.group_id.is_(None), Event.vendor_list_id.is_(None), discoverable(Vendor), Vendor.fraud_suspended_at.is_(None))
    )).all()
    erows = []
    for e, organiser_id, organiser_hidden in event_rows:
        # Same rule as a tool listing: an organiser who hides their door is
        # not published through the back of their own event, and the distance
        # is measured to the point that is returned.
        e_lat, e_lng, e_moved = location_privacy.point_for(
            e.geo_lat, e.geo_lng, authorised=organiser_id == vendor.id, hidden=bool(organiser_hidden))
        d = haversine_km({"lat": lat, "lng": lng}, {"lat": e_lat, "lng": e_lng})
        if not keep(e, d):
            continue
        erows.append({
            "id": str(e.id), "name": e.title, "event_type": e.event_type,
            "location": e.location, "starts_at": e.start_date.isoformat(),
            "distance_km": round(d, 2), "lat": e_lat, "lng": e_lng, "approximate": e_moved,
        })
    erows.sort(key=lambda r: r["distance_km"])
    out["events"] = erows[:limit]

    places = (await db.execute(
        select(PublicPlace).where(PublicPlace.status.in_(["active", "claimed"])).limit(500)
    )).scalars().all()
    prows = []
    for p in places:
        d = haversine_km({"lat": lat, "lng": lng}, {"lat": p.lat, "lng": p.lng})
        if not keep(p, d):
            continue
        if category and p.category != category:
            continue
        # Open data: the coordinates are the source's own published point for a
        # public place, not anybody's door. They are what the map draws.
        prows.append({
            "id": str(p.id), "name": p.name, "category": p.category, "phone": p.phone,
            "zone_name": p.zone_name, "distance_km": round(d, 2),
            "lat": p.lat, "lng": p.lng, "claimed_by_me": p.claimed_by_vendor_id == vendor.id,
        })
    prows.sort(key=lambda r: r["distance_km"])
    out["places"] = prows[:limit]

    return out
