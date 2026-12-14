"""Tax invoices — the rules a Kenyan seller's compliance depends on.

What these tests pin, in the order a seller meets them:

  · no tax profile, no invoice — the PIN the document must show is a rule;
  · an order becomes an invoice line in one step;
  · the number is allocated serially per seller per series, and two issues in
    the same instant can never draw the same number;
  · an issued invoice never changes — corrections are credit notes that name
    their original, and only drafts may be voided;
  · tax maths is the server's: mixed-rate baskets, and a non-VAT seller can
    never emit a VAT line;
  · nothing is numbered until it is issued.
"""

import asyncio
import uuid
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.database import async_session
from app.models.stock import StockItem, StockMovement
from app.modules.invoicing.models import InvoiceSerial

from tests.test_offerings import _register
from tests.test_smoke import _auth

pytestmark = pytest.mark.asyncio
ROOT = "/api/invoicing"

GOOD_PIN = "P051234567K"


async def _seller(client):
    """A fresh seller with ready-made auth headers."""
    vendor_id, _handle, headers = await _register(client, f"shop{uuid.uuid4().hex[:6]}")
    return vendor_id, headers


async def _profile(client, headers, *, pin=GOOD_PIN, status="vat_16", name="Acme Pharmacy Ltd"):
    r = await client.put(f"{ROOT}/profile", headers=headers, json={
        "kra_pin": pin, "registered_name": name,
        "address": "Kenyatta Avenue, Nairobi", "phone": "+254700000001",
        "vat_status": status, "account_map": {"Sales": "4000"},
    })
    assert r.status_code == 200, r.text
    return r.json()["profile"]


def _line(desc="Panado 500mg", qty=2, price=50000, rate="standard_16", code="A1"):
    return {
        "item_code": code, "description": desc, "quantity": qty,
        "unit": "packs", "unit_price_cents": price, "rate_code": rate,
    }


async def _draft(client, headers, **line_kw):
    body = {"buyer_name": "Walk-in customer", "lines": [_line(**line_kw)]}
    r = await client.post(f"{ROOT}/invoices", headers=headers, json=body)
    assert r.status_code == 200, r.text
    return r.json()["invoice"]


async def _seed_movement(vendor_id, *, name="Panado 500mg", qty=6, price=500.0):
    """A completed sale — the one-tap invoice source."""
    async with async_session() as db:
        item = StockItem(
            vendor_id=uuid.UUID(vendor_id), name=name, sku="MED-001",
            quantity_in_stock=qty, quantity_available=qty,
            unit_of_measure="packs", unit_price=price,
        )
        db.add(item)
        await db.flush()
        movement = StockMovement(
            stock_item_id=item.id, from_vendor_id=uuid.UUID(vendor_id),
            to_vendor_id=uuid.UUID(vendor_id), movement_type="sale",
            quantity=qty, unit_price=price, total_value=qty * price,
            status="completed",
        )
        db.add(movement)
        await db.commit()
        return str(movement.id)


async def test_profile_is_the_first_rule(client):
    vendor_id, headers = await _seller(client)

    # No profile → invoicing refuses, in a sentence a person can act on.
    r = await client.post(f"{ROOT}/invoices", headers=headers,
                          json={"buyer_name": "Walk-in", "lines": [_line()]})
    assert r.status_code == 422
    assert "tax profile" in r.json()["detail"]

    # A malformed PIN is refused with the rule, not a stack trace.
    r = await client.put(f"{ROOT}/profile", headers=headers, json={
        "kra_pin": "12345", "registered_name": "Acme", "address": "", "phone": "",
        "vat_status": "vat_16", "account_map": {},
    })
    assert r.status_code == 422

    profile = await _profile(client, headers)
    assert profile["kra_pin"] == GOOD_PIN
    assert profile["vat_status"] == "vat_16"


async def test_one_tap_from_order(client):
    vendor_id, headers = await _seller(client)
    await _profile(client, headers)
    movement_id = await _seed_movement(vendor_id)

    # No lines sent — the movement becomes the line.
    r = await client.post(f"{ROOT}/invoices", headers=headers, json={
        "buyer_name": "City Clinic", "source_movement_id": movement_id,
    })
    assert r.status_code == 200, r.text
    invoice = r.json()["invoice"]
    assert invoice["source_movement_id"] == movement_id
    assert len(invoice["lines"]) == 1
    line = invoice["lines"][0]
    assert line["description"] == "Panado 500mg"
    assert Decimal(line["quantity"]) == 6
    assert line["unit_price_cents"] == 50000


async def test_mixed_rate_totals_are_the_servers(client):
    vendor_id, headers = await _seller(client)
    await _profile(client, headers)

    # The pharmacy basket from the brief: medicine at 16%, bread exempt,
    # a zero-rated export line, and an out-of-scope item.
    r = await client.post(f"{ROOT}/invoices", headers=headers, json={
        "buyer_name": "Walk-in customer",
        "lines": [
            _line(desc="Panado 500mg", qty=2, price=50000, rate="standard_16"),
            _line(desc="Bread loaf", qty=1, price=30000, rate="exempt"),
            _line(desc="Export tea", qty=1, price=100000, rate="zero"),
            _line(desc="M-Pesa fee", qty=1, price=2500, rate="out_of_scope"),
        ],
    })
    assert r.status_code == 200, r.text
    totals = r.json()["invoice"]["totals"]
    assert totals["rates"]["standard_16"] == {"taxable_cents": 100000, "tax_cents": 16000}
    assert totals["rates"]["exempt"] == {"taxable_cents": 30000, "tax_cents": 0}
    assert totals["rates"]["out_of_scope"] == {"taxable_cents": 2500, "tax_cents": 0}
    assert totals["taxable_cents"] == 232500
    assert totals["tax_cents"] == 16000
    assert totals["gross_cents"] == 248500

    # A client's arithmetic claim is not consulted.
    r = await client.post(f"{ROOT}/invoices", headers=headers, json={
        "buyer_name": "Walk-in customer", "lines": [_line()],
        "totals": {"tax_cents": 0},
    })
    assert r.status_code == 422  # extra="forbid"


async def test_numbers_are_gapless_and_series_never_share(client):
    vendor_id, headers = await _seller(client)
    await _profile(client, headers)

    first = await _draft(client, headers)
    second = await _draft(client, headers)
    assert first["number"] is None and second["number"] is None  # drafts are unnumbered

    one = (await client.post(f"{ROOT}/invoices/{first['id']}/issue", headers=headers)).json()["invoice"]
    two = (await client.post(f"{ROOT}/invoices/{second['id']}/issue", headers=headers)).json()["invoice"]
    assert one["number"] == "A-000001"
    assert two["number"] == "A-000002"

    # A credit note draws from its own series, never the sale's.
    note = (await client.post(f"{ROOT}/invoices/{two['id']}/credit", headers=headers,
                              json={"reason": "Buyer returned one pack"})).json()["invoice"]
    assert note["number"] == "C-000001"
    assert note["kind"] == "credit"
    assert note["original_invoice_id"] == two["id"]


async def test_two_issues_at_once_draw_two_numbers(client):
    """The concurrency the whole design exists for: simultaneous issues must
    not collide or skip. Two sessions race the same series row."""
    vendor_id, headers = await _seller(client)
    await _profile(client, headers)
    a = await _draft(client, headers)
    b = await _draft(client, headers)

    r_a, r_b = await asyncio.gather(
        client.post(f"{ROOT}/invoices/{a['id']}/issue", headers=headers),
        client.post(f"{ROOT}/invoices/{b['id']}/issue", headers=headers),
    )
    assert r_a.status_code == 200 and r_b.status_code == 200, (r_a.text, r_b.text)
    numbers = {r_a.json()["invoice"]["number"], r_b.json()["invoice"]["number"]}
    assert numbers == {"A-000001", "A-000002"}


async def test_issued_is_forever_and_only_drafts_void(client):
    vendor_id, headers = await _seller(client)
    await _profile(client, headers)
    draft = await _draft(client, headers)

    issued = (await client.post(f"{ROOT}/invoices/{draft['id']}/issue", headers=headers)).json()["invoice"]
    assert issued["status"] == "issued" and issued["serial"] == 1

    # Edit → refused, with the correction path named.
    r = await client.patch(f"{ROOT}/invoices/{draft['id']}", headers=headers,
                           json={"buyer_name": "Someone else"})
    assert r.status_code == 422
    assert "credit note" in r.json()["detail"]

    # Void → refused (issued invoices are corrected, not erased).
    r = await client.post(f"{ROOT}/invoices/{draft['id']}/void", headers=headers)
    assert r.status_code == 422

    # A draft voids cleanly, and a voided draft never issues.
    second = await _draft(client, headers)
    voided = (await client.post(f"{ROOT}/invoices/{second['id']}/void", headers=headers)).json()["invoice"]
    assert voided["status"] == "void"
    r = await client.post(f"{ROOT}/invoices/{second['id']}/issue", headers=headers)
    assert r.status_code == 422


async def test_a_credit_note_names_its_original(client):
    vendor_id, headers = await _seller(client)
    await _profile(client, headers)
    draft = await _draft(client, headers)
    await client.post(f"{ROOT}/invoices/{draft['id']}/issue", headers=headers)

    # A note without an original is refused at the door.
    r = await client.post(f"{ROOT}/invoices", headers=headers, json={
        "kind": "credit", "buyer_name": "Walk-in", "lines": [_line()],
    })
    assert r.status_code == 422

    # A note against a draft is refused — only issued invoices are corrected.
    unissued = await _draft(client, headers)
    r = await client.post(f"{ROOT}/invoices/{unissued['id']}/credit", headers=headers,
                          json={"reason": "Too early"})
    assert r.status_code == 422

    # A note against an issued sale works and references it on the document.
    note = (await client.post(f"{ROOT}/invoices/{draft['id']}/credit", headers=headers,
                              json={"reason": "Wrong strength dispensed"})).json()["invoice"]
    assert note["kind"] == "credit"
    assert note["original_invoice_id"] == draft["id"]
    assert note["lines"][0]["description"] == draft["lines"][0]["description"]


async def test_a_non_vat_seller_never_emits_vat(client):
    vendor_id, headers = await _seller(client)
    await _profile(client, headers, status="non_vat")

    r = await client.post(f"{ROOT}/invoices", headers=headers, json={
        "buyer_name": "Walk-in", "lines": [_line(rate="standard_16")],
    })
    assert r.status_code == 422
    assert "non vat" in r.json()["detail"]

    # The same seller's out-of-scope line is fine and carries zero tax.
    r = await client.post(f"{ROOT}/invoices", headers=headers, json={
        "buyer_name": "Walk-in", "lines": [_line(rate="out_of_scope")],
    })
    assert r.status_code == 200
    totals = r.json()["invoice"]["totals"]
    assert totals["tax_cents"] == 0
    assert totals["gross_cents"] == totals["taxable_cents"]


async def test_buyer_pin_follows_the_same_rule(client):
    vendor_id, headers = await _seller(client)
    await _profile(client, headers)

    r = await client.post(f"{ROOT}/invoices", headers=headers, json={
        "buyer_name": "City Clinic", "buyer_pin": "NOT-A-PIN", "lines": [_line()],
    })
    assert r.status_code == 422

    r = await client.post(f"{ROOT}/invoices", headers=headers, json={
        "buyer_name": "City Clinic", "buyer_pin": "a051234567k",  # case is normalised
        "lines": [_line()],
    })
    assert r.status_code == 200
    assert r.json()["invoice"]["buyer_pin"] == "A051234567K"


async def test_you_cannot_invoice_another_sellers_order(client):
    vendor_id, headers = await _seller(client)
    stranger_id, stranger_headers = await _seller(client)
    await _profile(client, headers)
    await _profile(client, stranger_headers, name="Stranger Traders Ltd")
    movement_id = await _seed_movement(stranger_id)

    r = await client.post(f"{ROOT}/invoices", headers=headers, json={
        "buyer_name": "Someone", "source_movement_id": movement_id,
    })
    assert r.status_code == 422

    # And an invoice is only ever visible to its seller.
    note = await _draft(client, stranger_headers)
    r = await client.get(f"{ROOT}/invoices/{note['id']}", headers=headers)
    assert r.status_code == 404


async def test_serial_counters_live_with_the_profile(client):
    vendor_id, headers = await _seller(client)
    await _profile(client, headers)

    async with async_session() as db:
        rows = (await db.execute(
            select(InvoiceSerial).where(InvoiceSerial.vendor_id == uuid.UUID(vendor_id))
        )).scalars().all()
    assert {row.series for row in rows} == {"A", "C", "D"}


async def test_public_badge_signals_tax_ready_without_the_pin(client):
    """The professional signal any buyer can see — and the one thing they
    must never see there: the PIN itself."""
    vendor_id, headers = await _seller(client)

    # No profile → no badge. The empty counter is honest.
    r = await client.get(f"{ROOT}/sellers/{vendor_id}")
    assert r.status_code == 200
    assert r.json() == {"invoicing": False}

    await _profile(client, headers, name="Acme Supplies Ltd")
    r = await client.get(f"{ROOT}/sellers/{vendor_id}")
    assert r.status_code == 200
    body = r.json()
    assert body["invoicing"] is True
    assert body["registered_name"] == "Acme Supplies Ltd"
    assert body["vat_status"] == "vat_16"
    assert "kra_pin" not in str(body)
    assert GOOD_PIN not in str(body)
