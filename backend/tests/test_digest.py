"""The digestive system, under test: the gate, the habit, the quiz, the desk.

Wallace's three-part test is exercised as code, answers leave real rows, the
submission reward is bookkeeping — and when nothing is published, the daily
habit says nothing at all.
"""

import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.database import async_session
from app.modules.digest import content, service
from app.modules.digest.models import DigestItem, DigestProgress, StorySubmission

PASSWORD = "DigestTest2026!"


@pytest.fixture(autouse=True)
async def _boot_app(client):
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
    return {"Authorization": f"Bearer {bearer}", "handle": f"{handle}_{suffix}"}


async def _make(kind="brief", *, status="published", publish_on=None, **kw) -> uuid.UUID:
    async with async_session() as s:
        item = DigestItem(
            kind=kind, topic=kw.pop("topic", "tax"), status=status, publish_on=publish_on,
            title=kw.pop("title", f"Item {uuid.uuid4().hex[:6]}"),
            body=kw.pop("body", "Check your numbers before the counter: 11 characters, one code per line."),
            source_name=kw.pop("source_name", "KRA eTIMS"),
            **kw,
        )
        s.add(item)
        await s.commit()
        return item.id


# --- the editorial gate -----------------------------------------------------

def test_editorial_test_gates_on_all_three():
    ok, fails = content.editorial_test(
        title="Your KRA PIN is exactly 11 characters",
        body="A letter, nine digits, and a capital letter. Check yours before the next invoice.",
        kind="brief")
    assert ok and not fails

    ok, fails = content.editorial_test(
        title="short", body="fluff", kind="brief")
    assert not ok  # not quotable

    ok, fails = content.editorial_test(
        title="A perfectly fine headline for testing purposes",
        body="Someday something might possibly happen in some way to somebody.",
        kind="brief")
    assert not ok and any("applicable" in f for f in fails)

    ok, fails = content.editorial_test(
        title="A perfectly fine headline for testing purposes",
        body="Hurry! Today only: 50% off everything. Check it now or lose it forever.",
        kind="brief")
    assert not ok and any("lasting" in f for f in fails)


def test_condense_keeps_numbers_and_source_truth():
    text = ("The VAT rate is 16 percent. Long prose follows that says very little of use and "
            "rambles on without any facts at all. The PIN is 11 characters like A123456789B. "
            "More prose without facts continues here for a while.")
    out = content.condense(text, target=120)
    assert "16" in out or "11" in out          # numbers travel
    assert "A123456789B" in out                # entities kept


# --- the daily habit --------------------------------------------------------

async def test_today_silence_then_brief(client):
    r = await client.get("/api/digest/today")
    assert r.status_code == 200
    assert r.json()["brief"] is None and r.json()["quiz"] is None   # silence, honestly

    await _make("brief", publish_on=date.today())
    r = await client.get("/api/digest/today")
    assert r.json()["brief"] is not None
    assert "source_name" in r.json()["brief"]                        # never sourceless


async def test_rotate_daily_promotes_the_queue():
    queued = await _make("brief", status="draft", publish_on=None)
    future = date.today() + timedelta(days=1)   # a day nothing else publishes
    async with async_session() as s:
        result = await service.rotate_daily(s, on=future)
        await s.commit()
    assert result["brief"] is True
    async with async_session() as s:
        item = await s.get(DigestItem, queued)
        assert item.status == "published" and item.publish_on == future


# --- Business Power ---------------------------------------------------------

async def test_quiz_answer_records_real_progress(client):
    quiz_id = await _make("quiz", publish_on=date.today(),
                          question="The rate?", options=["8%", "16%"], answer_index=1,
                          explanation="16% is the standard code.", body="16% is the standard code.")
    auth = await _register(client, "quiz")
    h = {"Authorization": auth["Authorization"]}

    r = await client.post(f"/api/digest/items/{quiz_id}/answer", headers=h, json={"answer_index": 0})
    assert r.status_code == 200 and r.json()["correct"] is False
    assert r.json()["answer_index"] == 1 and r.json()["explanation"]
    assert r.json()["first_try"] is True

    r = await client.post(f"/api/digest/items/{quiz_id}/answer", headers=h, json={"answer_index": 1})
    assert r.json()["correct"] is True and r.json()["first_try"] is False

    async with async_session() as s:
        rows = (await s.execute(select(DigestProgress))).scalars().all()
        assert len(rows) == 1 and rows[0].answered_correctly is True   # learning may improve


# --- the pipeline -----------------------------------------------------------

async def test_ingest_publishes_only_on_pass():
    async with async_session() as s:
        passed = await service.ingest(
            s, source_name="KRA", publish=True, kind="brief", title="Rates carry one code each",
            source_text="Each invoice line carries exactly one tax-rate code: 16% standard, "
                        "8% special, 0% zero-rated. Check your price list today.")
        failed = await service.ingest(
            s, source_name="Nobody", publish=True, kind="brief", title="Vague things occur",
            source_text="Someday something might possibly happen in some way to somebody.")
        await s.commit()
    assert passed.status == "published"
    assert failed.status == "draft" and "editorial test" in (failed.explanation or "")


# --- the submission desk ----------------------------------------------------

async def test_submission_desk_rewards_are_bookkeeping(client):
    auth = await _register(client, "writer")
    h = {"Authorization": auth["Authorization"]}
    r = await client.post("/api/digest/submissions", headers=h, json={
        "desk": "networking-kitchen",
        "title": "How the kitchen changed my week",
        "body": "I brought one dish to the tasting and left with two standing orders from "
                "nearby offices. Here is exactly what I changed about my pricing.",
    })
    assert r.status_code == 200, r.text
    sub_id = r.json()["id"]
    assert r.json()["status"] == "received"

    # a non-editor cannot review the queue
    r = await client.post(f"/api/digest/submissions/{sub_id}/review", headers=h,
                          json={"decision": "accepted"})
    assert r.status_code == 403

    # the editor's verdict records the honorarium as real points
    async with async_session() as s:
        row = await service.review(s, submission_id=uuid.UUID(sub_id), decision="accepted",
                                  editor_note="Ran it past the desk. Strong numbers.")
        await s.commit()
        assert row.status == "accepted" and row.reward_points == service.SUBMISSION_REWARD_POINTS

    r = await client.get("/api/digest/submissions/mine", headers=h)
    rows = r.json()["submissions"]
    assert rows[0]["status"] == "accepted" and rows[0]["reward_points"] == service.SUBMISSION_REWARD_POINTS


async def test_brief_edition_reads_with_source(client):
    ed_id = await _make("brief_edition", publish_on=date.today(),
                        title="The eTIMS essentials, condensed",
                        body=("Every business in Kenya that invoices now speaks eTIMS, and the "
                              "vocabulary is small enough to hold in your head. This is the whole "
                              "of it, condensed: identity, paper, return path, deadline, edges. "
                              "Eleven characters, one code per line, transmit and wait, file as "
                              "you invoiced, notify within a day. Everything else is accounting."))
    r = await client.get(f"/api/digest/items/{ed_id}")
    assert r.status_code == 200
    assert r.json()["source_name"] and r.json()["body"]
