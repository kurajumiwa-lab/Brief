"""Rebuild `app/services/data/places.json`, the offline place list.

The location search answers from this file first, so a county or a town is
found instantly and even when the geocoder is unreachable. It is generated,
never hand-edited. Two open sources, both attributed inside the output:

  * kenya-regions 2.2.0 (MIT, (c) Nicanor Korir) — county names, capitals,
    centroids, bounding boxes and outlines, themselves from OCHA COD-AB Kenya.
    `npm pack kenya-regions@2.2.0` and unpack it.
  * geonamescache 3.0.2 (MIT, (c) Ramiro Gomez) — populated places from
    GeoNames (CC BY 4.0), with coordinates and population.
    `pip download geonamescache==3.0.2 --no-deps` and unpack the wheel.

Usage:

    python scripts/build_places.py \\
        --kenya-regions /path/to/kenya-regions/package/data \\
        --geonamescache /path/to/geonamescache/data \\
        --out app/services/data/places.json

What the rules are, and why:

  · A Kenyan county is centred on its capital town when that town is in the
    list, because "Kajiado" means the town to the person typing it. A county
    whose capital we do not have falls back to the county's own midpoint.
  · A town that shares its name and position with its county is the same
    place, so it is one row, not two.
  · A populated place inside Nairobi County is an estate: the whole county is
    one city, so "Lang'ata" is a neighbourhood of it.
  · Outside Kenya the network's other countries (Uganda, Tanzania, Rwanda,
    Ethiopia) contribute their towns of 15,000 people or more.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import unicodedata

NETWORK_COUNTRIES = {"UG": "Uganda", "TZ": "Tanzania", "RW": "Rwanda", "ET": "Ethiopia"}


def norm(value: str) -> str:
    """The one spelling rule, shared with `app.services.places`.

    Curly apostrophes, accents and punctuation all disappear, so "Murang'a",
    "Murang’a" and "Muranga" are one place.
    """
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = text.encode("ascii", "ignore").decode()
    text = text.lower().replace("&", " and ")
    # Apostrophes vanish rather than becoming a space, so "Murang'a",
    # "Murang’a" and "Muranga" are one place.
    text = re.sub(r"['`´]", "", text)
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def _inside_ring(point: tuple[float, float], ring: list) -> bool:
    x, y = point
    inside = False
    count = len(ring)
    for i in range(count):
        x1, y1 = ring[i][0], ring[i][1]
        x2, y2 = ring[(i + 1) % count][0], ring[(i + 1) % count][1]
        if (y1 > y) != (y2 > y):
            crossing = (x2 - x1) * (y - y1) / (y2 - y1) + x1
            if x < crossing:
                inside = not inside
    return inside


def _inside_geometry(point: tuple[float, float], geometry: dict) -> bool:
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    for polygon in polygons:
        if _inside_ring(point, polygon[0]) and not any(_inside_ring(point, hole) for hole in polygon[1:]):
            return True
    return False


def haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    dlat, dlng = math.radians(b[0] - a[0]), math.radians(b[1] - a[1])
    h = (math.sin(dlat / 2) ** 2
         + math.cos(math.radians(a[0])) * math.cos(math.radians(b[0])) * math.sin(dlng / 2) ** 2)
    return 6371 * 2 * math.asin(math.sqrt(h))


def aliases_of(place: dict, keep: int = 4) -> list[str]:
    """A few alternative spellings, never the place's own name."""
    out: list[str] = []
    for alias in place.get("alternatenames") or []:
        alias = str(alias).strip()
        if not alias or len(alias) > 40 or not alias.isascii():
            continue
        if norm(alias) == norm(place["name"]) or alias in out:
            continue
        out.append(alias)
        if len(out) >= keep:
            break
    return out


def build(regions_dir: str, geonames_dir: str) -> dict:
    counties = json.load(open(os.path.join(regions_dir, "counties.json"), encoding="utf-8"))
    outlines = json.load(open(os.path.join(regions_dir, "county-outlines.json"), encoding="utf-8"))
    features = outlines["features"] if isinstance(outlines, dict) else outlines
    outline_by_code = {f["properties"]["code"]: f for f in features}
    cities5000 = json.load(open(os.path.join(geonames_dir, "cities5000.json"), encoding="utf-8"))
    cities15000 = json.load(open(os.path.join(geonames_dir, "cities15000.json"), encoding="utf-8"))

    def county_of(lat: float, lng: float):
        """The county a point is in: by outline, then by bounding box, then by
        the nearest midpoint within 40 km. A town on a simplified coastline
        still belongs somewhere."""
        point = (lng, lat)
        hits = [c for c in counties if c.get("bbox")
                and c["bbox"][0] <= lng <= c["bbox"][2] and c["bbox"][1] <= lat <= c["bbox"][3]
                and _inside_geometry(point, outline_by_code[c["code"]]["geometry"])]
        if not hits:
            hits = [c for c in counties if c.get("bbox")
                    and c["bbox"][0] <= lng <= c["bbox"][2] and c["bbox"][1] <= lat <= c["bbox"][3]]
        if hits:
            return min(hits, key=lambda c: haversine_km((c["centroid"]["lat"], c["centroid"]["lng"]), (lat, lng)))
        nearest = min(counties, key=lambda c: haversine_km((c["centroid"]["lat"], c["centroid"]["lng"]), (lat, lng)))
        if haversine_km((nearest["centroid"]["lat"], nearest["centroid"]["lng"]), (lat, lng)) <= 40:
            return nearest
        return None

    rows: list[list] = []
    seen: set[tuple] = set()

    # ── Kenyan towns: every populated place of 5,000 people or more ──────────
    kenya = sorted((c for c in cities5000.values() if c["countrycode"] == "KE"),
                   key=lambda c: -int(c.get("population") or 0))
    for place in kenya:
        lat, lng = float(place["latitude"]), float(place["longitude"])
        key = (norm(place["name"]), round(lat, 2), round(lng, 2))
        if key in seen:
            continue
        seen.add(key)
        county = county_of(lat, lng)
        kind = "estate" if county and county["name"] == "Nairobi" and norm(place["name"]) != "nairobi" else "town"
        rows.append([place["name"], kind, county["name"] if county else None, "Kenya",
                     round(lat, 5), round(lng, 5), int(place.get("population") or 0), aliases_of(place)])

    # ── the 47 counties, centred on the capital town when we have it ─────────
    midpoint_only: list[str] = []
    for county in counties:
        capital = county.get("capital") or county["name"]
        lat, lng = county["centroid"]["lat"], county["centroid"]["lng"]
        if county.get("bbox"):
            lo_lng, lo_lat, hi_lng, hi_lat = county["bbox"]
            matches = [r for r in rows
                       if r[1] in ("town", "estate") and r[3] == "Kenya" and norm(r[0]) == norm(capital)
                       and lo_lat <= r[4] <= hi_lat and lo_lng <= r[5] <= hi_lng]
            if matches:
                best = max(matches, key=lambda r: r[6])
                lat, lng = best[4], best[5]
        if (lat, lng) == (county["centroid"]["lat"], county["centroid"]["lng"]):
            midpoint_only.append(f'{county["name"]} ({capital})')
        rows.append([county["name"], "county", capital, "Kenya", round(lat, 5), round(lng, 5),
                     int((county.get("population") or {}).get("2019") or 0), []])

    # A town that shares its name and position with its county is the same
    # place. One row, so one suggestion.
    county_rows = [r for r in rows if r[1] == "county"]
    rows = [r for r in rows if r[1] == "county" or not any(
        norm(r[0]) == norm(c[0]) and haversine_km((r[4], r[5]), (c[4], c[5])) < 2 for c in county_rows)]

    # ── the rest of the network's countries ──────────────────────────────────
    for code, country in NETWORK_COUNTRIES.items():
        places = sorted((c for c in cities15000.values() if c["countrycode"] == code),
                        key=lambda c: -int(c.get("population") or 0))
        for place in places:
            lat, lng = float(place["latitude"]), float(place["longitude"])
            key = (norm(place["name"]), round(lat, 2), round(lng, 2))
            if key in seen:
                continue
            seen.add(key)
            rows.append([place["name"], "town", None, country, round(lat, 5), round(lng, 5),
                         int(place.get("population") or 0), aliases_of(place)])

    meta = {
        "about": "Places the location search answers from without a network call. "
                 "A county is centred on its capital town where that town is in the list, "
                 "otherwise on the county's own midpoint.",
        "fields": ["name", "kind", "parent", "country", "latitude", "longitude", "population", "aliases"],
        "kinds": {
            "county": "a Kenyan county",
            "town": "a populated place",
            "estate": "a neighbourhood inside Nairobi",
        },
        "sources": [
            {"name": "kenya-regions 2.2.0",
             "licence": "MIT, Copyright (c) 2022-2026 Nicanor Korir",
             "url": "https://github.com/nicanor-korir/kenya-regions",
             "used_for": "county names, capitals, centroids, bounding boxes and outlines (from OCHA COD-AB Kenya)"},
            {"name": "GeoNames, via geonamescache 3.0.2",
             "licence": "GeoNames data CC BY 4.0; geonamescache MIT, Copyright (C) 2021 Ramiro Gomez",
             "url": "https://www.geonames.org/",
             "used_for": "populated places, coordinates and population"},
        ],
        "generated_by": "scripts/build_places.py",
        "counts": {kind: sum(1 for r in rows if r[1] == kind) for kind in ("county", "town", "estate")},
        "countries": sorted({r[3] for r in rows}),
        "counties_centred_on_their_midpoint": midpoint_only,
    }
    return {"_meta": meta, "places": rows}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--kenya-regions", required=True, help="the package's data/ directory")
    parser.add_argument("--geonamescache", required=True, help="the package's data/ directory")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    payload = build(args.kenya_regions, args.geonamescache)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")
    print(f'{len(payload["places"])} places -> {args.out} ({os.path.getsize(args.out)} bytes)')
    print("counts:", payload["_meta"]["counts"])
    print("counties centred on their midpoint:", payload["_meta"]["counties_centred_on_their_midpoint"])


if __name__ == "__main__":
    main()
