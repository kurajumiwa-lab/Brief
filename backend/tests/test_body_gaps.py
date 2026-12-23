"""The body's gaps closed (docs/physiology-map.md, "what grows next"):

    · shelf scanning — the lymph now drains listings and shelves
      (`stale_listing`, `quiet_shelf` were declared in the schema and land
      with the scan)
    · the working-unit map — the heart circulates hire/work vessels beyond
      `business_requests`: open hustle call-ups, near-first, never repeated
"""

import uuid
from datetime import datetime, timedelta

import pytest
from sqlalchemy import select, text

from app.database import async_session
from app.models.hustle import HustleJobCall
from app.models.stock import StockItem
from app.models.vendor import Vendor, VendorRole
from app.modules.body import heart, lymph
from app.modules.body.models import LymphReport

pytestmark = pytest.mark.asyncio


@pytest.fixture(autouse=True)
async def _boot_app(client):
    """Force the app's create_all before any test touches the database directly."""
    yield


async def _vendor(handle, *, town=None, role=VendorRole.BOTH):
    async with async_session() as s:
        now = datetime.utcnow()
        v = Vendor(
            business_name=handle.title(), vendor_handle=f"{handle}_{uuid.uuid4().hex[:6]}",
            email=f"{uuid.uuid4().hex[:8]}@example.com", password_hash="x",
            current_role=role, town=town,
            network_score=0.0, total_stock_moved=0, total_sourced=0, total_supplied=0,
            parasitism_index=0.0, has_pos_connected=False, is_verified=False,
            is_patron=False, joined_at=now, last_active=now,
        )
        s.add(v)
        await s.commit()
        return v.id


async def _stock_line(vendor_id, *, name, age_days, visible=True):
    async with async_session() as s:
        born = datetime.utcnow() - timedelta(days=age_days)
        item = StockItem(
            vendor_id=vendor_id, name=name, category="groceries",
            quantity_in_stock=5, quantity_available=5, unit_of_measure="pieces",
            visible_to_network=visible, created_at=born, updated_at=born,
        )
        s.add(item)
        await s.commit()
        return item.id


async def test_lymph_drains_stale_listings_and_quiet_shelves(client):
    vid = await _vendor("shelf")
    stale_id = await _stock_line(vid, name="Maize flour 2kg", age_days=40)

    async with async_session() as s:
        findings = await lymph.drain(s)
        await s.commit()

    mine = [f for f in findings if f.vendor_id == vid]
    signals = {f.signal for f in mine}
    assert "stale_listing" in signals, "a visible line untouched for 30+ days is drained"
    assert "quiet_shelf" in signals, "a shelf untouched for 14+ days is drained"

    stale = next(f for f in mine if f.signal == "stale_listing")
    assert stale.subject_type == "listing" and stale.subject_id == stale_id
    assert "40 days" in stale.advice, "advice carries the real number, not a vibe"

    quiet = next(f for f in mine if f.signal == "quiet_shelf")
    assert quiet.subject_type == "shelf"
    assert "1 visible line" in quiet.advice

    # The creator fixes it — touches the line — and the numbers stop complaining.
    async with async_session() as s:
        item = await s.get(StockItem, stale_id)
        item.updated_at = datetime.utcnow()
        await s.commit()
    async with async_session() as s:
        findings = await lymph.drain(s)
        await s.commit()
    mine = [f for f in findings if f.vendor_id == vid]
    assert not any(f.signal in ("stale_listing", "quiet_shelf") for f in mine), \
        "a touched shelf is a healthy shelf — the lymph says nothing"

    # Resolve still works on the recorded findings.
    async with async_session() as s:
        rows = (await s.execute(
            select(LymphReport).where(LymphReport.vendor_id == vid))).scalars().all()
        assert rows, "the earlier findings remain on the record"


async def test_a_hidden_line_is_not_a_quiet_shelf(client):
    vid = await _vendor("hidden")
    await _stock_line(vid, name="Hidden sack", age_days=60, visible=False)
    async with async_session() as s:
        findings = await lymph.drain(s)
        await s.commit()
    assert not any(f.vendor_id == vid for f in findings), \
        "what the network cannot see, the lymph does not nag about"


async def test_the_heart_circulates_open_call_ups(client):
    # Quiet the field so this beat's tier budgets are ours — the same
    # pre-clear the heart's own test uses.
    async with async_session() as s:
        await s.execute(text("DELETE FROM hustle_job_calls"))
        await s.execute(text("DELETE FROM market_opportunities"))
        await s.execute(text("DELETE FROM business_requests"))
        await s.execute(text("UPDATE vendors SET \"current_role\" = 'DORMANT'"))
        await s.commit()

    owner = await _vendor("callup_owner", town="Kisumu")
    worker = await _vendor("callup_worker", town="Kisumu")

    async with async_session() as s:
        call = HustleJobCall(
            vendor_id=owner, title="Unload a lorry at Daraja Mbili", task_type="labour",
            skill="loading", pay_kes=800, location="Kisumu", status="open",
            expires_at=datetime.utcnow() + timedelta(days=3),
        )
        s.add(call)
        await s.commit()
        call_id = call.id

    async with async_session() as s:
        result = await heart.beat(s)
        await s.commit()
    assert result["vessels"]["call_ups"] >= 1, "the working-unit map counts its vessels"

    async with async_session() as s:
        from app.models.notification import Notification, NotificationType
        rows = (await s.execute(
            select(Notification).where(
                Notification.notification_type == NotificationType.OPPORTUNITY_MATCH)
        )).scalars().all()
    heart_calls = [n for n in rows if (n.data or {}).get("callup_id") == str(call_id)]
    assert heart_calls, "an open call-up circulated as a real notification"
    assert all((n.data or {}).get("organ") == "heart" for n in heart_calls)

    # Never twice: a second beat does not re-fire the same call-up.
    before = len(heart_calls)
    async with async_session() as s:
        await heart.beat(s)
        await s.commit()
    async with async_session() as s:
        rows = (await s.execute(
            select(Notification).where(
                Notification.notification_type == NotificationType.OPPORTUNITY_MATCH)
        )).scalars().all()
    after = [n for n in rows if (n.data or {}).get("callup_id") == str(call_id)]
    assert len(after) == before, "the body does not re-fire the same signal"

    # The pulse line counts what circulates, call-ups included.
    async with async_session() as s:
        pulse = await heart.pulse_summary(s)
    assert pulse["circulating"]["call_ups"] >= 1
