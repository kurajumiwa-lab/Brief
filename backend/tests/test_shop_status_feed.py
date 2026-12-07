"""Shop statuses as a daily broadcast: an offer, a reminder, a pinned price.

The rules this file pins, each easy to lose in a later refactor:

  · the row is public — a stranger reads it, a follower sees it first, and the
    shops near the reader come after the ones they follow;
  · a status ends when the seller asked it to (24 hours, 3 days, 7 days) and
    never "forever"; a pin is the one thing that outlives the expiry;
  · a price is in the currency of the shop's country and is never converted;
  · a status is about at most one product, and only the author's own;
  · the out-of-stock stamp is a stamp, not a delete;
  · reach counts people, not presses: a member by account, a customer by a
    hash of their device key, and a customer is never named.

`test_v37_statuses.py` keeps the follow, radar and media rules.
"""

import uuid
from datetime import datetime, timedelta

import pytest
from sqlalchemy import update

from app.database import async_session
from app.models.vendor import Vendor
from app.modules.statuses.models import BusinessStatus
from tests.test_v35_offers import PASSWORD, _register

pytestmark = pytest.mark.asyncio

KISUMU = (-0.0917, 34.7680)
NEAR = (-0.0950, 34.7700)     # ~0.4 km
FAR = (-0.2300, 34.9900)      # ~27 km
DEVICE = "customer-device-key-0001"


async def _biz(client, prefix):
    handle, headers, vid = await _register(client, prefix)
    return {"handle": handle, "headers": headers, "id": vid}


async def _at(vendor_id, lat, lng, **extra):
    """Put a shop on the map. Registration does not set a point."""
    async with async_session() as db:
        await db.execute(update(Vendor).where(Vendor.id == uuid.UUID(vendor_id))
                         .values(geo_lat=lat, geo_lng=lng, **extra))
        await db.commit()


async def _post(client, biz, body="Fresh stock", **extra):
    payload = {"kind": "text", "body": body, **extra}
    r = await client.post("/api/statuses", headers=biz["headers"], json=payload)
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def _refused(client, biz, **payload):
    r = await client.post("/api/statuses", headers=biz["headers"], json={"kind": "text", **payload})
    assert r.status_code == 422, r.text
    return r.json()["detail"]


async def _feed(client, headers=None, lat=KISUMU[0], lng=KISUMU[1], radius_km=50):
    params = {} if lat is None else {"lat": lat, "lng": lng, "radius_km": radius_km}
    r = await client.get("/api/statuses/feed", params=params, headers=headers or {})
    assert r.status_code == 200, r.text
    return r.json()["groups"]


async def _page(client, handle):
    r = await client.get(f"/api/statuses/shop/{handle}")
    assert r.status_code == 200, r.text
    return r.json()


async def _expire(status_id):
    async with async_session() as db:
        await db.execute(update(BusinessStatus).where(BusinessStatus.id == uuid.UUID(status_id))
                         .values(expires_at=datetime.utcnow() - timedelta(minutes=5)))
        await db.commit()


async def _stock(client, biz, name):
    r = await client.post("/api/stock/add", headers=biz["headers"], json={
        "name": name, "sku": f"SKU-{uuid.uuid4().hex[:8]}", "category": "food",
        "quantity_in_stock": 40, "unit_of_measure": "plates", "unit_price": 350,
        "wholesale_price": 300, "min_order_quantity": 1,
    })
    assert r.status_code == 201, r.text
    return r.json()["stock_id"]


# ---------- who reads the row ---------------------------------------------------------------

async def test_a_stranger_reads_the_row_with_no_account(client):
    shop = await _biz(client, "open")
    await _at(shop["id"], *NEAR)
    await _post(client, shop, "Lunch plate, 12.30")

    groups = await _feed(client)
    mine = next(g for g in groups if g["vendor"]["id"] == shop["id"])
    assert mine["following"] is False
    assert mine["statuses"][0]["viewed"] is False
    assert mine["distance_km"] is not None

    # …and a stranger still cannot write, or read what is mine.
    assert (await client.post("/api/statuses", json={"kind": "text", "body": "hi"})).status_code in (401, 403)
    assert (await client.get("/api/statuses/mine")).status_code in (401, 403)
    assert (await client.post("/api/statuses/follow/" + shop["id"])).status_code in (401, 403)


async def test_followed_shops_come_first_then_the_nearby_ones(client):
    followed, nearby, reader = await _biz(client, "foll"), await _biz(client, "near"), await _biz(client, "read")
    await _at(followed["id"], *FAR)
    await _at(nearby["id"], *NEAR)
    await _post(client, followed, "Beans, 2 kg")
    await _post(client, nearby, "Samosas, hot")
    assert (await client.post(f"/api/statuses/follow/{followed['id']}",
                              headers=reader["headers"])).status_code == 201

    # The suite shares one database, so other shops may be in the row too.
    groups = [g for g in await _feed(client, reader["headers"])
              if g["vendor"]["id"] in (followed["id"], nearby["id"])]
    assert [g["vendor"]["id"] for g in groups] == [followed["id"], nearby["id"]]
    assert [g["following"] for g in groups] == [True, False]
    # The followed shop is 27 km away and still first: a follow is a promise.
    assert groups[0]["distance_km"] > 20 and groups[1]["distance_km"] < 2


async def test_nearby_is_bounded_by_the_radius_and_needs_both_parts_of_a_point(client):
    shop = await _biz(client, "far")
    await _at(shop["id"], *FAR)
    await _post(client, shop, "Out of town offer")

    assert shop["id"] not in [g["vendor"]["id"] for g in await _feed(client, radius_km=15)]
    assert shop["id"] in [g["vendor"]["id"] for g in await _feed(client, radius_km=50)]
    # A shop with no point is not "nearby" anywhere, and is not invented one.
    assert await _feed(client, lat=None, lng=None) == []
    assert (await client.get("/api/statuses/feed", params={"lat": KISUMU[0]})).status_code == 422


async def test_my_own_statuses_are_not_in_my_row_but_are_in_my_list(client):
    shop = await _biz(client, "mine")
    await _at(shop["id"], *NEAR)
    sid = await _post(client, shop, "Hello")
    assert sid not in [s["id"] for g in await _feed(client, shop["headers"]) for s in g["statuses"]]
    mine = (await client.get("/api/statuses/mine", headers=shop["headers"])).json()["statuses"]
    assert len(mine) == 1 and mine[0]["live"] is True


# ---------- what a status is for --------------------------------------------------------------

async def test_a_status_runs_for_24_hours_3_days_or_7_days_and_never_forever(client):
    shop = await _biz(client, "period")
    assert "24 hours, 3 days or 7 days" in await _refused(client, shop, body="x", hours=12)
    assert "24 hours, 3 days or 7 days" in await _refused(client, shop, body="x", hours=0)
    for hours in (24, 72, 168):
        r = await client.post("/api/statuses", headers=shop["headers"],
                              json={"kind": "text", "body": f"runs {hours}", "hours": hours})
        assert r.status_code == 201, r.text
        left = datetime.fromisoformat(r.json()["expires_at"]) - datetime.utcnow()
        assert abs(left.total_seconds() - hours * 3600) < 300


async def test_an_offer_carries_a_price_in_the_shops_own_currency(client):
    shop = await _biz(client, "kes")
    await _post(client, shop, "Lunch plate", purpose="offer", price_amount=350)
    status = (await _page(client, shop["handle"]))["statuses"][0]
    assert (status["purpose"], status["price_amount"], status["price_currency"]) == ("offer", 350.0, "KES")

    # A Ugandan shop states shillings of Uganda. Nothing is converted, ever.
    uganda = await _biz(client, "ugx")
    async with async_session() as db:
        await db.execute(update(Vendor).where(Vendor.id == uuid.UUID(uganda["id"])).values(country="UG"))
        await db.commit()
    await _post(client, uganda, "Rolex, hot", purpose="offer", price_amount=3000)
    status = (await _page(client, uganda["handle"]))["statuses"][0]
    assert (status["price_amount"], status["price_currency"]) == (3000.0, "UGX")


async def test_a_price_in_a_currency_the_network_does_not_trade_is_refused(client):
    shop = await _biz(client, "usd")
    assert "KES, UGX, TZS" in await _refused(client, shop, body="x", purpose="offer", price_amount=5,
                                             price_currency="USD")


async def test_a_price_drop_needs_the_old_price_to_be_higher(client):
    shop = await _biz(client, "drop")
    assert "higher" in await _refused(client, shop, body="x", purpose="offer", price_amount=350, was_amount=300)
    assert "higher" in await _refused(client, shop, body="x", purpose="offer", was_amount=300)
    await _post(client, shop, "Beans 2 kg", purpose="offer", price_amount=350, was_amount=500,
                discount_percent=30)
    status = (await _page(client, shop["handle"]))["statuses"][0]
    assert (status["price_amount"], status["was_amount"], status["discount_percent"]) == (350.0, 500.0, 30)


async def test_a_reminder_or_a_note_carries_no_price(client):
    shop = await _biz(client, "remind")
    for purpose in ("note", "reminder"):
        assert "no price" in await _refused(client, shop, body="x", purpose=purpose, price_amount=100)
    await _post(client, shop, "We close at 5 on Friday", purpose="reminder")


async def test_an_offer_needs_something_to_offer_and_a_pinned_price_needs_a_price(client):
    shop = await _biz(client, "needs")
    assert "needs a price" in await _refused(client, shop, body="x", purpose="offer")
    assert "needs a price" in await _refused(client, shop, body="x", purpose="price")
    await _post(client, shop, "Beans 2 kg", purpose="price", price_amount=180)


async def test_a_status_is_about_one_product_and_only_yours(client):
    shop, other = await _biz(client, "prod"), await _biz(client, "prodo")
    mine_item = await _stock(client, shop, f"Plate {uuid.uuid4().hex[:6]}")
    their_item = await _stock(client, other, f"Plate {uuid.uuid4().hex[:6]}")

    assert "one product" in await _refused(client, shop, body="x", purpose="merch",
                                           stock_item_id=mine_item, listing_id=str(uuid.uuid4()))
    r = await client.post("/api/statuses", headers=shop["headers"], json={
        "kind": "text", "body": "x", "purpose": "merch", "stock_item_id": their_item})
    assert r.status_code == 404 and "not on your shelf" in r.json()["detail"]
    assert "about a product" in await _refused(client, shop, body="x", purpose="merch")

    await _post(client, shop, "Today only", purpose="merch", stock_item_id=mine_item)
    status = (await _page(client, shop["handle"]))["statuses"][0]
    assert status["product"]["type"] == "stock"
    assert status["product"]["id"] == mine_item
    assert status["product"]["to"] == f"/listing/{mine_item}"
    # The price was not typed in, so it comes from the product.
    assert status["price_amount"] == 350.0 and status["price_currency"] == "KES"


# ---------- pins and the out-of-stock stamp ----------------------------------------------------

async def test_a_pinned_status_stays_on_the_shop_page_after_it_expires(client):
    shop = await _biz(client, "pin")
    await _at(shop["id"], *NEAR)
    sid = await _post(client, shop, "Beans 2 kg, 180", purpose="price", price_amount=180, pinned=True)
    await _expire(sid)

    assert sid not in [s["id"] for g in await _feed(client) for s in g["statuses"]], \
        "an expired status leaves the row"
    page = await _page(client, shop["handle"])
    assert [s["id"] for s in page["statuses"]] == [sid]
    assert page["statuses"][0]["pinned"] is True
    # The owner still sees it, and is told it is no longer live.
    mine = (await client.get("/api/statuses/mine", headers=shop["headers"])).json()["statuses"]
    assert mine[0]["live"] is False and mine[0]["pinned"] is True

    unpin = await client.post(f"/api/statuses/{sid}/pin", headers=shop["headers"], json={"pinned": False})
    assert unpin.json() == {"id": sid, "pinned": False}
    assert (await _page(client, shop["handle"]))["statuses"] == []


async def test_an_unpinned_status_is_gone_when_it_expires(client):
    shop = await _biz(client, "gone")
    sid = await _post(client, shop, "Today only")
    await _expire(sid)
    assert (await _page(client, shop["handle"]))["statuses"] == []
    assert (await client.get("/api/statuses/mine", headers=shop["headers"])).json()["statuses"] == []


async def test_a_shop_pins_at_most_three(client):
    shop = await _biz(client, "pins")
    ids = [await _post(client, shop, f"Pinned {n}", purpose="price", price_amount=100 + n, pinned=True)
           for n in range(3)]
    r = await client.post("/api/statuses", headers=shop["headers"], json={
        "kind": "text", "body": "A fourth", "purpose": "price", "price_amount": 400, "pinned": True})
    assert r.status_code == 409 and "3 pinned" in r.json()["detail"]

    await client.post(f"/api/statuses/{ids[0]}/pin", headers=shop["headers"], json={"pinned": False})
    await _post(client, shop, "A fourth", purpose="price", price_amount=400, pinned=True)
    assert len([s for s in (await _page(client, shop["handle"]))["statuses"] if s["pinned"]]) == 3


async def test_the_out_of_stock_stamp_is_a_stamp_not_a_delete(client):
    shop = await _biz(client, "stamp")
    sid = await _post(client, shop, "Lunch plate, 350", purpose="offer", price_amount=350, pinned=True)

    out = await client.post(f"/api/statuses/{sid}/stock", headers=shop["headers"], json={"in_stock": False})
    assert out.json() == {"id": sid, "out_of_stock": True}
    assert (await _page(client, shop["handle"]))["statuses"][0]["out_of_stock"] is True

    # It outlives the expiry with the pin, so a buyer who saw it learns why.
    await _expire(sid)
    kept = (await _page(client, shop["handle"]))["statuses"][0]
    assert kept["out_of_stock"] is True and kept["pinned"] is True

    back = await client.post(f"/api/statuses/{sid}/stock", headers=shop["headers"], json={"in_stock": True})
    assert back.json() == {"id": sid, "out_of_stock": False}


async def test_only_the_owner_pins_stamps_or_removes_a_status(client):
    shop, stranger = await _biz(client, "own"), await _biz(client, "ownx")
    sid = await _post(client, shop, "Mine")
    for path, body in ((f"/api/statuses/{sid}/pin", {"pinned": True}),
                       (f"/api/statuses/{sid}/stock", {"in_stock": False}),
                       (f"/api/statuses/{sid}/viewers", None)):
        r = await client.post(path, headers=stranger["headers"], json=body) if body is not None \
            else await client.get(path, headers=stranger["headers"])
        assert r.status_code == 404, (path, r.status_code)
    assert (await client.delete(f"/api/statuses/{sid}", headers=stranger["headers"])).status_code == 404
    assert (await _page(client, shop["handle"]))["statuses"][0]["out_of_stock"] is False

    assert (await client.delete(f"/api/statuses/{sid}", headers=shop["headers"])).status_code == 200
    assert (await _page(client, shop["handle"]))["statuses"] == []


# ---------- reach ------------------------------------------------------------------------------

async def test_a_customer_is_counted_by_device_and_is_never_named(client):
    shop = await _biz(client, "reach")
    sid = await _post(client, shop, "Lunch plate, 350", purpose="offer", price_amount=350)

    first = await client.post(f"/api/statuses/{sid}/seen", headers={"X-Customer-Key": DEVICE})
    assert first.status_code == 200 and first.json() == {"viewed": True, "new": True}
    again = await client.post(f"/api/statuses/{sid}/seen", headers={"X-Customer-Key": DEVICE})
    assert again.json()["new"] is False, "the same device is one person, not two"
    other = await client.post(f"/api/statuses/{sid}/seen", headers={"X-Customer-Key": "another-device-key-0002"})
    assert other.json()["new"] is True

    mine = (await client.get("/api/statuses/mine", headers=shop["headers"])).json()["statuses"][0]
    assert mine["view_count"] == 2 and mine["tap_count"] == 0
    # Only members are ever listed by name, and this status has none.
    viewers = (await client.get(f"/api/statuses/{sid}/viewers", headers=shop["headers"])).json()["viewers"]
    assert viewers == []

    # A device key is the same shape the till-code review already asks for.
    assert (await client.post(f"/api/statuses/{sid}/seen")).status_code == 422
    assert (await client.post(f"/api/statuses/{sid}/seen",
                              headers={"X-Customer-Key": "short"})).status_code == 422
    assert (await client.post(f"/api/statuses/{sid}/seen", headers={"X-Customer-Key": "x" * 201})).status_code == 422


async def test_a_tap_is_counted_once_per_person(client):
    shop, member = await _biz(client, "tap"), await _biz(client, "tapm")
    sid = await _post(client, shop, "Lunch plate, 350", purpose="offer", price_amount=350)

    assert (await client.post(f"/api/statuses/{sid}/tap", headers=member["headers"])).json()["new"] is True
    assert (await client.post(f"/api/statuses/{sid}/tap", headers=member["headers"])).json()["new"] is False
    assert (await client.post(f"/api/statuses/{sid}/tapped",
                              headers={"X-Customer-Key": DEVICE})).json()["new"] is True
    mine = (await client.get("/api/statuses/mine", headers=shop["headers"])).json()["statuses"][0]
    assert mine["tap_count"] == 2

    # A view and a tap by the same person are two different things.
    await client.post(f"/api/statuses/{sid}/view", headers=member["headers"])
    mine = (await client.get("/api/statuses/mine", headers=shop["headers"])).json()["statuses"][0]
    assert mine["view_count"] == 1 and mine["tap_count"] == 2


async def test_only_the_author_sees_who_viewed(client):
    shop, member = await _biz(client, "who"), await _biz(client, "whom")
    sid = await _post(client, shop, "Lunch plate, 350")
    await client.post(f"/api/statuses/{sid}/view", headers=member["headers"])
    await client.post(f"/api/statuses/{sid}/view", headers=member["headers"])

    viewers = (await client.get(f"/api/statuses/{sid}/viewers", headers=shop["headers"])).json()["viewers"]
    assert [v["handle"] for v in viewers] == [member["handle"]]
    assert (await client.get(f"/api/statuses/{sid}/viewers", headers=member["headers"])).status_code == 404


async def test_an_expired_status_cannot_be_counted(client):
    shop = await _biz(client, "late")
    sid = await _post(client, shop, "Lunch plate, 350")
    await _expire(sid)
    assert (await client.post(f"/api/statuses/{sid}/seen", headers={"X-Customer-Key": DEVICE})).status_code == 404
    assert (await client.post(f"/api/statuses/{sid}/tapped", headers={"X-Customer-Key": DEVICE})).status_code == 404


# ---------- the shop's page --------------------------------------------------------------------

async def test_a_shop_page_is_public_and_shows_what_customers_said(client):
    shop = await _biz(client, "page")
    await _at(shop["id"], *NEAR, town="Kisumu", estate="Kondele")
    await _post(client, shop, "Lunch plate, 350", purpose="offer", price_amount=350)

    page = await _page(client, shop["handle"])
    assert page["shop"]["handle"] == shop["handle"]
    assert page["shop"]["place"] == "Kondele, Kisumu"
    assert page["shop"]["rating_avg"] is None and page["shop"]["rating_count"] == 0
    assert page["statuses"][0]["purpose"] == "offer"
    assert (await client.get("/api/statuses/shop/nobody-here-at-all")).status_code == 404
