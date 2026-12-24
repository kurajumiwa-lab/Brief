"""Assisted onboarding — the complete journey (docs/assisted-onboarding.md).

Discover → Submit → Claim → Verify → Publish, walked end to end here, with
the rules that must never bend pinned beside it: consent is required,
contact details are never published, duplicates claim instead of duplicating,
a dispute honestly pauses claiming, helpers are attributed from real records,
and the pending URL is the same URL after the claim.
"""

import uuid

import pytest

from tests.test_v215_market_runs import _register

pytestmark = pytest.mark.asyncio


def _submit_body(**over):
    # A fresh phone per call: the duplicate check means what it says — the
    # same phone IS the same business — so tests must not share one.
    digits = "".join(ch for ch in str(uuid.uuid4().int) if ch.isdigit())[:8]
    body = {
        "trading_name": f"Mama Njeri Groceries {uuid.uuid4().hex[:6]}",
        "contact_name": "Njeri Wanjiku",
        "contact_phone": f"+2547{digits}",
        "area": "Kondele, Kisumu",
        "category": "Restaurants",
        "description": "Fresh produce and household goods, daily except Sunday.",
        "consent": True,
    }
    body.update(over)
    return body


async def test_a_stranger_can_add_a_business_with_five_facts_and_consent(client):
    """The trader does all the work of saying who they are — and nothing
    else. No account, no catalogue, no tomorrow's work."""
    payload = _submit_body()
    body_phone = payload["contact_phone"]
    res = await client.post("/api/onboarding/presences", json=payload)
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["presence"]["pending"] is True
    assert body["share_url"].startswith("/page/")
    assert body["claim_token"] and body["claim_url"].startswith("/claim/")
    assert body["helper_role"] == "self"

    # The pending presence is IMMEDIATELY a public page at the same URL the
    # claimed page will use.
    page = await client.get(f"/api/business-pages/page/{body['presence']['handle']}")
    assert page.status_code == 200, page.text
    card = page.json()
    assert card["pending"] is True
    assert card["claim_available"] is True
    assert card["name"] == body["presence"]["name"]

    # PRIVATE BY CONSTRUCTION: the contact details appear nowhere in any
    # public payload — not the name, not the phone, not the claim material.
    blob = str(card)
    assert "Njeri Wanjiku" not in blob
    assert body_phone not in blob
    assert body["claim_token"] not in blob

    # The journey is visible: submitted is a fact with a timestamp.
    journey = card["journey"]
    assert journey["steps"][0]["key"] == "submitted" and journey["steps"][0]["at"]
    assert journey["steps"][1]["at"] is None  # not claimed yet — honest


async def test_without_consent_nothing_is_stored(client):
    res = await client.post("/api/onboarding/presences", json=_submit_body(consent=False))
    assert res.status_code == 422


async def test_a_duplicate_is_a_door_not_a_wall(client):
    """"Is this your business? Claim it instead." — the Google pattern. The
    same name again surfaces the existing presence; a deliberate
    confirm_new still lets a genuinely different business through."""
    body = _submit_body()
    first = await client.post("/api/onboarding/presences", json=body)
    assert first.status_code == 201
    handle = first.json()["presence"]["handle"]

    # The SAME business (same name, same phone) again → the door, not a wall.
    again = await client.post("/api/onboarding/presences", json=dict(body))
    assert again.status_code == 409, again.text
    detail = again.json()["detail"]
    assert any(d["handle"] == handle for d in detail["duplicates"])

    forced = await client.post("/api/onboarding/presences", json=_submit_body(confirm_new=True))
    assert forced.status_code == 201
    assert forced.json()["presence"]["handle"] != handle


async def test_the_claim_converges_into_the_real_page_same_url(client):
    auth, handle = await _register(client, "claimant")
    created = await client.post("/api/onboarding/presences", json=_submit_body())
    presence = created.json()["presence"]
    token = created.json()["claim_token"]

    # Preview before login: the trader sees their own shop's name.
    preview = await client.get(f"/api/onboarding/claim/{token}")
    assert preview.status_code == 200
    assert preview.json()["presence"]["name"] == presence["name"]
    assert preview.json()["claimable"] is True

    # Claiming needs the ordinary account — the middleware itself insists.
    anon = await client.post(f"/api/onboarding/claim/{token}")
    assert anon.status_code == 401

    res = await client.post(f"/api/onboarding/claim/{token}", headers=auth)
    assert res.status_code == 200, res.text
    claimed = res.json()
    assert claimed["claimed"] is True
    assert claimed["handle"] == presence["handle"]           # same URL, forever
    assert claimed["verification_basis"] == "claim_link"
    assert claimed["journey"]["status"] == "claimed"
    steps = {s["key"]: s for s in claimed["journey"]["steps"]}
    assert steps["claimed"]["at"] and steps["verified"]["at"] and steps["published"]["at"]
    # The three layers are named as doors that already exist.
    assert {s["layer"] for s in claimed["next_steps"]} >= {"presence", "participation", "relationships"}

    # The SAME public URL now serves the real, listed business page.
    page = await client.get(f"/api/business-pages/page/{presence['handle']}")
    assert page.status_code == 200
    assert page.json().get("pending") in (False, None)
    assert page.json()["name"] == presence["name"]

    # The page belongs to the claimer's account — no disconnected record.
    mine = await client.get("/api/business-pages/me/pages", headers=auth)
    assert any(p["handle"] == presence["handle"] for p in mine.json()["pages"])

    # The public contact number was NOT published by the claim — the owner
    # adds that themselves, when ready.
    assert page.json().get("phone") in (None, "")

    # A second claim of the same link is refused, politely.
    auth2, _ = await _register(client, "claimant2")
    twice = await client.post(f"/api/onboarding/claim/{token}", headers=auth2)
    assert twice.status_code == 409


async def test_a_wrongful_claim_is_reported_and_pauses_honestly(client):
    created = await client.post("/api/onboarding/presences", json=_submit_body())
    presence = created.json()["presence"]
    token = created.json()["claim_token"]

    res = await client.post(f"/api/onboarding/presences/{presence['handle']}/dispute", json={
        "reporter_name": "The Actual Owner",
        "reporter_contact": "+254799000111",
        "reason": "This is my business. I never agreed to this page.",
    })
    assert res.status_code == 201, res.text

    # The page says so out loud, and claiming is paused — nothing deleted.
    card = (await client.get(f"/api/business-pages/page/{presence['handle']}")).json()
    assert card["disputed"] is True
    assert card["claim_available"] is False

    auth, _ = await _register(client, "pausedclaim")
    attempt = await client.post(f"/api/onboarding/claim/{token}", headers=auth)
    assert attempt.status_code == 409
    assert "reviewed" in attempt.json()["detail"]

    # The verifier desk (a setting, VERIFIER_HANDLES — not a database grant)
    # refuses ordinary members.
    queue = await client.get("/api/onboarding/disputes/queue", headers=auth)
    assert queue.status_code == 403


async def test_helpers_are_attributed_from_real_records(client):
    """A patron is a patron because the patrons table says so — the word
    'authorised' always names an observable fact."""
    auth, handle = await _register(client, "helper")
    # A plain member submits: recorded as 'member', attributed by account.
    res = await client.post("/api/onboarding/presences", headers=auth, json=_submit_body())
    assert res.status_code == 201
    assert res.json()["helper_role"] == "member"

    mine = await client.get("/api/onboarding/assisted/mine", headers=auth)
    assert mine.status_code == 200
    assert mine.json()["helper_role"] == "member"
    assert any(b["handle"] == res.json()["presence"]["handle"] for b in mine.json()["businesses"])

    # Make the same vendor a patron — the role upgrades by record, not claim.
    from app.database import async_session as async_session_maker
    from app.models.vendor import Vendor
    from app.models.vendor_list import Patron
    from sqlalchemy import select
    async with async_session_maker() as db:
        vendor = (await db.execute(select(Vendor).where(Vendor.vendor_handle == handle))).scalar_one()
        db.add(Patron(vendor_id=vendor.id))
        await db.commit()

    res2 = await client.post("/api/onboarding/presences", headers=auth, json=_submit_body())
    assert res2.json()["helper_role"] == "patron"


async def test_the_pulse_counts_participation_not_registrations(client):
    before = (await client.get("/api/profiles/network-pulse")).json()
    assert "presences_claimed" in before and "presences_waiting" in before

    created = await client.post("/api/onboarding/presences", json=_submit_body())
    waiting = (await client.get("/api/profiles/network-pulse")).json()
    assert waiting["presences_waiting"] >= before["presences_waiting"] + 1

    auth, _ = await _register(client, "pulseclaim")
    await client.post(f"/api/onboarding/claim/{created.json()['claim_token']}", headers=auth)
    after = (await client.get("/api/profiles/network-pulse")).json()
    assert after["presences_claimed"] >= before["presences_claimed"] + 1
    # Counts, never names — and never the private contact.
    assert "Njeri" not in str(after)


async def test_the_journey_endpoint_is_public_and_silent_about_people(client):
    created = await client.post("/api/onboarding/presences", json=_submit_body())
    handle = created.json()["presence"]["handle"]
    res = await client.get(f"/api/onboarding/presences/{handle}/journey")
    assert res.status_code == 200
    body = res.json()
    assert body["journey"]["steps"][0]["at"]
    assert "Njeri Wanjiku" not in res.text

    missing = await client.get("/api/onboarding/presences/no-such-shop/journey")
    assert missing.status_code == 404


async def test_a_business_page_handle_shadows_nothing_of_the_onboarding_paths(client):
    """/api/onboarding/... is literal; presence handles live under /page/ —
    a shop named 'claim' cannot break the claim door."""
    res = await client.post("/api/onboarding/presences", json=_submit_body(trading_name="Claim"))
    assert res.status_code == 201
    assert res.json()["presence"]["handle"]  # reserved safely somewhere
    preview = await client.get("/api/onboarding/claim/not-a-real-token")
    assert preview.status_code == 404
