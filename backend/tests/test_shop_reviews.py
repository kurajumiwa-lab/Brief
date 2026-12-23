"""A member's review of a shop — the cheap one, and what it earns.

  · any member may review any shop except their own, and a stranger may read
    every review; only a signed-in member may write one;
  · one review per member per shop: a second is refused, an edit replaces it;
  · a member who already rated one of the shop's branches has already spoken,
    and the other way round — one person, one voice;
  · the shop's rating is the mean of every published review of it, branch
    reviews included, and no reviews is not a rating;
  · a five-star average puts the shop's listings first in Soko, and at the top
    of the page in Explore. Position, never a fee.
"""

import uuid
from datetime import datetime, timedelta

import pytest

from tests.test_v35_offers import PASSWORD, _register
from tests.test_v35_offers import ops  # noqa: F401  (fixture reuse)
from tests.test_v38_market_trust import _approve, _branch

pytestmark = pytest.mark.asyncio

KISUMU = (-0.0917, 34.7680)
NEAR = (-0.0950, 34.7700)     # ~0.4 km
FAR = (-0.2300, 34.9900)      # ~27 km
BASE = "/api/shop-reviews"


async def _member(client, prefix):
    handle, headers, vid = await _register(client, prefix)
    return {"handle": handle, "headers": headers, "id": vid}


async def _rate(client, reviewer, shop, rating=5, comment="Great lunch, served on time."):
    return await client.post(f"{BASE}/{shop['id']}", headers=reviewer["headers"],
                             json={"rating": rating, "comment": comment})


async def _shop(client, shop):
    r = await client.get(f"{BASE}/{shop['id']}")
    assert r.status_code == 200, r.text
    return r.json()


async def _listing(client, member, tag, point):
    r = await client.post("/api/commercial/listings", headers=member["headers"], json={
        "kind": "offer", "title": f"Listing {tag}", "description": "Wholesale, iced.",
        "category": "food", "price_amount": 450, "price_unit": "per_kg", "quantity_available": 120,
        "quantity_unit": "kg", "town": "Kisumu", "county": "Kisumu",
        "latitude": point[0], "longitude": point[1],
        "expires_at": (datetime.utcnow() + timedelta(days=7)).isoformat(), "publish": True,
    })
    assert r.status_code == 201, r.text
    return r.json()["listing"]


async def _shelf_item(client, member, tag):
    r = await client.post("/api/outside/content", headers=member["headers"], json={
        "content_type": "listing", "title": f"Shelf {tag}", "body": "Fresh, on the shelf today.",
        "quantity": 20, "category": "food", "price_kes": 300,
    })
    assert r.status_code == 201, r.text
    return r.json()["id"]


# ---------- who may write, who may read -------------------------------------------------------

async def test_any_member_may_review_any_shop_and_a_stranger_may_read_it(client):
    shop, reviewer, other = await _member(client, "rshop"), await _member(client, "rev"), await _member(client, "oth")
    r = await _rate(client, reviewer, shop)
    assert r.status_code == 201, r.text
    assert r.json()["rating"] == 5

    body = await _shop(client, shop)
    assert body["shop"]["rating_avg"] == 5.0 and body["shop"]["rating_count"] == 1
    assert body["shop"]["five_star"] is True
    assert [x["reviewer"]["handle"] for x in body["reviews"]] == [reviewer["handle"]]
    assert body["reviews"][0]["comment"] == "Great lunch, served on time."
    assert body["reviews"][0]["mine"] is False and body["can_review"] is False

    # A member sees their own review marked, and may add one.
    mine = (await client.get(f"{BASE}/{shop['id']}", headers=reviewer["headers"])).json()
    assert mine["reviews"][0]["mine"] is True and mine["can_review"] is True and mine["mine"]["rating"] == 5
    assert (await client.get(f"{BASE}/{shop['id']}", headers=other["headers"])).json()["mine"] is None

    # The same page by handle, for a link that names the shop.
    by_handle = await client.get(f"{BASE}/by-handle/{shop['handle']}")
    assert by_handle.status_code == 200 and by_handle.json()["shop"]["id"] == shop["id"]
    assert (await client.get(f"{BASE}/by-handle/nobody-at-all")).status_code == 404


async def test_only_a_signed_in_member_may_write(client):
    shop, reviewer = await _member(client, "wshop"), await _member(client, "wrev")
    assert (await client.post(f"{BASE}/{shop['id']}", json={"rating": 5})).status_code in (401, 403)
    assert (await client.put(f"{BASE}/{shop['id']}", json={"rating": 5})).status_code in (401, 403)
    assert (await client.delete(f"{BASE}/{shop['id']}")).status_code in (401, 403)
    assert (await _shop(client, shop))["reviews"] == []


async def test_you_cannot_review_your_own_shop(client):
    shop = await _member(client, "self")
    r = await _rate(client, shop, shop)
    assert r.status_code == 403 and "your own shop" in r.json()["detail"]
    assert (await client.get(f"{BASE}/{shop['id']}", headers=shop["headers"])).json()["can_review"] is False


async def test_a_shop_that_is_not_on_the_network_cannot_be_reviewed(client):
    reviewer = await _member(client, "ghost")
    assert (await _rate(client, reviewer, {"id": str(uuid.uuid4())})).status_code == 404


async def test_a_rating_is_one_to_five_stars_and_a_comment_is_capped(client):
    shop, reviewer = await _member(client, "bshop"), await _member(client, "brev")
    for bad in (0, 6, -1):
        assert (await _rate(client, reviewer, shop, rating=bad)).status_code == 422
    assert (await _rate(client, reviewer, shop, comment="x" * 1001)).status_code == 422
    assert (await _shop(client, shop))["shop"]["rating_count"] == 0, "a refused review leaves no trace"
    assert (await _rate(client, reviewer, shop, comment="x" * 1000)).status_code == 201
    # A rating is all that is needed; the words are optional.
    assert (await _rate(client, await _member(client, "brev2"), shop, comment=None)).status_code == 201


# ---------- one member, one voice -------------------------------------------------------------

async def test_one_review_per_member_and_a_second_is_refused(client):
    shop, reviewer = await _member(client, "dupshop"), await _member(client, "duprev")
    assert (await _rate(client, reviewer, shop, rating=3)).status_code == 201
    second = await _rate(client, reviewer, shop, rating=5)
    assert second.status_code == 409 and "Edit that review" in second.json()["detail"]
    assert (await _shop(client, shop))["shop"]["rating_avg"] == 3.0

    edit = await client.put(f"{BASE}/{shop['id']}", headers=reviewer["headers"],
                            json={"rating": 5, "comment": "Changed my mind."})
    assert edit.status_code == 200 and edit.json()["rating"] == 5
    body = (await client.get(f"{BASE}/{shop['id']}", headers=reviewer["headers"])).json()
    assert body["shop"]["rating_avg"] == 5.0 and len(body["reviews"]) == 1
    assert body["reviews"][0]["comment"] == "Changed my mind."

    assert (await client.delete(f"{BASE}/{shop['id']}", headers=reviewer["headers"])).json() == {"removed": True}
    assert (await _shop(client, shop))["reviews"] == []
    # Editing or removing a review that is not there says so, rather than inventing one.
    assert (await client.put(f"{BASE}/{shop['id']}", headers=reviewer["headers"],
                             json={"rating": 5})).status_code == 404
    assert (await client.delete(f"{BASE}/{shop['id']}", headers=reviewer["headers"])).status_code == 404
    assert (await _rate(client, reviewer, shop, rating=4)).status_code == 201


# ---------- the rating, and what it earns ------------------------------------------------------

async def test_the_rating_is_the_mean_and_only_five_stars_earns_priority(client):
    shop, first, second = (await _member(client, "mshop"), await _member(client, "mrev1"),
                           await _member(client, "mrev2"))
    body = await _shop(client, shop)
    assert (body["shop"]["id"], body["shop"]["handle"]) == (shop["id"], shop["handle"])
    assert body["shop"]["business_name"], "a shop is named"
    assert (body["shop"]["rating_avg"], body["shop"]["rating_count"], body["shop"]["five_star"]) == (None, 0, False), \
        "no reviews is not a rating"

    await _rate(client, first, shop, rating=5)
    await _rate(client, second, shop, rating=4)
    body = await _shop(client, shop)
    assert (body["shop"]["rating_avg"], body["shop"]["rating_count"], body["shop"]["five_star"]) == (4.5, 2, False)

    await client.put(f"{BASE}/{shop['id']}", headers=second["headers"], json={"rating": 5})
    assert (await _shop(client, shop))["shop"]["five_star"] is True

    # One voice leaves: the mean moves, and so does the priority.
    await client.delete(f"{BASE}/{shop['id']}", headers=first["headers"])
    body = await _shop(client, shop)
    assert (body["shop"]["rating_avg"], body["shop"]["rating_count"], body["shop"]["five_star"]) == (5.0, 1, True)
    await client.delete(f"{BASE}/{shop['id']}", headers=second["headers"])
    body = await _shop(client, shop)
    assert (body["shop"]["rating_avg"], body["shop"]["rating_count"], body["shop"]["five_star"]) == (None, 0, False)


async def test_the_distribution_is_every_published_review_and_nothing_invented(client):
    shop, first, second, third = (await _member(client, "dshop"), await _member(client, "drev1"),
                                  await _member(client, "drev2"), await _member(client, "drev3"))
    body = await _shop(client, shop)
    assert body["distribution"] == {"5": 0, "4": 0, "3": 0, "2": 0, "1": 0}, \
        "an unreviewed shop has an honest empty histogram"

    await _rate(client, first, shop, rating=5)
    await _rate(client, second, shop, rating=5)
    await _rate(client, third, shop, rating=3)
    body = await _shop(client, shop)
    assert body["distribution"] == {"5": 2, "4": 0, "3": 1, "2": 0, "1": 0}
    assert sum(body["distribution"].values()) == body["shop"]["rating_count"], \
        "the bars and the count can never disagree"

    # A voice leaves: the histogram loses exactly that row.
    await client.delete(f"{BASE}/{shop['id']}", headers=third["headers"])
    body = await _shop(client, shop)
    assert body["distribution"] == {"5": 2, "4": 0, "3": 0, "2": 0, "1": 0}
    assert sum(body["distribution"].values()) == body["shop"]["rating_count"]


async def test_soko_lists_a_five_star_shop_first(client):
    near_owner, far_owner, reviewer = (await _member(client, "snear"), await _member(client, "sfar"),
                                       await _member(client, "srev"))
    tag = uuid.uuid4().hex[:8]
    near = await _listing(client, near_owner, tag, NEAR)
    far = await _listing(client, far_owner, tag, FAR)

    params = {"q": tag, "lat": KISUMU[0], "lng": KISUMU[1]}
    items = (await client.get("/api/commercial/listings", params=params)).json()["items"]
    assert [i["reference"] for i in items] == [near["reference"], far["reference"]]
    assert items[0]["owner"]["five_star"] is False

    await _rate(client, reviewer, far_owner, rating=5)
    items = (await client.get("/api/commercial/listings", params=params)).json()["items"]
    assert [i["reference"] for i in items] == [far["reference"], near["reference"]], \
        "five stars beat a nearer shop"
    assert items[0]["owner"]["five_star"] is True
    assert items[0]["owner"]["rating_avg"] == 5.0 and items[0]["owner"]["rating_count"] == 1

    # Four stars is a good shop, not a priority.
    await client.put(f"{BASE}/{far_owner['id']}", headers=reviewer["headers"], json={"rating": 4})
    items = (await client.get("/api/commercial/listings", params=params)).json()["items"]
    assert [i["reference"] for i in items] == [near["reference"], far["reference"]]
    assert items[1]["owner"]["five_star"] is False


async def test_explore_puts_a_five_star_shops_listing_at_the_top_of_the_page(client):
    plain, star, reviewer, reader = (await _member(client, "eplain"), await _member(client, "estar"),
                                     await _member(client, "erev"), await _member(client, "eread"))
    tag = uuid.uuid4().hex[:8]
    plain_item = await _shelf_item(client, plain, tag)
    star_item = await _shelf_item(client, star, tag)

    r = await client.get("/api/outside/search", headers=reader["headers"],
                         params={"q": tag, "kinds": "listing", "limit": 20})
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert [i["id"] for i in items] == [star_item, plain_item], "the newer item is first until someone rates"

    await _rate(client, reviewer, star, rating=5)
    items = (await client.get("/api/outside/search", headers=reader["headers"],
                              params={"q": tag, "kinds": "listing", "limit": 20})).json()["items"]
    assert [i["id"] for i in items] == [star_item, plain_item]
    assert items[0]["owner"]["five_star"] is True and items[1]["owner"]["five_star"] is False

    # The older listing is the one that moves: order, not score, and no price term.
    items = (await client.get("/api/outside/search", headers=reader["headers"],
                              params={"q": tag, "kinds": "listing", "limit": 1})).json()["items"]
    assert [i["id"] for i in items] == [star_item]


# ---------- branch reviews are reviews of the shop too -----------------------------------------

async def test_a_branch_review_counts_towards_the_shop_rating(client, ops):
    owner, reviewer, staff = await _member(client, "towner"), await _member(client, "trev"), await _member(client, "tstaff")
    ops(staff["handle"])
    branch = await _branch(client, owner["headers"], name=f"Branch {uuid.uuid4().hex[:6]}")
    await _approve(client, staff["headers"], branch)

    r = await client.post(f"/api/trust/branches/{branch}/reviews", headers=reviewer["headers"],
                          json={"rating": 5})
    assert r.status_code == 201, r.text

    body = await _shop(client, owner)
    assert (body["shop"]["rating_avg"], body["shop"]["rating_count"], body["shop"]["five_star"]) == (5.0, 1, True)
    review = body["reviews"][0]
    assert review["source"] == "branch" and review["branch"]["id"] == branch
    # No till code was used, so the review says so rather than claiming a purchase.
    assert review["verified"] is False
    assert review["reviewer"]["handle"] == reviewer["handle"]
    assert [b["id"] for b in body["branches"]] == [branch]

    # The same person cannot now rate the shop as well: one member, one voice.
    second = await _rate(client, reviewer, owner)
    assert second.status_code == 409 and "branch" in second.json()["detail"]
    assert (await _shop(client, owner))["shop"]["rating_count"] == 1


async def test_a_shop_review_blocks_a_branch_review_from_the_same_member(client, ops):
    owner, reviewer, staff = await _member(client, "vowner"), await _member(client, "vrev"), await _member(client, "vstaff")
    ops(staff["handle"])
    branch = await _branch(client, owner["headers"], name=f"Branch {uuid.uuid4().hex[:6]}")
    await _approve(client, staff["headers"], branch)
    assert (await _rate(client, reviewer, owner, rating=4)).status_code == 201

    r = await client.post(f"/api/trust/branches/{branch}/reviews", headers=reviewer["headers"],
                          json={"rating": 5})
    assert r.status_code == 409 and "already reviewed this shop" in r.json()["detail"]
    body = await _shop(client, owner)
    assert (body["shop"]["rating_avg"], body["shop"]["rating_count"]) == (4.0, 1)


async def test_the_shop_rating_is_the_mean_of_both_kinds_of_review(client, ops):
    owner, first, second, staff = (await _member(client, "xowner"), await _member(client, "xrev1"),
                                   await _member(client, "xrev2"), await _member(client, "xstaff"))
    ops(staff["handle"])
    branch = await _branch(client, owner["headers"], name=f"Branch {uuid.uuid4().hex[:6]}")
    await _approve(client, staff["headers"], branch)
    await client.post(f"/api/trust/branches/{branch}/reviews", headers=first["headers"], json={"rating": 5})
    await _rate(client, second, owner, rating=4)

    body = await _shop(client, owner)
    assert (body["shop"]["rating_avg"], body["shop"]["rating_count"], body["shop"]["five_star"]) == (4.5, 2, False)
    assert {x["source"] for x in body["reviews"]} == {"branch", "member"}
