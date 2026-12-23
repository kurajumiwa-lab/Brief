"""The corridor delivery ETA — "arrives via the Friday run"
(docs/market-read-sharkninja.md, roadmap 1 remainder).

The next open run taking orders that serves a corridor answers the PDP's
question of *when* goods can travel there. Market information, like the price
ranges: public, never carrying who organises or who ordered. A fresh-market
morning round is not a parcel lift for durable goods and never answers.
"""

from datetime import datetime, timedelta

import pytest

from tests.test_v215_market_runs import _register, _run

pytestmark = pytest.mark.asyncio


async def test_the_next_run_taking_orders_answers_the_corridor(client):
    manager, _ = await _register(client, "eta_mgr")
    run_date = (datetime.utcnow() + timedelta(days=3)).date()
    run = await _run(
        client, manager,
        title="Daraja Mbili — weekly supply run",
        market_name="Daraja Mbili", market_city="Kisumu",
        run_kind="consolidated_supply",
        run_date=run_date.isoformat(),
        order_deadline=(datetime.utcnow() + timedelta(hours=20)).isoformat(),
    )

    # Public: no auth headers — when goods can travel is market information.
    res = await client.get("/api/corridors/nyanza/next-run")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["available"] is True
    assert body["run_id"] == run["id"]
    assert body["title"] == "Daraja Mbili — weekly supply run"
    assert body["market_city"] == "Kisumu"
    assert body["scope_label"] == "Nyanza"
    weekday = run_date.strftime("%A")
    assert body["arrival_phrase"] == f"Arrives via the {weekday} run"
    # Market information — never who organises, never who ordered.
    assert "buyer_handle" not in body and "created_by" not in body and "vendor_id" not in body

    # The wrong corridor is answered honestly too: this run does not serve it.
    other = (await client.get("/api/corridors/coast/next-run")).json()
    assert other["available"] is False
    assert other["reason"]


async def test_only_runs_actually_taking_orders_answer(client):
    manager, _ = await _register(client, "eta_mgr2")

    # A fresh-market morning round is not a parcel lift for durable goods.
    await _run(
        client, manager,
        title="Ruiru Fresh — morning fish round",
        market_name="Ruiru Fresh Market", market_city="Ruiru",
        run_kind="fresh_market", cold_chain_plan="Insulated boxes with ice.",
        run_date=(datetime.utcnow() + timedelta(days=1)).date().isoformat(),
        order_deadline=(datetime.utcnow() + timedelta(hours=6)).isoformat(),
    )
    body = (await client.get("/api/corridors/nairobi-metro/next-run")).json()
    assert body["available"] is False, "a fresh round never carries the ETA"

    # A run whose orders have closed is not taking orders.
    await _run(
        client, manager,
        title="Closed-orders run", market_city="Nairobi",
        run_date=(datetime.utcnow() + timedelta(days=2)).date().isoformat(),
        order_deadline=(datetime.utcnow() - timedelta(hours=1)).isoformat(),
    )
    body = (await client.get("/api/corridors/nairobi-metro/next-run")).json()
    assert body["available"] is False

    # A run already buying has stopped taking orders.
    buying = await _run(
        client, manager,
        title="Already buying run", market_city="Nairobi",
        run_date=(datetime.utcnow() + timedelta(days=2)).date().isoformat(),
        order_deadline=(datetime.utcnow() + timedelta(hours=10)).isoformat(),
    )
    r = await client.post(f"/api/locks/runs/{buying['id']}/status", headers=manager, json={"status": "buying"})
    assert r.status_code == 200, r.text
    body = (await client.get("/api/corridors/nairobi-metro/next-run")).json()
    assert body["available"] is False

    # And a genuinely unknown corridor says so rather than guessing.
    unknown = (await client.get("/api/corridors/atlantis/next-run")).json()
    assert unknown["available"] is False
    assert unknown["reason"]
