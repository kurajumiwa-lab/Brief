"""Buyers also sourced: the shared buyer set, counted from received trades only.

A pending, shipped or cancelled source is not evidence of anything — the
model's own rule is that the buyer's shelf is the only state that scores.
"""

import uuid

import pytest

from tests.order_helpers import complete_self_pickup
from tests.test_live_order_journey import _register
from tests.test_trade_records import seed_completed_trade

pytestmark = pytest.mark.asyncio


async def _source(client, buyer, stock_id, supplier):
    source = await client.post(f"/api/stock/{stock_id}/source", headers=buyer, json={"quantity": 1})
    assert source.status_code == 201, source.text
    return source.json()["movement_id"]


async def test_also_sourced_counts_shared_buyers_from_received_trades_only(client):
    _, supplier_a = await _register(client, "as_sup_a", ["produce"])
    _, supplier_b = await _register(client, "as_sup_b", ["produce"])
    _, buyer_one = await _register(client, "as_buyer_1", ["food"])
    _, buyer_two = await _register(client, "as_buyer_2", ["food"])
    _, stranger = await _register(client, "as_stranger", ["food"])

    # The line under comparison, received by two different buyers.
    line_x, _ = await seed_completed_trade(client, supplier_a, buyer_one, name="Maize flour 2kg")
    second = await _source(client, buyer_two, line_x, supplier_a)
    await complete_self_pickup(client, second, supplier_a, buyer_two)

    # Both of those buyers also received line_y (shared = 2); only buyer_one
    # received line_z (shared = 1).
    line_y, _ = await seed_completed_trade(client, supplier_b, buyer_one, name="Beans 1kg")
    second_y = await _source(client, buyer_two, line_y, supplier_b)
    await complete_self_pickup(client, second_y, supplier_b, buyer_two)
    line_z, _ = await seed_completed_trade(client, supplier_b, buyer_one, name="Rice 1kg")

    # A source that never reached the shelf is not evidence: both buyers ask
    # for line_w but neither trade is ever received, so line_w must not appear.
    added = await client.post("/api/stock/add", headers=supplier_b, json={
        "name": "Salt 500g", "sku": f"ASALT-{uuid.uuid4().hex[:8]}", "category": "produce",
        "quantity_in_stock": 10, "unit_of_measure": "packet", "unit_price": 60,
    })
    assert added.status_code == 201, added.text
    line_w = added.json()["stock_id"]
    assert await _source(client, buyer_one, line_w, supplier_b)
    assert await _source(client, buyer_two, line_w, supplier_b)

    response = await client.get(f"/api/stock/{line_x}/also-sourced", headers=stranger)
    assert response.status_code == 200, response.text
    rows = response.json()
    assert [(row["item"]["name"], row["shared_buyers"]) for row in rows] == [
        ("Beans 1kg", 2),
        ("Rice 1kg", 1),
    ]
    assert "Salt 500g" not in [row["item"]["name"] for row in rows], \
        "a pending source is not a shared buyer"


async def test_also_sourced_is_empty_honest_and_never_your_own_shelf(client):
    _, supplier_a = await _register(client, "as2_sup_a", ["produce"])
    _, supplier_b = await _register(client, "as2_sup_b", ["produce"])
    _, buyer = await _register(client, "as2_buyer", ["food"])

    line_x, _ = await seed_completed_trade(client, supplier_a, buyer, name="Cassava 1kg")
    line_y, _ = await seed_completed_trade(client, supplier_b, buyer, name="Yams 1kg")

    # The supplier whose own lines ARE the shared ones sees nothing: you
    # cannot source from yourself, so your own shelf is never recommended.
    response = await client.get(f"/api/stock/{line_x}/also-sourced", headers=supplier_b)
    assert response.status_code == 200, response.text
    assert response.json() == []

    # A line nobody has sourced yet gets an honest empty answer.
    own = await client.post("/api/stock/add", headers=supplier_a, json={
        "name": "Untouched millet", "sku": "MIL-1", "category": "produce",
        "quantity_in_stock": 5, "unit_of_measure": "kg", "unit_price": 100,
    })
    untouched_id = own.json()["stock_id"]
    response = await client.get(f"/api/stock/{untouched_id}/also-sourced", headers=supplier_b)
    assert response.json() == []

    # An unknown line is a 404, not a silent empty list.
    missing = await client.get(
        "/api/stock/00000000-0000-0000-0000-000000000000/also-sourced", headers=buyer)
    assert missing.status_code == 404
