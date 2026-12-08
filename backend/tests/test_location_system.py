"""The location system — where you are, where you are looking, where a shop is.

Three rules are pinned here, because each of them is easy to lose in a later
refactor and expensive to lose quietly:

  * **The device fix is not the search location.** Recording where someone is
    never moves what they see, and choosing an area never loses the fix.
  * **A card carries a distance, not a door.** Coordinates rank and filter on
    the server; they are not part of what another member receives.
  * **A place search offers a list.** Counties and towns come from the offline
    list with no network at all; streets, landmarks and estates come from
    OpenStreetMap, and the answer says which of those happened.
"""

import uuid

import httpx
import pytest

from app.database import async_session
from app.models.vendor import Vendor
from app.services import geo_data, h3_geo, places
from app.services import map_viewport as mv
from app.services.geo_data import GeoError, GeoUnavailable

pytestmark = pytest.mark.asyncio

PASSWORD = "Correct-horse-9"

# Kisumu central, and points at known distances from it.
KISUMU = (-0.0917, 34.7680)
NEAR = (-0.0950, 34.7700)      # ~0.4 km
FAR = (-0.2300, 34.9900)       # ~27 km
# Nairobi CBD — somewhere else entirely, for "I am here but looking there".
CBD = (-1.2867, 36.8172)
KITENGELA = (-1.4760, 36.9610)


async def _vendor(client, suffix, **extra):
    handle = f"loc_{suffix}"
    r = await client.post("/api/auth/register", json={
        "business_name": f"Location {suffix[:6]}", "vendor_handle": handle,
        "email": f"{handle}@example.com", "password": PASSWORD,
        "business_categories": extra.get("categories", ["groceries"]),
        "physical_location": extra.get("location", "Kisumu central"),
        **{k: v for k, v in extra.items() if k not in ("categories", "location")},
    })
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
async def member(client):
    return await _vendor(client, uuid.uuid4().hex[:8])


@pytest.fixture
async def other(client):
    return await _vendor(client, uuid.uuid4().hex[:8])


@pytest.fixture(autouse=True)
def _no_geocoder_cache():
    """The geocoder answers are process-local; a test must not read another's."""
    geo_data._places_cache.clear()
    geo_data._reverse_cache.clear()
    geo_data._places_last_call[0] = geo_data.datetime(1970, 1, 1)
    geo_data._places_in_flight[0] = False
    mv.viewport_cache.clear()
    mv.counts_cache.clear()
    yield
    geo_data._places_cache.clear()
    geo_data._reverse_cache.clear()
    mv.viewport_cache.clear()
    mv.counts_cache.clear()


def _osm_row(name, lat, lng, kind="suburb", address=None, **extra):
    """A Nominatim `jsonv2` search row, as the geocoder really sends it."""
    return {
        "lat": str(lat), "lon": str(lng), "name": name, "addresstype": kind,
        "class": "place", "type": kind, "display_name": extra.pop(
            "display_name", f"{name}, Nairobi, Nairobi County, Kenya"),
        "address": address or {"suburb": name, "city": "Nairobi", "county": "Nairobi", "country": "Kenya"},
        **extra,
    }


def _stub_geocoder(monkeypatch, rows):
    """Replace the one network call; count how often it was asked.

    `rows` are the geocoder's own `jsonv2` rows, so the parsing, the merging
    and the throttling are all exercised for real. An exception stands in for
    a geocoder that cannot be reached.
    """
    calls = []

    async def fake(query, limit):
        calls.append(query)
        if isinstance(rows, Exception):
            raise rows
        return rows

    monkeypatch.setattr(geo_data, "_fetch_nominatim", fake)
    return calls


# ── the offline list ───────────────────────────────────────────────────────────

async def test_the_offline_list_answers_counties_and_towns_with_no_network():
    town = places.search("Kitengela")
    assert town and town[0]["kind"] == "town"
    assert town[0]["source"] == "gazetteer"
    assert abs(town[0]["latitude"] - KITENGELA[0]) < 0.02

    county = places.search("Kisumu")
    assert county and county[0]["kind"] == "county"
    # "Kisumu County" is the same place, not a different one.
    assert places.search("Kisumu County")[0]["label"] == county[0]["label"]
    # An apostrophe is punctuation, not a spelling: Murang'a is Murang’a.
    assert places.search("Murang'a")[0]["kind"] == "county"
    assert places.search("Nairobi, Kenya")[0]["label"] == "Nairobi"


async def test_the_offline_list_is_honest_about_what_it_does_not_have():
    assert places.search("Kawangware") == [], "estates are not in the list"
    assert places.search("K") == [], "one letter is not a search"


async def test_the_list_is_built_from_the_file_it_ships_with():
    assert places.count() > 800
    assert all(p["source"] == "gazetteer" for p in places.search("Nairobi"))


# ── place search: a list to choose from ───────────────────────────────────────

async def test_a_search_offers_a_list_not_one_guess(client, member, monkeypatch):
    calls = _stub_geocoder(monkeypatch, [
        _osm_row("Kawangware", -1.2785, 36.7516),
        _osm_row("Kawangware Stage", -1.2790, 36.7520, kind="bus_stop", **{"class": "highway"}),
    ])
    r = await client.post("/api/geo/places", json={"query": "Kawangware"}, headers=member)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["remote"] == "ok"
    assert calls == ["Kawangware"]
    labels = [p["label"] for p in body["places"]]
    assert "Kawangware, Nairobi" in labels
    first = next(p for p in body["places"] if p["label"].startswith("Kawangware,"))
    assert first["kind"] == "estate"
    assert first["estate"] == "Kawangware"
    assert first["county"] == "Nairobi"
    assert first["source"] == "osm"
    assert -1.29 < first["latitude"] < -1.27 and 36.74 < first["longitude"] < 36.76
    # A road or a stage is a landmark, not an estate.
    assert any(p["kind"] == "landmark" for p in body["places"])


async def test_counties_and_towns_need_no_geocoder_at_all(client, member, monkeypatch):
    calls = _stub_geocoder(monkeypatch, httpx.ConnectError("no route to the geocoder"))
    r = await client.post("/api/geo/places", json={"query": "Kisumu"}, headers=member)
    body = r.json()
    assert body["remote"] == "unavailable", "the screen is told the geocoder could not answer"
    assert any(p["label"] == "Kisumu" and p["kind"] == "county" for p in body["places"])
    assert calls == ["Kisumu"]


async def test_one_place_is_not_offered_twice(client, member, monkeypatch):
    """The list says Kisumu; the geocoder says Kisumu. One row, with the
    geocoder's surveyed point and the list's readable kind."""
    _stub_geocoder(monkeypatch, [_osm_row(
        "Kisumu", -0.1022, 34.7617, kind="city",
        address={"city": "Kisumu", "county": "Kisumu", "country": "Kenya"},
        display_name="Kisumu, Kisumu County, Kenya")])
    r = await client.post("/api/geo/places", json={"query": "Kisumu"}, headers=member)
    rows = [p for p in r.json()["places"] if p["label"].split(",")[0] == "Kisumu"]
    assert len(rows) == 1
    assert rows[0]["source"] == "gazetteer+osm"
    assert rows[0]["kind"] == "county"
    assert rows[0]["latitude"] == pytest.approx(-0.1022)


async def test_the_geocoder_is_asked_once_and_its_answer_is_kept(client, member, monkeypatch):
    calls = _stub_geocoder(monkeypatch, [_osm_row("Kawangware", -1.2785, 36.7516)])
    for _ in range(3):
        r = await client.post("/api/geo/places", json={"query": "Kawangware"}, headers=member)
        assert r.json()["remote"] == "ok"
    assert len(calls) == 1, "a second keystroke on the same word must not cost a second call"


async def test_a_short_query_never_reaches_the_geocoder(monkeypatch):
    calls = _stub_geocoder(monkeypatch, [])
    assert await geo_data.search_places("K") == {"places": [], "remote": "skipped"}
    assert calls == []


async def test_a_busy_geocoder_is_not_queued_behind(monkeypatch):
    """Its policy is one request a second. A search box must not wait on that:
    the offline list answers and the screen is told to ask again."""
    calls = _stub_geocoder(monkeypatch, [_osm_row("Kawangware", -1.2785, 36.7516)])
    geo_data._places_in_flight[0] = True
    r = await geo_data.search_places("Kawangware")
    assert r["remote"] == "throttled"
    assert r["places"] == [] and calls == []
    geo_data._places_in_flight[0] = False
    r = await geo_data.search_places("Kawangware")
    assert r["remote"] == "ok" and len(r["places"]) == 1


async def test_a_search_needs_two_characters(client, member):
    r = await client.post("/api/geo/places", json={"query": "K"}, headers=member)
    assert r.status_code == 422


async def test_a_geocoder_row_without_coordinates_is_dropped(client, member, monkeypatch):
    _stub_geocoder(monkeypatch, [
        {"lat": "not-a-number", "lon": "36.7", "name": "Broken", "address": {}},
        {"lat": "200", "lon": "36.7", "name": "Off the world", "address": {}},
        _osm_row("Kawangware", -1.2785, 36.7516),
    ])
    r = await client.post("/api/geo/places", json={"query": "Kawangware"}, headers=member)
    assert [p["label"] for p in r.json()["places"]] == ["Kawangware, Nairobi"]


async def test_the_search_is_capped_at_twenty(client, member, monkeypatch):
    _stub_geocoder(monkeypatch, [])
    r = await client.post("/api/geo/places", json={"query": "Nairobi", "limit": 50}, headers=member)
    assert r.status_code == 422, "a screen cannot ask for the whole list"


# ── a pin gets a name ──────────────────────────────────────────────────────────

_REVERSE = {
    "display_name": "Mama Ngina Street, Nairobi Central, Nairobi, Nairobi County, Kenya",
    "address": {
        "road": "Mama Ngina Street", "suburb": "Nairobi Central", "city": "Nairobi",
        "county": "Nairobi", "state": "Nairobi", "country": "Kenya",
    },
}


async def test_a_pin_gets_a_readable_name_and_its_parts(client, member, monkeypatch):
    async def fake(lat, lng):
        return _REVERSE

    monkeypatch.setattr(geo_data, "_reverse_payload", fake)
    r = await client.post("/api/geo/reverse", json={"latitude": CBD[0], "longitude": CBD[1]},
                          headers=member)
    assert r.status_code == 200, r.text
    body = r.json()
    # The area, not the road in front of the person.
    assert body["label"] == "Nairobi Central, Nairobi"
    assert body["county"] == "Nairobi"
    assert body["town"] == "Nairobi"
    assert body["estate"] == "Nairobi Central"
    assert body["street"] == "Mama Ngina Street"
    assert body["country"] == "Kenya"
    assert body["source"] == "osm", "the geocoder answered, so the answer is the geocoder's"


async def test_impossible_coordinates_are_refused_before_any_lookup(client, member, monkeypatch):
    async def boom(lat, lng):
        raise AssertionError("the geocoder must not be asked about a point off the world")

    monkeypatch.setattr(geo_data, "_reverse_payload", boom)
    for point in ({"latitude": 999, "longitude": 36.8}, {"latitude": -1.3, "longitude": -200}):
        r = await client.post("/api/geo/reverse", json=point, headers=member)
        assert r.status_code == 422


# A point with no gazetteer place within reach: the open Indian Ocean.
NOWHERE = {"latitude": -10.0, "longitude": 60.0}


async def test_a_geocoder_that_cannot_be_reached_is_a_503_not_a_404(client, member, monkeypatch):
    """Could not look is not the same as looked and found nothing, and the
    offline list has no name for the middle of the ocean either. The point
    stays the person's; only its name is missing."""
    async def down(lat, lng):
        raise GeoUnavailable("The reverse geocoder could not be reached")

    monkeypatch.setattr(geo_data, "_reverse_payload", down)
    r = await client.post("/api/geo/reverse", json=NOWHERE, headers=member)
    assert r.status_code == 503


async def test_a_point_the_geocoder_has_no_name_for_is_a_404(client, member, monkeypatch):
    async def blank(lat, lng):
        raise GeoError("Reverse geocoder returned no label")

    monkeypatch.setattr(geo_data, "_reverse_payload", blank)
    r = await client.post("/api/geo/reverse", json=NOWHERE, headers=member)
    assert r.status_code == 404


# ── the offline list names a pin when OpenStreetMap cannot ────────────────────

@pytest.mark.parametrize("point,town,county", [
    (CBD, "Nairobi", "Nairobi"),
    (KISUMU, "Kisumu", "Kisumu"),
    (KITENGELA, "Kitengela", "Kajiado"),
])
async def test_a_pin_is_named_from_the_offline_list_when_the_geocoder_is_down(
        client, member, monkeypatch, point, town, county):
    """Naming a pin must not depend on a public service being reachable. The
    list knows counties and towns, so that is what it says — and it says where
    the answer came from instead of pretending to know the street."""
    async def down(lat, lng):
        raise GeoUnavailable("The reverse geocoder could not be reached")

    monkeypatch.setattr(geo_data, "_reverse_payload", down)
    r = await client.post("/api/geo/reverse", json={"latitude": point[0], "longitude": point[1]},
                          headers=member)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["source"] == "gazetteer"
    assert body["town"] == town and body["county"] == county
    assert body["street"] is None, "the offline list does not know streets"
    assert town in body["label"]
    assert body["distance_km"] is not None


async def test_the_offline_name_is_the_town_not_the_hamlet_next_door():
    """Kisumu's centre is 1.4 km from the county row and 16 km from a small
    town across the county line. The nearest row is not the answer; the town
    a person would say is."""
    answer = geo_data.offline_reverse(*KISUMU)
    assert answer["town"] == "Kisumu" and answer["county"] == "Kisumu"
    # A county centre is only the town for a point near it: Voi is 23 km from
    # the Taita-Taveta county centre and is still Voi.
    voi = geo_data.offline_reverse(-3.3960, 38.5560)
    assert voi["town"] == "Voi" and voi["county"] == "Taita-Taveta"
    assert geo_data.offline_reverse(-10.0, 60.0) is None
    assert geo_data.offline_reverse(None, None) is None


async def test_the_nearest_name_never_leaves_the_process(client, member, monkeypatch):
    """`/geo/nearest` is what a device fix asks for first. It must answer with
    the bundled list even when every geocoder on the internet is gone, because
    a fix that arrives unnamed on a bad connection is the exact failure this
    route exists to remove."""
    async def explode(*args, **kwargs):
        raise AssertionError("the nearest route must not use the network")

    monkeypatch.setattr(geo_data, "_reverse_payload", explode)
    monkeypatch.setattr(geo_data, "_fetch_nominatim", explode)
    monkeypatch.setattr(httpx, "AsyncClient", explode)

    r = await client.get("/api/geo/nearest",
                         params={"lat": KISUMU[0], "lng": KISUMU[1]}, headers=member)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["source"] == "gazetteer"
    assert body["town"] == "Kisumu" and body["county"] == "Kisumu"
    assert "Kisumu" in body["label"]
    assert body["street"] is None
    assert body["distance_km"] is not None


async def test_the_nearest_name_is_an_honest_null_for_a_point_it_does_not_know(client, member):
    r = await client.get("/api/geo/nearest", params={"lat": -10.0, "lng": 60.0}, headers=member)
    assert r.status_code == 200, r.text
    assert r.json()["label"] is None
    assert r.json()["source"] == "gazetteer"


async def test_the_nearest_name_needs_a_real_point_and_a_signed_in_member(client, member):
    bad = await client.get("/api/geo/nearest", params={"lat": 91, "lng": 36}, headers=member)
    assert bad.status_code == 422
    missing = await client.get("/api/geo/nearest", params={"lat": KISUMU[0]})
    assert missing.status_code in (401, 422)


async def test_the_nearest_route_answers_the_same_as_the_offline_helper(client, member):
    for point in (KISUMU, CBD, KITENGELA):
        r = await client.get("/api/geo/nearest", params={"lat": point[0], "lng": point[1]},
                             headers=member)
        assert r.json() == geo_data.offline_reverse(*point)


async def test_an_unreachable_geocoder_never_reaches_the_person_as_a_500(client, member, monkeypatch):
    """The real failure is a connection error, not a tidy exception. Both
    geocoding endpoints have to survive it."""
    async def no_route(*args, **kwargs):
        raise httpx.ConnectError("no route to host")

    monkeypatch.setattr(httpx.AsyncClient, "get", no_route)
    reverse = await client.post("/api/geo/reverse", json=NOWHERE, headers=member)
    assert reverse.status_code == 503, reverse.text
    named = await client.post("/api/geo/reverse", json={"latitude": CBD[0], "longitude": CBD[1]},
                              headers=member)
    assert named.status_code == 200 and named.json()["source"] == "gazetteer", named.text
    forward = await client.post("/api/geo/geocode", json={"query": "Kisumu"}, headers=member)
    assert forward.status_code == 200, forward.text
    assert forward.json()["source"] == "gazetteer", "the offline list answers for a county or town"
    unknown = await client.post("/api/geo/geocode", json={"query": "Atlantis XYZ"}, headers=member)
    assert unknown.status_code == 503, unknown.text
    # The place search still answers, from the offline list, and says why the
    # streets are missing.
    places = await client.post("/api/geo/places", json={"query": "Kisumu"}, headers=member)
    assert places.status_code == 200
    assert places.json()["remote"] == "unavailable"
    assert any(p["label"] == "Kisumu" for p in places.json()["places"])


async def test_the_street_label_still_works_for_the_hex_tracer(monkeypatch):
    """`reverse_geocode` is what the background hex tracer calls. It keeps its
    road-level answer; only the screen-facing helper is area-level."""
    async def fake(lat, lng):
        return _REVERSE

    monkeypatch.setattr(geo_data, "_reverse_payload", fake)
    assert await geo_data.reverse_geocode(CBD[0], CBD[1]) == "Nairobi Central, Mama Ngina Street"


# ── the shapes OpenStreetMap really sends ─────────────────────────────────────
#
# These rows are the live service's own answers (Nominatim jsonv2, fetched on
# 2026-12-03), trimmed to the fields the parser reads. Each one broke a
# reasonable assumption: the county is in `state`, `city` can be a ward, and a
# road's address type is its road class.

_LIVE_ROWS = {
    "Kitengela": {
        "lat": "-1.4745409", "lon": "36.9589935", "name": "Kitengela", "addresstype": "town",
        "class": "place", "type": "town",
        "display_name": "Kitengela, Oloosirkon/Sholinke ward, Kajiado East, Kajiado County, Kenya",
        "address": {"town": "Kitengela", "city": "Oloosirkon/Sholinke ward", "county": "Kajiado East",
                    "state": "Kajiado County", "country": "Kenya"},
    },
    "Moi Avenue Nairobi": {
        "lat": "-1.2850010", "lon": "36.8252736", "name": "Moi Avenue", "addresstype": "secondary",
        "class": "highway", "type": "secondary",
        "display_name": "Moi Avenue, City Square sublocation, Starehe location, CBD division, Starehe, Nairobi, Nairobi County, 40204, Kenya",
        "address": {"road": "Moi Avenue", "city_block": "City Square sublocation",
                    "neighbourhood": "Starehe location", "suburb": "CBD division",
                    "city_district": "Starehe", "city": "Nairobi", "state": "Nairobi County",
                    "postcode": "40204", "country": "Kenya"},
    },
    "Kondele Kisumu": {
        "lat": "-0.0824366", "lon": "34.7738438", "name": "Kondele", "addresstype": "quarter",
        "class": "place", "type": "quarter",
        "display_name": "Kondele, Nyawita sublocation, Kisumu Central, Kisumu, City of Kisumu, Kisumu County, 40103, Kenya",
        "address": {"quarter": "Kondele", "suburb": "Nyawita sublocation", "city_district": "Kisumu Central",
                    "city": "Kisumu", "municipality": "City of Kisumu", "state": "Kisumu County",
                    "postcode": "40103", "country": "Kenya"},
    },
    "Kenyatta International Convention Centre": {
        "lat": "-1.2885254", "lon": "36.8234290", "name": "Kenyatta International Convention Centre",
        "addresstype": "building", "class": "building", "type": "yes",
        "display_name": "Kenyatta International Convention Centre, Harambee Avenue, Central Business District, Starehe location, CBD division, Starehe, Nairobi, Nairobi County, 00200, Kenya",
        "address": {"building": "Kenyatta International Convention Centre", "road": "Harambee Avenue",
                    "commercial": "Central Business District", "neighbourhood": "Starehe location",
                    "suburb": "CBD division", "city_district": "Starehe", "city": "Nairobi",
                    "state": "Nairobi County", "postcode": "00200", "country": "Kenya"},
    },
}


async def test_a_live_row_names_its_county_town_and_estate(client, member, monkeypatch):
    _stub_geocoder(monkeypatch, [_LIVE_ROWS["Kitengela"]])
    body = (await client.post("/api/geo/places", json={"query": "Kitengela"}, headers=member)).json()
    row = body["places"][0]
    # The offline row keeps its own readable parts; the geocoder's surveyed
    # coordinates are merged into it.
    assert row["source"] == "gazetteer+osm"
    assert (row["latitude"], row["longitude"]) == (-1.4745409, 36.9589935)
    assert row["town"] == "Kitengela" and row["county"] == "Kajiado"


@pytest.mark.parametrize("query,kind,label,county,town,estate,street", [
    ("Moi Avenue Nairobi", "street", "Moi Avenue, Nairobi, Nairobi County",
     "Nairobi County", "Nairobi", "Starehe", "Moi Avenue"),
    ("Kondele Kisumu", "estate", "Kondele, Kisumu, Kisumu County",
     "Kisumu County", "Kisumu", "Kondele", None),
    ("Kenyatta International Convention Centre", "landmark",
     "Kenyatta International Convention Centre, Nairobi, Nairobi County",
     "Nairobi County", "Nairobi", "Starehe", "Harambee Avenue"),
])
async def test_a_street_a_landmark_and_an_estate_are_told_apart(
        client, member, monkeypatch, query, kind, label, county, town, estate, street):
    _stub_geocoder(monkeypatch, [_LIVE_ROWS[query]])
    body = (await client.post("/api/geo/places", json={"query": query}, headers=member)).json()
    row = body["places"][0]
    assert row["source"] == "osm" and row["kind"] == kind
    # A road is a street, not a landmark; a building is a landmark.
    assert row["label"] == label, "an administrative unit is not part of a place's name"
    # The county is in `state`; `county` is the sub-county. A ward in `city`
    # is not the town, and "City of Kisumu" is Kisumu.
    assert (row["county"], row["town"], row["estate"], row["street"]) == (county, town, estate, street)


async def test_a_live_reverse_answer_fills_the_same_parts(monkeypatch):
    async def fake(lat, lng):
        return {
            "display_name": "Jomo Kenyatta Highway, Tom Mboya Estate, Nyawita sublocation, Shauri Moyo Kaloleni Ward, Kisumu, City of Kisumu, Kisumu County, 40100, Kenya",
            "address": {"road": "Jomo Kenyatta Highway", "quarter": "Tom Mboya Estate",
                        "suburb": "Nyawita sublocation", "city_district": "Shauri Moyo Kaloleni Ward",
                        "city": "Kisumu", "municipality": "City of Kisumu", "state": "Kisumu County",
                        "postcode": "40100", "country": "Kenya"},
        }

    monkeypatch.setattr(geo_data, "_reverse_payload", fake)
    details = await geo_data.reverse_details(KISUMU[0], KISUMU[1])
    assert details["source"] == "osm"
    assert details["label"] == "Tom Mboya Estate, Kisumu"
    assert (details["county"], details["town"], details["estate"], details["street"]) == (
        "Kisumu County", "Kisumu", "Tom Mboya Estate", "Jomo Kenyatta Highway")


# ── the device fix is not the search location ──────────────────────────────────

async def test_recording_a_device_fix_does_not_move_the_search(client, member):
    before = (await client.get("/api/outside/location", headers=member)).json()
    r = await client.put("/api/outside/location", headers=member, json={
        "current_latitude": CBD[0], "current_longitude": CBD[1],
        "current_accuracy_m": 18, "current_label": "Nairobi Central, Nairobi",
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["current_latitude"] == CBD[0]
    assert body["current_accuracy_m"] == 18
    assert body["current_label"] == "Nairobi Central, Nairobi"
    assert body["current_at"]
    # The search location is exactly what it was: nothing.
    assert body["selected_latitude"] is None and body["selected_longitude"] is None
    assert body["selected_source"] == "unset"
    assert body["source"] == before["source"]
    assert (body["lat"], body["lng"]) == (before["lat"], before["lng"])


async def test_a_chosen_area_survives_a_new_device_fix(client, member):
    await client.put("/api/outside/location", headers=member, json={
        "selected_latitude": KITENGELA[0], "selected_longitude": KITENGELA[1],
        "selected_label": "Kitengela", "selected_source": "manual", "search_radius_km": 15,
    })
    await client.put("/api/outside/location", headers=member, json={
        "current_latitude": CBD[0], "current_longitude": CBD[1], "current_accuracy_m": 12,
    })
    body = (await client.get("/api/outside/location", headers=member)).json()
    assert (body["lat"], body["lng"]) == KITENGELA
    assert body["label"] == "Kitengela"
    assert body["source"] == "manual"
    assert body["radius_km"] == 15
    assert (body["current_latitude"], body["current_longitude"]) == CBD
    # …and the feed looks around Kitengela, not around the device.
    feed = (await client.get("/api/outside/feed", headers=member)).json()
    assert (feed["center"]["lat"], feed["center"]["lng"]) == KITENGELA
    assert feed["center"]["source"] == "manual"


async def test_choosing_gps_as_the_search_location_is_a_deliberate_act(client, member):
    r = await client.put("/api/outside/location", headers=member, json={
        "selected_latitude": CBD[0], "selected_longitude": CBD[1],
        "selected_label": "Nairobi Central, Nairobi", "selected_source": "gps",
    })
    assert r.json()["source"] == "gps"
    assert r.json()["selected_source"] == "gps"


async def test_changing_the_radius_touches_neither_point(client, member):
    await client.put("/api/outside/location", headers=member, json={
        "selected_latitude": KITENGELA[0], "selected_longitude": KITENGELA[1],
        "selected_label": "Kitengela", "search_radius_km": 3,
    })
    await client.put("/api/outside/location", headers=member, json={
        "current_latitude": CBD[0], "current_longitude": CBD[1],
    })
    r = await client.put("/api/outside/location", headers=member, json={"search_radius_km": 50})
    body = r.json()
    assert body["radius_km"] == 50 and body["search_radius_km"] == 50
    assert (body["selected_latitude"], body["selected_longitude"]) == KITENGELA
    assert (body["current_latitude"], body["current_longitude"]) == CBD


async def test_the_two_points_can_be_cleared_separately(client, member):
    await client.put("/api/outside/location", headers=member, json={
        "selected_latitude": KITENGELA[0], "selected_longitude": KITENGELA[1],
        "selected_label": "Kitengela",
        "current_latitude": CBD[0], "current_longitude": CBD[1],
    })
    r = await client.put("/api/outside/location", headers=member, json={
        "selected_latitude": None, "selected_longitude": None,
    })
    body = r.json()
    assert body["selected_latitude"] is None and body["selected_source"] == "unset"
    assert body["source"] in ("vendor_profile", "market_zone", "unset")
    assert (body["current_latitude"], body["current_longitude"]) == CBD, "the device fix is kept"
    r = await client.put("/api/outside/location", headers=member, json={
        "current_latitude": None, "current_longitude": None,
    })
    assert r.json()["current_latitude"] is None
    assert r.json()["current_at"] is None


@pytest.mark.parametrize("body", [
    {"selected_latitude": KITENGELA[0]},                       # half a point
    {"current_longitude": CBD[1]},
    {"selected_latitude": 120, "selected_longitude": 36.9},    # off the world
    {"current_latitude": -1.3, "current_longitude": 999},
    {"selected_source": "somewhere_else"},
    {"layer": "galaxy"},
    {"search_radius_km": 0.1},
    {"current_accuracy_m": -5},
    # The same thing under both names: there is one answer, not two.
    {"label": "Kitengela", "selected_label": "Kitengela"},
])
async def test_a_location_write_that_is_not_a_location_is_refused(client, member, body):
    r = await client.put("/api/outside/location", headers=member, json=body)
    assert r.status_code == 422, r.text


async def test_an_older_client_still_works(client, member):
    """The previous contract — one point, called `label`/`geo_lat`/`geo_lng`/
    `source`/`radius_km` — keeps working and now lands in the search
    location, not in the device fix."""
    r = await client.put("/api/outside/location", headers=member, json={
        "label": "Kondele, Kisumu", "geo_lat": KISUMU[0], "geo_lng": KISUMU[1],
        "source": "manual", "radius_km": 5, "layer": "neighbourhood",
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["source"] == "manual"
    assert body["radius_km"] == 5
    assert body["layer"] == "neighbourhood"
    assert (body["selected_latitude"], body["selected_longitude"]) == KISUMU
    assert body["current_latitude"] is None
    assert body["h3"]["r9"] == h3_geo.cell(*KISUMU)


async def test_a_point_passed_to_the_feed_is_for_that_request_only(client, member):
    await client.put("/api/outside/location", headers=member, json={
        "selected_latitude": KISUMU[0], "selected_longitude": KISUMU[1],
        "selected_label": "Kisumu", "search_radius_km": 15,
    })
    feed = (await client.get("/api/outside/feed", headers=member, params={
        "lat": KITENGELA[0], "lng": KITENGELA[1], "radius_km": 50,
        "label": "Kitengela",
    })).json()
    assert feed["center"]["source"] == "request"
    assert (feed["center"]["lat"], feed["center"]["lng"]) == KITENGELA
    assert feed["location"]["label"] == "Kitengela", "a point is named by the caller or not at all"
    saved = (await client.get("/api/outside/location", headers=member)).json()
    assert (saved["lat"], saved["lng"]) == KISUMU, "a link must not replace the saved area"


async def test_half_a_point_on_the_query_string_is_refused(client, member):
    r = await client.get("/api/outside/feed", headers=member, params={"lat": KISUMU[0]})
    assert r.status_code == 422
    r = await client.get("/api/outside/feed", headers=member,
                         params={"lat": 999, "lng": 36.8})
    assert r.status_code == 422


# ── a card carries a distance, not a door ─────────────────────────────────────

async def test_no_feed_card_carries_an_exact_point(client, member, other):
    """A card carries an area — the centre of a ~1.1 km grid square, the same
    approximation the ledger publishes for homesteads — and never the point
    that was stored. The distance is computed on the server and is exact."""
    made = await client.post("/api/outside/content", headers=member, json={
        "content_type": "post", "title": "Tomatoes at the corner stall",
        "body": "Fresh tomatoes at the corner stall until about four",
        "location": "Kisumu central", "geo_lat": NEAR[0], "geo_lng": NEAR[1],
    })
    assert made.status_code == 201, made.text
    r = await client.get("/api/outside/feed", headers=other, params={
        "kinds": "post", "lat": KISUMU[0], "lng": KISUMU[1], "radius_km": 15, "limit": 50,
    })
    items = r.json()["items"]
    card = next(i for i in items if i["id"] == made.json()["id"])
    assert (card["geo_lat"], card["geo_lng"]) == (round(NEAR[0], 2), round(NEAR[1], 2))
    assert (card["geo_lat"], card["geo_lng"]) != NEAR
    assert card["distance_km"] is not None and card["distance_km"] < 1
    for item in items:
        if item["geo_lat"] is None:
            continue
        assert item["geo_lat"] == round(item["geo_lat"], 2), "more than two decimals is a door"
        assert item["geo_lng"] == round(item["geo_lng"], 2)


async def test_a_person_card_carries_no_point_at_all(client, member, other):
    """Someone's own area is theirs to share. The person card has always said
    so, and the search location is no exception to it."""
    # A person is listed once they have said what they do; the fixture account
    # shares a niche with the viewer, so that is all it takes here.
    await client.put("/api/vendors/me", headers=member, json={
        "business_description": "Fresh produce around Kisumu central, delivered.",
    })
    me = (await client.get("/api/vendors/me", headers=member)).json()["id"]
    r = await client.get("/api/outside/feed", headers=other, params={
        "kinds": "person", "lat": KISUMU[0], "lng": KISUMU[1], "radius_km": 50, "limit": 50,
    })
    people = r.json()["items"]
    assert any(p["id"] == me for p in people), "the fixture account is discoverable"
    for person in people:
        assert person["geo_lat"] is None and person["geo_lng"] is None


async def test_a_vendor_card_says_where_they_are_without_a_pin(client, member, other):
    await client.put("/api/vendors/me", headers=member, json={
        "county": "Kisumu", "town": "Kisumu", "estate": "Kondele",
        "physical_location": "", "service_radius_km": 5,
    })
    made = await client.post("/api/outside/content", headers=member, json={
        "content_type": "post", "title": "A service with no typed address",
        "body": "Repairs done while you wait, ask for the price list",
        "geo_lat": NEAR[0], "geo_lng": NEAR[1],
    })
    r = await client.get("/api/outside/feed", headers=other, params={
        "kinds": "post", "lat": KISUMU[0], "lng": KISUMU[1], "radius_km": 15, "limit": 50,
    })
    card = next(i for i in r.json()["items"] if i["id"] == made.json()["id"])
    assert card["location"] == "Kondele, Kisumu"
    assert card["owner"]["county"] == "Kisumu"
    assert card["owner"]["estate"] == "Kondele"
    assert card["owner"]["service_radius_km"] == 5
    assert card["covers_point"] is True
    assert (card["geo_lat"], card["geo_lng"]) == (round(NEAR[0], 2), round(NEAR[1], 2))


async def test_a_card_says_when_a_vendor_does_not_reach_the_search_point(client, member, other):
    await client.put("/api/vendors/me", headers=member, json={"service_radius_km": 0.5})
    made = await client.post("/api/outside/content", headers=member, json={
        "content_type": "post", "title": "Far away and not travelling",
        "body": "Only serving the estate around the workshop, no deliveries",
        "geo_lat": FAR[0], "geo_lng": FAR[1],
    })
    r = await client.get("/api/outside/feed", headers=other, params={
        "kinds": "post", "lat": KISUMU[0], "lng": KISUMU[1], "radius_km": 50, "limit": 50,
    })
    card = next(i for i in r.json()["items"] if i["id"] == made.json()["id"])
    assert card["distance_km"] > 20
    assert card["covers_point"] is False


# ── where a business is ────────────────────────────────────────────────────────

async def test_a_vendor_can_state_county_town_estate_and_reach(client, member):
    r = await client.put("/api/vendors/me", headers=member, json={
        "county": "Kajiado", "town": "Kitengela", "estate": "Kajiado County",
        "service_radius_km": 25,
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["county"], body["town"], body["estate"]) == ("Kajiado", "Kitengela", "Kajiado County")
    assert body["service_radius_km"] == 25
    again = (await client.get("/api/vendors/me", headers=member)).json()
    assert again["county"] == "Kajiado" and again["service_radius_km"] == 25


async def test_an_empty_field_clears_it_and_a_zero_radius_says_nothing(client, member):
    await client.put("/api/vendors/me", headers=member, json={
        "county": "Kajiado", "town": "Kitengela", "estate": "Kajiado County",
        "service_radius_km": 25,
    })
    r = await client.put("/api/vendors/me", headers=member, json={
        "town": "  ", "service_radius_km": 0,
    })
    assert r.status_code == 200, r.text
    assert r.json()["town"] is None
    assert r.json()["service_radius_km"] is None
    assert r.json()["county"] == "Kajiado", "a field that was not sent is left alone"


@pytest.mark.parametrize("body", [
    {"service_radius_km": 0.2},
    {"service_radius_km": 500},
    {"geo_lat": -1.3},                       # half a point
    {"geo_lat": 999, "geo_lng": 36.8},       # off the world
    {"county": "x" * 101},
])
async def test_a_vendor_location_that_is_not_a_location_is_refused(client, member, body):
    r = await client.put("/api/vendors/me", headers=member, json=body)
    assert r.status_code == 422, r.text


async def test_signup_can_state_the_place_too(client):
    suffix = uuid.uuid4().hex[:8]
    r = await client.post("/api/auth/register", json={
        "business_name": f"Signup {suffix[:4]}", "vendor_handle": f"loc_{suffix}",
        "email": f"loc_{suffix}@example.com", "password": PASSWORD,
        "business_categories": ["groceries"], "county": "Kisumu", "town": "Kisumu",
        "estate": "Kondele", "service_radius_km": 10,
    })
    assert r.status_code == 201, r.text
    me = (await client.get("/api/vendors/me", headers={
        "Authorization": f"Bearer {r.json()['access_token']}"})).json()
    assert me["estate"] == "Kondele" and me["service_radius_km"] == 10


# ── the map does not draw a door that is hidden ────────────────────────────────

async def _place_vendor(handle, lat, lng, hidden):
    async with async_session() as db:
        vendor = Vendor(
            business_name=f"Map {handle}", vendor_handle=handle,
            email=f"{handle}@example.com", password_hash="x",
            business_categories=["groceries"], geo_lat=lat, geo_lng=lng,
            hide_exact_location=hidden, county="Nairobi", town="Nairobi",
            physical_location="Nairobi CBD",
        )
        db.add(vendor)
        await db.commit()
        return str(vendor.id)


async def test_a_hidden_vendor_is_drawn_in_their_neighbourhood_not_on_their_door(client, member):
    suffix = uuid.uuid4().hex[:8]
    hidden = await _place_vendor(f"hidden_{suffix}", CBD[0] + 0.0004, CBD[1] + 0.0003, True)
    exact = await _place_vendor(f"exact_{suffix}", CBD[0] - 0.0004, CBD[1] - 0.0003, False)
    r = await client.get("/api/map/viewport", headers=member, params={
        "bbox": "36.8000,-1.3000,36.8400,-1.2700", "zoom": 14, "kind": "vendors", "limit": 100,
    })
    assert r.status_code == 200, r.text
    points = {p["id"]: p for p in r.json()["points"]}
    assert hidden in points and exact in points

    moved = points[hidden]
    assert moved["approximate"] is True
    assert (moved["lat"], moved["lng"]) != (CBD[0] + 0.0004, CBD[1] + 0.0003)
    centre = h3_geo.cell_center(h3_geo.cell(CBD[0] + 0.0004, CBD[1] + 0.0003, h3_geo.WARD_RES))
    assert (moved["lat"], moved["lng"]) == (round(centre[0], 6), round(centre[1], 6))
    # Still in the neighbourhood: a pin nobody can act on is not a pin.
    assert abs(moved["lat"] - CBD[0]) < 0.01 and abs(moved["lng"] - CBD[1]) < 0.01

    shown = points[exact]
    assert shown["approximate"] is False
    assert (shown["lat"], shown["lng"]) == (CBD[0] - 0.0004, CBD[1] - 0.0003)


async def test_a_cluster_of_one_hidden_vendor_is_not_their_door(client, member):
    """At low zoom the map answers with clusters. A cluster holding exactly one
    vendor used to be that vendor's door, which is the same leak one zoom
    level down. Somewhere no other test seeds, so the cell holds one row."""
    suffix = uuid.uuid4().hex[:8]
    alone = (10.5004, 40.0003)
    await _place_vendor(f"alone_{suffix}", alone[0], alone[1], True)
    r = await client.get("/api/map/viewport", headers=member, params={
        "bbox": "39.5000,10.0000,40.5000,11.0000", "zoom": 9, "kind": "vendors", "limit": 100,
    })
    assert r.status_code == 200, r.text
    clusters = r.json()["clusters"]
    assert len(clusters) == 1, "the seeded vendor must be on the map at low zoom"
    cluster = clusters[0]
    assert cluster["count"] == 1
    assert (cluster["lat"], cluster["lng"]) != alone
    assert cluster["approximate"] is True
    assert abs(cluster["lat"] - alone[0]) < 0.01 and abs(cluster["lng"] - alone[1]) < 0.01


async def test_the_detail_sheet_hides_the_door_too(client, member):
    suffix = uuid.uuid4().hex[:8]
    hidden = await _place_vendor(f"sheet_{suffix}", CBD[0] + 0.0004, CBD[1] + 0.0003, True)
    r = await client.get(f"/api/map/vendors/{hidden}", headers=member)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["approximate"] is True
    assert (body["lat"], body["lng"]) != (CBD[0] + 0.0004, CBD[1] + 0.0003)
    assert body["county"] == "Nairobi"


async def test_a_vendor_without_a_pin_has_no_pin():
    assert mv.vendor_pin(None, None, hidden=True) == (None, None, False)
