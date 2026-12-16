"""Live signals on trade identities — the compare-offers screen, honest chips.

What these pin, in the order a comparing buyer meets them:

  · an offer names its maker (the requester can see who is quoting);
  · every chip is a fact or it is absent — fulfilment comes from the vendor's
    own counters, "quotes within a day" needs three real samples, and a
    business the network has not seen lately gets no activity chip at all;
  · tax-ready is a boolean from the invoicing profile, and the PIN never
    travels with it;
  · strangers still see only their own offer — the negotiation stays closed.
"""

import uuid
from datetime import datetime, timedelta

import pytest
from sqlalchemy import update

from app.database import async_session
from app.models.vendor import Vendor
from app.modules.invoicing.models import SellerTaxProfile
from app.modules.trade.models import BusinessRequest, RequestOffer

pytestmark = pytest.mark.asyncio
PASSWORD = "Correct-horse-9"


async def _vendor(client, suffix=None):
    suffix = suffix or uuid.uuid4().hex[:8]
    handle = f"sig_{suffix}"
    r = await client.post("/api/auth/register", json={
        "business_name": f"Signals {suffix[:4]}", "vendor_handle": handle,
        "email": f"{handle}@example.com", "password": PASSWORD,
        "business_categories": ["groceries"], "physical_location": "Kisumu market",
    })
    assert r.status_code == 201, r.text
    body = r.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, body["vendor_id"]


async def _post_request(headers, **kw):
    return dict({
        "request_type": "stock", "description": "20 bags of maize flour",
        "location": "Kondele", "needed_by": "this_week",
    }, **kw)


def _offer_payload(**kw):
    return dict({"note": "I can supply 20 bags, ready tomorrow", "price_kes": 42000}, **kw)


async def _age(request_id, responder_id, *, ask_hours: float, offer_hours: float):
    """Age one request and its offer together, so the reply lag is real."""
    async with async_session() as db:
        await db.execute(update(BusinessRequest)
                         .where(BusinessRequest.id == uuid.UUID(request_id))
                         .values(created_at=datetime.utcnow() - timedelta(hours=ask_hours)))
        await db.execute(update(RequestOffer)
                         .where(RequestOffer.request_id == uuid.UUID(request_id),
                                RequestOffer.responder_vendor_id == uuid.UUID(responder_id))
                         .values(created_at=datetime.utcnow() - timedelta(hours=offer_hours)))
        await db.commit()


async def _set_movements(vendor_id, *, done=0, lost=0):
    async with async_session() as db:
        await db.execute(update(Vendor).where(Vendor.id == uuid.UUID(vendor_id))
                         .values(movements_completed=done, movements_cancelled=lost))
        await db.commit()


async def _add_tax_profile(vendor_id, name="Signals Ltd"):
    async with async_session() as db:
        db.add(SellerTaxProfile(vendor_id=uuid.UUID(vendor_id), kra_pin="P051234567K",
                                registered_name=name, vat_status="vat_16"))
        await db.commit()


async def test_an_offer_names_its_maker_with_fulfilment_a_buyer_can_check(client):
    requester, _ = await _vendor(client)
    responder, responder_id = await _vendor(client)

    r = await client.post("/api/requests", headers=requester, json=await _post_request(requester))
    assert r.status_code in (200, 201), r.text
    request_id = r.json().get("request", r.json()).get("id")

    await _set_movements(responder_id, done=12, lost=1)
    await _add_tax_profile(responder_id, name="Kibuye Wholesalers")

    r = await client.post(f"/api/requests/{request_id}/offers", headers=responder, json=_offer_payload())
    assert r.status_code in (200, 201), r.text

    r = await client.get(f"/api/requests/{request_id}", headers=requester)
    assert r.status_code == 200, r.text
    offers = r.json().get("request", r.json()).get("offers")
    assert len(offers) == 1
    who = offers[0]["responder"]
    assert who is not None
    assert who["business_name"].startswith("Signals")  # the vendor's registered name
    assert who["vendor_handle"]
    assert who["fulfillment_rate"] == pytest.approx(100.0 * 12 / 13, abs=0.2)
    assert who["movements_completed"] == 12
    assert who["tax_ready"] is True
    # The PIN never travels with the signal.
    assert "P051234567K" not in str(offers)
    # No sample of reply speed yet → no chip. An unbacked signal is worse
    # than no signal.
    assert who["quotes_label"] is None


async def test_quotes_within_a_day_needs_three_real_samples(client):
    requester, _ = await _vendor(client)
    responder, responder_id = await _vendor(client)

    # Three requests answered within two hours — then the chip may speak.
    for _ in range(3):
        r = await client.post("/api/requests", headers=requester, json=await _post_request(requester))
        request_id = r.json().get("request", r.json()).get("id")
        r = await client.post(f"/api/requests/{request_id}/offers", headers=responder, json=_offer_payload())
        assert r.status_code in (200, 201), r.text
        await _age(request_id, responder_id, ask_hours=26, offer_hours=24)

    r = await client.post("/api/requests", headers=requester, json=await _post_request(requester))
    request_id = r.json().get("request", r.json()).get("id")
    r = await client.post(f"/api/requests/{request_id}/offers", headers=responder, json=_offer_payload())
    assert r.status_code in (200, 201), r.text

    r = await client.get(f"/api/requests/{request_id}", headers=requester)
    offers = r.json().get("request", r.json()).get("offers")
    who = offers[0]["responder"]
    assert who["quotes_label"] == "Usually quotes same day"
    # And the network has seen them today.
    assert who["active_label"] in ("Active today", "Active yesterday")


async def test_a_bare_offer_still_names_its_maker_and_invents_nothing(client):
    requester, _ = await _vendor(client)
    responder, responder_id = await _vendor(client)

    r = await client.post("/api/requests", headers=requester, json=await _post_request(requester))
    request_id = r.json().get("request", r.json()).get("id")
    await client.post(f"/api/requests/{request_id}/offers", headers=responder, json=_offer_payload())

    r = await client.get(f"/api/requests/{request_id}", headers=requester)
    who = r.json().get("request", r.json()).get("offers")[0]["responder"]
    assert who["business_name"]  # identity is always real
    assert who["fulfillment_rate"] is None
    assert who["movements_completed"] == 0
    assert who["tax_ready"] is False
    assert who["quotes_label"] is None
    assert who["active_label"] == "Active today"  # they offered literally today


async def test_strangers_still_see_only_their_own_offer(client):
    """The negotiation stays closed: signals travel with offers, offers travel
    only to the requester and their own author."""
    requester, _ = await _vendor(client)
    responder, _ = await _vendor(client)
    stranger, _ = await _vendor(client)

    r = await client.post("/api/requests", headers=requester, json=await _post_request(requester))
    request_id = r.json().get("request", r.json()).get("id")
    await client.post(f"/api/requests/{request_id}/offers", headers=responder, json=_offer_payload())

    r = await client.get(f"/api/requests/{request_id}", headers=stranger)
    body = r.json().get("request", r.json())
    assert body["offers"] == []
    assert body["my_offer"] is None
    assert body["offers_count"] == 1  # the count is public; the negotiation is not
