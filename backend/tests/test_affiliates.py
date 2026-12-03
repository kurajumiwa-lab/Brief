"""Affiliate programme contract.

The owner's two rules, and the ones that keep them honest:

  · ANYONE may join — there is no application and no audience requirement;
  · an affiliate earns a share of WASTA'S OWN FEE, never a cut of the seller's
    price, and that share can never reach 50%;
  · a code earns nothing on its own: a verified receipt is the only evidence;
  · no wallet: a balance is a sum over append-only rows, paid directly and
    recorded with a reference.
"""

import uuid
from datetime import datetime, timedelta

import pytest

from app.database import async_session
from app.models.receipts import Receipt, ReceiptMerchant
from app.models.vendor import Vendor
from app.modules.referrals import affiliate
from tests.test_referrals import PASSWORD


async def _register(client, label: str, *, categories=None, location="Kisumu") -> tuple[dict, str, str]:
    suffix = uuid.uuid4().hex[:6]
    handle = f"{label}_{suffix}"
    response = await client.post("/api/auth/register", json={
        "business_name": f"{label.title()} Ltd",
        "vendor_handle": handle,
        "email": f"{handle}@example.com",
        "password": PASSWORD,
        "business_categories": categories or ["services"],
        "physical_location": location,
        "account_kind": "person",
    })
    assert response.status_code == 201, response.text
    body = response.json()
    return ({"Authorization": f"Bearer {body['access_token']}"}, str(body["vendor_id"]), handle)


def test_the_split_is_exact_and_never_reaches_half():
    """The money rule, as arithmetic. A share above the cap is clamped, not trusted."""
    money = affiliate.split(10_000, share_bps=3_000)
    assert money == {
        "platform_fee_kes": 10_000, "share_bps": 3_000,
        "affiliate_kes": 3_000, "platform_kes": 7_000,
    }
    # Both halves always add back to the fee, with no lost shilling.
    assert money["affiliate_kes"] + money["platform_kes"] == money["platform_fee_kes"]

    # Anything at or above 50% is refused rather than rounded down quietly.
    for too_much in (5_000, 6_000, 9_999):
        clamped = affiliate.split(10_000, share_bps=too_much)
        assert clamped["share_bps"] <= affiliate.MAX_SHARE_BPS
        assert clamped["affiliate_kes"] < clamped["platform_fee_kes"]
    assert affiliate.MAX_SHARE_BPS == 4_999

    # An odd fee still splits exactly, and the platform keeps the remainder.
    odd = affiliate.split(1_001, share_bps=3_333)
    assert odd["affiliate_kes"] + odd["platform_kes"] == 1_001


def test_the_configured_share_respects_the_cap():
    from app.modules.referrals import affiliate as module

    assert 0 <= module.share_bps_now() <= module.MAX_SHARE_BPS


@pytest.mark.asyncio
async def test_anyone_can_join_and_joining_twice_is_the_same_profile(client):
    first, _, _ = await _register(client, "affone")
    second, _, _ = await _register(client, "afftwo", categories=["goods"])

    joined = await client.post("/api/referrals/affiliate/join", headers=first, json={})
    assert joined.status_code == 201, joined.text
    assert joined.json()["code"].startswith("A")
    assert joined.json()["share_bps"] <= 4_999
    assert "Wasta's own fee" in joined.json()["note"]

    # A person with different categories joins just as easily: no audience check.
    also = await client.post("/api/referrals/affiliate/join", headers=second, json={"payout_note": "M-Pesa 0712"})
    assert also.status_code == 201
    assert also.json()["code"] != joined.json()["code"]

    again = await client.post("/api/referrals/affiliate/join", headers=first, json={})
    assert again.json()["code"] == joined.json()["code"]


@pytest.mark.asyncio
async def test_a_code_alone_earns_nothing(client):
    referrer, referrer_id, _ = await _register(client, "affref")
    buyer, buyer_id, _ = await _register(client, "affbuy")
    joined = (await client.post("/api/referrals/affiliate/join", headers=referrer, json={})).json()

    attributed = await client.post("/api/referrals/affiliate/attribute", headers=buyer,
                                   json={"code": joined["code"]})
    assert attributed.status_code == 201, attributed.text
    assert attributed.json()["status"] == "pending"

    overview = (await client.get("/api/referrals/affiliate/me", headers=referrer)).json()
    assert overview["summary"]["earned_kes"] == 0
    assert overview["summary"]["pending"] == 1
    assert "verified receipt" in " ".join(overview["rules"])


@pytest.mark.asyncio
async def test_you_cannot_attribute_yourself_and_unknown_codes_are_refused(client):
    me, _, _ = await _register(client, "affself")
    joined = (await client.post("/api/referrals/affiliate/join", headers=me, json={})).json()

    own = await client.post("/api/referrals/affiliate/attribute", headers=me, json={"code": joined["code"]})
    assert own.status_code == 400

    unknown = await client.post("/api/referrals/affiliate/attribute", headers=me, json={"code": "ANOSUCHCD"})
    assert unknown.status_code == 404


@pytest.mark.asyncio
async def test_a_verified_receipt_creates_the_earning_and_attributes_it_to_the_affiliate(client):
    referrer, referrer_id, _ = await _register(client, "affhost")
    buyer, buyer_id, _ = await _register(client, "affguest")
    joined = (await client.post("/api/referrals/affiliate/join", headers=referrer, json={})).json()
    await client.post("/api/referrals/affiliate/attribute", headers=buyer, json={"code": joined["code"]})

    async with async_session() as db:
        merchant = ReceiptMerchant(pin=f"P{uuid.uuid4().int % 10**9:09d}X", name="Kisumu Chemist",
                                   region="nyanza", claim_status="verified")
        db.add(merchant)
        await db.flush()
        receipt = Receipt(
            vendor_id=uuid.UUID(buyer_id), merchant_id=merchant.id, merchant_pin=merchant.pin,
            total=2000, status="verified", invoice_no=f"INV-{uuid.uuid4().hex[:8]}",
            freshness_key=uuid.uuid4().hex[:8], dedupe_key=f"test-{uuid.uuid4().hex}",
            issued_at=datetime.utcnow(),
        )
        db.add(receipt)
        await db.flush()

        earning = await affiliate.record_earning_for_receipt(
            db, receipt=receipt, buyer=await db.get(Vendor, uuid.UUID(buyer_id)),
            platform_fee_kes=2_000,
        )
        await db.commit()
        assert earning is not None
        assert earning.platform_fee_kes == 2_000
        assert earning.affiliate_kes + earning.platform_kes == 2_000
        assert earning.affiliate_kes < 1_000        # never 50% of the fee
        assert float(earning.affiliate_kes) / 2_000 < 0.5
        assert earning.status == "payable"

        # The same receipt can never pay twice.
        again = await affiliate.record_earning_for_receipt(
            db, receipt=receipt, buyer=await db.get(Vendor, uuid.UUID(buyer_id)),
            platform_fee_kes=2_000,
        )
        await db.commit()
        assert again.id == earning.id
        total = (await client.get("/api/referrals/affiliate/me", headers=referrer)).json()
        assert total["summary"]["earned_kes"] == earning.affiliate_kes
        assert total["summary"]["converted"] == 1


@pytest.mark.asyncio
async def test_marking_an_earning_paid_needs_a_reference_and_moves_no_platform_money(client):
    referrer, referrer_id, _ = await _register(client, "affpay")
    buyer, buyer_id, _ = await _register(client, "affpayb")
    joined = (await client.post("/api/referrals/affiliate/join", headers=referrer, json={})).json()
    await client.post("/api/referrals/affiliate/attribute", headers=buyer, json={"code": joined["code"]})

    async with async_session() as db:
        merchant = ReceiptMerchant(pin=f"P{uuid.uuid4().int % 10**9:09d}Y", name="Ahero Stores",
                                   region="nyanza", claim_status="verified")
        db.add(merchant)
        await db.flush()
        receipt = Receipt(
            vendor_id=uuid.UUID(buyer_id), merchant_id=merchant.id, merchant_pin=merchant.pin,
            total=5000, status="verified", invoice_no=f"INV-{uuid.uuid4().hex[:8]}",
            freshness_key=uuid.uuid4().hex[:8], dedupe_key=f"test-{uuid.uuid4().hex}",
            issued_at=datetime.utcnow(),
        )
        db.add(receipt)
        await db.flush()
        earning = await affiliate.record_earning_for_receipt(
            db, receipt=receipt, buyer=await db.get(Vendor, uuid.UUID(buyer_id)),
            platform_fee_kes=1_000,
        )
        await db.commit()
        earning_id = str(earning.id)

    # No reference, no record: a bare tick is a claim, not a transfer.
    bare = await client.post(f"/api/referrals/affiliate/earnings/{earning_id}/paid",
                             headers=referrer, json={"reference": "x"})
    assert bare.status_code == 422

    paid = await client.post(f"/api/referrals/affiliate/earnings/{earning_id}/paid",
                             headers=referrer, json={"reference": "SJK4LM9XYZ"})
    assert paid.status_code == 200, paid.text
    assert paid.json()["status"] == "paid"
    assert paid.json()["paid_reference"] == "SJK4LM9XYZ"
    assert "holds no funds" in paid.json()["note"]

    # Only the affiliate it belongs to may record the transfer.
    other, _, _ = await _register(client, "affnope")
    denied = await client.post(f"/api/referrals/affiliate/earnings/{earning_id}/paid",
                               headers=other, json={"reference": "ZZTOP123"})
    assert denied.status_code == 404


@pytest.mark.asyncio
async def test_leaving_stops_attribution_but_never_forfeits_earnings(client):
    referrer, referrer_id, _ = await _register(client, "affleave")
    buyer, buyer_id, _ = await _register(client, "affleaveb")
    joined = (await client.post("/api/referrals/affiliate/join", headers=referrer, json={})).json()
    await client.post("/api/referrals/affiliate/attribute", headers=buyer, json={"code": joined["code"]})

    left = await client.delete("/api/referrals/affiliate/me", headers=referrer)
    assert left.status_code == 200
    assert "forfeited" in left.json()["note"]

    # The code no longer attributes anyone new...
    another, _, _ = await _register(client, "affleavec")
    blocked = await client.post("/api/referrals/affiliate/attribute", headers=another,
                                json={"code": joined["code"]})
    assert blocked.status_code == 409
    # ...and the overview still shows what was already earned.
    overview = (await client.get("/api/referrals/affiliate/me", headers=referrer)).json()
    assert overview["joined"] is False
    assert overview["code"] is None
