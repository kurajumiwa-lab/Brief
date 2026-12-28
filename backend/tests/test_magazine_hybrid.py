"""Hybrid magazine departments, followed writers and accepted-contribution rewards."""

import uuid

import pytest
from sqlalchemy import select

from app.database import async_session
from app.models.vendor import Vendor
from app.modules.digest import service as digest_service
from app.modules.digest.models import StorySubmission
from app.modules.magazine.models import MagazineEditorialRole

from tests.test_offerings import _register
from tests.test_magazine import ROOT, publication

pytestmark = pytest.mark.asyncio


async def test_article_departments_are_real_and_fixed_formats_stay_fixed(client):
    _, _, author = await _register(client, "hybrid_department_author")
    created = await client.post(ROOT, headers=author, json=publication(
        title="A technology story from the network", department="technology",
    ))
    assert created.status_code == 201, created.text
    item = created.json()
    assert item["department"] == "technology"
    feed = await client.get(ROOT, params={"department": "technology"})
    assert item["slug"] in {entry["slug"] for entry in feed.json()["items"]}

    changed = await client.patch(ROOT + f"/{item['id']}", headers=author, json={"department": "culture"})
    assert changed.status_code == 200, changed.text
    assert changed.json()["department"] == "culture"
    invalid = await client.post(ROOT, headers=author, json=publication(
        title="An article cannot become satire", department="satire",
    ))
    assert invalid.status_code == 422

    comic = await client.post(ROOT, headers=author, json=publication(
        format="comic", title="A fixed-desk comic", department="business",
        slides=[{"kind": "cover", "heading": "Cover"}, {"kind": "media", "media_url": "/static/panel.jpg"}],
    ))
    assert comic.status_code == 422

    fixed = await client.post(ROOT, headers=author, json=publication(
        format="comic", title="A fixed-desk comic",
        slides=[{"kind": "cover", "heading": "Cover"}, {"kind": "media", "media_url": "/static/panel.jpg", "media_kind": "image"}],
    ))
    assert fixed.status_code == 201, fixed.text
    fixed_id = fixed.json()["id"]
    unchanged = await client.patch(ROOT + f"/{fixed_id}", headers=author, json={"department": "comics"})
    assert unchanged.status_code == 200, unchanged.text
    wrong = await client.patch(ROOT + f"/{fixed_id}", headers=author, json={"department": "business"})
    assert wrong.status_code == 422
    cleared = await client.patch(ROOT + f"/{fixed_id}", headers=author, json={"department": None})
    assert cleared.status_code == 422

    # Omitting a department retains the original Stories Desk default.
    default = await client.post(ROOT, headers=author, json=publication(title="The original default desk"))
    assert default.status_code == 201 and default.json()["department"] == "stories"


async def test_feed_search_covers_tags_and_escapes_like_wildcards(client):
    _, _, author = await _register(client, "hybrid_search_author")
    tagged = await client.post(ROOT, headers=author, json=publication(
        title="A literal wildcard tag story", tags=["hybridtag923", "%_hybrid923"],
    ))
    assert tagged.status_code == 201, tagged.text
    other = await client.post(ROOT, headers=author, json=publication(
        title="A different wildcard-shaped tag", tags=["XXhybrid923"],
    ))
    assert other.status_code == 201, other.text

    tag_search = await client.get(ROOT, params={"q": "hybridtag923"})
    assert tag_search.status_code == 200, tag_search.text
    assert [item["slug"] for item in tag_search.json()["items"]] == [tagged.json()["slug"]]

    literal_search = await client.get(ROOT, params={"q": "%_hybrid923"})
    assert literal_search.status_code == 200, literal_search.text
    assert [item["slug"] for item in literal_search.json()["items"]] == [tagged.json()["slug"]]
    empty = await client.get(ROOT, params={"q": "no-such-hybrid-story"})
    assert empty.status_code == 200 and empty.json()["total"] == 0


async def test_followed_writers_and_directory_search_use_real_records(client):
    _, creator_handle, creator = await _register(client, "hybrid_creator")
    _, _, reader = await _register(client, "hybrid_reader")
    listed = await client.put(ROOT + "/creators/me", headers=creator, json={
        "display_name": "Amina Stories", "biography": "Technology and African enterprise",
        "contributor_category": "technology_writer", "is_listed": True,
    })
    assert listed.status_code == 200, listed.text
    followed = await client.post(ROOT + f"/creators/{creator_handle}/follow", headers=reader)
    assert followed.status_code == 200 and followed.json()["following"] is True

    following = await client.get(ROOT + "/creators/following", headers=reader)
    assert following.status_code == 200, following.text
    assert [entry["handle"] for entry in following.json()["items"]] == [creator_handle]
    assert following.json()["total"] == 1
    assert (await client.get(ROOT + "/creators/following")).status_code == 401

    directory = await client.get(ROOT + "/creators", params={"q": "technology"})
    assert directory.status_code == 200, directory.text
    assert creator_handle in {entry["handle"] for entry in directory.json()["items"]}
    empty = await client.get(ROOT + "/creators", params={"q": "no-such-writer"})
    assert empty.json()["items"] == [] and empty.json()["total"] == 0


async def test_editorial_acceptance_is_idempotent_and_reaches_existing_rewards(client):
    author_id, _, author = await _register(client, "hybrid_reward_author")
    editor_id, _, editor = await _register(client, "hybrid_reward_editor")
    created = await client.post(ROOT, headers=author, json=publication(
        title="A contribution accepted by the editors", publication_path="editorial",
        body="A complete contribution with enough substance for the editorial desk and its reward record.",
    ))
    assert created.status_code == 201, created.text
    item = created.json()
    async with async_session() as db:
        vendor = await db.get(Vendor, uuid.UUID(editor_id))
        db.add(MagazineEditorialRole(vendor_id=vendor.id, role="editor"))
        await db.commit()

    approved = await client.post(ROOT + f"/editorial/{item['id']}/review", headers=editor, json={
        "decision": "approved", "note": "Accepted for the network", "publish": True,
    })
    assert approved.status_code == 200, approved.text
    async with async_session() as db:
        rows = (await db.execute(select(StorySubmission).where(
            StorySubmission.published_edition_id == uuid.UUID(item["id"])
        ))).scalars().all()
        assert len(rows) == 1
        assert rows[0].status == "accepted" and rows[0].reward_points == 50
        assert rows[0].vendor_id == uuid.UUID(author_id)

    # Re-approval does not create a second row or add another honorarium.
    again = await client.post(ROOT + f"/editorial/{item['id']}/review", headers=editor, json={
        "decision": "approved", "publish": True,
    })
    assert again.status_code == 200, again.text
    async with async_session() as db:
        rows = (await db.execute(select(StorySubmission).where(
            StorySubmission.published_edition_id == uuid.UUID(item["id"])
        ))).scalars().all()
        assert len(rows) == 1 and rows[0].reward_points == 50

    mine = await client.get("/api/digest/submissions/mine", headers=author)
    assert mine.status_code == 200, mine.text
    reward_row = next(row for row in mine.json()["submissions"] if row["published_edition_id"] == item["id"])
    assert reward_row["reward_points"] == 50
    # The generic digest endpoint cannot bypass the magazine editorial desk.
    async with async_session() as db:
        with pytest.raises(ValueError, match="magazine editorial desk"):
            await digest_service.review(
                db, submission_id=uuid.UUID(reward_row["id"]), decision="declined",
            )
    earnings = await client.get("/api/earnings/me", headers=author)
    assert earnings.status_code == 200, earnings.text
    assert earnings.json()["commissions"]["magazine_reward_points"] == 50
    assert earnings.json()["commissions"]["accepted_magazine_contributions"] == 1

    rejected = await client.post(ROOT + f"/editorial/{item['id']}/review", headers=editor, json={
        "decision": "rejected", "note": "Returned for another pass",
    })
    assert rejected.status_code == 200, rejected.text
    earnings = await client.get("/api/earnings/me", headers=author)
    assert earnings.json()["commissions"]["magazine_reward_points"] == 0
    reapproved = await client.post(ROOT + f"/editorial/{item['id']}/review", headers=editor, json={
        "decision": "approved", "publish": True,
    })
    assert reapproved.status_code == 200, reapproved.text
    async with async_session() as db:
        rows = (await db.execute(select(StorySubmission).where(
            StorySubmission.published_edition_id == uuid.UUID(item["id"])
        ))).scalars().all()
        assert len(rows) == 1 and rows[0].reward_points == 50 and rows[0].status == "accepted"

    withdrawn = await client.post(ROOT + f"/{item['id']}/unpublish", headers=author)
    assert withdrawn.status_code == 200, withdrawn.text
    earnings = await client.get("/api/earnings/me", headers=author)
    assert earnings.json()["commissions"]["magazine_reward_points"] == 0
    async with async_session() as db:
        row = await db.scalar(select(StorySubmission).where(
            StorySubmission.published_edition_id == uuid.UUID(item["id"])
        ))
        assert row.status == "in_review" and row.reward_points == 50

    # Reapproval reactivates the same ledger row; it does not mint another 50.
    reapproved_after_withdrawal = await client.post(ROOT + f"/editorial/{item['id']}/review", headers=editor, json={
        "decision": "approved", "publish": True,
    })
    assert reapproved_after_withdrawal.status_code == 200, reapproved_after_withdrawal.text
    earnings = await client.get("/api/earnings/me", headers=author)
    assert earnings.json()["commissions"]["magazine_reward_points"] == 50
    async with async_session() as db:
        rows = (await db.execute(select(StorySubmission).where(
            StorySubmission.published_edition_id == uuid.UUID(item["id"])
        ))).scalars().all()
        assert len(rows) == 1 and rows[0].reward_points == 50 and rows[0].status == "accepted"
