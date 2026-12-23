"""Run "taking orders" and parcel states on runs
(docs/market-read-sharkninja.md, roadmap items 2 and 3).

The carrying leg of a run order — the part where a traveller is actually
carrying the goods — is an explicit state machine: goods are picked from an
allocation, travel only once picked, and a handover closes the leg. And an
open run whose order deadline has not passed is *taking orders*: it joins the
discovery feed as market information, and falls out of it by itself the
moment its orders close.
"""

from datetime import datetime, timedelta

import pytest

from tests.test_v215_market_runs import _order, _register, _run

pytestmark = pytest.mark.asyncio


async def _confirmed_and_allocated_order(client):
    manager, _ = await _register(client, "parcel_mgr")
    buyer, _ = await _register(client, "parcel_buyer")
    run = await _run(client, manager)
    order = await _order(client, buyer, run["id"])
    # The customer confirms their own order; the manager allocates it.
    r = await client.post(f"/api/locks/runs/orders/{order['id']}/confirm", headers=buyer)
    assert r.status_code == 200, r.text
    r = await client.post(
        f"/api/locks/runs/orders/{order['id']}/allocate",
        headers=manager, json={"quantity_allocated": 2},
    )
    assert r.status_code == 200, r.text
    return manager, buyer, run, order


async def test_the_parcel_leg_walks_picked_then_in_transit_then_handed_over(client):
    manager, buyer, run, order = await _confirmed_and_allocated_order(client)

    r = await client.post(
        f"/api/locks/runs/orders/{order['id']}/parcel-state",
        headers=manager, json={"state": "picked"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "picked"
    assert body["picked_at"], "the step is a record, with its time"

    r = await client.post(
        f"/api/locks/runs/orders/{order['id']}/parcel-state",
        headers=manager, json={"state": "in_transit"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "in_transit"
    assert body["in_transit_at"]

    # The runner arrives and hands over — the handover still closes the leg.
    r = await client.post(
        f"/api/locks/runs/orders/{order['id']}/handover",
        headers=manager, json={"outcome": "delivered"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "delivered"
    assert r.json()["collected_at"]


async def test_the_ladder_never_skips_and_only_the_runner_advances_it(client):
    manager, buyer, run, order = await _confirmed_and_allocated_order(client)

    # in_transit before picked: refused.
    r = await client.post(
        f"/api/locks/runs/orders/{order['id']}/parcel-state",
        headers=manager, json={"state": "in_transit"},
    )
    assert r.status_code == 400

    # The buyer does not carry the goods — the runner records the steps.
    r = await client.post(
        f"/api/locks/runs/orders/{order['id']}/parcel-state",
        headers=buyer, json={"state": "picked"},
    )
    assert r.status_code == 403

    # An unknown state is not a state.
    r = await client.post(
        f"/api/locks/runs/orders/{order['id']}/parcel-state",
        headers=manager, json={"state": "teleported"},
    )
    assert r.status_code == 400

    # Picked before allocation: refused — the goods must exist first.
    manager2, _ = await _register(client, "parcel_mgr2")
    buyer2, _ = await _register(client, "parcel_buyer2")
    run2 = await _run(client, manager2)
    order2 = await _order(client, buyer2, run2["id"])
    r = await client.post(
        f"/api/locks/runs/orders/{order2['id']}/parcel-state",
        headers=manager2, json={"state": "picked"},
    )
    assert r.status_code == 400


async def test_an_open_run_taking_orders_appears_in_the_discovery_feed(client):
    manager, _ = await _register(client, "feed_run_mgr")
    # Taking orders: open, deadline ahead.
    taking = await _run(client, manager, title="Githurai Sukari — morning buying run")
    # Orders closed: open, but the deadline has passed.
    closed = await _run(
        client, manager, title="Yesterday's run",
        order_deadline=(datetime.utcnow() - timedelta(hours=2)).isoformat(),
    )
    # A run that is already buying is not taking orders.
    buying = await _run(client, manager, title="Already buying run")
    r = await client.post(
        f"/api/locks/runs/{buying['id']}/status", headers=manager, json={"status": "buying"},
    )
    assert r.status_code == 200, r.text

    viewer, _ = await _register(client, "feed_run_viewer")
    feed = (await client.get(
        "/api/outside/feed", params={"kinds": "run", "limit": 50}, headers=viewer,
    )).json()
    runs = [item for item in feed["items"] if item["kind"] == "run"]
    titles = [item["title"] for item in runs]

    assert taking["title"] in titles
    assert closed["title"] not in titles, "a run whose orders closed falls out of the feed"
    assert buying["title"] not in titles, "a run that stopped taking orders falls out"

    card = next(item for item in runs if item["title"] == taking["title"])
    assert card["to"] == "/locks"
    assert card["meta"]["taking_orders"] is True
    assert card["meta"]["order_deadline"]
    assert card["meta"]["market_name"] == taking["market_name"]


async def test_runs_join_the_default_feed_without_breaking_it(client):
    manager, _ = await _register(client, "feed_run_mgr2")
    taking = await _run(client, manager, title="Daraja Mbili — default feed run")
    viewer, _ = await _register(client, "feed_run_viewer2")
    feed = (await client.get("/api/outside/feed", params={"limit": 50}, headers=viewer)).json()
    kinds = {item["kind"] for item in feed["items"]}
    assert "run" in kinds, "the default feed carries runs taking orders"
    assert any(item["title"] == taking["title"] for item in feed["items"])
