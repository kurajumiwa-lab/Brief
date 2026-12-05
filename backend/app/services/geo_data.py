"""Open-data geo service — free endpoints only.

Two public sources, both OpenStreetMap, both free, both no-key:

  * Nominatim      — geocoding (place name → lat/lng). 1 request/second
                     policy, descriptive User-Agent required by their policy.
  * Overpass API   — "what public businesses are inside this circle" queries.

The ingest writes PublicPlace rows keyed by (source, external_id), so a
re-run refreshes `last_checked_at` instead of duplicating. A place the source
no longer returns is NOT deleted (a zone pull is a sample, not a census) — it
goes stale on last_checked_at and the UI shows that, which is the honest
state.

ODbL: the data may be stored and served, with attribution. The frontend
carries the required "Data © OpenStreetMap contributors" line.
"""

import asyncio
import logging
import math
from datetime import datetime, timedelta
from typing import Optional

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import async_session
from app.models.market_locks import MarketZone
from app.models.public_place import PublicPlace
from app.services import places

log = logging.getLogger("brief.geo_data")

USER_AGENT = "MyShopApp/1.0 (vendor-network open-data ingest; contact: ops@wairo.local)"

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
# overpass-api.de serves GET (its POST path 406s from some egress IPs);
# maps.mail.ru answers POST. Try each in order, first success wins.
OVERPASS_MIRRORS = [
    ("GET", "https://overpass-api.de/api/interpreter"),
    ("POST", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"),
]

# Which OSM tags are "a business a trader would look up". Everything else
# (toilets, benches, parking) would be noise on the shelf.
OVERPASS_QL = """
[out:json][timeout:{timeout}];
(
  node(around:{radius},{lat},{lng})["shop"];
  way(around:{radius},{lat},{lng})["shop"];
  node(around:{radius},{lat},{lng})["amenity"~"marketplace|supermarket|convenience|pharmacy|fuel|mall"];
  way(around:{radius},{lat},{lng})["amenity"~"marketplace|supermarket|convenience|pharmacy|fuel|mall"];
  node(around:{radius},{lat},{lng})["craft"];
  way(around:{radius},{lat},{lng})["craft"];
);
out center tags;
"""

_geocode_cache: dict[str, tuple[float, float, str]] = {}
_reverse_cache: dict[str, dict] = {}

# The context query is deliberately wider than the directory query: a matatu
# stage and a school gate matter to a table even though neither is a "shop".
# One named row per fixture, capped in the caller.
OVERPASS_CONTEXT_QL = """
[out:json][timeout:{timeout}];
(
  node(around:{radius},{lat},{lng})["highway"="bus_stop"];
  way(around:{radius},{lat},{lng})["highway"="bus_stop"];
  node(around:{radius},{lat},{lng})["public_transport"="station"];
  way(around:{radius},{lat},{lng})["public_transport"="station"];
  node(around:{radius},{lat},{lng})["railway"~"station|halt"];
  way(around:{radius},{lat},{lng})["railway"~"station|halt"];
  node(around:{radius},{lat},{lng})["amenity"~"marketplace|supermarket|school|college|university|hospital|clinic|place_of_worship|bank|atm|pharmacy|fuel|bus_station|community_centre|townhall|library|police|post_office"];
  way(around:{radius},{lat},{lng})["amenity"~"marketplace|supermarket|school|college|university|hospital|clinic|place_of_worship|bank|atm|pharmacy|fuel|bus_station|community_centre|townhall|library|police|post_office"];
  node(around:{radius},{lat},{lng})["shop"];
  way(around:{radius},{lat},{lng})["shop"];
  node(around:{radius},{lat},{lng})["office"="government"];
  way(around:{radius},{lat},{lng})["office"="government"];
);
out center tags;
"""


class GeoError(Exception):
    """The geocoder answered, and the answer is no."""


class GeoUnavailable(GeoError):
    """The geocoder could not be asked: no route, a timeout, a 5xx.

    Kept apart from `GeoError` so a screen can tell "we looked and there is
    nothing there" from "we could not look" — the second is a fact about the
    network, not about the place, and must never read as a 404.
    """


async def geocode(query: str) -> dict:
    """Place name → {lat, lng, display_name}. Nominatim, free, no key.

    Cached in-process so repeated runs (zone geocoding, manual calls) do not
    hammer the 1 req/s policy.

    When the geocoder cannot be reached, or has no match, the offline list
    answers instead: a background job asking "where is Kajiado?" must not
    stop because a free public service is down. The answer says where it came
    from (`source`), and a gazetteer answer is never cached as the geocoder's.
    """
    q = (query or "").strip()
    if not q:
        raise GeoError("A place name is required")
    if q in _geocode_cache:
        lat, lng, display = _geocode_cache[q]
        return {"lat": lat, "lng": lng, "display_name": display, "source": "osm"}

    failure: GeoError
    try:
        async with httpx.AsyncClient(timeout=15, headers={"User-Agent": USER_AGENT}) as client:
            r = await client.get(NOMINATIM_URL, params={"format": "json", "limit": 1, "q": q})
    except httpx.HTTPError as exc:
        failure = GeoUnavailable(f"The geocoder could not be reached: {exc}")
    else:
        rows = r.json() if r.status_code == 200 else []
        if r.status_code != 200:
            failure = GeoUnavailable(f"Geocoder answered {r.status_code}")
        elif not rows:
            failure = GeoError(f"No match for “{q}”")
        else:
            row = rows[0]
            result = {
                "lat": float(row["lat"]),
                "lng": float(row["lon"]),
                "display_name": row.get("display_name", q),
                "osm_type": row.get("osm_type"),
                "osm_id": row.get("osm_id"),
                "source": "osm",
            }
            _geocode_cache[q] = (result["lat"], result["lng"], result["display_name"])
            return result

    found = places.search(q, 1)
    if not found:
        raise failure
    row = found[0]
    return {
        "lat": row["latitude"],
        "lng": row["longitude"],
        "display_name": ", ".join(p for p in (row["label"], row["detail"]) if p),
        "osm_type": None,
        "osm_id": None,
        "source": "gazetteer",
    }


# ── place search: a list to choose from, not one guess ────────────────────────
#
# `geocode()` above answers "where is this?" with the single best match. That
# is right for a background job and wrong for a person: "Kajiado" is a county,
# a town and a road, and the one match decides what they will see. The search
# box therefore asks for candidates.
#
# The offline list in `app.services.places` answers first — counties and towns
# need no network at all. Nominatim adds what the list does not carry: streets,
# landmarks and most estates. Its policy is one request a second, so calls are
# spaced out and answers are kept; when the slot is taken the list still
# answers and the caller is told the geocoder was skipped.

NOMINATIM_MIN_INTERVAL_S = 1.05
PLACES_TIMEOUT_S = 4
PLACES_CACHE_TTL = timedelta(hours=1)
PLACES_CACHE_MAX = 400

_places_cache: dict[str, tuple[datetime, list[dict]]] = {}
_places_last_call: list[datetime] = [datetime(1970, 1, 1)]
_places_in_flight: list[bool] = [False]
# Longest a person waits for the geocoder's slot before the offline list
# answers alone. The client asks once more a second later.
PLACES_MAX_WAIT_S = 0.8

# What a result IS, from the geocoder's own address type.
_PLACE_KINDS = {
    "county": "county",
    "city": "town", "town": "town", "village": "town", "municipality": "town",
    "hamlet": "town", "locality": "town", "borough": "town",
    "suburb": "estate", "neighbourhood": "estate", "quarter": "estate",
    "residential": "estate", "city_district": "estate", "isolated_dwelling": "estate",
    "road": "street", "highway": "street", "pedestrian": "street",
    "state": "region", "region": "region", "state_district": "region", "province": "region",
}
# A named thing with a door or a stop. Roads are streets by their address type;
# everything else on a highway (a stage, a crossing) is a landmark.
_LANDMARK_CLASSES = frozenset((
    "amenity", "shop", "tourism", "leisure", "railway", "aeroway", "building",
    "office", "historic", "man_made", "healthcare", "emergency", "craft",
    "public_transport", "commercial", "industrial", "highway",
))
# Which parent is worth naming under each kind, most useful first.
_LABEL_PARENTS = {
    "street": ("suburb", "neighbourhood", "city", "town", "village", "county", "state"),
    "landmark": ("suburb", "neighbourhood", "city", "town", "village", "county", "state"),
    "estate": ("city", "town", "county", "state"),
    "town": ("county", "state", "country"),
    "county": ("state", "country"),
    "region": ("country",),
    "place": ("county", "state", "country"),
}


def _first(address: dict, *keys: str) -> Optional[str]:
    for key in keys:
        value = str(address.get(key) or "").strip()
        if value:
            return value
    return None


# OSM address parts that are administrative units, not places a person would
# name: "Oloosirkon/Sholinke ward" is not the town of Kitengela, and "CBD
# division" is not an estate.
_ADMIN_WORDS = ("ward", "division", "location", "sublocation", "constituency")


def _is_admin_unit(value: Optional[str]) -> bool:
    return bool(value) and value.strip().lower().endswith(_ADMIN_WORDS)


def _county_of(address: dict) -> Optional[str]:
    """The county an address is in.

    In Kenya OpenStreetMap puts the county in `state` ("Kajiado County") and
    uses `county` for the sub-county ("Kajiado East"), so a `state` that names
    a county wins. Elsewhere `county` is the county and `state` is the fallback.
    """
    state = _first(address, "state")
    county = _first(address, "county", "state_district")
    if state and state.lower().endswith(" county"):
        return state
    return county or state


def _town_of(address: dict) -> Optional[str]:
    """The town an address is in, skipping a `city` that is really a ward.

    "City of Kisumu" is Kisumu: the municipality's formal name is not what a
    person types into a search box.
    """
    for key in ("town", "village", "city", "municipality", "borough", "hamlet"):
        value = _first(address, key)
        if value and not _is_admin_unit(value):
            if value.lower().startswith("city of "):
                return value[8:].strip() or value
            return value
    return None


def _estate_of(address: dict) -> Optional[str]:
    """The estate / neighbourhood an address is in, skipping bare admin units."""
    keys = ("quarter", "neighbourhood", "residential", "suburb", "city_district")
    for key in keys:
        value = _first(address, key)
        if value and not _is_admin_unit(value):
            return value
    return _first(address, *keys)


def _same_place(a: str, b: str) -> bool:
    """True for "Nairobi" and "Nairobi County" — one place, two spellings."""
    na, nb = places.normalise(a), places.normalise(b)
    return na == nb or na == nb + " county" or nb == na + " county"


# A road's `addresstype` is its road class ("secondary", "trunk"), not "road".
# Without this every street arrived as a landmark.
_ROAD_TYPES = frozenset((
    "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified",
    "residential", "living_street", "service", "pedestrian", "road", "track",
    "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link",
))


def _kind_of(row: dict) -> str:
    key = str(row.get("addresstype") or row.get("type") or "").lower()
    if key in _PLACE_KINDS:
        return _PLACE_KINDS[key]
    category = str(row.get("class") or row.get("category") or "").lower()
    if category == "highway" and str(row.get("type") or "").lower() in _ROAD_TYPES:
        return "street"
    if category in _LANDMARK_CLASSES:
        return "landmark"
    return "place"


def _short_label(name: str, address: dict, kind: str) -> str:
    """A label a person can read: the place, then the two parents that say
    which one — "Moi Avenue, Nairobi Central, Nairobi", never the 300-character
    display string."""
    parts = [name]
    seen = {places.normalise(name)}
    for key in _LABEL_PARENTS.get(kind, _LABEL_PARENTS["place"]):
        value = str(address.get(key) or "").strip()
        if value and not _is_admin_unit(value) and places.normalise(value) not in seen:
            seen.add(places.normalise(value))
            parts.append(value)
        if len(parts) >= 3:
            break
    return ", ".join(parts)[:200]


def _place_from_nominatim(row: dict) -> Optional[dict]:
    try:
        lat, lng = float(row["lat"]), float(row["lon"])
    except (KeyError, TypeError, ValueError):
        return None
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None
    address = row.get("address") or {}
    kind = _kind_of(row)
    display = str(row.get("display_name") or "").strip()
    name = str(row.get("name") or "").strip() or (display.split(",")[0].strip() if display else "")
    if not name:
        return None
    label = _short_label(name, address, kind)
    # The line under it: what is left of the geocoder's full address once the
    # name, the parts already in the label, duplicates and postcodes are gone.
    seen = {places.normalise(name)}
    rest: list[str] = []
    for part in (p.strip() for p in display.split(",")):
        key = places.normalise(part)
        if not part or not key or key in seen or key.isdigit():
            continue
        seen.add(key)
        rest.append(part)
    detail = ", ".join(rest)[:160] or None
    return {
        "label": label,
        "detail": detail,
        "kind": kind,
        "latitude": lat,
        "longitude": lng,
        "county": _county_of(address),
        "town": _town_of(address),
        "estate": _estate_of(address),
        "street": _first(address, "road"),
        "country": _first(address, "country"),
        "source": "osm",
    }


def _km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    dlat, dlng = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = (math.sin(dlat / 2) ** 2
         + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2)
    return 6371 * 2 * math.asin(math.sqrt(a))


def _merge_places(local: list[dict], remote: list[dict], limit: int) -> list[dict]:
    """One row per place. Where the list and the geocoder agree, the
    geocoder's coordinates win — they are the surveyed ones — and the list's
    kind and parent stay, because they are the ones a person can read."""
    out: list[dict] = []
    used: set[int] = set()
    # The offline list gets half the slots. Without a cap, a two-letter query
    # that matches a dozen towns would push every street and landmark off the
    # list — and "Kawangware" is only ever found there.
    for row in local[: max(1, (limit + 1) // 2)]:
        match = None
        for index, candidate in enumerate(remote):
            if index in used:
                continue
            same_name = places.normalise(candidate["label"].split(",")[0]) == places.normalise(row["label"])
            if same_name and _km(row["latitude"], row["longitude"],
                                 candidate["latitude"], candidate["longitude"]) <= 3.0:
                match = index
                break
        if match is None:
            out.append(row)
            continue
        used.add(match)
        out.append({**row, "latitude": remote[match]["latitude"],
                    "longitude": remote[match]["longitude"], "source": "gazetteer+osm"})
    for index, candidate in enumerate(remote):
        if index not in used and len(out) < limit:
            out.append(candidate)
    return out[:limit]


async def _fetch_nominatim(query: str, limit: int) -> list[dict]:
    """One call to the geocoder. The only part of place search that leaves
    this machine, kept separate so the rest can be tested without it."""
    async with httpx.AsyncClient(timeout=PLACES_TIMEOUT_S, headers={"User-Agent": USER_AGENT}) as client:
        response = await client.get(NOMINATIM_URL, params={
            "format": "jsonv2", "q": query, "limit": limit,
            "addressdetails": 1, "accept-language": "en",
        })
    if response.status_code != 200:
        raise GeoError(f"Geocoder answered {response.status_code}")
    rows = response.json()
    return rows if isinstance(rows, list) else []


async def _nominatim_places(query: str, limit: int) -> tuple[list[dict], str]:
    """Candidates from OpenStreetMap, or an empty list and why not.

    One call at a time, at most one a second. A second caller is not queued
    behind the first — it is told the slot was taken, because the offline list
    is already answering and a search box must not wait on a public service.
    """
    key = query.lower().strip()
    cached = _places_cache.get(key)
    if cached and datetime.utcnow() - cached[0] < PLACES_CACHE_TTL:
        return cached[1], "ok"
    if _places_in_flight[0]:
        return [], "throttled"
    needed = NOMINATIM_MIN_INTERVAL_S - (datetime.utcnow() - _places_last_call[0]).total_seconds()
    if needed > PLACES_MAX_WAIT_S:
        return [], "throttled"

    _places_in_flight[0] = True
    try:
        if needed > 0:
            await asyncio.sleep(needed)
        raw = await _fetch_nominatim(query, limit)
        rows = [p for p in (_place_from_nominatim(row) for row in raw) if p]
    except Exception as exc:  # timeout, bad json, no route to the geocoder
        log.info("place search: geocoder unavailable (%s)", exc)
        return [], "unavailable"
    finally:
        _places_in_flight[0] = False
        _places_last_call[0] = datetime.utcnow()

    if len(_places_cache) >= PLACES_CACHE_MAX:
        _places_cache.clear()
    _places_cache[key] = (datetime.utcnow(), rows)
    return rows, "ok"


async def search_places(query: str, limit: int = 8) -> dict:
    """Place name → candidates a person can choose between.

    `remote` says what the geocoder did: `ok`, `throttled` (its one-a-second
    slot was taken — ask again), `unavailable` (no answer, so streets and
    landmarks cannot be found right now) or `skipped` (the query is too
    short). The list's own answers are returned in every case.
    """
    q = (query or "").strip()
    if len(q) < 2:
        return {"places": [], "remote": "skipped"}
    local = places.search(q, limit)
    remote, state = await _nominatim_places(q, limit)
    return {"places": _merge_places(local, remote, limit), "remote": state}


def _normalize_element(el: dict) -> dict | None:
    """One Overpass element → place fields, or None when it is not a usable row."""
    tags = el.get("tags") or {}
    name = (tags.get("name") or "").strip()
    if not name:
        return None  # an unnamed node is not a directory row
    shop = tags.get("shop")
    amenity = tags.get("amenity")
    craft = tags.get("craft")
    detail = shop or amenity or craft or None
    category = (f"shop:{shop}" if shop else f"amenity:{amenity}" if amenity else f"craft:{craft}" if craft else None)
    lat = el.get("lat") or (el.get("center") or {}).get("lat")
    lng = el.get("lon") or (el.get("center") or {}).get("lon")
    if lat is None or lng is None:
        return None
    street = tags.get("addr:street")
    suburb = tags.get("addr:suburb") or tags.get("addr:neighbourhood")
    address = ", ".join(p for p in (street, suburb) if p) or None
    return {
        "external_id": f"{el['type']}/{el['id']}",
        "name": name[:300],
        "category": category,
        "detail": detail,
        "phone": tags.get("phone") or tags.get("contact:phone"),
        "opening_hours": (tags.get("opening_hours") or "")[:300] or None,
        "website": tags.get("website") or tags.get("contact:website"),
        "address": address,
        "lat": float(lat),
        "lng": float(lng),
    }


async def overpass_around(lat: float, lng: float, radius_m: int, timeout_s: int = 60) -> list[dict]:
    """All named shop/amenity/craft places inside the circle. Mirror failover."""
    ql = OVERPASS_QL.format(radius=radius_m, lat=lat, lng=lng, timeout=timeout_s)
    last_err: Exception | None = None
    for method, url in OVERPASS_MIRRORS:
        try:
            async with httpx.AsyncClient(timeout=timeout_s + 30, headers={"User-Agent": USER_AGENT}) as client:
                if method == "GET":
                    r = await client.get(url, params={"data": ql})
                else:
                    r = await client.post(url, data={"data": ql})
            if r.status_code != 200:
                last_err = GeoError(f"Overpass {url} answered {r.status_code}")
                continue
            elements = r.json().get("elements", [])
            places = [p for p in (_normalize_element(e) for e in elements) if p]
            return places
        except Exception as exc:  # timeout, bad json, connection reset
            last_err = exc
            continue
    raise GeoError(f"Every Overpass mirror failed: {last_err}")


def _short_reverse_label(payload: dict) -> str:
    """A human label without the 300-character Nominatim display string."""
    address = payload.get("address") or {}
    parts = []
    for key in ("neighbourhood", "suburb", "road", "town", "city", "county", "state"):
        value = str(address.get(key) or "").strip()
        if value and value.lower() not in {p.lower() for p in parts}:
            parts.append(value)
    if parts:
        return ", ".join(parts[:2])[:200]
    display = str(payload.get("display_name") or "").strip()
    return ", ".join(display.split(",")[:2])[:200]


def _area_label(address: dict) -> str:
    """The "you are in …" line: the neighbourhood and the town, not the road.

    A device fix lands on a street, and nobody describes where they are by the
    street in front of them. "Kilimani, Nairobi" is the readable name; "Mama
    Ngina Street" is a detail the map already shows.

    Bare administrative units ("Kilimani ward", "CBD division") are used only
    when the address offers nothing else, and "Nairobi County" never repeats
    "Nairobi".
    """
    keys = ("neighbourhood", "suburb", "quarter", "residential", "city", "town",
            "village", "municipality", "county", "state")
    values = [str(address.get(key) or "").strip() for key in keys]
    ordered = [v for v in values if v and not _is_admin_unit(v)]
    if not ordered:
        ordered = [v for v in values if v]
    parts: list[str] = []
    for value in ordered:
        if not any(_same_place(value, p) for p in parts):
            parts.append(value)
        if len(parts) == 2:
            break
    return ", ".join(parts)[:200]


async def _reverse_payload(lat: float, lng: float) -> dict:
    """One reverse-geocoder answer, kept so a second question is free."""
    key = f"{round(float(lat), 5)},{round(float(lng), 5)}"
    if key in _reverse_cache:
        return _reverse_cache[key]
    try:
        async with httpx.AsyncClient(timeout=8, headers={"User-Agent": USER_AGENT}) as client:
            r = await client.get(
                NOMINATIM_REVERSE_URL,
                params={"format": "jsonv2", "lat": lat, "lon": lng, "zoom": 18,
                        "addressdetails": 1, "accept-language": "en"},
            )
    except httpx.HTTPError as exc:
        raise GeoUnavailable(f"The reverse geocoder could not be reached: {exc}") from exc
    if r.status_code != 200:
        raise GeoUnavailable(f"Reverse geocoder answered {r.status_code}")
    payload = r.json()
    if len(_reverse_cache) >= PLACES_CACHE_MAX:
        _reverse_cache.clear()
    _reverse_cache[key] = payload
    return payload


# How far the nearest gazetteer place may be before the offline list stops
# pretending to know where a point is.
OFFLINE_REVERSE_MAX_KM = 60.0
# An estate is only named for a point that is really in it.
OFFLINE_REVERSE_ESTATE_KM = 6.0
# Towns are chosen among the rows this close…
OFFLINE_REVERSE_TOWN_KM = 30.0
# …and a county row is the town at its centre (Kisumu, Nairobi, Mombasa), so
# it only counts as the town for a point near that centre. Mwatate is the
# centre of Taita-Taveta; a point in Voi, 23 km away, is in Voi.
OFFLINE_REVERSE_COUNTY_CENTRE_KM = 8.0
# The nearest town is often a hamlet with its own name. A town is only named
# when it is at least this share of the biggest town around, so a point in
# Kisumu is "Kisumu", not "Majengo" 16 km across the county line.
OFFLINE_REVERSE_TOWN_SHARE = 0.25


def _town_candidates(near: list[tuple[float, dict]]) -> list[tuple[float, str, Optional[str], str, int]]:
    """(km, town, county, country, population) for the rows that can name a town."""
    out: list[tuple[float, str, Optional[str], str, int]] = []
    for km, row in near:
        if km > OFFLINE_REVERSE_TOWN_KM:
            break
        population = int(row["population"] or 0)
        if row["kind"] == "town":
            out.append((km, row["name"], row["parent"] if row["country"] == "Kenya" else None,
                        row["country"], population))
        elif row["kind"] == "county" and km <= OFFLINE_REVERSE_COUNTY_CENTRE_KM:
            out.append((km, row["parent"], row["name"], row["country"], population))
    return out


def offline_reverse(lat: float, lng: float) -> Optional[dict]:
    """The offline answer to "what is this point called?".

    The gazetteer knows counties, towns and the larger estates. It does not
    know streets, so a street stays `None` and the answer says where it came
    from (`source: "gazetteer"`) and how far the nearest known place is. A
    point with nothing inside `OFFLINE_REVERSE_MAX_KM` returns `None`: the
    caller then keeps the point and says it cannot name it.
    """
    near = places.nearest(lat, lng)
    if not near or near[0][0] > OFFLINE_REVERSE_MAX_KM:
        return None
    estate_row = next((row for km, row in near
                       if row["kind"] == "estate" and km <= OFFLINE_REVERSE_ESTATE_KM), None)

    candidates = _town_candidates(near)
    if not candidates:
        # Nothing within the town radius: the nearest town or county row of
        # any kind, as long as it is inside the maximum.
        for km, row in near:
            if row["kind"] == "town":
                candidates = [(km, row["name"], row["parent"] if row["country"] == "Kenya" else None,
                               row["country"], int(row["population"] or 0))]
                break
            if row["kind"] == "county":
                candidates = [(km, row["parent"], row["name"], row["country"],
                               int(row["population"] or 0))]
                break
    town = county = country = None
    if candidates:
        floor = max(c[4] for c in candidates) * OFFLINE_REVERSE_TOWN_SHARE
        _, town, county, country, _ = next(c for c in candidates if c[4] >= floor)
    if town is None and estate_row is not None:
        # An estate with no town row near it still names the place.
        county = estate_row["parent"] if estate_row["country"] == "Kenya" else None
        country = estate_row["country"]
    estate = estate_row["name"] if estate_row else None
    parts: list[str] = []
    for part in (estate, town, county):
        if part and places.normalise(part) not in {places.normalise(p) for p in parts}:
            parts.append(part)
    if not parts:
        return None
    return {
        "label": ", ".join(parts[:2]),
        "county": county,
        "town": town,
        "estate": estate,
        "street": None,
        "country": country or near[0][1]["country"],
        "source": "gazetteer",
        "distance_km": round(near[0][0], 1),
    }


async def reverse_details(lat: float, lng: float) -> dict:
    """Coordinates → a readable name and the parts of the address.

    Used when a device fix arrives and when a pin is dropped, so the location
    controls never show a bare pair of numbers.

    OpenStreetMap answers first, because it knows streets. When it cannot be
    reached (or has nothing for the point) the offline gazetteer answers
    instead, so naming a pin does not depend on a public service being up.
    Raises `GeoError` only when neither can name the point; the caller then
    keeps the point and says what it knows ("Your current location").
    """
    try:
        payload = await _reverse_payload(lat, lng)
    except GeoError as exc:
        fallback = offline_reverse(lat, lng)
        if fallback is not None:
            return fallback
        raise exc
    address = payload.get("address") or {}
    label = _area_label(address) or _short_reverse_label(payload)
    if not label:
        fallback = offline_reverse(lat, lng)
        if fallback is not None:
            return fallback
        raise GeoError("Reverse geocoder returned no label")
    return {
        "label": label,
        "county": _county_of(address),
        "town": _town_of(address),
        "estate": _estate_of(address),
        "street": _first(address, "road"),
        "country": _first(address, "country"),
        "source": "osm",
    }


async def reverse_geocode(lat: float, lng: float) -> str:
    """Coordinates → one short neighbourhood/road label (Nominatim, free).

    Used once when a hex is first traced. A failure is not fatal: the caller
    falls back to the nearest fixture's name.
    """
    label = _short_reverse_label(await _reverse_payload(lat, lng))
    if not label:
        raise GeoError("Reverse geocoder returned no label")
    return label


def fixture_kind(tags: dict) -> tuple[str, str]:
    """OSM tags → (group, human label). One place, one useful group."""
    tags = tags or {}
    highway = tags.get("highway")
    public_transport = tags.get("public_transport")
    railway = tags.get("railway")
    amenity = tags.get("amenity")
    shop = tags.get("shop")
    office = tags.get("office")

    if highway == "bus_stop" or public_transport == "station" or railway in ("station", "halt"):
        return "transit", "Bus stage" if railway not in ("station", "halt") else "Rail stop"
    if amenity == "bus_station":
        return "transit", "Bus station"
    if amenity == "marketplace":
        return "commerce", "Market"
    if shop:
        return "commerce", "Shop"
    if amenity in ("supermarket", "convenience", "mall", "department_store"):
        return "commerce", "Shop"
    if amenity in ("bank", "atm"):
        return "commerce", "Bank / ATM"
    if amenity in ("pharmacy", "fuel"):
        return "commerce", "Pharmacy" if amenity == "pharmacy" else "Fuel"
    if amenity in ("school", "college", "university"):
        return "community", "School"
    if amenity in ("hospital", "clinic"):
        return "community", "Health"
    if amenity == "place_of_worship":
        return "community", "Worship"
    if amenity in ("community_centre", "townhall", "library", "police", "post_office"):
        return "community", "Public place"
    if office == "government":
        return "community", "Public office"
    return "other", "Landmark"


def _normalize_context_element(el: dict) -> dict | None:
    tags = el.get("tags") or {}
    name = " ".join(str(tags.get("name") or "").split())[:160]
    if not name:
        return None
    lat = el.get("lat") or (el.get("center") or {}).get("lat")
    lng = el.get("lon") or (el.get("center") or {}).get("lon")
    if lat is None or lng is None:
        return None
    kind, kind_label = fixture_kind(tags)
    category = (
        f"shop:{tags['shop']}" if tags.get("shop")
        else f"amenity:{tags['amenity']}" if tags.get("amenity")
        else f"highway:{tags['highway']}" if tags.get("highway")
        else f"railway:{tags['railway']}" if tags.get("railway")
        else f"office:{tags['office']}" if tags.get("office")
        else None
    )
    street = tags.get("addr:street")
    suburb = tags.get("addr:suburb") or tags.get("addr:neighbourhood")
    address = ", ".join(p for p in (street, suburb) if p) or None
    return {
        "external_id": f"{el.get('type')}/{el.get('id')}",
        "name": name,
        "kind": kind,
        "kind_label": kind_label,
        "category": category,
        "address": address,
        "lat": float(lat),
        "lng": float(lng),
        "source": "openstreetmap",
    }


async def overpass_context_around(lat: float, lng: float, radius_m: int = 900,
                                  timeout_s: int = 8) -> list[dict]:
    """Named transit, commerce and community anchors inside a small circle.

    Mirrors and a short timeout, like `overpass_around`. The caller caches the
    result per H3 cell; this function is never called on a page paint when a
    fresh cell exists.
    """
    ql = OVERPASS_CONTEXT_QL.format(radius=radius_m, lat=lat, lng=lng, timeout=timeout_s)
    last_err: Exception | None = None
    for method, url in OVERPASS_MIRRORS:
        try:
            async with httpx.AsyncClient(timeout=timeout_s + 6, headers={"User-Agent": USER_AGENT}) as client:
                if method == "GET":
                    r = await client.get(url, params={"data": ql})
                else:
                    r = await client.post(url, data={"data": ql})
            if r.status_code != 200:
                last_err = GeoError(f"Overpass {url} answered {r.status_code}")
                continue
            elements = r.json().get("elements", [])
            return [p for p in (_normalize_context_element(e) for e in elements) if p]
        except Exception as exc:  # timeout, bad json, connection reset
            last_err = exc
            continue
    raise GeoError(f"Every Overpass mirror failed: {last_err}")


async def ensure_zone_location(zone: MarketZone) -> bool:
    """Give a zone coordinates if it lacks them (geocode the zone's own name).

    Returns True when the zone has a center after the call. A zone that
    cannot be geocoded stays at NULL and the ingest skips it — never a guess.
    """
    if zone.center_lat is not None and zone.center_lng is not None:
        return True
    try:
        g = await geocode(f"{zone.name}, {zone.city}")
    except GeoError as exc:
        log.warning("zone %s not geocodable: %s", zone.name, exc)
        return False
    zone.center_lat, zone.center_lng = g["lat"], g["lng"]
    if zone.radius_km is None:
        zone.radius_km = 3.0
    return True


async def ingest_zone(zone: MarketZone, db: AsyncSession) -> dict:
    """Pull the open-data directory for one zone and upsert its rows.

    Idempotent: keyed by (source, external_id). A re-run refreshes
    last_checked_at; a brand-new place gets first_seen_at; a place absent
    from this run keeps its rows but simply stops being refreshed.
    """
    if not await ensure_zone_location(zone):
        return {"ok": False, "reason": f"zone “{zone.name}” could not be located"}
    radius_m = int((zone.radius_km or 3.0) * 1000)
    places = await overpass_around(zone.center_lat, zone.center_lng, radius_m)

    now = datetime.utcnow()
    seen = 0
    added = 0
    for p in places:
        seen += 1
        existing = (await db.execute(
            select(PublicPlace).where(
                PublicPlace.source == "openstreetmap",
                PublicPlace.external_id == p["external_id"],
            )
        )).scalar_one_or_none()
        if existing:
            existing.last_checked_at = now
            for field in ("name", "category", "detail", "phone", "opening_hours", "website", "address", "lat", "lng"):
                if p[field] is not None:
                    setattr(existing, field, p[field])
            if existing.status in ("removed", "archived"):
                # The source (or a vendor on the street) says the place is back.
                # Archived rows revive exactly like removed ones — archive is a
                # commercial-map decision, not a deletion.
                existing.status = "active"
            if existing.zone_id is None:
                existing.zone_id, existing.zone_name = zone.id, zone.name
        else:
            row = PublicPlace(
                source="openstreetmap", external_id=p["external_id"],
                name=p["name"], category=p["category"], detail=p["detail"],
                phone=p["phone"], opening_hours=p["opening_hours"],
                website=p["website"], address=p["address"],
                lat=p["lat"], lng=p["lng"], zone_id=zone.id, zone_name=zone.name,
                first_seen_at=now, last_checked_at=now, status="active",
            )
            db.add(row)
            added += 1

    zone.last_ingest_at = now
    zone.last_ingest_count = seen
    await db.commit()
    return {"ok": True, "zone": zone.name, "found": seen, "new": added}


# In-process cooldowns: the mirrors are a shared public resource, so a manual
# trigger can at most run once per zone per hour and the daily loop once per
# zone per 23h. Cooldowns live in memory — a restart simply allows an early
# re-run, which is cheap and idempotent.
_zone_last_run: dict[str, datetime] = {}
ZONE_COOLDOWN_HOURS = 1
DAILY_LOOP_EVERY = timedelta(hours=23)
_LAST_FULL_PASS: list[datetime] = [datetime(1970, 1, 1)]


def _zone_ready(zone_id: str, hours: float) -> bool:
    last = _zone_last_run.get(zone_id)
    return last is None or datetime.utcnow() - last >= timedelta(hours=hours)


async def ingest_zone_guarded(zone_id: str) -> dict:
    """Ingest one zone, honouring the per-zone cooldown."""
    if not _zone_ready(zone_id, ZONE_COOLDOWN_HOURS):
        return {"ok": False, "reason": "already refreshed within the last hour"}
    _zone_last_run[zone_id] = datetime.utcnow()
    async with async_session() as db:
        zone = await db.get(MarketZone, zone_id)
        if not zone:
            return {"ok": False, "reason": "zone not found"}
        return await ingest_zone(zone, db)


async def ingest_all_zones() -> list[dict]:
    """One pass over every active zone, staggered so the mirrors stay happy."""
    results = []
    async with async_session() as db:
        zones = (await db.execute(select(MarketZone).where(MarketZone.is_active.is_(True)))).scalars().all()
        for zone in zones:
            if not _zone_ready(str(zone.id), ZONE_COOLDOWN_HOURS):
                results.append({"ok": False, "zone": zone.name, "reason": "recently refreshed"})
                continue
            _zone_last_run[str(zone.id)] = datetime.utcnow()
            try:
                results.append(await ingest_zone(zone, db))
            except GeoError as exc:
                results.append({"ok": False, "zone": zone.name, "reason": str(exc)})
            await asyncio.sleep(20)  # be a guest on the mirrors
    return results


# The East-African market catalog: the high-density, common town markets the
# regional scan covers. Coordinates are best-effort seed values (good to a few
# km — enough to rank "nearest market in a surrounding town" at 10s-of-km
# scale); the open-data ingest uses them to pull each market's real rows.
# (name, city, country, lat, lng)
_MARKET_CATALOG = [
    # Kenya
    ("Gikomba", "Nairobi", "Kenya", -1.2653, 36.8240),
    ("Eastleigh", "Nairobi", "Kenya", -1.2769, 36.8630),
    ("Kawangware", "Nairobi", "Kenya", -1.2280, 36.8440),
    ("Westlands", "Nairobi", "Kenya", -1.2660, 36.8080),
    ("Ngong Road", "Nairobi", "Kenya", -1.3370, 36.7750),
    ("Industrial Area", "Nairobi", "Kenya", -1.3020, 36.7860),
    ("Kangemi", "Nairobi", "Kenya", -1.3150, 36.8060),
    ("Mtwara", "Mombasa", "Kenya", -4.0520, 39.6680),
    ("Kibuye", "Kisumu", "Kenya", -0.0900, 34.7600),
    ("Nakuru Town Market", "Nakuru", "Kenya", -0.2980, 36.0750),
    ("Kibet", "Eldoret", "Kenya", 0.5070, 35.2650),
    ("Thika Town Market", "Thika", "Kenya", -1.0310, 37.0720),
    ("Kitale Town Market", "Kitale", "Kenya", -0.6940, 35.0160),
    ("Machakos Town Market", "Machakos", "Kenya", -1.5140, 37.2640),
    ("Naivasha Town Market", "Naivasha", "Kenya", -0.6940, 36.0880),
    ("Ruai", "Kajiado", "Kenya", -0.8770, 36.2100),
    # Tanzania
    ("Kariakoo", "Dar es Salaam", "Tanzania", -6.8225, 39.2700),
    ("Arusha Central Market", "Arusha", "Tanzania", -3.3850, 36.5850),
    ("Mwanza Market", "Mwanza", "Tanzania", -2.8800, 32.4100),
    # Uganda
    ("Owino Market", "Kampala", "Uganda", 0.3466, 32.5783),
    ("Ntinda Market", "Kampala", "Uganda", 0.3520, 32.5830),
    ("Jinja Market", "Jinja", "Uganda", 0.4231, 33.2072),
    # Rwanda
    ("Kimironko Market", "Kigali", "Rwanda", -1.9458, 30.0666),
    ("Kigali Central Market", "Kigali", "Rwanda", -1.9480, 30.0620),
    # Ethiopia
    ("Merkato", "Addis Ababa", "Ethiopia", 9.0364, 38.7360),
]


def _zone_keys(name: str, city: str):
    return name.lower().replace(" ", ""), city.lower().replace(" ", "")


def _make_zone(name: str, city: str, country: str, lat, lng) -> MarketZone:
    name_key, city_key = _zone_keys(name, city)
    return MarketZone(
        name=name, city=city, name_key=name_key, city_key=city_key,
        country=country, is_active=True, center_lat=lat, center_lng=lng,
    )


async def ensure_seed_zones(db: AsyncSession) -> int:
    """Create the full catalog when the table is empty (fresh install)."""
    existing = (await db.execute(select(MarketZone.id).limit(1))).first()
    if existing:
        return 0
    for name, city, country, lat, lng in _MARKET_CATALOG:
        db.add(_make_zone(name, city, country, lat, lng))
    await db.commit()
    return len(_MARKET_CATALOG)


async def ensure_market_catalog(db: AsyncSession) -> int:
    """Idempotently add any catalog market missing from the table. A live
    network that already has zones keeps them exactly as-is; only NEW markets
    are added. Returns the number added this pass."""
    rows = (await db.execute(
        select(MarketZone.name_key, MarketZone.city_key)
    )).all()
    # A set of (name_key, city_key) pairs. (dict() on 2-tuples would map
    # name_key -> city_key, and a 2-tuple membership test would then never
    # match — which is how this silently re-inserted the existing rows and
    # died on the unique constraint.)
    existing = {(r[0], r[1]) for r in rows}
    added = 0
    for name, city, country, lat, lng in _MARKET_CATALOG:
        name_key, city_key = _zone_keys(name, city)
        if (name_key, city_key) in existing:
            continue
        db.add(_make_zone(name, city, country, lat, lng))
        existing.add((name_key, city_key))
        added += 1
    if added:
        await db.commit()
    return added


async def open_data_loop(session_factory) -> None:
    """Daily scheduler pass: one full sweep over all zones, every ~23 h.

    Mirrors the pos_sync/payment_worker pattern: one task, a sleep between
    passes, and every pass opens its own session so a long Overpass call
    never holds a pooled connection.
    """
    await asyncio.sleep(30)  # let the app finish booting first
    while True:
        try:
            async with async_session() as db:
                added = await ensure_seed_zones(db)
                added += await ensure_market_catalog(db)
            if added:
                log.info("market catalog: %d zones added this pass", added)
            results = await ingest_all_zones()
            ok = [r for r in results if r.get("ok")]
            _LAST_FULL_PASS[0] = datetime.utcnow()
            log.info("open-data pass: %d zones, %d ok, %d new places",
                     len(results), len(ok), sum(r.get("new", 0) for r in ok))
        except Exception:
            log.exception("open-data pass failed")
        await asyncio.sleep(DAILY_LOOP_EVERY.total_seconds())
