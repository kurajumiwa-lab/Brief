"""Buyer-facing terms at the point of sale (P0 of docs/market-read-sharkninja.md).

The three terms fields are seller-declared and nullable: what a seller puts on
file is what the listing shows, an explicit null takes a promise back off the
shelf, and an old row without terms answers null — never a default promise.
"""

import uuid


async def _register(client, prefix: str) -> dict:
    response = await client.post(
        "/api/auth/register",
        json={
            "business_name": f"{prefix} Traders",
            "vendor_handle": f"{prefix}{uuid.uuid4().hex[:8]}",
            "email": f"{uuid.uuid4().hex[:8]}@example.com",
            "password": "Correct-horse-9",
            "city": "Nairobi",
            "country": "Kenya",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _auth(token: str) -> dict:
    bearer = token.get("access_token") or token.get("token")
    return {"Authorization": f"Bearer {bearer}"}


async def test_terms_round_trip(client):
    tok = await _register(client, "terms")
    headers = _auth(tok)
    r = await client.post(
        "/api/stock/add",
        headers=headers,
        json={
            "name": "Ninja air fryer",
            "quantity_in_stock": 4,
            "warranty_days": 365,
            "returns_days": 7,
            "delivery_note": "Free delivery in Nairobi over KSh 5,000",
        },
    )
    assert r.status_code == 201, r.text
    stock_id = r.json()["stock_id"]

    got = await client.get(f"/api/stock/{stock_id}", headers=headers)
    assert got.status_code == 200, got.text
    body = got.json()
    assert body["warranty_days"] == 365
    assert body["returns_days"] == 7
    assert body["delivery_note"] == "Free delivery in Nairobi over KSh 5,000"


async def test_explicit_null_clears_a_promise(client):
    tok = await _register(client, "clear")
    headers = _auth(tok)
    r = await client.post(
        "/api/stock/add",
        headers=headers,
        json={"name": "Blender", "quantity_in_stock": 2, "warranty_days": 30, "delivery_note": "Pickup only"},
    )
    stock_id = r.json()["stock_id"]

    cleared = await client.put(
        f"/api/stock/{stock_id}",
        headers=headers,
        json={"warranty_days": None, "delivery_note": None},
    )
    assert cleared.status_code == 200, cleared.text
    body = cleared.json()
    assert body["warranty_days"] is None
    assert body["delivery_note"] is None
    # returns_days was never sent, so it is untouched — unset means unchanged.
    assert body["returns_days"] is None


async def test_terms_are_bounded(client):
    tok = await _register(client, "bounds")
    headers = _auth(tok)
    negative = await client.post(
        "/api/stock/add",
        headers=headers,
        json={"name": "Kettle", "quantity_in_stock": 1, "warranty_days": -1},
    )
    assert negative.status_code == 422
    too_long = await client.post(
        "/api/stock/add",
        headers=headers,
        json={"name": "Kettle", "quantity_in_stock": 1, "delivery_note": "x" * 201},
    )
    assert too_long.status_code == 422


async def test_a_row_without_terms_answers_null_not_defaults(client):
    """An older shelf line has nothing on file. The listing must say so, not
    invent a warranty the seller never promised."""
    tok = await _register(client, "legacy")
    headers = _auth(tok)
    r = await client.post(
        "/api/stock/add",
        headers=headers,
        json={"name": "Sufuria", "quantity_in_stock": 9},
    )
    stock_id = r.json()["stock_id"]
    got = await client.get(f"/api/stock/{stock_id}", headers=headers)
    body = got.json()
    assert body["warranty_days"] is None
    assert body["returns_days"] is None
    assert body["delivery_note"] is None


async def test_payment_codes_round_trip(client):
    tok = await _register(client, "pay")
    headers = _auth(tok)
    r = await client.post(
        "/api/stock/add",
        headers=headers,
        json={
            "name": "Air fryer",
            "quantity_in_stock": 3,
            "payment_methods": ["mpesa_paybill", "cash", "pay_in_3"],
        },
    )
    assert r.status_code == 201, r.text
    stock_id = r.json()["stock_id"]
    got = await client.get(f"/api/stock/{stock_id}", headers=headers)
    assert got.json()["payment_methods"] == ["mpesa_paybill", "cash", "pay_in_3"]


async def test_unknown_payment_code_is_refused(client):
    """A chip is exactly a promise the seller ticked — free text can never
    become a payment chip."""
    tok = await _register(client, "paybad")
    headers = _auth(tok)
    r = await client.post(
        "/api/stock/add",
        headers=headers,
        json={"name": "Kettle", "quantity_in_stock": 1, "payment_methods": ["bitcoin"]},
    )
    assert r.status_code == 422


async def test_payment_methods_clear_with_explicit_null(client):
    tok = await _register(client, "payclear")
    headers = _auth(tok)
    r = await client.post(
        "/api/stock/add",
        headers=headers,
        json={"name": "Blender", "quantity_in_stock": 1, "payment_methods": ["cash"]},
    )
    stock_id = r.json()["stock_id"]
    cleared = await client.put(
        f"/api/stock/{stock_id}", headers=headers, json={"payment_methods": None}
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["payment_methods"] is None


async def test_bundle_and_gift_declarations_round_trip(client):
    tok = await _register(client, "bundle")
    headers = _auth(tok)
    r = await client.post(
        "/api/stock/add",
        headers=headers,
        json={
            "name": "Kitchen starter bundle",
            "quantity_in_stock": 2,
            "is_bundle": True,
            "bundle_contents": "1 air fryer + 2 accessories",
            "diaspora_gift": True,
        },
    )
    assert r.status_code == 201, r.text
    stock_id = r.json()["stock_id"]
    got = await client.get(f"/api/stock/{stock_id}", headers=headers)
    body = got.json()
    assert body["is_bundle"] is True
    assert body["bundle_contents"] == "1 air fryer + 2 accessories"
    assert body["diaspora_gift"] is True


async def test_bundle_and_gift_declarations_clear_with_null(client):
    """A declaration can be taken back — and an undeclared line answers null,
    never 'false by default' painted as a promise."""
    tok = await _register(client, "bundel2")
    headers = _auth(tok)
    r = await client.post(
        "/api/stock/add",
        headers=headers,
        json={"name": "Blender", "quantity_in_stock": 1, "is_bundle": True, "bundle_contents": "x", "diaspora_gift": True},
    )
    stock_id = r.json()["stock_id"]
    cleared = await client.put(
        f"/api/stock/{stock_id}",
        headers=headers,
        json={"is_bundle": None, "bundle_contents": None, "diaspora_gift": None},
    )
    assert cleared.status_code == 200, cleared.text
    body = cleared.json()
    assert body["is_bundle"] is None
    assert body["bundle_contents"] is None
    assert body["diaspora_gift"] is None

    plain = await client.post(
        "/api/stock/add", headers=headers, json={"name": "Pot", "quantity_in_stock": 1}
    )
    got = await client.get(f"/api/stock/{plain.json()['stock_id']}", headers=headers)
    assert got.json()["is_bundle"] is None
    assert got.json()["diaspora_gift"] is None
