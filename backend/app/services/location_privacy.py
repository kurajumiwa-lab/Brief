"""One rule for every coordinate that leaves the API.

Before this module three surfaces each had their own idea of "safe enough":
the map snapped a hidden vendor to an H3 cell, the feed rounded to two
decimals, and several listing endpoints shipped the stored point untouched.
The same account could therefore be precise on one screen and fuzzy on the
next, and a courier's customers were readable by every other customer on the
same run.

Levels
------
``exact``
    The stored point. Only for the owner, or for a counterparty the workflow
    itself authorises — the courier running a stop, the worker who accepted a
    call-up, a sender looking at their own parcel's stop.
``neighbourhood``
    The centre of the H3 r8 cell (about 460 m across). The same point on every
    request, so a pin never wanders between screens. This is what
    ``hide_exact_location`` promises a vendor.
``area``
    Two decimals, a grid of about 1.1 km. The standard for third-party content
    in browse and listing payloads — the approximation the feed cards and the
    ledger already publish.
``none``
    No point at all. Person cards carry an area name or nothing.

Public open data (OSM places, market-zone centres) is not covered by this
module: those coordinates are published by their source and are what the map
draws. A vendor's own pin is covered through :func:`vendor_point`, which
honours the owner's switch.

Distances
---------
A distance is measured to the point the viewer is shown, never to the stored
one. The origin of a distance is the viewer's own point or a point they chose,
so a number computed from a hidden or rounded coordinate is a bearing on it:
enough queries from different origins draw the real point, and an endpoint
that rounds its coordinates but not its distances gives the door away anyway.
Every surface that reports ``distance_km`` therefore generalises first and
measures second, and filters by the same number it reports.
"""

from __future__ import annotations

from typing import Optional, Tuple

from app.services import h3_geo

EXACT = "exact"
NEIGHBOURHOOD = "neighbourhood"
AREA = "area"
NONE = "none"
LEVELS = (EXACT, NEIGHBOURHOOD, AREA, NONE)

Point = Tuple[Optional[float], Optional[float]]
PublicPoint = Tuple[Optional[float], Optional[float], bool]


def _valid(lat: Optional[float], lng: Optional[float]) -> bool:
    return h3_geo.valid_point(lat, lng)


def exact_point(lat: Optional[float], lng: Optional[float]) -> Point:
    """The stored point, to six decimals — the precision a pin needs."""
    if not _valid(lat, lng):
        return None, None
    return round(float(lat), 6), round(float(lng), 6)


def neighbourhood_point(lat: Optional[float], lng: Optional[float]) -> Point:
    """The centre of the H3 r8 cell holding the point.

    Deterministic: the same input always gives the same output, so a marker
    does not move between requests and a cell centre cannot be walked back to
    the door by averaging several samples of the same account.
    """
    if not _valid(lat, lng):
        return None, None
    try:
        centre_lat, centre_lng = h3_geo.cell_center(
            h3_geo.cell(float(lat), float(lng), h3_geo.WARD_RES)
        )
    except (ValueError, TypeError):
        return None, None
    return round(float(centre_lat), 6), round(float(centre_lng), 6)


def area_point(lat: Optional[float], lng: Optional[float]) -> Point:
    """Two decimals — the centre of a ~1.1 km grid square, never a door."""
    if not _valid(lat, lng):
        return None, None
    return round(float(lat), 2), round(float(lng), 2)


def generalise(lat: Optional[float], lng: Optional[float], level: str) -> Point:
    if level == EXACT:
        return exact_point(lat, lng)
    if level == NEIGHBOURHOOD:
        return neighbourhood_point(lat, lng)
    if level == AREA:
        return area_point(lat, lng)
    if level == NONE:
        return None, None
    raise ValueError(f"unknown location level: {level!r}")


def point_for(
    lat: Optional[float],
    lng: Optional[float],
    *,
    authorised: bool = False,
    hidden: bool = False,
    published: str = AREA,
) -> PublicPoint:
    """The point a viewer may receive, and whether it was moved.

    ``authorised``
        The viewer owns the row, or the workflow authorises them (courier,
        accepted worker, sender of that parcel). They receive the exact point.
    ``hidden``
        The owner has hidden their exact location. Everyone else receives the
        neighbourhood centre.
    ``published``
        The level the owner publishes when nothing is hidden: ``AREA`` for
        third-party content, ``EXACT`` for a vendor who turned hiding off.

    Returns ``(lat, lng, approximate)``. A missing or impossible point stays
    missing and is never reported as approximate.
    """
    if not _valid(lat, lng):
        return None, None, False
    if authorised:
        out_lat, out_lng = exact_point(lat, lng)
        return out_lat, out_lng, False
    if hidden:
        out_lat, out_lng = neighbourhood_point(lat, lng)
        return out_lat, out_lng, True
    out_lat, out_lng = generalise(lat, lng, published)
    return out_lat, out_lng, published != EXACT


def vendor_point(
    lat: Optional[float],
    lng: Optional[float],
    *,
    hidden: bool = False,
    authorised: bool = False,
) -> PublicPoint:
    """A vendor's pin.

    ``hide_exact_location`` defaults to true, so an exact vendor pin is one
    the owner switched on deliberately. Hidden means the neighbourhood centre;
    the owner always sees their own point.
    """
    return point_for(lat, lng, authorised=authorised, hidden=hidden, published=EXACT)


def is_exact(lat: Optional[float], lng: Optional[float],
             stored_lat: Optional[float], stored_lng: Optional[float]) -> bool:
    """True when the published point is the stored one (within rounding).

    Tests and audits use this to state the property without repeating the
    comparison: a published point that is not the stored point is not a leak.
    """
    if lat is None or lng is None or stored_lat is None or stored_lng is None:
        return False
    return abs(float(lat) - float(stored_lat)) < 1e-6 and abs(float(lng) - float(stored_lng)) < 1e-6


__all__ = [
    "EXACT", "NEIGHBOURHOOD", "AREA", "NONE", "LEVELS",
    "exact_point", "neighbourhood_point", "area_point", "generalise",
    "point_for", "vendor_point", "is_exact",
]
