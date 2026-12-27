"""Wasta Magazine acceptance tests on the real API and PostgreSQL dialect."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.database import async_session
from app.models.vendor import Vendor
from app.modules.editions.models import Edition
from app.modules.magazine.models import MagazineEditorialRole

from tests.test_offerings import _register

pytestmark = pytest.mark.asyncio
ROOT = "/api/magazine"


def publication(**overrides):
    body = {
        "format": "article",
        "title": "A market story worth telling",
        "summary": "A real story from the network.",
        "body": "The stall opened before sunrise and the neighbourhood came to buy.",
        "publish": True,
    }
    body.update(overrides)
    return body


async def test_existing_story_engine_and_magazine_share_one_record(client):
    _, handle, author = await _register(client, "mag_author")
    created = await client.post(ROOT, headers=author, json=publication())
    assert created.status_code == 201, created.text
    item = created.json()
    assert item["department"] == "stories"
    assert item["format"] == "article"
    assert item["status"] == "published"

    # The old Editions URL still resolves the very same row and authorship.
    old = await client.get(f"/api/editions/{item['slug']}")
    assert old.status_code == 200, old.text
    assert old.json()["id"] == item["id"]
    assert old.json()["publisher"]["handle"] == handle

    feed = await client.get(ROOT, params={"department": "stories"})
    assert feed.status_code == 200, feed.text
    assert item["slug"] in {entry["slug"] for entry in feed.json()["items"]}
    detail = await client.get(f"{ROOT}/{item['slug']}")
    assert detail.status_code == 200, detail.text
    assert detail.json()["reading_url"] == f"/magazine/{item['slug']}"
    assert detail.json()["is_satire"] is False


async def test_editorial_submission_stays_private_until_an_editor_approves(client):
    _, _, author = await _register(client, "mag_submitter")
    editor_id, editor_handle, editor = await _register(client, "mag_editor")
    created = await client.post(ROOT, headers=author, json=publication(
        title="A submission for the editors", publication_path="editorial",
    ))
    assert created.status_code == 201, created.text
    item = created.json()
    assert item["status"] == "draft"
    assert item["review_status"] == "received"
    assert (await client.get(f"{ROOT}/{item['slug']}")).status_code == 404
    denied = await client.post(f"{ROOT}/{item['id']}/publish", headers=author)
    assert denied.status_code == 403

    # A role grant is a durable staff decision, not a browser-provided flag.
    async with async_session() as db:
        db.add(MagazineEditorialRole(vendor_id=uuid.UUID(editor_id), role="editor"))
        await db.commit()
    approved = await client.post(
        f"{ROOT}/editorial/{item['id']}/review",
        headers=editor,
        json={"decision": "approved", "note": "Ready for readers", "publish": True},
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "published"
    assert (await client.get(f"{ROOT}/{item['slug']}")).status_code == 200


async def test_comic_series_episodes_keep_reading_order(client):
    _, handle, creator = await _register(client, "mag_comicist")
    series_response = await client.post(ROOT + "/comics", headers=creator, json={
        "title": "The Kisii Express", "description": "An original comic series",
        "publish": True,
    })
    assert series_response.status_code == 201, series_response.text
    series = series_response.json()
    episode_body = publication(
        format="comic", title="Episode one: the platform", publish=True,
        comic_series_id=series["id"],
        slides=[
            {"kind": "cover", "heading": "The Kisii Express"},
            {"kind": "media", "media_url": "/static/panel-one.jpg", "media_kind": "image"},
            {"kind": "media", "media_url": "/static/panel-two.jpg", "media_kind": "image"},
        ],
    )
    episode = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=episode_body)
    assert episode.status_code == 201, episode.text
    assert episode.json()["episode_number"] == 1
    assert episode.json()["department"] == "comics"
    detail = await client.get(ROOT + f"/comics/{series['id']}")
    assert detail.status_code == 200, detail.text
    assert [entry["episode_number"] for entry in detail.json()["episodes"]] == [1]
    assert detail.json()["creator"]["handle"] == handle


async def test_creator_follow_and_publication_engagement(client):
    _, creator_handle, creator = await _register(client, "mag_creator")
    _, reader_handle, reader = await _register(client, "mag_reader")
    created = await client.post(ROOT, headers=creator, json=publication(title="A creator story"))
    item = created.json()
    followed = await client.post(ROOT + f"/creators/{creator_handle}/follow", headers=reader)
    assert followed.status_code == 200, followed.text
    assert followed.json()["following"] is True
    profile = await client.get(ROOT + f"/creators/{creator_handle}", headers=reader)
    assert profile.status_code == 200, profile.text
    assert profile.json()["following"] is True
    assert profile.json()["followers"] == 1

    liked = await client.post(ROOT + f"/{item['slug']}/like", headers=reader)
    assert liked.status_code == 200 and liked.json()["active"] is True
    saved = await client.post(ROOT + f"/{item['slug']}/bookmark", headers=reader)
    assert saved.status_code == 200 and saved.json()["active"] is True
    commented = await client.post(ROOT + f"/{item['slug']}/comments", headers=reader, json={
        "body": "This made me think about my own market.",
    })
    assert commented.status_code == 201, commented.text
    detail = await client.get(ROOT + f"/{item['slug']}", headers=reader)
    assert detail.json()["engagement"]["liked"] is True
    assert detail.json()["engagement"]["bookmarked"] is True
    assert detail.json()["engagement"]["comments"] == 1
    assert detail.json()["comments"][0]["author"]["handle"] == reader_handle


async def test_all_formats_and_long_articles_keep_ordered_content(client):
    _, _, author = await _register(client, "mag_formats")
    long_body = "A" * 1200 + "B" * 1200 + "C" * 100
    article = await client.post(ROOT, headers=author, json=publication(
        title="A long-form market article", body=long_body,
    ))
    assert article.status_code == 201, article.text
    scenes = [slide for slide in article.json()["slides"] if slide["kind"] == "story"]
    assert [len(slide["body"]) for slide in scenes] == [1200, 1200, 100]
    assert "".join(slide["body"] for slide in scenes) == long_body

    for format_name, title in (("satire", "A labelled parody"), ("opinion", "A contributor perspective")):
        response = await client.post(ROOT, headers=author, json=publication(
            format=format_name, title=title,
        ))
        assert response.status_code == 201, response.text
        assert response.json()["format"] == format_name
        assert response.json()["is_satire"] is (format_name == "satire")

    visual_cases = (
        ("cartoon", "image", "/static/cartoon.png"),
        ("photo_story", "image", "/static/photo.jpg"),
        ("video_story", "video", "/static/story.mp4"),
        ("comic", "image", "/static/panel.jpg"),
    )
    for format_name, media_kind, url in visual_cases:
        response = await client.post(ROOT, headers=author, json=publication(
            format=format_name, title=f"A {format_name} with media",
            slides=[
                {"kind": "cover", "heading": "Cover"},
                {"kind": "media", "media_url": url, "media_kind": media_kind},
            ],
        ))
        assert response.status_code == 201, response.text
        assert response.json()["department"] in {"cartoons", "photo_video", "comics"}

    missing = await client.post(ROOT, headers=author, json=publication(
        format="comic", title="A comic without a panel", slides=[{"kind": "cover", "heading": "Cover"}],
    ))
    assert missing.status_code == 422
    wrong_video = await client.post(ROOT, headers=author, json=publication(
        format="video_story", title="An image is not a video",
        slides=[
            {"kind": "cover", "heading": "Cover"},
            {"kind": "media", "media_url": "/static/photo.jpg", "media_kind": "image"},
        ],
    ))
    assert wrong_video.status_code == 422


async def test_scheduled_editorial_work_does_not_bypass_review(client):
    _, _, author = await _register(client, "mag_schedule")
    future = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    created = await client.post(ROOT, headers=author, json=publication(
        title="Scheduled editorial submission", publication_path="editorial",
        publish=True, scheduled_for=future,
    ))
    assert created.status_code == 201, created.text
    item = created.json()
    assert item["status"] == "draft"
    async with async_session() as db:
        edition = await db.get(Edition, uuid.UUID(item["id"]))
        edition.scheduled_for = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=1)
        await db.commit()
    # A public read must not release an unapproved editorial draft.
    assert (await client.get(ROOT)).status_code == 200
    own = await client.get(ROOT + "/mine", headers=author)
    current = next(entry for entry in own.json()["items"] if entry["id"] == item["id"])
    assert current["status"] == "draft"
    assert current["review_status"] == "received"


async def test_saved_readings_and_reader_reports_have_staff_resolution(client):
    _, author_handle, author = await _register(client, "mag_report_author")
    _, reader_handle, reader = await _register(client, "mag_report_reader")
    admin_id, _, admin = await _register(client, "mag_report_admin")
    created = await client.post(ROOT, headers=author, json=publication(title="A reportable story"))
    item = created.json()
    saved = await client.post(ROOT + f"/{item['slug']}/bookmark", headers=reader)
    assert saved.status_code == 200
    library = await client.get(ROOT + "/bookmarks", headers=reader)
    assert library.status_code == 200, library.text
    assert [entry["slug"] for entry in library.json()["items"]] == [item["slug"]]
    assert (await client.get(ROOT + "/bookmarks")).status_code == 401

    reported = await client.post(ROOT + f"/{item['slug']}/report", headers=reader, json={
        "reason": "copyright", "details": "Please check the image permission.",
    })
    assert reported.status_code == 201, reported.text
    report_id = reported.json()["id"]
    duplicate = await client.post(ROOT + f"/{item['slug']}/report", headers=reader, json={"reason": "other"})
    assert duplicate.status_code == 422

    async with async_session() as db:
        admin_vendor = await db.get(Vendor, uuid.UUID(admin_id))
        db.add(MagazineEditorialRole(vendor_id=admin_vendor.id, role="platform_admin"))
        await db.commit()
    queue = await client.get(ROOT + "/editorial/reports", headers=admin)
    assert queue.status_code == 200, queue.text
    assert any(entry["id"] == report_id for entry in queue.json()["items"])
    resolved = await client.post(ROOT + f"/editorial/reports/{report_id}/resolve", headers=admin, json={
        "decision": "resolved", "note": "Permission confirmed",
    })
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["status"] == "resolved"


async def test_comic_episode_numbers_are_unique_and_reorder_atomically(client):
    _, _, creator = await _register(client, "mag_reorder")
    series_response = await client.post(ROOT + "/comics", headers=creator, json={
        "title": "Ordered panels", "publish": True,
    })
    series = series_response.json()
    async def episode(number, title):
        response = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=publication(
            format="comic", title=title, episode_number=number,
            slides=[
                {"kind": "cover", "heading": "Cover"},
                {"kind": "media", "media_url": f"/static/panel-{number}.jpg", "media_kind": "image"},
            ],
        ))
        assert response.status_code == 201, response.text
        return response.json()
    first = await episode(1, "First episode")
    second = await episode(2, "Second episode")
    duplicate = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=publication(
        format="comic", title="Duplicate position", episode_number=1,
        slides=[
            {"kind": "cover", "heading": "Cover"},
            {"kind": "media", "media_url": "/static/panel-duplicate.jpg", "media_kind": "image"},
        ],
    ))
    assert duplicate.status_code == 422
    reordered = await client.post(ROOT + f"/comics/{series['id']}/reorder", headers=creator, json={
        "episode_ids": [second["id"], first["id"]],
    })
    assert reordered.status_code == 200, reordered.text
    assert [entry["title"] for entry in reordered.json()["episodes"]] == ["Second episode", "First episode"]
    assert [entry["episode_number"] for entry in reordered.json()["episodes"]] == [1, 2]


async def test_editorial_admin_cannot_grant_platform_administrator(client):
    admin_id, _, admin = await _register(client, "mag_role_admin")
    _, target_handle, _ = await _register(client, "mag_role_target")
    async with async_session() as db:
        vendor = await db.get(Vendor, uuid.UUID(admin_id))
        db.add(MagazineEditorialRole(vendor_id=vendor.id, role="editorial_admin"))
        await db.commit()
    denied = await client.post(ROOT + "/editorial/roles", headers=admin, json={
        "vendor_handle": target_handle, "role": "platform_admin",
    })
    assert denied.status_code == 403
