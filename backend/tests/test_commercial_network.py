"""Soko, the commercial network — the rules, pinned as a contract.

Each test names the rule it protects, because every one of them is easy to
lose in a later refactor and expensive to lose quietly:

  · a kind implies its engine, and a country implies its currency — never
    converted
  · a stranger reads the open list and a shared link, and nothing else
  · a stranger gets an area, the owner gets the door
  · leaving `active` takes every share down in the same transaction
  · a contact detail is stored only on consent, and read only by the two parties
  · a licence is an agreement: neither side can rewrite the other's part
  · a market price needs five owners behind it

The suite runs against the ORM schema; `test_migration_0099.py` checks the
migration produces the same thing.
"""

import csv
import io
import uuid
from datetime import datetime, timedelta

import pytest
from sqlalchemy import select, update

from app.config import settings
from app.database import async_session
from app.models.notification import Notification, NotificationType
from app.models.vendor import Vendor
from app.modules.commercial.models import CampaignLicence, CommercialListing

pytestmark = pytest.mark.asyncio

PASSWORD = "Correct-horse-9"
BASE = "/api/commercial"

# Points that are already on the 2-dp grid, so the area a stranger is shown is
# the point itself and a distance is not a rounding artefact.
KISUMU = (-0.09, 34.77)
NEAR = (-0.10, 34.77)      # ~1.1 km north
FAR = (-0.23, 34.99)       # ~27 km away


async def _member(client, tag=None, **extra):
    handle = f"soko_{tag or uuid.uuid4().hex[:8]}"
    body = {
        "business_name": f"Soko {handle[-4:]}", "vendor_handle": handle,
        "email": f"{handle}@example.com", "password": PASSWORD,
        "business_categories": ["groceries"], "physical_location": "Kisumu",
    }
    body.update(extra)
    r = await client.post("/api/auth/register", json=body)
    assert r.status_code == 201, r.text
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}
    me = (await client.get("/api/vendors/me", headers=headers)).json()
    return {"headers": headers, "id": me["id"], "handle": me["vendor_handle"],
            "name": me["business_name"], "country": me["country"]}


def _body(days=7, **extra):
    body = {
        "kind": "offer", "title": "Fresh tilapia, wholesale", "description": "Lake fish, iced.",
        "category": "food", "price_amount": 450, "price_unit": "per_kg",
        "quantity_available": 120, "quantity_unit": "kg",
        "town": "Kisumu", "county": "Kisumu", "latitude": KISUMU[0], "longitude": KISUMU[1],
        "expires_at": (datetime.utcnow() + timedelta(days=days)).isoformat(), "publish": True,
    }
    body.update(extra)
    return body


async def _create(client, member, **extra):
    r = await client.post(f"{BASE}/listings", headers=member["headers"], json=_body(**extra))
    assert r.status_code == 201, r.text
    return r.json()["listing"]


async def _stock(client, member, **extra):
    # A name no other test searches for. The suite shares one database, and a
    # stock row called "Sukuma wiki" here is a suggestion in a guide test that
    # asks for "sukuma" and expects none.
    body = {"name": f"Clearance lot {uuid.uuid4().hex[:6]}", "sku": f"LOT-{uuid.uuid4().hex[:6]}",
            "category": "produce", "quantity_in_stock": 100, "unit_of_measure": "bunches",
            "unit_price": 30, "wholesale_price": 20, "min_order_quantity": 10}
    body.update(extra)
    r = await client.post("/api/stock/add", headers=member["headers"], json=body)
    assert r.status_code == 201, r.text
    return r.json()["stock_id"]


async def _rate_card(client, member, prices=(85000, 32000), currency="KES"):
    saved = await client.put("/api/event-desk/rate-card", headers=member["headers"], json={
        "headline": "Live sets for launches and weddings",
        "summary": "A four-piece band, sound included.",
        "event_categories": ["sound_lighting"],
        "is_public": True,
    })
    assert saved.status_code == 200, saved.text
    packages = await client.put("/api/event-desk/rate-card/packages", headers=member["headers"], json={
        "packages": [
            {"name": f"Package {price}", "description": "Two sets.", "price_kes": price,
             "price_currency": currency, "service_type": "performance",
             "price_unit": "per_event", "inclusions": ["Sound"], "is_active": True,
             "sort_order": index}
            for index, price in enumerate(prices)
        ],
    })
    assert packages.status_code == 200, packages.text
    return packages.json()["rate_card"]


def _iso(days):
    return (datetime.utcnow() + timedelta(days=days)).isoformat()


# ── who may read what ─────────────────────────────────────────────────────────


async def test_a_stranger_reads_the_open_list_and_a_shared_link_but_nothing_else(client):
    owner = await _member(client)
    live = await _create(client, owner)
    draft = await _create(client, owner, title="Not ready yet", publish=False)

    r = await client.get(f"{BASE}/listings")
    assert r.status_code == 200, r.text
    references = [item["reference"] for item in r.json()["items"]]
    assert live["reference"] in references
    assert draft["reference"] not in references

    assert (await client.get(f"{BASE}/listings/{live['reference']}")).status_code == 200
    # A draft is not a secret with a URL: it does not exist for a stranger.
    assert (await client.get(f"{BASE}/listings/{draft['reference']}")).status_code == 404
    assert (await client.get(f"{BASE}/listings/WST-NOPE12")).status_code == 404

    # The prefix is public; the personal routes under it are not.
    assert (await client.get(f"{BASE}/listings/mine")).status_code == 401
    assert (await client.get(f"{BASE}/intelligence")).status_code == 401
    assert (await client.get(f"{BASE}/licences/mine")).status_code == 401
    assert (await client.post(f"{BASE}/listings", json=_body())).status_code == 401
    assert (await client.get(f"{BASE}/export")).status_code == 401


async def test_a_stranger_sees_an_area_and_the_owner_sees_the_door(client):
    owner = await _member(client)
    stranger = await _member(client)
    listing = await _create(client, owner, latitude=-0.0917, longitude=34.7680)

    seen = (await client.get(f"{BASE}/listings/{listing['reference']}")).json()
    assert (seen["latitude"], seen["longitude"]) == (-0.09, 34.77)
    assert seen["approximate"] is True

    mine = (await client.get(f"{BASE}/listings/{listing['reference']}", headers=owner["headers"])).json()
    assert (mine["latitude"], mine["longitude"]) == (-0.0917, 34.7680)
    assert mine["approximate"] is False
    # The owner's view carries the desk; a stranger's does not.
    assert "history" in mine and "enquiries" in mine and "distributions" in mine
    other = (await client.get(f"{BASE}/listings/{listing['reference']}", headers=stranger["headers"])).json()
    assert "history" not in other and "enquiries" not in other


async def test_an_ended_listing_is_a_reference_and_a_status_for_a_stranger(client):
    owner = await _member(client)
    listing = await _create(client, owner)
    r = await client.post(f"{BASE}/listings/{listing['reference']}/withdraw", headers=owner["headers"])
    assert r.status_code == 200

    seen = (await client.get(f"{BASE}/listings/{listing['reference']}")).json()
    assert seen == {"reference": listing["reference"], "status": "withdrawn"}
    assert (await client.get(f"{BASE}/listings/{listing['reference']}",
                             headers=owner["headers"])).json()["status"] == "withdrawn"


# ── engines, countries and prices ─────────────────────────────────────────────


async def test_a_kind_implies_its_engine(client):
    member = await _member(client)
    for kind, engine in (("stock_clearance", "clearance"), ("supplier_offer", "clearance"),
                         ("offer", "advert"), ("wanted", "advert"), ("tender", "advert"),
                         ("partnership", "advert"), ("event", "advert")):
        listing = await _create(client, member, kind=kind, title=f"A {kind} listing {uuid.uuid4().hex[:6]}")
        assert listing["engine"] == engine, kind
    # A rate card needs a card; without one it is refused, not filed as an advert.
    r = await client.post(f"{BASE}/listings", headers=member["headers"],
                          json=_body(kind="rate_card", title="My rates"))
    assert r.status_code == 422 and "rate card" in r.json()["detail"]
    r = await client.post(f"{BASE}/listings", headers=member["headers"],
                          json=_body(kind="bargain", title="A bargain"))
    assert r.status_code == 422 and "kind must be one of" in r.json()["detail"]


async def test_an_account_has_a_country_and_registration_says_which(client):
    kenyan = await _member(client)
    assert kenyan["country"] == "KE"
    ugandan = await _member(client, country="Uganda")
    assert ugandan["country"] == "UG"
    tanzanian = await _member(client, country="tz")
    assert tanzanian["country"] == "TZ"
    r = await client.post("/api/auth/register", json={
        "business_name": "Kigali shop", "vendor_handle": f"soko_{uuid.uuid4().hex[:8]}",
        "email": f"rw-{uuid.uuid4().hex[:6]}@example.com", "password": PASSWORD,
        "business_categories": ["groceries"], "physical_location": "Kigali", "country": "RW",
    })
    assert r.status_code == 422


async def test_a_country_fixes_the_currency_and_a_price_is_never_converted(client):
    ugandan = await _member(client, country="UG")
    listing = await _create(client, ugandan, title="Matooke, wholesale", price_amount=18000,
                            quantity_unit="bunches", town="Kampala")
    assert (listing["country"], listing["currency"]) == ("UG", "UGX")

    # Asking for a different currency on create is refused rather than converted.
    r = await client.post(f"{BASE}/listings", headers=ugandan["headers"],
                          json=_body(title="Another", currency="KES"))
    assert r.status_code == 422 and "are in UGX" in r.json()["detail"]
    # And so is changing it afterwards.
    r = await client.patch(f"{BASE}/listings/{listing['reference']}", headers=ugandan["headers"],
                           json={"price_currency": "KES"})
    assert r.status_code == 422 and "not converted" in r.json()["detail"]
    # Same currency is not a change, so it is allowed.
    r = await client.patch(f"{BASE}/listings/{listing['reference']}", headers=ugandan["headers"],
                           json={"price_currency": "ugx"})
    assert r.status_code == 200 and r.json()["listing"]["currency"] == "UGX"

    # A listing may be placed in another market, and then takes that currency.
    r = await client.post(f"{BASE}/listings", headers=ugandan["headers"],
                          json=_body(title="Sold in Nairobi", country="Kenya"))
    assert r.status_code == 201
    assert (r.json()["listing"]["country"], r.json()["listing"]["currency"]) == ("KE", "KES")
    r = await client.post(f"{BASE}/listings", headers=ugandan["headers"],
                          json=_body(title="Nowhere", country="RW"))
    assert r.status_code == 422 and "Kenya, Uganda and Tanzania" in r.json()["detail"]


async def test_editing_a_price_makes_it_the_owners_statement_again(client, monkeypatch):
    owner = await _member(client)
    staff = await _member(client)
    monkeypatch.setattr(settings, "MARKET_OPS_ROLES", f"admin:{staff['handle']}")
    listing = await _create(client, owner)

    r = await client.post(f"{BASE}/listings/{listing['reference']}/verify-price", headers=staff["headers"])
    assert r.status_code == 200
    assert r.json()["listing"]["price_basis"] == "verified"
    assert r.json()["listing"]["price_verified_at"]

    r = await client.patch(f"{BASE}/listings/{listing['reference']}", headers=owner["headers"],
                           json={"price_amount": 400})
    assert r.status_code == 200
    assert r.json()["listing"]["price_basis"] == "submitted"
    assert r.json()["listing"]["price_verified_at"] is None


async def test_clearance_needs_a_price_a_quantity_and_at_most_thirty_days(client):
    member = await _member(client)
    r = await client.post(f"{BASE}/listings", headers=member["headers"],
                          json=_body(kind="stock_clearance", days=40, title="Forty days of stock"))
    assert r.status_code == 422 and "30 days" in r.json()["detail"]

    r = await client.post(f"{BASE}/listings", headers=member["headers"],
                          json=_body(kind="stock_clearance", days=10, title="Ten days of stock",
                                     price_amount=None, quantity_available=None, publish=False))
    assert r.status_code == 201
    reference = r.json()["listing"]["reference"]
    r = await client.post(f"{BASE}/listings/{reference}/publish", headers=member["headers"])
    assert r.status_code == 422 and "price and a quantity" in r.json()["detail"]

    r = await client.post(f"{BASE}/listings", headers=member["headers"],
                          json=_body(kind="stock_clearance", days=-1, title="Yesterday"))
    assert r.status_code == 422 and "in the past" in r.json()["detail"]


async def test_a_stock_backed_listing_takes_its_price_and_quantity_from_the_stock_record(client):
    member = await _member(client)
    stock_id = await _stock(client, member)
    listing = await _create(client, member, kind="stock_clearance", days=10,
                            stock_item_id=stock_id, price_amount=999, quantity_available=1,
                            title=f"Clearing lot {uuid.uuid4().hex[:6]}", category=None, quantity_unit=None)
    assert listing["price_amount"] == 20            # the wholesale price on the record
    assert listing["quantity_available"] == 100
    assert listing["price_basis"] == "stock_record"
    assert listing["quantity_unit"] == "bunches"
    assert listing["category"] == "produce"

    # The listing cannot claim a number its own evidence does not say.
    for patch in ({"price_amount": 15}, {"quantity_available": 500}):
        r = await client.patch(f"{BASE}/listings/{listing['reference']}", headers=member["headers"],
                               json=patch)
        assert r.status_code == 422 and "stock record" in r.json()["detail"]

    stranger = await _member(client)
    other_stock = await _stock(client, stranger)
    r = await client.post(f"{BASE}/listings", headers=member["headers"],
                          json=_body(kind="stock_clearance", days=10, stock_item_id=other_stock,
                                     title="Someone else's stock"))
    assert r.status_code == 404
    r = await client.post(f"{BASE}/listings", headers=member["headers"],
                          json=_body(kind="offer", stock_item_id=stock_id, title="Not clearance"))
    assert r.status_code == 422 and "Only a clearance listing" in r.json()["detail"]


async def test_a_duplicate_is_refused_unless_forced_and_the_category_is_not_case_sensitive(client):
    member = await _member(client)
    first = await _create(client, member, category="Electronics", title="Refurbished phones")
    r = await client.post(f"{BASE}/listings", headers=member["headers"],
                          json=_body(category="electronics", title="  refurbished   PHONES "))
    assert r.status_code == 409 and first["reference"] in r.json()["detail"]

    r = await client.post(f"{BASE}/listings", headers=member["headers"],
                          json=_body(category="electronics", title="Refurbished phones", force=True))
    assert r.status_code == 201

    # A different owner is not a duplicate.
    other = await _member(client)
    assert (await client.post(f"{BASE}/listings", headers=other["headers"],
                              json=_body(category="electronics", title="Refurbished phones"))
            ).status_code == 201


async def test_a_listing_cannot_be_edited_by_a_stranger_or_after_it_ended(client):
    owner = await _member(client)
    stranger = await _member(client)
    listing = await _create(client, owner)
    r = await client.patch(f"{BASE}/listings/{listing['reference']}", headers=stranger["headers"],
                           json={"title": "Mine now"})
    assert r.status_code == 403
    for action in ("publish", "pause", "withdraw", "sold-out"):
        r = await client.post(f"{BASE}/listings/{listing['reference']}/{action}",
                              headers=stranger["headers"])
        assert r.status_code == 403, action

    assert (await client.post(f"{BASE}/listings/{listing['reference']}/withdraw",
                              headers=owner["headers"])).status_code == 200
    r = await client.patch(f"{BASE}/listings/{listing['reference']}", headers=owner["headers"],
                           json={"title": "Too late"})
    assert r.status_code == 409
    r = await client.post(f"{BASE}/listings/{listing['reference']}/publish", headers=owner["headers"])
    assert r.status_code == 409
    # An expiry cannot be taken away to keep a listing alive for ever.
    r = await client.patch(f"{BASE}/listings/{listing['reference']}", headers=owner["headers"],
                           json={"expires_at": None})
    assert r.status_code == 409  # it has ended, so nothing is editable at all


async def test_an_edit_needs_something_to_change_and_a_listing_needs_an_expiry(client):
    member = await _member(client)
    listing = await _create(client, member)
    r = await client.patch(f"{BASE}/listings/{listing['reference']}", headers=member["headers"], json={})
    assert r.status_code == 422 and "Nothing to change" in r.json()["detail"]
    r = await client.patch(f"{BASE}/listings/{listing['reference']}", headers=member["headers"],
                           json={"expires_at": None})
    assert r.status_code == 422 and "expiry" in r.json()["detail"]
    r = await client.post(f"{BASE}/listings", headers=member["headers"],
                          json={k: v for k, v in _body().items() if k != "expires_at"})
    assert r.status_code == 422  # the schema requires it


# ── browsing ──────────────────────────────────────────────────────────────────


async def test_browse_filters_by_engine_kind_country_category_price_and_words(client):
    member = await _member(client)
    tag = uuid.uuid4().hex[:6]
    wanted = await _create(client, member, kind="wanted", title=f"Looking for a generator {tag}",
                           category="machinery", price_amount=None, quantity_available=None,
                           quantity_unit=None)
    cheap = await _create(client, member, title=f"Cheap fish {tag}", price_amount=100)
    dear = await _create(client, member, title=f"Dear fish {tag}", price_amount=900)
    offers = {cheap["reference"], dear["reference"]}

    async def refs(**params):
        r = await client.get(f"{BASE}/listings", params=params)
        assert r.status_code == 200, r.text
        return {item["reference"] for item in r.json()["items"]}

    assert await refs(q=tag) == offers | {wanted["reference"]}
    assert await refs(q=tag, engine="advert", kind="wanted") == {wanted["reference"]}
    assert await refs(q=tag, kind="offer") == offers
    assert await refs(q=tag, category="FOOD") == offers
    assert cheap["reference"] in await refs(q=tag, max_price=200)
    assert dear["reference"] not in await refs(q=tag, max_price=200)
    assert await refs(q=tag, country="uganda") == set()
    assert await refs(q=tag, country="Kenya") == offers | {wanted["reference"]}
    assert await refs(q=tag, currency="UGX") == set()
    # A word that is in no title, description or town.
    assert await refs(q=tag, category="machinery") == {wanted["reference"]}
    assert await refs(q="zxq-none-such") == set()

    for params in ({"engine": "bazaar"}, {"kind": "bargain"}, {"country": "RW"}, {"currency": "USD"}):
        r = await client.get(f"{BASE}/listings", params=params)
        assert r.status_code == 422, params


async def test_browse_orders_by_distance_and_a_radius_needs_a_point(client):
    near_owner = await _member(client)
    far_owner = await _member(client)
    tag = uuid.uuid4().hex[:6]
    near = await _create(client, near_owner, title=f"Near {tag}", latitude=NEAR[0], longitude=NEAR[1])
    far = await _create(client, far_owner, title=f"Far {tag}", latitude=FAR[0], longitude=FAR[1])

    r = await client.get(f"{BASE}/listings", params={"q": tag, "lat": KISUMU[0], "lng": KISUMU[1]})
    items = r.json()["items"]
    assert [item["reference"] for item in items] == [near["reference"], far["reference"]]
    assert items[0]["distance_km"] < items[1]["distance_km"]
    # A listing with no point has no distance, and is never invented one.
    assert all("distance_km" in item for item in items)

    r = await client.get(f"{BASE}/listings", params={"q": tag, "lat": KISUMU[0], "lng": KISUMU[1],
                                                     "radius_km": 5})
    assert [item["reference"] for item in r.json()["items"]] == [near["reference"]]
    assert (await client.get(f"{BASE}/listings", params={"radius_km": 5})).status_code == 422
    assert (await client.get(f"{BASE}/listings", params={"lat": KISUMU[0]})).status_code == 422

    # Paging says where to carry on from, and stops saying it at the end.
    page = (await client.get(f"{BASE}/listings", params={"q": tag, "limit": 1})).json()
    assert len(page["items"]) == 1 and page["next_offset"] == 1
    last = (await client.get(f"{BASE}/listings", params={"q": tag, "limit": 1, "offset": 1})).json()
    assert len(last["items"]) == 1 and last["next_offset"] is None


async def test_browse_can_be_limited_to_one_owner(client):
    owner = await _member(client)
    other = await _member(client)
    tag = uuid.uuid4().hex[:6]
    mine = await _create(client, owner, title=f"Mine {tag}")
    await _create(client, other, title=f"Theirs {tag}")
    r = await client.get(f"{BASE}/listings", params={"q": tag, "owner": f"@{owner['handle'].upper()}"})
    assert [item["reference"] for item in r.json()["items"]] == [mine["reference"]]
    assert r.json()["items"][0]["owner"]["handle"] == owner["handle"]


async def test_a_sponsored_listing_comes_first_and_only_while_it_is_paid_for(client, monkeypatch):
    owner = await _member(client)
    staff = await _member(client)
    monkeypatch.setattr(settings, "MARKET_OPS_ROLES", f"clerk:{staff['handle']}")
    tag = uuid.uuid4().hex[:6]
    plain = await _create(client, owner, title=f"Plain {tag}")
    promoted = await _create(client, owner, title=f"Promoted {tag}")

    assert (await client.post(f"{BASE}/listings/{promoted['reference']}/sponsor",
                              headers=owner["headers"], json={"days": 7})).status_code == 403
    r = await client.post(f"{BASE}/listings/{promoted['reference']}/sponsor",
                          headers=staff["headers"], json={"days": 7})
    assert r.status_code == 200 and r.json()["listing"]["sponsored"] is True

    r = await client.get(f"{BASE}/listings", params={"q": tag})
    assert [item["reference"] for item in r.json()["items"]] == [promoted["reference"], plain["reference"]]

    # Once the paid period is over it is an ordinary listing again.
    async with async_session() as db:
        await db.execute(update(CommercialListing)
                         .where(CommercialListing.id == uuid.UUID(promoted["id"]))
                         .values(sponsored_until=datetime.utcnow() - timedelta(hours=1)))
        await db.commit()
    r = await client.get(f"{BASE}/listings", params={"q": tag})
    assert r.json()["items"][0]["sponsored"] is False


# ── shares ────────────────────────────────────────────────────────────────────


async def test_a_share_is_a_tracked_link_and_its_text_is_the_owners_own_words(client):
    owner = await _member(client)
    listing = await _create(client, owner)
    r = await client.post(f"{BASE}/listings/{listing['reference']}/share", headers=owner["headers"],
                          json={"channel": "whatsapp", "material_title": "Friday fish, Kisumu"})
    assert r.status_code == 201, r.text
    body = r.json()
    code = body["share"]["code"]
    assert len(code) == 8 and code == code.upper()
    assert body["share"]["destination_path"] == f"/l/{listing['reference']}"
    assert body["share_path"] == f"/s/{code}"
    assert body["text"].splitlines()[0] == (
        "Fresh tilapia, wholesale — KES 450 per kg — 120 kg available — Kisumu, Kenya.")
    assert body["text"].splitlines()[1] == f"http://test/l/{listing['reference']} (/s/{code})"

    # An advert with no quantity does not get a sentence about stock.
    advert = await _create(client, owner, title="A shop for sale", kind="offer",
                           quantity_available=None, quantity_unit=None, price_amount=None)
    r = await client.post(f"{BASE}/listings/{advert['reference']}/share", headers=owner["headers"],
                          json={"channel": "instagram"})
    assert r.json()["text"].splitlines()[0] == "A shop for sale — Price on request — Kisumu, Kenya."

    r = await client.post(f"{BASE}/listings/{listing['reference']}/share", headers=owner["headers"],
                          json={"channel": "carrier-pigeon"})
    assert r.status_code == 422 and "channel must be one of" in r.json()["detail"]


async def test_a_shared_link_opens_for_a_stranger_and_counts_the_visit(client):
    owner = await _member(client)
    listing = await _create(client, owner)
    code = (await client.post(f"{BASE}/listings/{listing['reference']}/share",
                              headers=owner["headers"], json={"channel": "whatsapp"})).json()["share"]["code"]

    r = await client.get(f"{BASE}/s/{code.lower()}")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["share"]["available"] is True and body["share"]["reason"] is None
    assert body["listing"]["reference"] == listing["reference"]
    assert body["destination_path"] == f"/l/{listing['reference']}"
    assert body["listing"]["approximate"] is True  # a stranger still gets an area

    tapped = (await client.get(f"{BASE}/t/{code}")).json()
    assert tapped["available"] is True
    assert tapped["material_title"] == listing["title"]
    assert tapped["destination"] == f"/l/{listing['reference']}"
    assert tapped["tracked_visits"] == 2
    assert (await client.get(f"{BASE}/s/NOSUCHCD")).status_code == 404


async def test_leaving_active_takes_the_shares_down_and_publishing_restores_only_those(client):
    owner = await _member(client)
    listing = await _create(client, owner)
    kept = (await client.post(f"{BASE}/listings/{listing['reference']}/share", headers=owner["headers"],
                              json={"channel": "whatsapp"})).json()["share"]["code"]
    dropped = (await client.post(f"{BASE}/listings/{listing['reference']}/share", headers=owner["headers"],
                                 json={"channel": "tiktok"})).json()["share"]["code"]
    assert (await client.post(f"{BASE}/shares/{dropped}/withdraw", headers=owner["headers"])).status_code == 200
    assert (await client.post(f"{BASE}/shares/{dropped}/withdraw", headers=owner["headers"])).status_code == 409

    paused = (await client.post(f"{BASE}/listings/{listing['reference']}/pause",
                                headers=owner["headers"])).json()["listing"]
    assert paused["status"] == "paused"
    # The live share goes down with the listing. The one somebody already
    # withdrew stays withdrawn: a pause does not undo a person's decision.
    assert {share["code"]: share["status"] for share in paused["distributions"]} == {
        kept: "unavailable", dropped: "withdrawn"}
    # A paused listing is not something to open from a link.
    assert (await client.get(f"{BASE}/listings/{listing['reference']}")).status_code == 404
    tapped = (await client.get(f"{BASE}/t/{kept}")).json()
    assert tapped["available"] is False and tapped["reason"] == "listing_paused"
    assert tapped["tracked_visits"] == 0  # a dead link is not a visit

    back = (await client.post(f"{BASE}/listings/{listing['reference']}/publish",
                              headers=owner["headers"])).json()["listing"]
    assert back["status"] == "active"
    assert {share["code"]: share["status"] for share in back["distributions"]} == {
        kept: "active", dropped: "withdrawn"}
    assert (await client.get(f"{BASE}/t/{kept}")).json()["available"] is True
    assert (await client.get(f"{BASE}/t/{dropped}")).json()["reason"] == "share_unavailable"

    sold = (await client.post(f"{BASE}/listings/{listing['reference']}/sold-out",
                              headers=owner["headers"])).json()["listing"]
    assert sold["status"] == "sold_out" and sold["quantity_available"] == 0
    assert (await client.get(f"{BASE}/t/{kept}")).json()["reason"] == "listing_sold_out"


async def test_a_share_can_be_withdrawn_by_its_maker_or_the_owner_only(client):
    owner = await _member(client)
    sharer = await _member(client)
    stranger = await _member(client)
    listing = await _create(client, owner)
    code = (await client.post(f"{BASE}/listings/{listing['reference']}/share",
                              headers=sharer["headers"], json={"channel": "sms"})).json()["share"]["code"]

    assert (await client.post(f"{BASE}/shares/{code}/withdraw", headers=stranger["headers"])).status_code == 403
    # A stranger's share of an active listing is allowed: sharing is how things move.
    assert (await client.post(f"{BASE}/shares/{code}/withdraw", headers=sharer["headers"])).status_code == 200
    assert (await client.get(f"{BASE}/t/{code}")).json()["reason"] == "share_unavailable"

    # The owner cannot share a listing that has ended.
    await client.post(f"{BASE}/listings/{listing['reference']}/withdraw", headers=owner["headers"])
    r = await client.post(f"{BASE}/listings/{listing['reference']}/share", headers=owner["headers"],
                          json={"channel": "web"})
    assert r.status_code == 409


async def test_a_listing_past_its_date_is_expired_wherever_time_is_read(client):
    owner = await _member(client)
    listing = await _create(client, owner)
    code = (await client.post(f"{BASE}/listings/{listing['reference']}/share", headers=owner["headers"],
                              json={"channel": "whatsapp"})).json()["share"]["code"]

    async with async_session() as db:
        await db.execute(update(CommercialListing)
                         .where(CommercialListing.id == uuid.UUID(listing["id"]))
                         .values(expires_at=datetime.utcnow() - timedelta(hours=1)))
        await db.commit()

    # Nobody opened it since its date passed, so the read has to end it.
    tapped = (await client.get(f"{BASE}/t/{code}")).json()
    assert tapped["available"] is False and tapped["reason"] == "listing_expired"
    assert (await client.get(f"{BASE}/listings/{listing['reference']}")).json()["status"] == "expired"
    assert listing["reference"] not in [item["reference"] for item in
                                        (await client.get(f"{BASE}/listings")).json()["items"]]
    mine = (await client.get(f"{BASE}/listings/mine", headers=owner["headers"])).json()["items"]
    assert mine[0]["status"] == "expired"
    assert (await client.post(f"{BASE}/listings/{listing['reference']}/enquiries",
                              headers=(await _member(client))["headers"],
                              json={"message": "Still there?"})).status_code == 409


# ── enquiries ─────────────────────────────────────────────────────────────────


async def test_a_contact_detail_needs_consent_and_is_read_only_by_the_two_parties(client):
    owner = await _member(client)
    buyer = await _member(client)
    third = await _member(client)
    listing = await _create(client, owner)

    r = await client.post(f"{BASE}/listings/{listing['reference']}/enquiries", headers=buyer["headers"],
                          json={"message": "Is it fresh?", "contact_phone": "+254700000001"})
    assert r.status_code == 422 and "consent" in r.json()["detail"]

    r = await client.post(f"{BASE}/listings/{listing['reference']}/enquiries", headers=buyer["headers"],
                          json={"message": "Is it fresh?", "contact_phone": "+254700000001",
                                "contact_email": "Buyer@Example.com", "contact_consent": True,
                                "quantity_requested": 20})
    assert r.status_code == 201, r.text
    enquiry = r.json()["enquiry"]
    assert enquiry["status"] == "open" and enquiry["quantity_requested"] == 20
    assert enquiry["contact_phone"] == "+254700000001"
    assert enquiry["contact_email"] == "buyer@example.com"
    assert enquiry["contact_consent_at"]

    # The owner sees it, the buyer sees it, a third member does not get to.
    seen = (await client.get(f"{BASE}/listings/{listing['reference']}",
                             headers=owner["headers"])).json()["enquiries"][0]
    assert seen["contact_phone"] == "+254700000001"
    assert (await client.get(f"{BASE}/enquiries/mine", headers=third["headers"])).json() == {
        "received": [], "sent": []}
    assert (await client.post(f"{BASE}/enquiries/{enquiry['id']}/respond", headers=third["headers"],
                              json={"reply": "Mine"})).status_code == 403

    # With no contact detail there is nothing to consent to, and nothing stored.
    plain = await client.post(f"{BASE}/listings/{listing['reference']}/enquiries", headers=third["headers"],
                              json={"message": "How much for 5 kg?"})
    assert plain.status_code == 201
    assert "contact_phone" not in plain.json()["enquiry"]

    # Nobody asks about their own listing or about one that is not live.
    assert (await client.post(f"{BASE}/listings/{listing['reference']}/enquiries",
                              headers=owner["headers"], json={"message": "Hi me"})).status_code == 422
    await client.post(f"{BASE}/listings/{listing['reference']}/pause", headers=owner["headers"])
    assert (await client.post(f"{BASE}/listings/{listing['reference']}/enquiries",
                              headers=buyer["headers"], json={"message": "Hello?"})).status_code == 409


async def test_the_owner_answers_converts_and_closes_and_the_buyer_is_told(client):
    owner = await _member(client)
    buyer = await _member(client)
    listing = await _create(client, owner)
    enquiry = (await client.post(f"{BASE}/listings/{listing['reference']}/enquiries",
                                 headers=buyer["headers"], json={"message": "Can I get 20 kg?"})
               ).json()["enquiry"]

    r = await client.post(f"{BASE}/enquiries/{enquiry['id']}/respond", headers=owner["headers"],
                          json={"reply": "Yes, Friday morning."})
    assert r.status_code == 200
    assert r.json()["enquiry"]["status"] == "answered"
    assert r.json()["enquiry"]["owner_reply"] == "Yes, Friday morning."

    r = await client.post(f"{BASE}/enquiries/{enquiry['id']}/convert", headers=buyer["headers"])
    assert r.status_code == 403  # only the owner says it became a sale
    r = await client.post(f"{BASE}/enquiries/{enquiry['id']}/convert", headers=owner["headers"])
    assert r.json()["enquiry"]["status"] == "converted"
    r = await client.post(f"{BASE}/enquiries/{enquiry['id']}/respond", headers=owner["headers"],
                          json={"reply": "And again"})
    assert r.status_code == 409

    r = await client.post(f"{BASE}/enquiries/{enquiry['id']}/close", headers=buyer["headers"])
    assert r.json()["enquiry"]["status"] == "closed"
    assert (await client.post(f"{BASE}/enquiries/{enquiry['id']}/close",
                              headers=buyer["headers"])).status_code == 409

    sent = (await client.get(f"{BASE}/enquiries/mine", headers=buyer["headers"])).json()
    received = (await client.get(f"{BASE}/enquiries/mine", headers=owner["headers"])).json()
    assert [e["id"] for e in sent["sent"]] == [enquiry["id"]]
    assert [e["id"] for e in received["received"]] == [enquiry["id"]]

    async with async_session() as db:
        kinds = set((await db.execute(
            select(Notification.notification_type).where(Notification.recipient_id == uuid.UUID(owner["id"]))
        )).scalars().all())
        assert NotificationType.LISTING_ENQUIRY in kinds
        buyer_kinds = set((await db.execute(
            select(Notification.notification_type).where(Notification.recipient_id == uuid.UUID(buyer["id"]))
        )).scalars().all())
        assert NotificationType.LISTING_ENQUIRY in buyer_kinds
        # The Inbox reads `to` from the payload, so a notification about a
        # listing opens that listing even without an entry in its type table.
        sent_to = (await db.execute(
            select(Notification.data).where(Notification.recipient_id == uuid.UUID(buyer["id"]),
                                            Notification.notification_type == NotificationType.LISTING_ENQUIRY)
        )).scalars().all()
        assert sent_to and all(n.get("to") == f"/l/{listing['reference']}" for n in sent_to)


async def test_an_enquiry_may_say_which_share_it_came_through_and_only_that_listings(client):
    owner = await _member(client)
    buyer = await _member(client)
    listing = await _create(client, owner)
    other = await _create(client, owner, title="Something else entirely")
    good = (await client.post(f"{BASE}/listings/{listing['reference']}/share", headers=owner["headers"],
                              json={"channel": "whatsapp"})).json()["share"]["code"]
    theirs = (await client.post(f"{BASE}/listings/{other['reference']}/share", headers=owner["headers"],
                                json={"channel": "whatsapp"})).json()["share"]["code"]

    r = await client.post(f"{BASE}/listings/{listing['reference']}/enquiries", headers=buyer["headers"],
                          json={"message": "I saw this on WhatsApp", "code": good})
    assert r.status_code == 201 and r.json()["enquiry"]["distribution_code"] == good
    r = await client.post(f"{BASE}/listings/{listing['reference']}/enquiries", headers=buyer["headers"],
                          json={"message": "From the wrong link", "code": theirs})
    assert r.status_code == 422 and "not for this listing" in r.json()["detail"]


# ── reports and operations ────────────────────────────────────────────────────


async def test_a_report_is_one_per_member_and_upholding_it_withdraws_the_listing(client, monkeypatch):
    owner = await _member(client)
    reporter = await _member(client)
    staff = await _member(client)
    monkeypatch.setattr(settings, "MARKET_OPS_ROLES", f"admin:{staff['handle']}")
    listing = await _create(client, owner)
    code = (await client.post(f"{BASE}/listings/{listing['reference']}/share", headers=owner["headers"],
                              json={"channel": "whatsapp"})).json()["share"]["code"]

    r = await client.post(f"{BASE}/listings/{listing['reference']}/report", headers=reporter["headers"],
                          json={"reason": "misleading", "detail": "The photo is not this fish."})
    assert r.status_code == 201 and r.json()["report"]["status"] == "open"
    assert (await client.post(f"{BASE}/listings/{listing['reference']}/report", headers=reporter["headers"],
                              json={"reason": "duplicate"})).status_code == 409
    assert (await client.post(f"{BASE}/listings/{listing['reference']}/report", headers=owner["headers"],
                              json={"reason": "other"})).status_code == 422
    assert (await client.post(f"{BASE}/listings/{listing['reference']}/report", headers=reporter["headers"],
                              json={"reason": "boring"})).status_code == 422

    # The owner's desk counts it; operations see it; a member does not.
    assert (await client.get(f"{BASE}/listings/{listing['reference']}",
                             headers=owner["headers"])).json()["reports"] == {"open": 1}
    assert (await client.get(f"{BASE}/reports", headers=reporter["headers"])).status_code == 403
    queue = (await client.get(f"{BASE}/reports", headers=staff["headers"])).json()["reports"]
    row = next(item for item in queue if item["id"] == r.json()["report"]["id"])
    assert row["listing_reference"] == listing["reference"]

    resolved = await client.post(f"{BASE}/reports/{row['id']}/resolve", headers=staff["headers"],
                                 json={"status": "upheld", "note": "Photo does not match."})
    assert resolved.status_code == 200 and resolved.json()["report"]["status"] == "upheld"
    # A listing found misleading does not stay up while somebody reads the note.
    assert (await client.get(f"{BASE}/listings/{listing['reference']}")).json()["status"] == "withdrawn"
    assert (await client.get(f"{BASE}/t/{code}")).json()["reason"] == "listing_withdrawn"
    assert (await client.post(f"{BASE}/reports/{row['id']}/resolve", headers=staff["headers"],
                              json={"status": "dismissed"})).status_code == 409


async def test_a_dismissed_report_leaves_the_listing_alone(client, monkeypatch):
    owner = await _member(client)
    reporter = await _member(client)
    staff = await _member(client)
    monkeypatch.setattr(settings, "MARKET_OPS_ROLES", f"admin:{staff['handle']}")
    listing = await _create(client, owner)
    report = (await client.post(f"{BASE}/listings/{listing['reference']}/report", headers=reporter["headers"],
                                json={"reason": "expired"})).json()["report"]
    r = await client.post(f"{BASE}/reports/{report['id']}/resolve", headers=staff["headers"],
                          json={"status": "dismissed"})
    assert r.status_code == 200
    assert (await client.get(f"{BASE}/listings/{listing['reference']}")).json()["status"] == "active"


# ── artists and licences ──────────────────────────────────────────────────────


async def test_a_rate_card_listing_takes_the_cheapest_active_package_and_there_is_one_per_owner(client):
    artist = await _member(client)
    await _rate_card(client, artist, prices=(85000, 32000))
    listing = await _create(client, artist, kind="rate_card", title="Live sets for hire",
                            price_amount=None, price_unit="per_item", quantity_available=None,
                            quantity_unit=None, category="music")
    assert listing["price_amount"] == 32000
    assert listing["price_unit"] == "per_event"
    assert listing["engine"] == "artist"
    assert [p["price_amount"] for p in listing["packages"]] == [32000.0, 85000.0]

    r = await client.post(f"{BASE}/listings", headers=artist["headers"],
                          json=_body(kind="rate_card", title="Another card", force=True))
    assert r.status_code == 409 and "already have a rate-card listing" in r.json()["detail"]
    r = await client.patch(f"{BASE}/listings/{listing['reference']}", headers=artist["headers"],
                           json={"price_amount": 1000})
    assert r.status_code == 422 and "takes its price from the card" in r.json()["detail"]


async def test_a_rate_card_listing_in_another_market_needs_its_packages_in_that_currency(client):
    artist = await _member(client, country="UG")
    await _rate_card(client, artist, prices=(900000, 400000), currency="UGX")
    listing = await _create(client, artist, kind="rate_card", title="Live sets, Kampala",
                            price_amount=None, quantity_available=None, quantity_unit=None, town="Kampala")
    assert (listing["country"], listing["currency"], listing["price_amount"]) == ("UG", "UGX", 400000.0)

    kenyan = await _member(client)
    await _rate_card(client, kenyan, prices=(85000,))
    r = await client.post(f"{BASE}/listings", headers=kenyan["headers"],
                          json=_body(kind="rate_card", title="Nairobi rates", country="Uganda",
                                     price_amount=None, quantity_available=None, quantity_unit=None))
    assert r.status_code == 422 and "priced in KES" in r.json()["detail"]


async def _licence_setup(client, fee=None):
    advertiser = await _member(client)
    artist = await _member(client)
    advert = await _create(client, advertiser, kind="offer", title="Launch night, need a band",
                           price_amount=None, quantity_available=None, quantity_unit=None,
                           category="events")
    await _rate_card(client, artist)
    card = await _create(client, artist, kind="rate_card", title="Live sets for hire",
                         price_amount=None, quantity_available=None, quantity_unit=None, category="music")
    body = {"rate_card_reference": card["reference"], "duration_start": _iso(1), "duration_end": _iso(8),
            "terms": "Two 45-minute sets, sound included."}
    if fee is not None:
        body["fee_amount"] = fee
    r = await client.post(f"{BASE}/listings/{advert['reference']}/licences", headers=artist["headers"],
                          json=body)
    assert r.status_code == 201, r.text
    return advertiser, artist, advert, card, r.json()["licence"]


async def test_a_licence_is_proposed_by_the_artist_and_accepted_only_by_the_advertiser(client):
    advertiser, artist, advert, card, licence = await _licence_setup(client)
    assert licence["status"] == "proposed"
    assert licence["fee_amount"] == 32000 and licence["currency"] == "KES"
    assert licence["viewer_role"] == "artist"
    assert licence["advertiser"]["handle"] == advertiser["handle"]
    assert licence["rate_card_listing"]["reference"] == card["reference"]

    # A proposal is not a licence: the artist cannot accept their own offer.
    assert (await client.post(f"{BASE}/licences/{licence['id']}/accept",
                              headers=artist["headers"])).status_code == 403
    stranger = await _member(client)
    assert (await client.post(f"{BASE}/licences/{licence['id']}/accept",
                              headers=stranger["headers"])).status_code == 403
    assert (await client.get(f"{BASE}/licences/{licence['id']}", headers=stranger["headers"])).status_code == 403

    r = await client.post(f"{BASE}/licences/{licence['id']}/accept", headers=advertiser["headers"])
    assert r.status_code == 200
    assert r.json()["licence"]["status"] == "active" and r.json()["licence"]["accepted_at"]
    assert r.json()["licence"]["viewer_role"] == "advertiser"
    # And the advertiser cannot withdraw the artist's proposal.
    assert (await client.post(f"{BASE}/licences/{licence['id']}/withdraw-proposal",
                              headers=advertiser["headers"])).status_code == 403


async def test_only_the_artist_can_withdraw_an_unaccepted_proposal_and_only_at_once(client):
    advertiser, artist, advert, card, licence = await _licence_setup(client)
    r = await client.post(f"{BASE}/licences/{licence['id']}/withdraw-proposal", headers=artist["headers"])
    assert r.status_code == 200 and r.json()["licence"]["status"] == "withdrawn"
    assert (await client.post(f"{BASE}/licences/{licence['id']}/accept",
                              headers=advertiser["headers"])).status_code == 409

    # The same pair cannot be proposed twice for the same advert.
    r = await client.post(f"{BASE}/listings/{advert['reference']}/licences", headers=artist["headers"],
                          json={"rate_card_reference": card["reference"], "duration_start": _iso(1),
                                "duration_end": _iso(8)})
    assert r.status_code == 409


async def test_a_licence_in_force_ends_only_when_one_side_asks_and_the_other_confirms(client):
    advertiser, artist, advert, card, licence = await _licence_setup(client)
    await client.post(f"{BASE}/licences/{licence['id']}/accept", headers=advertiser["headers"])

    # Neither side can switch a running campaign off alone.
    assert (await client.post(f"{BASE}/licences/{licence['id']}/withdraw-proposal",
                              headers=artist["headers"])).status_code == 409
    r = await client.post(f"{BASE}/licences/{licence['id']}/request-withdrawal", headers=artist["headers"])
    assert r.status_code == 200 and r.json()["licence"]["status"] == "withdrawal_requested"
    assert r.json()["licence"]["withdrawal_requested_by"] == artist["id"]
    assert (await client.post(f"{BASE}/licences/{licence['id']}/confirm-withdrawal",
                              headers=artist["headers"])).status_code == 409

    r = await client.post(f"{BASE}/licences/{licence['id']}/confirm-withdrawal", headers=advertiser["headers"])
    assert r.status_code == 200
    assert r.json()["licence"]["status"] == "withdrawn"
    assert r.json()["licence"]["withdrawal_confirmed_at"]

    # The advertiser can be the one who asks, too.
    other_advertiser, other_artist, _, _, second = await _licence_setup(client, fee=40000)
    assert second["fee_amount"] == 40000
    await client.post(f"{BASE}/licences/{second['id']}/accept", headers=other_advertiser["headers"])
    await client.post(f"{BASE}/licences/{second['id']}/request-withdrawal", headers=other_advertiser["headers"])
    r = await client.post(f"{BASE}/licences/{second['id']}/confirm-withdrawal", headers=other_artist["headers"])
    assert r.json()["licence"]["status"] == "withdrawn"


async def test_only_the_artist_says_they_were_paid_and_only_the_advertiser_records_results(client):
    advertiser, artist, advert, card, licence = await _licence_setup(client)

    # Nothing to record before the licence was accepted.
    assert (await client.post(f"{BASE}/licences/{licence['id']}/payment", headers=artist["headers"],
                              json={"status": "paid"})).status_code == 409
    await client.post(f"{BASE}/licences/{licence['id']}/accept", headers=advertiser["headers"])

    assert (await client.post(f"{BASE}/licences/{licence['id']}/payment", headers=advertiser["headers"],
                              json={"status": "paid"})).status_code == 403
    r = await client.post(f"{BASE}/licences/{licence['id']}/payment", headers=artist["headers"],
                          json={"status": "paid", "note": "Received by M-Pesa."})
    assert r.status_code == 200
    assert r.json()["licence"]["payment_status"] == "paid" and r.json()["licence"]["paid_at"]

    # Either side may say the payment is in dispute.
    r = await client.post(f"{BASE}/licences/{licence['id']}/payment", headers=advertiser["headers"],
                          json={"status": "disputed"})
    assert r.json()["licence"]["payment_status"] == "disputed"
    assert (await client.post(f"{BASE}/licences/{licence['id']}/payment", headers=artist["headers"],
                              json={"status": "refunded"})).status_code == 422

    assert (await client.post(f"{BASE}/licences/{licence['id']}/results", headers=artist["headers"],
                              json={"results": {"reach": "12,000"}})).status_code == 403
    r = await client.post(f"{BASE}/licences/{licence['id']}/results", headers=advertiser["headers"],
                          json={"results": {"reach": "12,000 views", "note": "From the band's post."}})
    assert r.status_code == 200
    assert r.json()["licence"]["results"]["reach"] == "12,000 views"
    assert r.json()["licence"]["results_recorded_at"]

    mine = (await client.get(f"{BASE}/licences/mine", headers=artist["headers"])).json()["items"]
    assert [item["id"] for item in mine] == [licence["id"]]
    assert mine[0]["viewer_role"] == "artist"


async def test_a_licence_proposal_must_be_a_rate_card_for_someone_elses_live_advert(client):
    advertiser = await _member(client)
    artist = await _member(client)
    stranger = await _member(client)
    await _rate_card(client, artist)
    card = await _create(client, artist, kind="rate_card", title="Live sets for hire",
                         price_amount=None, quantity_available=None, quantity_unit=None, category="music")
    advert = await _create(client, advertiser, kind="offer", title="Launch night, need a band",
                           price_amount=None, quantity_available=None, quantity_unit=None)
    stock = await _create(client, advertiser, kind="stock_clearance", days=10, title="Clearing speakers")

    async def propose(listing_reference, headers, **overrides):
        body = {"rate_card_reference": card["reference"], "duration_start": _iso(1), "duration_end": _iso(8)}
        body.update(overrides)
        return await client.post(f"{BASE}/listings/{listing_reference}/licences", headers=headers, json=body)

    assert (await propose(advert["reference"], stranger["headers"])).status_code == 403
    assert (await propose(stock["reference"], artist["headers"])).status_code == 422
    assert (await propose(advert["reference"], artist["headers"],
                          rate_card_reference=stock["reference"])).status_code == 404
    assert (await propose(advert["reference"], artist["headers"],
                          duration_end=_iso(0))).status_code == 422
    assert (await propose(advert["reference"], artist["headers"],
                          duration_start=_iso(8), duration_end=_iso(1))).status_code == 422

    await client.post(f"{BASE}/listings/{advert['reference']}/pause", headers=advertiser["headers"])
    assert (await propose(advert["reference"], artist["headers"])).status_code == 409

    # The artist cannot license their own advert.
    own = await _create(client, artist, kind="offer", title="My own gig", price_amount=None,
                        quantity_available=None, quantity_unit=None)
    assert (await propose(own["reference"], artist["headers"])).status_code == 422


async def test_a_licence_past_its_end_is_expired_when_time_is_read(client):
    advertiser, artist, advert, card, licence = await _licence_setup(client)
    await client.post(f"{BASE}/licences/{licence['id']}/accept", headers=advertiser["headers"])

    async with async_session() as db:
        # Both ends move: the duration is a range, and the table says so.
        await db.execute(update(CampaignLicence).where(CampaignLicence.id == uuid.UUID(licence["id"]))
                         .values(duration_start=datetime.utcnow() - timedelta(days=10),
                                 duration_end=datetime.utcnow() - timedelta(hours=1)))
        await db.commit()

    mine = (await client.get(f"{BASE}/licences/mine", headers=artist["headers"])).json()["items"]
    assert mine[0]["status"] == "expired"
    # A licence that ran out cannot be acted on as if it were still running.
    assert (await client.post(f"{BASE}/licences/{licence['id']}/request-withdrawal",
                              headers=artist["headers"])).status_code == 409


# ── intelligence ──────────────────────────────────────────────────────────────


async def test_a_market_price_needs_five_owners_behind_it(client):
    region = f"Testville-{uuid.uuid4().hex[:8]}"
    category = f"cat-{uuid.uuid4().hex[:6]}"
    prices = [100, 120, 140, 160, 1000]
    for index, price in enumerate(prices):
        member = await _member(client)
        await _create(client, member, kind="stock_clearance", days=10, title=f"Lot {index} in {region}",
                       category=category, town=region, county=region, price_amount=price,
                       quantity_available=10, quantity_unit="bags", latitude=None, longitude=None)

    reader = await _member(client)
    params = {"region": region, "category": category, "window_days": 30}
    before = (await client.get(f"{BASE}/intelligence", headers=reader["headers"], params=params)).json()
    assert before["clearance"]["listings"] == 5
    assert before["clearance"]["owners"] == 5
    assert before["clearance"]["units"] == 50
    assert before["clearance"]["prices"]["KES"]["median"] == 140.0
    assert before["min_owners_for_a_price"] == 5

    # Four owners are four people's prices, not a market's.
    async with async_session() as db:
        rows = (await db.execute(select(CommercialListing.id).where(CommercialListing.town == region)
                                 .order_by(CommercialListing.created_at.asc()))).scalars().all()
        await db.execute(update(CommercialListing).where(CommercialListing.id == rows[-1])
                         .values(status="withdrawn"))
        await db.commit()
    after = (await client.get(f"{BASE}/intelligence", headers=reader["headers"], params=params)).json()
    assert after["clearance"]["owners"] == 4
    assert after["clearance"]["prices"]["KES"]["median"] is None
    assert after["clearance"]["prices"]["KES"]["owners"] == 4


async def test_intelligence_counts_enquiries_and_is_scoped_by_what_is_asked_for(client):
    region = f"Testville-{uuid.uuid4().hex[:8]}"
    category = f"cat-{uuid.uuid4().hex[:6]}"
    seller = await _member(client)
    buyer = await _member(client)
    listing = await _create(client, seller, kind="stock_clearance", days=10, title=f"Shoes in {region}",
                            category=category, town=region, county=region, price_amount=500,
                            quantity_available=40, quantity_unit="pairs", latitude=None, longitude=None)
    enquiry = (await client.post(f"{BASE}/listings/{listing['reference']}/enquiries", headers=buyer["headers"],
                                 json={"message": "20 pairs?"})).json()["enquiry"]
    await client.post(f"{BASE}/enquiries/{enquiry['id']}/convert", headers=seller["headers"])
    # A second lot nobody has asked about, in a category of its own.
    quiet_category = f"cat-{uuid.uuid4().hex[:6]}"
    await _create(client, seller, kind="stock_clearance", days=10, title=f"Sandals in {region}",
                  category=quiet_category, town=region, county=region, price_amount=300,
                  quantity_available=12, quantity_unit="pairs", latitude=None, longitude=None)

    reader = await _member(client)
    r = await client.get(f"{BASE}/intelligence", headers=reader["headers"],
                         params={"region": region, "window_days": 30})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["scope"]["region"] == region
    assert body["enquiries"]["total"] == 1
    assert body["enquiries"]["by_status"]["converted"] == 1
    assert body["enquiries"]["conversion_rate"] == 1.0
    # One owner is one person's price. The count is published; the median is not.
    assert body["clearance"]["prices"] == {"KES": {"listings": 2, "owners": 1, "median": None}}
    # The lot that was asked about is not "quiet". The one nobody asked about is.
    assert body["opportunities"] == [{
        "kind": "quiet_clearance", "category": quiet_category, "listings": 1,
        "note": "1 clearance listing with no enquiry in the window."}]
    assert body["countries"] == {"KE": "Kenya", "UG": "Uganda", "TZ": "Tanzania"}

    # Elsewhere is somebody else's market: the same window returns nothing of it.
    elsewhere = (await client.get(f"{BASE}/intelligence", headers=reader["headers"],
                                  params={"region": "Nowhere-at-all", "window_days": 30})).json()
    assert elsewhere["clearance"]["listings"] == 0 and elsewhere["enquiries"]["total"] == 0
    assert (await client.get(f"{BASE}/intelligence", headers=reader["headers"],
                             params={"window_days": 0})).status_code == 422
    assert (await client.get(f"{BASE}/intelligence", headers=reader["headers"],
                             params={"window_days": 91})).status_code == 422
    assert (await client.get(f"{BASE}/intelligence", headers=reader["headers"],
                             params={"country": "RW"})).status_code == 422


async def test_intelligence_sees_demand_with_no_supply(client):
    region = f"Testville-{uuid.uuid4().hex[:8]}"
    category = f"cat-{uuid.uuid4().hex[:6]}"
    buyer = await _member(client)
    for index in range(2):
        await _create(client, buyer, kind="wanted", title=f"Wanted {index} in {region}", category=category,
                      town=region, county=region, price_amount=None, quantity_available=None,
                      quantity_unit=None, latitude=None, longitude=None)
    reader = await _member(client)
    body = (await client.get(f"{BASE}/intelligence", headers=reader["headers"],
                             params={"region": region, "window_days": 30})).json()
    assert body["advertising"]["by_kind"]["wanted"] == 2
    assert body["advertising"]["active"] == 2
    assert body["opportunities"] == [{
        "kind": "unmet_demand", "category": category, "wanted": 2,
        "note": "2 wanted or tender listings and no clearance stock in this category for the window."}]


# ── the owner's book ──────────────────────────────────────────────────────────


async def test_the_owners_book_counts_enquiries_shares_and_visits(client):
    owner = await _member(client)
    buyer = await _member(client)
    listing = await _create(client, owner)
    code = (await client.post(f"{BASE}/listings/{listing['reference']}/share", headers=owner["headers"],
                              json={"channel": "whatsapp"})).json()["share"]["code"]
    await client.get(f"{BASE}/t/{code}")
    await client.post(f"{BASE}/listings/{listing['reference']}/enquiries", headers=buyer["headers"],
                      json={"message": "Is it fresh?"})

    mine = (await client.get(f"{BASE}/listings/mine", headers=owner["headers"])).json()["items"]
    assert len(mine) == 1
    assert mine[0]["open_enquiries"] == 1
    assert mine[0]["active_shares"] == 1
    assert mine[0]["tracked_visits"] == 1
    assert mine[0]["owner"]["handle"] == owner["handle"]


async def test_exports_are_csv_the_owner_can_keep(client):
    owner = await _member(client)
    buyer = await _member(client)
    listing = await _create(client, owner)
    await client.post(f"{BASE}/listings/{listing['reference']}/share", headers=owner["headers"],
                      json={"channel": "whatsapp", "material_title": "Friday fish"})
    await client.post(f"{BASE}/listings/{listing['reference']}/enquiries", headers=buyer["headers"],
                      json={"message": "20 kg please", "contact_phone": "+254700000001",
                            "contact_consent": True})

    r = await client.get(f"{BASE}/export", headers=owner["headers"])
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/csv")
    assert r.headers["content-disposition"] == 'attachment; filename="soko-listings.csv"'
    rows = list(csv.reader(io.StringIO(r.text)))
    assert rows[0][:4] == ["reference", "engine", "kind", "status"]
    assert rows[1][0] == listing["reference"]

    r = await client.get(f"{BASE}/listings/{listing['reference']}/export", headers=owner["headers"])
    assert r.headers["content-disposition"] == f'attachment; filename="{listing["reference"]}.csv"'
    rows = list(csv.reader(io.StringIO(r.text)))
    assert rows[0][0] == "listing" and rows[0][1] == listing["reference"]
    assert rows[1] == []
    assert rows[2][0] == "enquiry_id" and rows[3][3] == "20 kg please"
    assert rows[3][5] == "+254700000001"
    assert rows[4] == []
    assert rows[5][0] == "share_code" and rows[6][3] == "Friday fish"

    # A listing's record is its owner's, not anybody's.
    assert (await client.get(f"{BASE}/listings/{listing['reference']}/export",
                             headers=buyer["headers"])).status_code == 403


async def test_references_and_share_codes_are_readable_and_never_collide(client):
    member = await _member(client)
    references = set()
    for index in range(12):
        listing = await _create(client, member, title=f"Listing number {index} {uuid.uuid4().hex[:6]}",
                                category=f"cat-{index}")
        assert listing["reference"].startswith("WST-") and len(listing["reference"]) == 10
        assert not set(listing["reference"][4:]) & set("01IO")
        references.add(listing["reference"])
    assert len(references) == 12
    # By reference, case does not matter: a person reads it out.
    r = await client.get(f"{BASE}/listings/{next(iter(references)).lower()}")
    assert r.status_code == 200
    # By id, too.
    listing = await _create(client, member, title="By id")
    assert (await client.get(f"{BASE}/listings/{listing['id']}")).status_code == 200
