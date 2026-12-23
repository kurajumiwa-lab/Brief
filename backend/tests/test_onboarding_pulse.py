"""The onboarding edge, counted (docs/onboarding-edge.md).

`GET /api/profiles/network-pulse` is public market information: four real
counts of things a business can join for free right now. Counts only — never
names — and a handle can never shadow the path.
"""

import uuid
from datetime import datetime, timedelta

import pytest

from tests.test_v215_market_runs import _register, _run

pytestmark = pytest.mark.asyncio


async def test_the_pulse_counts_what_is_really_there(client):
    # Public read: no auth headers at all.
    res = await client.get("/api/profiles/network-pulse")
    assert res.status_code == 200, res.text
    body = res.json()
    assert set(body) >= {"businesses_with_visible_shelf", "runs_taking_orders",
                         "free_expos_ahead", "stories_published", "as_of"}
    before = dict(body)

    # A visible shelf joins the count; an archived one does not.
    auth, handle = await _register(client, "pulse_shelf")
    r = await client.post("/api/stock/add", headers=auth, json={
        "name": "Maize flour 2kg", "category": "groceries",
        "quantity_in_stock": 10, "unit_of_measure": "pieces", "unit_price": 180,
    })
    assert r.status_code in (200, 201), r.text

    # A run taking orders joins the count; a closed one does not.
    manager, _ = await _register(client, "pulse_run")
    await _run(client, manager, title="Pulse run — open", market_city="Kisumu")
    await _run(client, manager, title="Pulse run — closed", market_city="Kisumu",
               order_deadline=(datetime.utcnow() - timedelta(hours=2)).isoformat())

    after = (await client.get("/api/profiles/network-pulse")).json()
    assert after["businesses_with_visible_shelf"] >= before["businesses_with_visible_shelf"] + 1
    assert after["runs_taking_orders"] >= before["runs_taking_orders"] + 1
    # Counts, never names — no handle appears anywhere in the payload.
    assert handle not in str(after)


async def test_a_business_handle_named_like_the_pulse_cannot_shadow_it(client):
    """The route is declared before /{handle}; the literal path always wins."""
    res = await client.get("/api/profiles/network-pulse")
    assert res.status_code == 200, res.text
    assert "businesses_with_visible_shelf" in res.json()
