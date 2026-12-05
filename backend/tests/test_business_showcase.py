"""The business directory as a showcase: pictures, categories, tags, place, status.

A page used to be a name, a niche and a line of text. These specs pin what it
is now, and the three things that must not change while it gets there:

  · a half-built page is never listed — the owner's earlier complaint;
  · a public payload carries an area, never the exact pin;
  · a badge is earned by something the server can point at.
"""
import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import select

from app.config import settings as live_settings
from app.database import async_session
from app.models.credential import VendorCredential
from app.models.vendor import Vendor
from app.modules.business_pages import hours as hours_rules
from app.modules.business_pages.taxonomy import BUSINESS_CATEGORIES, POPULAR_FOLLOWERS
from app.modules.statuses.models import BusinessFollow

pytestmark = pytest.mark.asyncio
PASSWORD = "Correct-horse-9"
KISUMU = (-0.0917, 34.7680)
NAIROBI = (-1.2864, 36.8172)


@pytest.fixture(autouse=True)
def _enabled(monkeypatch):
    monkeypatch.setattr(live_settings, "PROFESSIONAL_PROFILE_ENABLED", True)


def _km(lat1, lng1, lat2, lng2, digits=1):
    """Great-circle kilometres, rounded the way the directory rounds them."""
    import math
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(round(2 * 6371.0 * math.asin(math.sqrt(h)), 3), digits)


async def _who(client, label):
    handle = f"sc-{label}-{uuid.uuid4().hex[:6]}"
    response = await client.post("/api/auth/register", json={
        "business_name": f"Account {label}", "vendor_handle": handle,
        "email": f"{handle}@example.com", "password": PASSWORD,
        "business_categories": ["retail"], "physical_location": "Nairobi",
    })
    assert response.status_code == 201, response.text
    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    me = await client.get("/api/vendors/me", headers=headers)
    assert me.status_code == 200, me.text
    return headers, me.json()["id"]


async def _create(client, headers, label, **fields):
    body = {
        "name": f"{label} Store", "handle": f"sc{label}{uuid.uuid4().hex[:6]}",
        "category": "Retail", "description": f"About {label}", "location": f"{label} town",
        # A page needs a niche, words AND a picture before it may be listed.
        "cover_url": "https://example.test/cover.jpg",
    }
    body.update(fields)
    response = await client.post("/api/business-pages/me/pages", headers=headers, json=body)
    assert response.status_code == 201, response.text
    return response.json()


async def _directory(client, **params):
    response = await client.get("/api/business-pages/discover", params=params)
    assert response.status_code == 200, response.text
    return response.json()


async def _card(client, page_id, **params):
    rows = (await _directory(client, **params))["pages"]
    return next((row for row in rows if row["id"] == page_id), None)


async def test_a_new_page_can_be_finished_in_private_and_then_published(client):
    headers, _ = await _who(client, "draft")
    created = await client.post("/api/business-pages/me/pages", headers=headers, json={
        "name": "Kondele Carpentry", "handle": f"kondele{uuid.uuid4().hex[:6]}",
        "category": "Furniture", "description": "Tables, beds and repairs.",
        "cover_url": "https://example.test/cover.jpg", "status": "draft",
        "tags": ["Affordable", "Home delivery"],
    })
    assert created.status_code == 201, created.text
    page = created.json()
    assert page["status"] == "draft" and page["listed"] is False
    assert page["published_at"] is None
    assert page["tags"] == ["Affordable", "Home delivery"]

    # Nobody browsing finds it, and its address is not a public page yet.
    assert await _card(client, page["id"]) is None
    assert (await client.get(f"/api/professional/page/{page['handle']}")).status_code == 404

    # Its owner can still look at it.
    preview = await client.get(f"/api/business-pages/me/pages/{page['id']}/card", headers=headers)
    assert preview.status_code == 200, preview.text
    assert preview.json()["is_owner"] is True
    assert preview.json()["name"] == "Kondele Carpentry"

    published = await client.put(
        f"/api/business-pages/me/pages/{page['id']}", headers=headers, json={"status": "published"},
    )
    assert published.status_code == 200, published.text
    assert published.json()["status"] == "published" and published.json()["listed"] is True
    assert published.json()["published_at"]
    assert await _card(client, page["id"]) is not None
    assert (await client.get(f"/api/professional/page/{page['handle']}")).status_code == 200


async def test_unpublishing_takes_a_page_out_of_the_directory_but_not_off_its_link(client):
    headers, _ = await _who(client, "unpublish")
    page = await _create(client, headers, "unpublish", category="Cleaning")
    hidden = await client.put(
        f"/api/business-pages/me/pages/{page['id']}", headers=headers, json={"status": "unpublished"},
    )
    assert hidden.status_code == 200, hidden.text
    assert hidden.json()["status"] == "unpublished" and hidden.json()["listed"] is False
    assert await _card(client, page["id"]) is None
    assert (await client.get(f"/api/professional/page/{page['handle']}")).status_code == 200

    # An older client knows only the discovery switch, and it means the same thing.
    back = await client.put(
        f"/api/business-pages/me/pages/{page['id']}", headers=headers, json={"discoverable": True},
    )
    assert back.status_code == 200, back.text
    assert back.json()["status"] == "published"
    assert await _card(client, page["id"]) is not None


async def test_the_directory_leads_with_pictures_and_counts_its_own_chips(client):
    headers, _ = await _who(client, "chips")
    page = await _create(
        client, headers, "chips", name="Kondele Kitchen", category="Restaurants",
        tags=["Affordable", "24 hours"],
        gallery_items=[{"image_url": "https://example.test/dining.jpg", "caption": "Dining room"}],
    )
    directory = await _directory(client)
    card = next(row for row in directory["pages"] if row["id"] == page["id"])
    assert card["cover_url"] == "https://example.test/cover.jpg"
    assert card["gallery_url"] == "https://example.test/dining.jpg" and card["gallery_count"] == 1
    assert card["tags"] == ["Affordable", "24 hours"]
    assert card["to"] == f"/page/{page['handle']}"

    # The ten categories are always offered, with the count of what is really
    # listed behind each — never a chip that leads to nothing it promised.
    categories = {row["name"]: row["pages"] for row in directory["categories"]}
    assert set(BUSINESS_CATEGORIES) <= set(categories)
    assert categories["Restaurants"] >= 1
    assert any(row["tag"] == "Affordable" and row["pages"] >= 1 for row in directory["tags"])

    # A tag is searchable.
    assert await _card(client, page["id"], q="24 hours") is not None


async def test_a_category_and_a_tag_narrow_the_directory(client):
    headers, _ = await _who(client, "narrow")
    food = await _create(client, headers, "food", category="Restaurants", tags=["Home delivery"])
    furniture = await _create(
        client, headers, "furniture", category="Furniture", tags=["Home delivery", "Premium"],
    )
    by_category = (await _directory(client, category="Furniture"))["pages"]
    assert any(row["id"] == furniture["id"] for row in by_category)
    assert not any(row["id"] == food["id"] for row in by_category)

    # Tags are the owner's words; a visitor typing them in any case still matches.
    by_tag = (await _directory(client, tags="home delivery,premium"))["pages"]
    assert any(row["id"] == furniture["id"] for row in by_tag)
    assert not any(row["id"] == food["id"] for row in by_tag)


async def test_distance_is_measured_from_the_visitors_point_and_the_pin_is_never_exact(client):
    headers, _ = await _who(client, "place")
    page = await _create(client, headers, "place", latitude=KISUMU[0], longitude=KISUMU[1])

    card = await _card(client, page["id"], lat=KISUMU[0] + 0.01, lng=KISUMU[1], radius_km=15, sort="nearest")
    assert 0 < card["distance_km"] < 2
    assert card["near_you"] is True and "near_you" in card["badges"]
    # An area point, never the door.
    assert card["geo_lat"] == round(KISUMU[0], 2) and card["geo_lng"] == round(KISUMU[1], 2)
    assert "latitude" not in card and "longitude" not in card
    # And the number beside it is measured to that area, not to the pin. The
    # visitor chooses `lat`/`lng`, so a distance to the stored point would let
    # them draw the door from a handful of calls.
    assert card["distance_km"] == _km(KISUMU[0] + 0.01, KISUMU[1], round(KISUMU[0], 2), round(KISUMU[1], 2))
    assert card["distance_km"] != _km(KISUMU[0] + 0.01, KISUMU[1], *KISUMU)

    far = await _card(client, page["id"], lat=NAIROBI[0], lng=NAIROBI[1], radius_km=15)
    assert far["near_you"] is False and "near_you" not in far["badges"]
    assert far["distance_km"] > 200

    inside = (await _directory(client, lat=NAIROBI[0], lng=NAIROBI[1], radius_km=15, within_radius=True))["pages"]
    assert not any(row["id"] == page["id"] for row in inside)

    # The owner's own payload keeps the exact pin they chose.
    mine = (await client.get(f"/api/business-pages/me/pages/{page['id']}", headers=headers)).json()
    assert mine["latitude"] == KISUMU[0] and mine["longitude"] == KISUMU[1]

    # A half a point is not a point.
    half = await client.put(
        f"/api/business-pages/me/pages/{page['id']}", headers=headers, json={"latitude": 1.0},
    )
    assert half.status_code == 422


async def test_a_badge_is_earned_never_assumed(client):
    headers, owner_id = await _who(client, "badges")
    page = await _create(client, headers, "badges", category="Beauty & Spa")
    card = await _card(client, page["id"])
    assert card["verified"] is False and card["followers"] == 0
    assert card["badges"] == []
    # No hours published is unknown, not closed.
    assert card["open_now"] is None

    followers = []
    for index in range(POPULAR_FOLLOWERS):
        follower_headers, follower_id = await _who(client, f"fan{index}")
        followers.append(follower_id)
    async with async_session() as db:
        db.add(VendorCredential(
            vendor_id=uuid.UUID(owner_id), issuing_body="Nairobi County",
            registration_number="P-1", title="Beauty licence", status="verified",
            verified_at=datetime.utcnow(),
        ))
        for follower_id in followers:
            db.add(BusinessFollow(follower_id=uuid.UUID(follower_id), followed_id=uuid.UUID(owner_id)))
        await db.commit()

    card = await _card(client, page["id"])
    assert card["verified"] is True and card["followers"] == POPULAR_FOLLOWERS
    assert "verified" in card["badges"] and "popular" in card["badges"]

    # The page carries the same badges, and the operator's id to follow.
    public = (await client.get(f"/api/professional/page/{page['handle']}")).json()
    assert public["operator_id"] == owner_id
    assert "verified" in public["badges"] and public["followers"] == POPULAR_FOLLOWERS

    # A claim nobody checked is not a badge.
    async with async_session() as db:
        vendor = (await db.execute(select(Vendor).where(Vendor.id == uuid.UUID(owner_id)))).scalar_one()
        vendor.is_verified = True
        await db.commit()
    other_headers, other_id = await _who(client, "claimed")
    other = await _create(client, other_headers, "claimed", category="Fashion")
    fresh = await _card(client, other["id"])
    assert fresh["verified"] is False and "verified" not in fresh["badges"]
    assert other_id  # the account exists; it simply has no checked credential


async def test_open_now_is_read_from_the_hours_and_is_unknown_without_them():
    hours = [{"day": "Monday", "windows": ["08:00-17:00"]}]
    assert hours_rules.open_now(hours, datetime(2026, 12, 7, 9, 0)) is True
    assert hours_rules.open_now(hours, datetime(2026, 12, 7, 18, 0)) is False
    assert hours_rules.open_now(hours, datetime(2026, 12, 8, 9, 0)) is False
    assert hours_rules.open_now(None) is None
    # Days with no windows are an empty form, not a shop that is shut.
    assert hours_rules.open_now([{"day": "Monday", "windows": []}]) is None
    # A day that is simply not listed is a day the page is closed.
    assert hours_rules.open_now([{"day": "Monday", "windows": ["08:00-17:00"]}], datetime(2026, 12, 8, 9, 0)) is False

    # A window that ends before it starts runs overnight.
    overnight = [{"day": "Friday", "windows": ["18:00-02:00"]}]
    assert hours_rules.open_now(overnight, datetime(2026, 12, 4, 23, 0)) is True
    assert hours_rules.open_now(overnight, datetime(2026, 12, 5, 1, 0)) is True
    assert hours_rules.open_now(overnight, datetime(2026, 12, 5, 3, 0)) is False

    assert hours_rules.open_now([{"day": "Wednesday", "windows": ["00:00-24:00"]}], datetime(2026, 12, 9, 23, 59)) is True
    # The backfill wrote three-letter days and an en dash.
    assert hours_rules.open_now([{"day": "Mon", "windows": ["08:00–17:00"]}], datetime(2026, 12, 7, 9, 0)) is True
    # A UTC moment is converted to East Africa Time, not read as local.
    assert hours_rules.open_now(hours, datetime(2026, 12, 7, 6, 0, tzinfo=timezone.utc)) is True
    # Hours nobody can read are unknown, not closed.
    assert hours_rules.open_now([{"day": "Monday", "windows": ["8am to 5pm"]}], datetime(2026, 12, 7, 9, 0)) is None


async def test_hours_tags_and_contacts_are_checked_before_they_are_stored(client):
    headers, _ = await _who(client, "checked")
    page = await _create(client, headers, "checked")
    url = f"/api/business-pages/me/pages/{page['id']}"

    assert (await client.put(url, headers=headers, json={"hours": [{"day": "Monday", "windows": ["8am to 5pm"]}]})).status_code == 422
    assert (await client.put(url, headers=headers, json={"hours": [{"day": "Funday", "windows": ["08:00-17:00"]}]})).status_code == 422
    assert (await client.put(url, headers=headers, json={"tags": ["x" * 41]})).status_code == 422
    assert (await client.put(url, headers=headers, json={"tags": [f"tag {i}" for i in range(13)]})).status_code == 422
    assert (await client.put(url, headers=headers, json={"website": "not a site"})).status_code == 422
    assert (await client.put(url, headers=headers, json={"whatsapp": "12345"})).status_code == 422
    assert (await client.put(url, headers=headers, json={"status": "live"})).status_code == 422

    good = await client.put(url, headers=headers, json={
        "hours": [{"day": "mon", "windows": ["8:00-17:00"]}, {"day": "Sunday", "windows": []}],
        "tags": ["  Affordable ", "affordable", "Home delivery"],
        "website": "kondele-carpentry.co.ke", "whatsapp": "0712345678",
    })
    assert good.status_code == 200, good.text
    body = good.json()
    # A day with no window says nothing, so it is left out rather than shown blank.
    assert body["hours"] == [{"day": "Monday", "windows": ["08:00-17:00"]}]
    assert body["tags"] == ["Affordable", "Home delivery"]
    assert body["website"] == "https://kondele-carpentry.co.ke"
    assert body["whatsapp"] == "+254712345678"


async def test_numbers_reach_the_public_page_only_when_the_owner_publishes_them(client):
    headers, _ = await _who(client, "contacts")
    page = await _create(
        client, headers, "contacts", phone="0712345678", whatsapp="0722334455",
        website="https://example.co.ke",
    )
    card = (await client.get(f"/api/professional/page/{page['handle']}")).json()
    assert card["phone"] is None and card["whatsapp"] is None and card["whatsapp_phone"] is None
    assert card["website"] == "https://example.co.ke"

    await client.put(
        f"/api/business-pages/me/pages/{page['id']}", headers=headers, json={"show_whatsapp": True},
    )
    card = (await client.get(f"/api/professional/page/{page['handle']}")).json()
    assert card["phone"] == "+254712345678"
    assert card["whatsapp"] == "+254722334455"
    assert card["whatsapp_phone"] == "+254712345678"
