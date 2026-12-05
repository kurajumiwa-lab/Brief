"""One location rule, checked on every surface that used to have its own.

The defect this file pins: the map hid a door, the feed rounded it, and the
courier planner, the league call-ups, the tool/event listings and the nearby
doors shipped the stored point to anybody who asked. A person's coordinates
were only as private as the least careful screen they appeared on.

Each test states who is asking and what they are entitled to:

  * the owner and a counterparty the workflow authorises get the exact point;
  * everyone else gets an area (or a neighbourhood when the owner hid their
    door), plus the address, the phone and the tracking number stay behind;
  * open data (OSM places, market-zone centres) is public and stays exact.

The last section covers people: a half-written page no longer hides someone
who has a verified phone number, a checked credential or a real track record.
"""

import uuid
from datetime import datetime, timedelta

import pytest
from sqlalchemy import select, update

from app.database import async_session
from app.models.credential import VendorCredential
from app.models.vendor import Vendor, VendorRole, vendor_connections
from app.services import h3_geo, location_privacy as lp

pytestmark = pytest.mark.asyncio

PASSWORD = "Correct-horse-9"
CBD = (-1.2867, 36.8172)
DEPOT = (-1.2921, 36.8219)
STOP_A = (-1.30037, 36.80041)
STOP_B = (-1.35062, 36.90053)
STOP_C = (-1.25071, 36.95089)


_HANDLES: dict = {}


async def _vendor(client, tag, *, geo=None, categories=("groceries",), location="Nairobi CBD", **columns):
    """Register an account and set the columns signup does not take.

    `geo` and `columns` are written straight to the row: a pin is set through
    the location picker, never at signup, and the tests here need accounts at
    known points.
    """
    suffix = uuid.uuid4().hex[:8]
    handle = f"{tag}_{suffix}"
    r = await client.post("/api/auth/register", json={
        "business_name": f"{tag.title()} {suffix[:4]}", "vendor_handle": handle,
        "email": f"{handle}@example.com", "password": PASSWORD,
        "business_categories": list(categories), "physical_location": location,
    })
    assert r.status_code == 201, r.text
    body = r.json()
    _HANDLES[body["vendor_id"]] = handle
    if geo is not None:
        columns.update(geo_lat=geo[0], geo_lng=geo[1])
    if columns:
        await _set(body["vendor_id"], **columns)
    return body["vendor_id"], {"Authorization": f"Bearer {body['access_token']}"}


async def _headers_of(client, vendor_id):
    """Sign in as an account that already exists."""
    r = await client.post("/api/auth/login", data={
        "username": _HANDLES[vendor_id], "password": PASSWORD})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _me(client, headers):
    return (await client.get("/api/vendors/me", headers=headers)).json()


async def _set(vendor_id, **values):
    async with async_session() as db:
        await db.execute(update(Vendor).where(Vendor.id == uuid.UUID(vendor_id)).values(**values))
        await db.commit()


def _ward_centre(lat, lng):
    return h3_geo.cell_center(h3_geo.cell(lat, lng, h3_geo.WARD_RES))


def _km(lat1, lng1, lat2, lng2, digits=2):
    """Great-circle kilometres, rounded the way the surface rounds them.

    `routing.haversine_km` keeps three decimals and the routes round the
    result again for display, so a test that wants the exact number has to do
    both steps.
    """
    import math
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    km = 2 * 6371.0 * math.asin(math.sqrt(h))
    return km if digits is None else round(round(km, 3), digits)


# ── the rule itself ───────────────────────────────────────────────────────────

def test_the_levels_are_what_they_say():
    lat, lng = -1.28673456, 36.81723456
    assert lp.exact_point(lat, lng) == (round(lat, 6), round(lng, 6))
    assert lp.area_point(lat, lng) == (round(lat, 2), round(lng, 2))
    centre = _ward_centre(lat, lng)
    assert lp.neighbourhood_point(lat, lng) == (round(centre[0], 6), round(centre[1], 6))
    # A neighbourhood point is never the door, and it is the same every time.
    assert lp.neighbourhood_point(lat, lng) != lp.exact_point(lat, lng)
    assert lp.neighbourhood_point(lat, lng) == lp.neighbourhood_point(lat + 0.0001, lng)
    assert lp.generalise(lat, lng, lp.NONE) == (None, None)


@pytest.mark.parametrize("point", [(None, None), (None, 36.8), (91, 36.8), ("x", 1)])
def test_a_point_that_is_not_a_point_stays_missing(point):
    assert lp.point_for(*point) == (None, None, False)
    assert lp.vendor_point(*point, hidden=True) == (None, None, False)
    assert lp.area_point(*point) == (None, None)


def test_point_for_moves_everyone_who_is_not_authorised():
    lat, lng = -1.28673456, 36.81723456
    assert lp.point_for(lat, lng, authorised=True) == (round(lat, 6), round(lng, 6), False)
    assert lp.point_for(lat, lng, hidden=True) == (*lp.neighbourhood_point(lat, lng), True)
    assert lp.point_for(lat, lng) == (round(lat, 2), round(lng, 2), True)
    # A vendor who switched hiding off publishes their pin; the owner still
    # sees their own point when hiding is on.
    assert lp.vendor_point(lat, lng, hidden=False) == (round(lat, 6), round(lng, 6), False)
    assert lp.vendor_point(lat, lng, hidden=True) == (*lp.neighbourhood_point(lat, lng), True)
    assert lp.vendor_point(lat, lng, hidden=True, authorised=True) == (round(lat, 6), round(lng, 6), False)
    assert lp.is_exact(*lp.area_point(lat, lng)[:2], lat, lng) is False
    assert lp.is_exact(*lp.exact_point(lat, lng), lat, lng) is True


def test_the_old_helpers_are_the_same_rule():
    from app.modules.ledger.privacy import public_coordinates
    from app.modules.outside.feed import _card_point
    from app.services import map_viewport as mv

    lat, lng = -1.28673456, 36.81723456
    assert mv.vendor_pin(lat, lng, hidden=True) == (*lp.neighbourhood_point(lat, lng), True)
    assert mv.vendor_pin(lat, lng, hidden=False) == (round(lat, 6), round(lng, 6), False)
    assert mv.vendor_pin(None, None, hidden=True) == (None, None, False)
    assert _card_point(lat, lng, "post") == lp.area_point(lat, lng)
    assert _card_point(lat, lng, "person") == (None, None)
    assert public_coordinates(lat, lng, "approximate") == lp.area_point(lat, lng)
    assert public_coordinates(lat, lng, "exact") == lp.exact_point(lat, lng)
    assert public_coordinates(lat, lng, "none") == (None, None)


# ── courier routes: a shared run is not a shared address book ─────────────────

async def _courier_run(client):
    courier_id, courier = await _vendor(client, "courier", geo=DEPOT)
    sender_id, sender = await _vendor(client, "sender")
    receivers = []
    for tag, (lat, lng) in (("recv_a", STOP_A), ("recv_b", STOP_B), ("recv_c", STOP_C)):
        rid, headers = await _vendor(client, tag, geo=(lat, lng))
        receivers.append((rid, headers, (lat, lng)))
    r = await client.post("/api/tools/courier/register", headers=courier, json={
        "courier_name": "Boda Express", "coverage_areas": ["Nairobi"],
        "service_types": ["same_day"], "base_rate": 200,
    })
    assert r.status_code == 201, r.text
    reg_id = r.json()["courier_id"]
    for rid, _, _ in receivers:
        r = await client.post(f"/api/tools/couriers/{reg_id}/shipments", headers=sender, json={
            "receiver_vendor_id": rid, "origin": "Ngara", "destination": "Plot 12, Kondele",
            "weight_kg": 5,
        })
        assert r.status_code == 201, r.text
    r = await client.post(f"/api/tools/couriers/{reg_id}/routes/from-shipments", headers=courier)
    assert r.status_code == 201, r.text
    return r.json(), courier, sender, receivers


async def test_the_courier_who_runs_the_plan_sees_the_real_stops(client):
    plan, courier, _, _ = await _courier_run(client)
    assert plan["start"]["lat"] == DEPOT[0] and plan["start"]["lng"] == DEPOT[1]
    assert plan["start"]["approximate"] is False
    exact = {(round(s["lat"], 4), round(s["lng"], 4)) for s in plan["stops"]}
    assert exact == {(round(p[0], 4), round(p[1], 4)) for p in (STOP_A, STOP_B, STOP_C)}
    assert all(s["approximate"] is False and s["address"] and s["shipment_id"] for s in plan["stops"])


async def test_a_customer_on_the_run_sees_their_own_stop_and_nobody_elses_door(client):
    plan, _, _, receivers = await _courier_run(client)
    me_id, me, mine_point = receivers[0]
    r = await client.get(f"/api/tools/routes/{plan['id']}", headers=me)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["mine"] is False
    # The courier's depot is not the customer's business.
    assert (body["start"]["lat"], body["start"]["lng"]) == lp.area_point(*DEPOT)
    assert body["start"]["approximate"] is True

    mine = [s for s in body["stops"] if s["mine"]]
    assert len(mine) == 1
    assert (mine[0]["lat"], mine[0]["lng"]) == mine_point
    assert mine[0]["approximate"] is False and mine[0]["address"] and mine[0]["shipment_id"]

    others = [s for s in body["stops"] if not s["mine"]]
    assert len(others) == 2
    for stop in others:
        assert stop["approximate"] is True
        assert (stop["lat"], stop["lng"]) in {lp.area_point(*p) for p in (STOP_B, STOP_C)}
        assert stop["address"] is None, "another customer's address is not part of the run"
        assert stop["contact_phone"] is None
        assert stop["shipment_id"] is None
        assert stop["label"] == f"Stop {stop['sequence']}", "a tracking number is a key, not a label"
    # Not one stored door appears anywhere in the payload, and the destination
    # text is there exactly once: on the viewer's own stop.
    text = r.text
    for lat, lng in (STOP_B, STOP_C):
        assert str(lat) not in text and str(lng) not in text
    assert text.count("Plot 12") == 1


async def test_a_tracking_number_is_not_a_permission(client):
    plan, courier, sender, receivers = await _courier_run(client)
    _, _, _ = receivers
    stranger_id, stranger = await _vendor(client, "nosy")
    number = None
    r = await client.get("/api/tools/shipments", headers=sender, params={"role": "sent"})
    number = r.json()[0]["tracking_number"]
    assert (await client.get(f"/api/tools/shipments/track/{number}", headers=stranger)).status_code == 403
    assert (await client.get(f"/api/tools/shipments/track/{number}", headers=sender)).status_code == 200
    # The run itself still says a parcel is on it, without saying whose.
    r = await client.get("/api/tools/routes", headers=stranger, params={"role": "all"})
    assert r.json() == []
    assert (await client.get(f"/api/tools/routes/{plan['id']}", headers=stranger)).status_code == 403


# ── league call-ups: the job is public, the door is not ───────────────────────

async def test_a_call_up_gives_the_area_to_strangers_and_the_point_to_the_worker(client):
    client_id, client_h = await _vendor(client, "client")
    worker_id, worker = await _vendor(client, "worker")
    stranger_id, stranger = await _vendor(client, "browsing", geo=(CBD[0] + 0.01, CBD[1] + 0.01))
    r = await client.post("/api/squad/job-calls", headers=client_h, json={
        "title": "Deep clean a two-room flat", "task_type": "cleaning", "skill": "cleaner",
        "pay_kes": 1500, "location": "Kilimani", "geo_lat": CBD[0], "geo_lng": CBD[1],
    })
    assert r.status_code == 201, r.text
    call = r.json()
    assert (call["geo_lat"], call["geo_lng"]) == CBD and call["approximate"] is False

    listed = (await client.get("/api/squad/job-calls", headers=stranger)).json()["calls"]
    seen = next(c for c in listed if c["id"] == call["id"])
    assert (seen["geo_lat"], seen["geo_lng"]) == lp.area_point(*CBD)
    assert seen["approximate"] is True
    assert seen["distance_km"] is not None, "distance is computed on the real point, on the server"

    owned = (await client.get("/api/squad/job-calls", headers=client_h, params={"mine": True})).json()["calls"]
    assert next(c for c in owned if c["id"] == call["id"])["approximate"] is False

    # The worker who accepts has to get there. There is no HTTP route that
    # reads one call-up by id, so the rule is checked on the function every
    # such route would use.
    accepted = await client.post(f"/api/squad/job-calls/{call['id']}/accept", headers=worker)
    assert accepted.status_code == 201, accepted.text
    from app.models.hustle import HustleJobCall
    from app.routes.squad import _call_out, _contract_out

    async with async_session() as db:
        row = await db.get(HustleJobCall, uuid.UUID(call["id"]))
        worker_row = await db.get(Vendor, uuid.UUID(worker_id))
        as_worker = await _call_out(db, row, worker_row)
        as_stranger = await _call_out(db, row, await db.get(Vendor, uuid.UUID(stranger_id)))
    assert (as_worker["geo_lat"], as_worker["geo_lng"]) == CBD and as_worker["approximate"] is False
    assert (as_stranger["geo_lat"], as_stranger["geo_lng"]) == lp.area_point(*CBD)

    # …and the match itself carries it to the worker who has to get there.
    contract = (await client.get("/api/squad/me", headers=worker)).json()["active_contract"]
    assert contract["job_call_id"] == call["id"]
    assert (contract["geo_lat"], contract["geo_lng"]) == CBD
    assert contract["approximate"] is False
    # The client reads the same match through the confirm step; a third party
    # has no contract to read at all.
    from app.models.hustle import HustleContract

    async with async_session() as db:
        row = (await db.execute(select(HustleContract).where(
            HustleContract.job_call_id == uuid.UUID(call["id"])))).scalars().first()
        as_client = await _contract_out(db, row, await db.get(Vendor, uuid.UUID(client_id)))
    assert (as_client["geo_lat"], as_client["geo_lng"]) == CBD
    assert (await client.get("/api/squad/me", headers=stranger)).json()["active_contract"] is None


# ── listings: a tool or an event must not publish its owner's door ────────────

async def _tool_and_event(client, owner_id, owner_h, point):
    r = await client.post("/api/tools/list", headers=owner_h, json={
        "category": "warehouse", "title": "Dry store", "location": "Gikomba",
        "geo_lat": point[0], "geo_lng": point[1], "price_per_unit": 150, "price_unit": "per_day",
    })
    assert r.status_code == 201, r.text
    tool_id = r.json()["tool_id"]
    from app.models.events import Event

    start = datetime.utcnow() + timedelta(days=1)
    async with async_session() as db:
        event = Event(organizer_id=uuid.UUID(owner_id), title="Saturday market",
                      event_type="networking", start_date=start, end_date=start + timedelta(hours=4),
                      location="Kilimani", geo_lat=point[0], geo_lng=point[1], status="upcoming")
        db.add(event)
        await db.commit()
        event_id = str(event.id)
    return tool_id, event_id


def _rows(body, tool_id, event_id):
    """This test's own listing and event, wherever the shared database sorted them."""
    return (next(r for r in body["tools"] if r["id"] == tool_id),
            next(r for r in body["events"] if r["id"] == event_id))


async def test_a_listing_of_a_hidden_owner_is_a_neighbourhood_not_a_door(client):
    owner_id, owner_h = await _vendor(client, "host")
    await _set(owner_id, hide_exact_location=True)
    point = (CBD[0] + 0.0004, CBD[1] + 0.0003)
    tool_id, event_id = await _tool_and_event(client, owner_id, owner_h, point)
    _, viewer = await _vendor(client, "viewer")

    body = (await client.get("/api/geo/nearby", headers=viewer, params={
        "lat": CBD[0], "lng": CBD[1], "radius_km": 5,
    })).json()
    centre = _ward_centre(*point)
    for row in _rows(body, tool_id, event_id):
        assert (row["lat"], row["lng"]) == (round(centre[0], 6), round(centre[1], 6))
        assert row["approximate"] is True
        assert (row["lat"], row["lng"]) != point
    assert body["places"] == [] or all(p["source"] for p in body["places"])

    own = (await client.get("/api/geo/nearby", headers=owner_h, params={
        "lat": CBD[0], "lng": CBD[1], "radius_km": 5,
    })).json()
    for row in _rows(own, tool_id, event_id):
        assert (row["lat"], row["lng"]) == point and row["approximate"] is False


async def test_a_listing_of_a_visible_owner_is_still_an_area_for_strangers(client):
    owner_id, owner_h = await _vendor(client, "host_open")
    await _set(owner_id, hide_exact_location=False)
    point = (CBD[0] + 0.0004, CBD[1] + 0.0003)
    tool_id, event_id = await _tool_and_event(client, owner_id, owner_h, point)
    _, viewer = await _vendor(client, "viewer_open")
    body = (await client.get("/api/geo/nearby", headers=viewer, params={
        "lat": CBD[0], "lng": CBD[1], "radius_km": 5,
    })).json()
    for row in _rows(body, tool_id, event_id):
        assert (row["lat"], row["lng"]) == lp.area_point(*point)
        assert row["approximate"] is True


# ── nearby doors and the map's own sheet ─────────────────────────────────────

async def test_a_nearby_door_respects_the_same_switch(client):
    from app.models.stock import StockItem

    me_id, me = await _vendor(client, "door_me", geo=CBD)
    other_id, _ = await _vendor(client, "door_other")
    point = (CBD[0] + 0.0009, CBD[1] + 0.0007)
    await _set(other_id, geo_lat=point[0], geo_lng=point[1], front_door_visible=True,
               hide_exact_location=True)
    async with async_session() as db:
        db.add(StockItem(vendor_id=uuid.UUID(other_id), name="Tomatoes", category="produce",
                         quantity_in_stock=3, quantity_available=3, unit_of_measure="kg",
                         unit_price=100.0, visible_to_network=True))
        await db.commit()
    body = (await client.get("/api/nearby/front-doors", headers=me, params={"radius_km": 3})).json()
    door = next(d for d in body["front_doors"] if d["id"] == other_id)
    centre = _ward_centre(*point)
    assert (door["lat"], door["lng"]) == (round(centre[0], 6), round(centre[1], 6))
    assert door["approximate"] is True
    # The distance is measured to the pin above. A number measured to the
    # stored point would be a bearing on the door: move your own point, ask
    # again, and two circles cross on it.
    assert door["distance_km"] == _km(CBD[0], CBD[1], *centre)
    assert door["distance_km"] != _km(CBD[0], CBD[1], *point)


async def test_the_map_detail_sheet_gives_the_owner_their_own_point(client):
    me_id, me = await _vendor(client, "sheet_me", geo=CBD)
    await _set(me_id, hide_exact_location=True)
    _, viewer = await _vendor(client, "sheet_viewer")
    theirs = (await client.get(f"/api/map/vendors/{me_id}", headers=viewer)).json()
    assert theirs["approximate"] is True and (theirs["lat"], theirs["lng"]) != CBD
    mine = (await client.get(f"/api/map/vendors/{me_id}", headers=me)).json()
    assert mine["approximate"] is False and (mine["lat"], mine["lng"]) == CBD
    assert mine["is_me"] is True


async def test_the_map_config_is_never_cached_by_a_shared_cache(client):
    _, me = await _vendor(client, "cfg", geo=CBD)
    r = await client.get("/api/map/config", headers=me)
    assert r.status_code == 200
    assert r.headers["cache-control"] == "private, no-store"
    assert r.json()["viewer"] == {"lat": CBD[0], "lng": CBD[1]}, "your own point is yours"


# ── distances: measured to the point that is shown ───────────────────────────
#
# A rounded coordinate beside an exact distance is still the door. The origin of
# a distance is the viewer's own point, or one they chose, so a number computed
# from the stored point can be turned into a bearing: ask from here, ask from
# there, and the two circles cross on the real location. Every surface that
# reports `distance_km` therefore measures to the point it returns.

HIDDEN_POINT = (CBD[0] + 0.0041, CBD[1] + 0.0033)


async def test_standing_on_a_hidden_door_does_not_read_as_zero(client):
    _, me = await _vendor(client, "dist_me", geo=CBD)
    other_id, _ = await _vendor(client, "dist_other", geo=HIDDEN_POINT, hide_exact_location=True)
    centre = _ward_centre(*HIDDEN_POINT)

    # The caller chooses the origin, so they can stand exactly on the door
    # they are trying to find — and move around it.
    for origin in (HIDDEN_POINT, CBD, (CBD[0] + 0.02, CBD[1] - 0.03)):
        body = (await client.get("/api/geo/nearby", headers=me, params={
            "lat": origin[0], "lng": origin[1], "radius_km": 50})).json()
        row = next(v for v in body["vendors"] if v["id"] == other_id)
        assert row["approximate"] is True
        assert (row["lat"], row["lng"]) == (round(centre[0], 6), round(centre[1], 6))
        assert row["distance_km"] == _km(*origin, *centre)
    # From the door itself the old answer was 0.00 km; the new one is the
    # distance to the neighbourhood the door is shown in.
    assert row["distance_km"] > 0


async def test_the_detail_sheet_measures_to_the_pin_it_shows(client):
    _, me = await _vendor(client, "sheet_dist_me", geo=CBD)
    other_id, _ = await _vendor(client, "sheet_dist_other", geo=HIDDEN_POINT, hide_exact_location=True)
    centre = _ward_centre(*HIDDEN_POINT)
    body = (await client.get(f"/api/map/vendors/{other_id}", headers=me)).json()
    assert body["approximate"] is True
    assert body["distance_km"] == _km(*CBD, *centre, digits=1)
    # The owner reads their own row exactly, as before.
    mine = (await client.get(f"/api/map/vendors/{other_id}", headers=await _headers_of(client, other_id))).json()
    assert mine["distance_km"] == 0.0


async def test_a_call_up_distance_is_measured_to_its_area(client):
    _, client_h = await _vendor(client, "dist_client")
    _, browser = await _vendor(client, "dist_browser")
    r = await client.post("/api/squad/job-calls", headers=client_h, json={
        "title": "Paint a shop front", "task_type": "cleaning", "skill": "cleaner",
        "pay_kes": 1500, "location": "Kilimani", "geo_lat": CBD[0], "geo_lng": CBD[1],
    })
    assert r.status_code == 201, r.text
    call = r.json()
    area = lp.area_point(*CBD)

    for origin in (CBD, (CBD[0] + 0.03, CBD[1] + 0.02)):
        body = (await client.get("/api/squad/job-calls", headers=browser, params={
            "lat": origin[0], "lng": origin[1], "radius_km": 50})).json()
        seen = next(c for c in body["calls"] if c["id"] == call["id"])
        assert (seen["geo_lat"], seen["geo_lng"]) == area
        assert seen["distance_km"] == _km(*origin, *area, digits=1)
    # Standing on the job does not read as "you are here".
    assert seen["distance_km"] > 0


async def test_a_feed_card_is_measured_to_the_area_it_shows(client):
    _, author = await _vendor(client, "feed_author")
    _, reader = await _vendor(client, "feed_reader")
    made = await client.post("/api/outside/content", headers=author, json={
        "content_type": "post", "title": "Tomatoes at the corner stall",
        "body": "Fresh tomatoes at the corner stall today", "location": "Kilimani",
        "geo_lat": CBD[0], "geo_lng": CBD[1],
    })
    assert made.status_code == 201, made.text
    area = lp.area_point(*CBD)

    # The reader chooses the origin, so they can stand exactly on the post's
    # stored point. The card answers with the distance to the area it shows.
    body = (await client.get("/api/outside/feed", headers=reader, params={
        "kinds": "post", "lat": CBD[0], "lng": CBD[1], "radius_km": 50, "limit": 50})).json()
    card = next(i for i in body["items"] if i["id"] == made.json()["id"])
    assert (card["geo_lat"], card["geo_lng"]) == area
    assert card["distance_km"] == pytest.approx(_km(*CBD, *area, digits=None))
    assert card["distance_km"] > 0, "standing on it does not read as zero"
    # The reason is shown to the reader as written, so it carries the hedge.
    assert any(r.startswith("About ") and r.endswith(" km away") for r in card["reasons"]), card["reasons"]


async def test_the_onboarding_radar_measures_to_the_pin_and_says_which(client):
    """The radar is the first thing a new account sees, and it is measured from
    the viewer's own shop. A hidden door is measured to its neighbourhood and
    flagged; a published one is exact and is not."""
    _, me = await _vendor(client, "radar_me", geo=CBD)
    hidden_id, _ = await _vendor(client, "radar_hidden", geo=HIDDEN_POINT, hide_exact_location=True)
    open_id, _ = await _vendor(client, "radar_open", geo=HIDDEN_POINT, hide_exact_location=False)
    centre = _ward_centre(*HIDDEN_POINT)

    body = (await client.get("/api/onboarding", headers=me)).json()["nearby"]
    rows = {v["id"]: v for v in body["vendors"]}
    assert rows[hidden_id]["approximate"] is True
    assert rows[hidden_id]["distance_km"] == pytest.approx(_km(*CBD, *centre, digits=None), abs=0.0051)
    assert rows[open_id]["approximate"] is False
    assert rows[open_id]["distance_km"] == pytest.approx(_km(*CBD, *HIDDEN_POINT, digits=None), abs=0.0051)


async def test_the_surface_feed_flags_a_hidden_vendors_distance(client):
    _, me = await _vendor(client, "surf_me", geo=CBD)
    hidden_id, _ = await _vendor(client, "surf_hidden", geo=HIDDEN_POINT,
                                 hide_exact_location=True, last_active=datetime.utcnow())
    centre = _ward_centre(*HIDDEN_POINT)
    body = (await client.get("/api/surface/feed", headers=me)).json()
    card = next(c for c in body["cards"] if c["id"] == f"vnd-{hidden_id}")
    assert card["data"]["approximate"] is True
    assert card["data"]["distance_km"] == pytest.approx(_km(*CBD, *centre, digits=None), abs=0.0501)
    # The card carries no point at all, only the number and the hedge.
    assert "lat" not in card["data"] and "lng" not in card["data"]


async def test_a_customer_does_not_get_a_survey_of_the_run(client):
    plan, _, _, receivers = await _courier_run(client)
    _, me, _ = receivers[0]
    body = (await client.get(f"/api/tools/routes/{plan['id']}", headers=me)).json()
    others = [s for s in body["stops"] if not s["mine"]]
    assert len(others) == 2
    for stop in others:
        # A leg length between two doors is a bearing between them: 100 m is
        # enough to follow a run and not enough to survey it.
        assert stop["distance_from_prev_km"] == round(stop["distance_from_prev_km"], 1)
        assert stop["cumulative_km"] == round(stop["cumulative_km"], 1)
    assert all(s["distance_from_prev_km"] for s in body["stops"]), "the run is still legible"


# ── people: completeness is not a visibility barrier ──────────────────────────

async def _person_ids(client, viewer):
    r = await client.get("/api/outside/feed", headers=viewer, params={"kinds": "person", "limit": 50})
    assert r.status_code == 200, r.text
    return {row["id"]: row for row in r.json()["items"]}


async def test_a_person_with_a_verified_phone_is_listed_with_a_half_written_page(client):
    _, viewer = await _vendor(client, "p_viewer", categories=["groceries"])
    pid, _ = await _vendor(client, "p_partial", categories=(), location="")
    await _set(pid, business_description=None, phone_verified_at=datetime.utcnow())
    rows = await _person_ids(client, viewer)
    assert pid in rows, "a verified phone number is a reason to meet someone"
    assert "verified_phone" in rows[pid]["meta"]["meet_because"]
    assert rows[pid]["geo_lat"] is None and rows[pid]["geo_lng"] is None
    assert rows[pid]["owner"]["contact_exposed"] is True


async def test_a_track_record_or_a_checked_credential_is_enough_on_its_own(client):
    _, viewer = await _vendor(client, "p_viewer2", categories=["groceries"])
    trader, _ = await _vendor(client, "p_trader", categories=(), location="")
    await _set(trader, business_description=None, movements_completed=3)
    holder, _ = await _vendor(client, "p_holder", categories=(), location="")
    await _set(holder, business_description=None)
    async with async_session() as db:
        db.add(VendorCredential(vendor_id=uuid.UUID(holder), issuing_body="Nairobi City County",
                                registration_number="NCC-2026-1", title="Trade licence",
                                status="verified", verified_at=datetime.utcnow()))
        await db.commit()
    rows = await _person_ids(client, viewer)
    assert "track_record" in rows[trader]["meta"]["meet_because"]
    assert "verified_credential" in rows[holder]["meta"]["meet_because"]


async def test_a_connection_is_a_reason_even_without_a_page(client):
    viewer_id, viewer = await _vendor(client, "p_viewer3", categories=["groceries"])
    friend_id, _ = await _vendor(client, "p_friend", categories=(), location="")
    await _set(friend_id, business_description=None)
    assert friend_id not in await _person_ids(client, viewer)
    async with async_session() as db:
        await db.execute(vendor_connections.insert().values(
            vendor_a_id=uuid.UUID(viewer_id), vendor_b_id=uuid.UUID(friend_id)))
        await db.commit()
    rows = await _person_ids(client, viewer)
    assert friend_id in rows and "connected" in rows[friend_id]["meta"]["meet_because"]


async def test_an_empty_unverified_stranger_is_still_not_listed(client):
    _, viewer = await _vendor(client, "p_viewer4", categories=["groceries"])
    pid, _ = await _vendor(client, "p_empty", categories=(), location="")
    await _set(pid, business_description=None)
    rows = await _person_ids(client, viewer)
    assert pid not in rows
    found = await client.get("/api/outside/search", headers=viewer, params={"kinds": "person", "q": "p_empty"})
    assert pid not in {i["id"] for i in found.json()["items"]}


async def test_the_owners_own_switches_still_hide_a_verified_person(client):
    pid, owner = await _vendor(client, "p_private", categories=(), location="")
    await _set(pid, business_description=None, phone_verified_at=datetime.utcnow())
    _, viewer = await _vendor(client, "p_viewer5", categories=["groceries"])
    assert pid in await _person_ids(client, viewer)
    r = await client.put("/api/professional/me/page", headers=owner, json={"discoverable": False})
    assert r.status_code == 200, r.text
    assert pid not in await _person_ids(client, viewer)
    await _set(pid, current_role=VendorRole.DORMANT)
    assert pid not in await _person_ids(client, viewer), "dormant means not trading"
