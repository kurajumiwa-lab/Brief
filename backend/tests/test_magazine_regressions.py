"""Regression coverage for the Editions/magazine compatibility boundary."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.database import async_session
from app.models.vendor import Vendor, VendorRole
from app.modules.editions.models import Edition
from app.modules.magazine.models import MagazineEditorialRole

from tests.test_offerings import _register
from tests.test_magazine import ROOT, publication

pytestmark = pytest.mark.asyncio


async def test_legacy_publish_cannot_bypass_editorial_review(client):
    _, _, author = await _register(client, "mag_legacy_author")
    editor_id, _, editor = await _register(client, "mag_legacy_editor")
    created = await client.post(ROOT, headers=author, json=publication(
        title="A reviewed legacy publication", publication_path="editorial",
    ))
    assert created.status_code == 201, created.text
    item = created.json()

    # The old Editions URL shares the row, but not a permission to approve it.
    denied = await client.post(f"/api/editions/{item['id']}/publish", headers=author)
    assert denied.status_code == 403
    assert (await client.get(ROOT + f"/{item['slug']}")).status_code == 404

    async with async_session() as db:
        db.add(MagazineEditorialRole(vendor_id=uuid.UUID(editor_id), role="editor"))
        await db.commit()
    approved = await client.post(
        f"{ROOT}/editorial/{item['id']}/review", headers=editor,
        json={"decision": "approved", "publish": True},
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "published"

    # Editing through the legacy composer returns reviewed work to review.
    edited = await client.patch(
        f"/api/editions/{item['id']}", headers=author,
        json={"title": "A materially edited reviewed title"},
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["status"] == "draft"
    assert edited.json()["review_status"] == "received"
    assert (await client.get(ROOT + f"/{item['slug']}")).status_code == 404


async def test_scheduled_approval_waits_for_its_release_time(client):
    _, _, author = await _register(client, "mag_future_author")
    editor_id, _, editor = await _register(client, "mag_future_editor")
    future = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    created = await client.post(ROOT, headers=author, json=publication(
        title="A future editorial release", publication_path="editorial",
        publish=True, scheduled_for=future,
    ))
    assert created.status_code == 201, created.text
    item = created.json()
    async with async_session() as db:
        db.add(MagazineEditorialRole(vendor_id=uuid.UUID(editor_id), role="editor"))
        await db.commit()
    approved = await client.post(
        f"{ROOT}/editorial/{item['id']}/review", headers=editor,
        json={"decision": "approved", "publish": True},
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "draft"
    assert approved.json()["review_status"] == "approved"
    assert (await client.get(ROOT + f"/{item['slug']}")).status_code == 404

    async with async_session() as db:
        edition = await db.get(Edition, uuid.UUID(item["id"]))
        edition.scheduled_for = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=1)
        await db.commit()
    assert (await client.get(ROOT + f"/{item['slug']}")).status_code == 200


async def test_attribution_and_permission_metadata_round_trip(client):
    _, _, author = await _register(client, "mag_rights_author")
    created = await client.post(ROOT, headers=author, json=publication(
        title="A credited market portrait", attribution="Photograph by Amina O.",
        image_permission="creator_owned", rights_confirmed=True,
    ))
    assert created.status_code == 201, created.text
    item = created.json()
    assert item["attribution"] == "Photograph by Amina O."
    assert item["image_permission"] == "creator_owned"
    assert item["rights_confirmed"] is True
    assert (await client.get(ROOT + f"/{item['slug']}")).json()["attribution"] == item["attribution"]

    pending = await client.post(ROOT, headers=author, json=publication(
        title="A permission pending draft", publish=False,
        image_permission="permission_pending",
    ))
    assert pending.status_code == 201, pending.text
    denied = await client.post(ROOT + f"/{pending.json()['id']}/publish", headers=author)
    assert denied.status_code == 422
    fixed = await client.patch(ROOT + f"/{pending.json()['id']}", headers=author, json={
        "image_permission": "licensed", "rights_confirmed": True,
    })
    assert fixed.status_code == 200, fixed.text
    published = await client.post(ROOT + f"/{pending.json()['id']}/publish", headers=author)
    assert published.status_code == 200, published.text

    invalid = await client.post(ROOT, headers=author, json=publication(
        title="Conflicting rights declaration", image_permission="permission_pending",
        rights_confirmed=True,
    ))
    assert invalid.status_code == 422


async def test_episode_route_and_edits_cannot_remove_required_panels(client):
    _, _, creator = await _register(client, "mag_panel_guard")
    series_response = await client.post(ROOT + "/comics", headers=creator, json={
        "title": "Panel guards", "publish": True,
    })
    series = series_response.json()
    wrong_format = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=publication(
        format="article", title="Not a comic episode",
        slides=[{"kind": "cover", "heading": "Cover"}],
    ))
    assert wrong_format.status_code == 422
    missing_panel = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=publication(
        format="comic", title="Missing panel",
        slides=[{"kind": "cover", "heading": "Cover"}],
    ))
    assert missing_panel.status_code == 422

    episode = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=publication(
        format="comic", title="A panel that must remain",
        slides=[
            {"kind": "cover", "heading": "Cover"},
            {"kind": "media", "media_url": "/static/required-panel.jpg", "media_kind": "image"},
        ],
    ))
    assert episode.status_code == 201, episode.text
    item = episode.json()
    stripped = await client.patch(ROOT + f"/{item['id']}", headers=creator, json={
        "slides": [{"kind": "cover", "heading": "Cover"}],
    })
    assert stripped.status_code == 422
    detail = await client.get(ROOT + f"/{item['slug']}")
    assert detail.status_code == 200
    assert any(slide.get("media_url") for slide in detail.json()["slides"])


async def test_dormant_creator_series_leave_public_browse_but_owner_can_read(client):
    creator_id, _, creator = await _register(client, "mag_dormant_series")
    series_response = await client.post(ROOT + "/comics", headers=creator, json={
        "title": "A series with a standing guard", "publish": True,
    })
    assert series_response.status_code == 201, series_response.text
    series = series_response.json()
    episode = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=publication(
        format="comic", title="A visible episode only while eligible",
        slides=[
            {"kind": "cover", "heading": "Cover"},
            {"kind": "media", "media_url": "/static/standing-panel.jpg", "media_kind": "image"},
        ],
    ))
    assert episode.status_code == 201, episode.text
    async with async_session() as db:
        vendor = await db.get(Vendor, uuid.UUID(creator_id))
        vendor.current_role = VendorRole.DORMANT
        await db.commit()

    assert (await client.get(ROOT + f"/comics/{series['id']}")).status_code == 404
    browse = await client.get(ROOT + "/comics")
    assert browse.status_code == 200
    assert series["id"] not in {entry["id"] for entry in browse.json()["items"]}
    # Private ownership is deliberately different from public discovery.
    own = await client.get(ROOT + f"/comics/{series['id']}", headers=creator)
    assert own.status_code == 200, own.text
    assert [entry["id"] for entry in own.json()["episodes"]] == [episode.json()["id"]]


async def test_dormant_editor_grant_does_not_retain_review_access(client):
    editor_id, _, editor = await _register(client, "mag_dormant_editor")
    async with async_session() as db:
        db.add(MagazineEditorialRole(vendor_id=uuid.UUID(editor_id), role="editor"))
        await db.commit()
    async with async_session() as db:
        vendor = await db.get(Vendor, uuid.UUID(editor_id))
        vendor.current_role = VendorRole.DORMANT
        await db.commit()

    role = await client.get(ROOT + "/editorial/roles/me", headers=editor)
    assert role.status_code == 200, role.text
    assert role.json()["can_review"] is False
    assert role.json()["can_admin"] is False
    queue = await client.get(ROOT + "/editorial/queue", headers=editor)
    assert queue.status_code == 403


async def test_legacy_withdrawal_clears_schedule_and_private_fields_stay_private(client):
    _, _, author = await _register(client, "mag_legacy_withdraw")
    created = await client.post(ROOT, headers=author, json=publication(
        title="A scheduled legacy withdrawal", image_permission="creator_owned",
        rights_confirmed=True,
    ))
    assert created.status_code == 201, created.text
    item = created.json()
    async with async_session() as db:
        edition = await db.get(Edition, uuid.UUID(item["id"]))
        edition.scheduled_for = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=1)
        await db.commit()

    withdrawn = await client.post(f"/api/editions/{item['id']}/unpublish", headers=author)
    assert withdrawn.status_code == 200, withdrawn.text
    assert withdrawn.json()["status"] == "draft"
    assert withdrawn.json()["scheduled_for"] is None
    # A later public magazine read must not release the old schedule.
    assert (await client.get(ROOT)).status_code == 200
    assert (await client.get(ROOT + f"/{item['slug']}")).status_code == 404

    own = await client.get("/api/editions/mine", headers=author)
    own_item = next(entry for entry in own.json()["items"] if entry["id"] == item["id"])
    assert own_item["publication_path"] == "community"
    assert own_item["review_status"] == "not_submitted"
    assert own_item["image_permission"] == "creator_owned"
    assert own_item["rights_confirmed"] is True

    # A separate published row checks that workflow metadata is not exposed
    # on ordinary Editions cards or public magazine reader responses.
    published = await client.post(ROOT, headers=author, json=publication(title="A public privacy card"))
    assert published.status_code == 201, published.text
    public_feed = await client.get("/api/editions")
    public_item = next(entry for entry in public_feed.json()["items"] if entry["id"] == published.json()["id"])
    for key in ("publication_path", "review_status", "scheduled_for", "image_permission", "rights_confirmed"):
        assert key not in public_item
    owner_feed = await client.get("/api/editions", headers=author)
    owner_feed_item = next(entry for entry in owner_feed.json()["items"] if entry["id"] == published.json()["id"])
    for key in ("publication_path", "review_status", "scheduled_for", "image_permission", "rights_confirmed"):
        assert key not in owner_feed_item
    public_detail = await client.get(ROOT + f"/{published.json()['slug']}")
    for key in ("publication_path", "review_status", "scheduled_for", "image_permission", "rights_confirmed"):
        assert key not in public_detail.json()


async def test_legacy_edit_cannot_strip_a_comic_panel(client):
    _, _, creator = await _register(client, "mag_legacy_panel")
    series_response = await client.post(ROOT + "/comics", headers=creator, json={
        "title": "Legacy panel guard", "publish": True,
    })
    series = series_response.json()
    created = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=publication(
        format="comic", title="Keep the legacy panel",
        slides=[
            {"kind": "cover", "heading": "Cover"},
            {"kind": "media", "media_url": "/static/legacy-panel.jpg", "media_kind": "image"},
        ],
    ))
    assert created.status_code == 201, created.text
    item = created.json()
    stripped = await client.patch(f"/api/editions/{item['id']}", headers=creator, json={
        "slides": [{"kind": "cover", "heading": "Cover"}],
    })
    assert stripped.status_code == 422, stripped.text
    detail = await client.get(ROOT + f"/{item['slug']}")
    assert detail.status_code == 200
    assert any(slide.get("media_url") for slide in detail.json()["slides"])


async def test_suspended_creator_series_leave_public_browse_but_owner_can_read(client):
    creator_id, _, creator = await _register(client, "mag_suspended_series")
    series_response = await client.post(ROOT + "/comics", headers=creator, json={
        "title": "A suspended creator series", "publish": True,
    })
    assert series_response.status_code == 201, series_response.text
    series = series_response.json()
    episode = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=publication(
        format="comic", title="A suspended episode", publish=True,
        slides=[
            {"kind": "cover", "heading": "Cover"},
            {"kind": "media", "media_url": "/static/suspended-panel.jpg", "media_kind": "image"},
        ],
    ))
    assert episode.status_code == 201, episode.text
    async with async_session() as db:
        vendor = await db.get(Vendor, uuid.UUID(creator_id))
        vendor.fraud_suspended_at = datetime.utcnow()
        await db.commit()

    assert (await client.get(ROOT + f"/comics/{series['id']}")).status_code == 404
    browse = await client.get(ROOT + "/comics")
    assert series["id"] not in {entry["id"] for entry in browse.json()["items"]}
    own = await client.get(ROOT + f"/comics/{series['id']}", headers=creator)
    assert own.status_code == 200, own.text
    assert [entry["id"] for entry in own.json()["episodes"]] == [episode.json()["id"]]


async def test_editor_can_read_private_series_but_cannot_publish_without_approval(client):
    _, _, creator = await _register(client, "mag_private_series")
    editor_id, _, editor = await _register(client, "mag_private_editor")
    series_response = await client.post(ROOT + "/comics", headers=creator, json={
        "title": "A private series draft", "publish": False,
    })
    assert series_response.status_code == 201, series_response.text
    series = series_response.json()
    episode = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=publication(
        format="comic", title="A private episode", publish=False,
        slides=[
            {"kind": "cover", "heading": "Cover"},
            {"kind": "media", "media_url": "/static/private-panel.jpg", "media_kind": "image"},
        ],
    ))
    assert episode.status_code == 201, episode.text
    async with async_session() as db:
        db.add(MagazineEditorialRole(vendor_id=uuid.UUID(editor_id), role="editor"))
        await db.commit()

    assert (await client.get(ROOT + f"/comics/{series['id']}")).status_code == 404
    private = await client.get(ROOT + f"/comics/{series['id']}", headers=editor)
    assert private.status_code == 200, private.text
    assert private.json()["episodes"][0]["status"] == "draft"
    assert "review_status" in private.json()["episodes"][0]
    assert "image_permission" in private.json()["episodes"][0]

    submission = await client.post(ROOT, headers=creator, json=publication(
        title="An unapproved editorial submission", publication_path="editorial",
    ))
    assert submission.status_code == 201, submission.text
    direct = await client.post(ROOT + f"/{submission.json()['id']}/publish", headers=editor)
    assert direct.status_code == 403
    assert (await client.get(ROOT + f"/{submission.json()['slug']}")).status_code == 404


async def test_author_editor_cannot_move_own_submission_out_of_review(client):
    author_id, _, author = await _register(client, "mag_author_editor")
    async with async_session() as db:
        db.add(MagazineEditorialRole(vendor_id=uuid.UUID(author_id), role="editor"))
        await db.commit()
    submission = await client.post(ROOT, headers=author, json=publication(
        title="A submission that cannot be relabelled", publication_path="editorial",
    ))
    assert submission.status_code == 201, submission.text
    changed = await client.patch(ROOT + f"/{submission.json()['id']}", headers=author, json={
        "publication_path": "community",
    })
    assert changed.status_code == 403
    assert (await client.get(ROOT + f"/{submission.json()['slug']}")).status_code == 404


async def test_published_flag_cannot_bypass_editorial_review(client):
    _, _, author = await _register(client, "mag_inconsistent_review")
    created = await client.post(ROOT, headers=author, json=publication(
        title="A row with an unsafe published flag", publication_path="editorial", publish=False,
    ))
    assert created.status_code == 201, created.text
    item = created.json()
    async with async_session() as db:
        edition = await db.get(Edition, uuid.UUID(item["id"]))
        edition.status = "published"
        edition.published_at = datetime.utcnow()
        await db.commit()

    for path in (ROOT + f"/{item['slug']}", f"/api/editions/{item['slug']}"):
        assert (await client.get(path)).status_code == 404
        assert (await client.get(path, headers=author)).status_code == 200
    assert item["slug"] not in {
        entry["slug"] for entry in (await client.get(ROOT)).json()["items"]
    }
    assert item["slug"] not in {
        entry["slug"] for entry in (await client.get("/api/editions")).json()["items"]
    }
    assert (await client.post(f"/api/editions/{item['slug']}/open")).json() == {"counted": False}


async def test_discoverable_false_hides_direct_reads_counts_and_interactions(client):
    creator_id, creator_handle, creator = await _register(client, "mag_hidden_creator")
    editor_id, _, editor = await _register(client, "mag_hidden_editor")
    _, _, reader = await _register(client, "mag_hidden_reader")
    created = await client.post(ROOT, headers=creator, json=publication(
        title="A story hidden by its public-page setting",
    ))
    assert created.status_code == 201, created.text
    item = created.json()
    listed = await client.put(ROOT + "/creators/me", headers=creator, json={
        "display_name": "Hidden Creator", "biography": "A listed contributor",
        "contributor_category": "writer", "is_listed": True,
    })
    assert listed.status_code == 200, listed.text
    async with async_session() as db:
        db.add(MagazineEditorialRole(vendor_id=uuid.UUID(editor_id), role="editor"))
        vendor = await db.get(Vendor, uuid.UUID(creator_id))
        vendor.public_page = {"discoverable": False}
        await db.commit()

    # The magazine URL and the legacy URL are two doors to the same row. Both
    # hide a non-discoverable author's published work from a stranger.
    for path in (ROOT + f"/{item['slug']}", f"/api/editions/{item['slug']}"):
        assert (await client.get(path)).status_code == 404
        assert (await client.get(path, headers=creator)).status_code == 200
        assert (await client.get(path, headers=editor)).status_code == 200
    assert item["slug"] not in {
        entry["slug"] for entry in (await client.get(ROOT)).json()["items"]
    }
    assert item["slug"] not in {
        entry["slug"] for entry in (await client.get("/api/editions")).json()["items"]
    }
    for counter in ("open", "tap"):
        counted = await client.post(f"/api/editions/{item['slug']}/{counter}")
        assert counted.json() == {"counted": False}

    # Creator directory entries and their public work counts follow the same
    # rule, while the owner can still inspect the profile and real count.
    assert (await client.get(ROOT + f"/creators/{creator_handle}")).status_code == 404
    directory = await client.get(ROOT + "/creators")
    assert creator_handle not in {entry["handle"] for entry in directory.json()["items"]}
    own_profile = await client.get(ROOT + f"/creators/{creator_handle}", headers=creator)
    assert own_profile.status_code == 200, own_profile.text
    assert own_profile.json()["publications"] == 1

    # Hidden work cannot be engaged with, and a hidden creator cannot be
    # followed through a guessed handle.
    for method, path, body in (
        ("post", ROOT + f"/{item['slug']}/like", None),
        ("post", ROOT + f"/{item['slug']}/bookmark", None),
        ("post", ROOT + f"/{item['slug']}/comments", {"body": "Should not appear"}),
        ("post", ROOT + f"/{item['slug']}/report", {"reason": "other"}),
        ("post", ROOT + f"/creators/{creator_handle}/follow", None),
    ):
        response = await getattr(client, method)(path, headers=reader, json=body) if body is not None else await getattr(client, method)(path, headers=reader)
        assert response.status_code == 404, (path, response.text)


async def test_discoverable_false_series_hide_browse_and_direct_reads(client):
    creator_id, _, creator = await _register(client, "mag_hidden_series")
    series_response = await client.post(ROOT + "/comics", headers=creator, json={
        "title": "A hidden public-page series", "publish": True,
    })
    assert series_response.status_code == 201, series_response.text
    series = series_response.json()
    episode_response = await client.post(ROOT + f"/comics/{series['id']}/episodes", headers=creator, json=publication(
        format="comic", title="A hidden episode", publish=True,
        slides=[
            {"kind": "cover", "heading": "Cover"},
            {"kind": "media", "media_url": "/static/hidden-panel.jpg", "media_kind": "image"},
        ],
    ))
    assert episode_response.status_code == 201, episode_response.text
    episode = episode_response.json()
    async with async_session() as db:
        vendor = await db.get(Vendor, uuid.UUID(creator_id))
        vendor.public_page = {"discoverable": False}
        await db.commit()

    assert (await client.get(ROOT + f"/comics/{series['id']}")).status_code == 404
    browse = await client.get(ROOT + "/comics")
    assert series["id"] not in {entry["id"] for entry in browse.json()["items"]}
    for path in (ROOT + f"/{episode['slug']}", f"/api/editions/{episode['slug']}"):
        assert (await client.get(path)).status_code == 404
        assert (await client.get(path, headers=creator)).status_code == 200
    own = await client.get(ROOT + f"/comics/{series['id']}", headers=creator)
    assert own.status_code == 200, own.text
    assert [entry["id"] for entry in own.json()["episodes"]] == [episode["id"]]


async def test_dormant_account_cannot_perform_new_magazine_writes(client):
    author_id, _, author = await _register(client, "mag_dormant_writer")
    _, _, reader = await _register(client, "mag_active_reader")
    own = await client.post(ROOT, headers=author, json=publication(title="Dormant author's story"))
    other = await client.post(ROOT, headers=reader, json=publication(title="Active reader's story"))
    assert own.status_code == 201 and other.status_code == 201
    own_item, other_item = own.json(), other.json()
    series_response = await client.post(ROOT + "/comics", headers=author, json={
        "title": "Dormant series", "publish": True,
    })
    assert series_response.status_code == 201
    series = series_response.json()
    async with async_session() as db:
        vendor = await db.get(Vendor, uuid.UUID(author_id))
        vendor.current_role = VendorRole.DORMANT
        await db.commit()

    writes = (
        ("patch", ROOT + f"/{own_item['id']}", {"title": "Changed while dormant"}),
        ("put", ROOT + "/creators/me", {"display_name": "Dormant", "is_listed": True}),
        ("post", ROOT + f"/creators/{other_item['creator']['handle']}/follow", None),
        ("post", ROOT + f"/{other_item['slug']}/like", None),
        ("post", ROOT + f"/{other_item['slug']}/comments", {"body": "Dormant comment"}),
        ("post", ROOT + f"/{other_item['slug']}/report", {"reason": "other"}),
        ("patch", ROOT + f"/comics/{series['id']}", {"title": "Changed while dormant"}),
    )
    for method, path, body in writes:
        response = await getattr(client, method)(path, headers=author, json=body) if body is not None else await getattr(client, method)(path, headers=author)
        assert response.status_code == 403, (path, response.text)

    # Withdrawal remains available as a safety action even after dormancy.
    withdrawn = await client.post(ROOT + f"/{own_item['id']}/unpublish", headers=author)
    assert withdrawn.status_code == 200, withdrawn.text
