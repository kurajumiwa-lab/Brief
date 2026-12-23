"""The body, under test: nerves classed, heart circulating, lymph draining,
the helix asymmetric, and the hippocampus remembering.

Everything runs against the real schema (pgserver) — tiers are real strings,
dedupe is a real query, and the lymph's correction window is a real clock.
"""

import uuid
from datetime import datetime, timedelta

import pytest
from sqlalchemy import select

from app.database import async_session
from app.models.notification import Notification, NotificationType
from app.models.vendor import Vendor, VendorRole
from app.modules.body import dna, heart, lymph, memory
from app.modules.body.models import DnaAlarm, LymphReport, Note
from app.modules.body.nervous import NerveClass, classify, urgent_first
from app.modules.editions.models import Edition
from app.modules.market_opportunities.models import MarketOpportunity

PASSWORD = "BodyTest2026!"


@pytest.fixture(autouse=True)
async def _boot_app(client):
    """Force the app's create_all before any test touches the database directly."""
    yield


async def _register(client, handle: str) -> dict:
    suffix = uuid.uuid4().hex[:6]
    r = await client.post("/api/auth/register", json={
        "business_name": handle.title(), "vendor_handle": f"{handle}_{suffix}",
        "email": f"{handle}_{suffix}@example.com", "password": PASSWORD,
        "business_categories": ["food"], "physical_location": "Nairobi",
    })
    assert r.status_code == 201, r.text
    tok = r.json()
    bearer = tok.get("access_token") or tok.get("token")
    assert bearer, tok
    return {"Authorization": f"Bearer {bearer}", "handle": f"{handle}_{suffix}"}


# --- nervous system ---------------------------------------------------------

def test_nervous_classification():
    assert classify(NotificationType.PAYMENT_UPDATE) is NerveClass.REFLEX
    assert classify(NotificationType.SOURCE_REQUEST) is NerveClass.PAIN
    assert classify(NotificationType.GROUP_INVITE) is NerveClass.TOUCH
    assert classify(NotificationType.BENEFIT_UPDATE) is NerveClass.PROPRIOCEPTION
    # unknown/new types default to routine contact — loud is earned
    assert classify(NotificationType.SYSTEM) is NerveClass.TOUCH
    # the body's own organs may override, but typos fall back to the table
    assert classify(NotificationType.OPPORTUNITY_MATCH,
                    {"nerve_class": "reflex"}) is NerveClass.REFLEX
    assert classify(NotificationType.OPPORTUNITY_MATCH,
                    {"nerve_class": "loud"}) is NerveClass.PAIN


def test_urgent_first_orders_by_class():
    rows = []
    for i, cls in enumerate(("proprioception", "touch", "pain", "reflex")):
        rows.append(type("N", (), {
            "nerve_class": cls,
            "created_at": datetime.utcnow() + timedelta(minutes=i),
        })())
    ordered = [r.nerve_class for r in urgent_first(rows)]
    assert ordered == ["reflex", "pain", "touch", "proprioception"]


# --- heart ------------------------------------------------------------------

async def _vendor(handle, *, estate=None, town=None, county=None, role=VendorRole.BOTH):
    async with async_session() as s:
        now = datetime.utcnow()
        v = Vendor(
            business_name=handle.title(), vendor_handle=f"{handle}_{uuid.uuid4().hex[:6]}",
            email=f"{uuid.uuid4().hex[:8]}@example.com", password_hash="x",
            current_role=role, estate=estate, town=town, county=county,
            network_score=0.0, total_stock_moved=0, total_sourced=0, total_supplied=0,
            parasitism_index=0.0, has_pos_connected=False, is_verified=False,
            is_patron=False, joined_at=now, last_active=now,
        )
        s.add(v)
        await s.commit()
        return v.id


async def test_heart_circulates_near_first_and_away():
    # A session database can carry un-fired vessels from earlier runs, and they
    # would eat this beat's tier budgets before the stimulus below. Circulation
    # is measured on its own stimulus: clear the queue first.
    async with async_session() as s:
        from sqlalchemy import text
        await s.execute(text("DELETE FROM market_opportunities"))
        await s.execute(text("DELETE FROM business_requests"))
        # demote every existing member out of circulation — the beat's budgets
        # then belong to the vendors this test is about to create (earlier runs
        # leave members behind, and they would fill the slices first)
        await s.execute(text('UPDATE vendors SET "current_role" = \'DORMANT\''))
        await s.commit()

    seller = await _vendor("seller")
    home = await _vendor("home", estate="Kahawa")
    near = await _vendor("near", town="Nairobi")
    region = await _vendor("region", county="Nairobi")  # county-level match only
    afar = await _vendor("afar", town="Kisumu", county="Kisumu")

    async with async_session() as s:
        opp = MarketOpportunity(
            seller_id=seller, title="Fresh tilapia, 40 crates",
            location="Kahawa, Nairobi", quantity=40, unit="crates", price_kes=1200,
        )
        s.add(opp)
        await s.commit()
        opp_id = opp.id

    async with async_session() as s:
        result = await heart.beat(s)
        await s.commit()
    assert result["vessels"]["opportunities"] >= 1
    assert result["delivered"]["near_home"] >= 2  # home + near tiers
    assert result["delivered"]["from_afar"] >= 2  # region + afar get it too

    async with async_session() as s:
        rows = (await s.execute(
            select(Notification).where(
                Notification.notification_type == NotificationType.OPPORTUNITY_MATCH)
        )).scalars().all()
        by_recipient = {r.recipient_id: r for r in rows if (r.data or {}).get("opportunity_id") == str(opp_id)}
        assert by_recipient[home].data["tier"] == "home"
        assert by_recipient[home].nerve_class == "pain"       # next door: act today
        assert by_recipient[near].data["tier"] == "near"
        assert by_recipient[region].data["tier"] == "region"
        assert by_recipient[region].nerve_class == "touch"    # worth the trip
        assert by_recipient[afar].data["tier"] == "afar"

    # a second beat never repeats the stimulus — the body does not re-fire
    async with async_session() as s:
        await heart.beat(s)
        await s.commit()
    async with async_session() as s:
        rows = (await s.execute(
            select(Notification).where(
                Notification.notification_type == NotificationType.OPPORTUNITY_MATCH)
        )).scalars().all()
        for vid in (home, near, region, afar):
            assert sum(1 for r in rows
                       if r.recipient_id == vid and (r.data or {}).get("opportunity_id") == str(opp_id)) == 1


async def test_pulse_route_reports_real_counts(client):
    auth = await _register(client, "pulse")
    r = await client.get("/api/body/pulse", headers={"Authorization": auth["Authorization"]})
    assert r.status_code == 200, r.text
    body = r.json()
    # The working-unit map (docs/physiology-map.md "what grows next"): hire/work
    # vessels beyond business_requests — call-ups circulate too.
    assert set(body["circulating"]) == {"opportunities", "requests", "call_ups"}
    assert set(body["last_24h"]) == {"near_home", "from_afar"}


# --- lymphatic --------------------------------------------------------------

async def _edition(publisher_id, *, status, slides, opens=0, taps=0, age_days=5):
    async with async_session() as s:
        born = datetime.utcnow() - timedelta(days=age_days)
        ed = Edition(
            publisher_id=publisher_id, subject_kind="story", template_key="story",
            title=f"Story {uuid.uuid4().hex[:6]}", slug=f"story-{uuid.uuid4().hex[:10]}",
            status=status, slides=slides, opens=opens, taps=taps,
            created_at=born,
            published_at=born if status == "published" else None,
        )
        s.add(ed)
        await s.commit()
        return ed.id


async def test_lymph_advice_then_flag_then_resolve(client):
    auth = await _register(client, "lymph")
    async with async_session() as s:
        from app.models.vendor import Vendor as V
        v = (await s.execute(
            select(V).where(V.vendor_handle == auth["handle"])
        )).scalars().first()
        vid = v.id

    await _edition(vid, status="published", slides=[{"kind": "cover", "body": "x"}],
                   opens=1, taps=0, age_days=5)          # low reach + thin
    await _edition(vid, status="draft", slides=[], age_days=10)   # stale draft

    async with async_session() as s:
        findings = await lymph.drain(s)
        await s.commit()
    signals = {f.signal for f in findings}
    assert {"low_reach", "thin_story", "stale_draft"} <= signals

    # the correction window: a week-old advice that still stands becomes a flag
    async with async_session() as s:
        rows = (await s.execute(
            select(LymphReport).where(LymphReport.vendor_id == vid)
        )).scalars().all()
        for row in rows:
            row.created_at = datetime.utcnow() - timedelta(days=8)
        await s.commit()
    async with async_session() as s:
        await lymph.drain(s)
        await s.commit()
    async with async_session() as s:
        rows = (await s.execute(
            select(LymphReport).where(LymphReport.vendor_id == vid)
        )).scalars().all()
        assert any(r.state == "flagged" and r.flagged_at for r in rows)
        report_id = rows[0].id

    r = await client.post(f"/api/body/lymph/{report_id}/resolve",
                          headers={"Authorization": auth["Authorization"]})
    assert r.status_code == 200, r.text
    r = await client.get("/api/body/lymph", headers={"Authorization": auth["Authorization"]})
    assert r.status_code == 200
    assert all(x["id"] != str(report_id) for x in r.json()["reports"])


# --- DNA --------------------------------------------------------------------

def test_dna_review_duty_is_asymmetric():
    relieved = dna.review_duty(customer_rating_for_vendor=5)
    assert relieved["duty"] == "relieved" and relieved["draft_optional"] is True
    open_duty = dna.review_duty(customer_rating_for_vendor=2)
    assert open_duty["duty"] == "open"
    assert dna.review_duty(customer_rating_for_vendor=None)["duty"] == "open"


async def test_dna_alarm_is_the_loud_button(client):
    auth = await _register(client, "dna")
    other = await _register(client, "customer")
    async with async_session() as s:
        from app.models.vendor import Vendor as V
        subject = (await s.execute(
            select(V).where(V.vendor_handle == other["handle"])
        )).scalars().first()
        subject_id = subject.id

    hdr = {"Authorization": auth["Authorization"]}
    r = await client.post("/api/body/dna/alarm", headers=hdr, json={
        "subject_vendor_id": str(subject_id), "reason_key": "no_show",
        "detail": "Agreed a pickup twice, never came.",
    })
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "raised"

    r = await client.post("/api/body/dna/alarm", headers=hdr, json={
        "subject_vendor_id": str(subject_id), "reason_key": "grumpy",
    })
    assert r.status_code == 422

    r = await client.get(f"/api/body/dna/review-duty?customer_rating=5", headers=hdr)
    assert r.json()["duty"] == "relieved"


# --- hippocampus ------------------------------------------------------------

async def test_notes_remember(client):
    hdr = (await _register(client, "notes"))["Authorization"]
    h = {"Authorization": hdr}
    r = await client.post("/api/body/notes", headers=h, json={
        "body": "Prefers early deliveries; pay after 5pm is unreliable.",
        "subject_type": "customer", "subject_id": str(uuid.uuid4()), "pinned": True,
    })
    assert r.status_code == 200, r.text
    note_id = r.json()["id"]
    assert r.json()["pinned"] is True

    r = await client.get("/api/body/notes?subject_type=customer", headers=h)
    assert r.status_code == 200 and len(r.json()["notes"]) == 1

    r = await client.patch(f"/api/body/notes/{note_id}", headers=h, json={"pinned": False})
    assert r.status_code == 200 and r.json()["pinned"] is False

    r = await client.delete(f"/api/body/notes/{note_id}", headers=h)
    assert r.status_code == 200
    r = await client.get("/api/body/notes", headers=h)
    assert r.json()["notes"] == []
