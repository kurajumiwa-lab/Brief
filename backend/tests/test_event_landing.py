"""The event landing page: a page with a portfolio, not a card with a price.

What is under test is the owner's ask — that an event's page "feels like an
event landing site" — plus the boundaries that keep it honest: it opens without
an account, it shows only the host's own photographs, it never publishes an
exact meeting point, and two different activities do not look identical.
"""

import uuid
from datetime import datetime, timedelta

import pytest

from app.database import async_session
from app.modules.event_hub.models import EventGalleryItem

pytestmark = pytest.mark.asyncio
PASSWORD = "Correct-horse-9"


async def _host(client, label: str) -> tuple[dict, str]:
    handle = f"land-{label}-{uuid.uuid4().hex[:6]}"
    response = await client.post("/api/auth/register", json={
        "business_name": f"{label.title()} Social", "vendor_handle": handle,
        "email": f"{handle}@example.com", "password": PASSWORD,
        "business_categories": ["events"], "physical_location": "Nairobi",
    })
    assert response.status_code == 201, response.text
    body = response.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, str(body["vendor_id"])


async def _event(client, host, **overrides) -> dict:
    start = datetime.utcnow() + timedelta(days=4)
    payload = {
        "title": "Sunset pool session", "event_type": "pool",
        "start_date": start.isoformat(), "end_date": (start + timedelta(hours=3)).isoformat(),
        "max_vendors": 8, "entry_fee": 0, "location": "Kilimani, Nairobi",
        "meeting_point": "The back table by the window",
        "checklist": ["A cue if you have one", "Cash for the table"],
        "inclusions": ["Table for two hours"],
    }
    payload.update(overrides)
    response = await client.post("/api/events/create", headers=host, json=payload)
    assert response.status_code == 201, response.text
    return response.json()


async def test_the_landing_page_opens_without_an_account(client):
    host, _ = await _host(client, "publicurl")
    event = await _event(client, host)

    page = await client.get(f"/api/event-site/{event['slug']}")
    assert page.status_code == 200, page.text
    body = page.json()
    assert body["title"] == "Sunset pool session"
    assert body["actions"]["rsvp"] == f"/events?event={event['event_id']}"
    assert body["actions"]["share"] == f"/e/{event['slug']}"
    # By id as well as slug: a link may come from anywhere.
    by_id = await client.get(f"/api/event-site/{event['event_id']}")
    assert by_id.status_code == 200 and by_id.json()["slug"] == event["slug"]


async def test_the_page_carries_what_a_person_deciding_needs(client):
    host, _ = await _host(client, "facts")
    event = await _event(client, host, entry_fee=500, payment_method="TILL",
                         payment_number="1897219", payment_recipient_name="Host")
    body = (await client.get(f"/api/event-site/{event['slug']}")).json()

    assert body["when"]["starts_at"] and body["when"]["ends_at"]
    assert body["where"]["label"] == "Kilimani, Nairobi"
    assert body["price"]["label"] == "KSh 500" and body["price"]["is_paid"] is True
    assert body["capacity"]["seats"] == 8 and body["capacity"]["going"] == 0
    assert body["bring"] == ["A cue if you have one", "Cash for the table"]
    assert body["included"] == ["Table for two hours"]
    assert body["host"]["page"].startswith("/p/land_facts")
    # The exact meeting point never ships: a stranger is reading this.
    assert body["where"]["meeting_point"] is None or body["where"]["exact_location_private"] is True
    assert "1897219" not in str(body)          # no payment number to a stranger
    assert "phone" not in str(body["host"]).lower()


async def test_each_activity_has_its_own_theme_but_stays_in_the_family(client):
    host, _ = await _host(client, "themes")
    pool = await _event(client, host, title="Pool night", event_type="pool")
    dinner = await _event(client, host, title="Dinner for six", event_type="dinner_date")
    run = await _event(client, host, title="Morning 5k", event_type="running")
    trade = await _event(client, host, title="Trade fair", event_type="trade_show")

    pages = {
        name: (await client.get(f"/api/event-site/{row['slug']}")).json()
        for name, row in (("pool", pool), ("dinner", dinner), ("run", run), ("trade", trade))
    }
    tints = {name: page["theme"]["tint"] for name, page in pages.items()}
    # Four different identities...
    assert len(set(tints.values())) == 4
    # ...each with a label and a line of its own.
    assert pages["dinner"]["theme"]["label"] == "Dinner date"
    assert pages["pool"]["theme"]["label"] == "Pool"
    assert pages["dinner"]["kind"] == "activity"
    assert pages["trade"]["kind"] == "market"
    for page in pages.values():
        assert page["theme"]["accent"] and page["theme"]["line"]


async def test_the_portfolio_heading_and_the_hosts_own_gallery(client):
    host, _ = await _host(client, "portfolio")
    event = await _event(client, host, title="Cooking club, Thai night")
    # The event's own announcement photographs, plus the host's past gallery.
    async with async_session() as db:
        async with db.begin():
            from app.models.events import Event
            row = await db.get(Event, uuid.UUID(event["event_id"]))
            row.images = [{"url": f"/static/event-{uuid.uuid4().hex[:8]}.jpg", "caption": "The spread"}]
            db.add(EventGalleryItem(event_id=row.id, image_url="/static/past-1.jpg", caption="Last month"))
            db.add(EventGalleryItem(event_id=row.id, image_url="/static/past-2.jpg", caption="The table"))

    body = (await client.get(f"/api/event-site/{event['slug']}")).json()
    assert body["portfolio_heading"] == "Portfolio"
    assert [item["stage"] for item in body["portfolio"]] == ["announcement", "past", "past"]
    assert body["portfolio"][0]["caption"] == "The spread"
    assert {item["url"] for item in body["portfolio"][1:]} == {"/static/past-1.jpg", "/static/past-2.jpg"}


async def test_an_empty_portfolio_is_a_designed_state_not_a_stock_photo(client):
    host, _ = await _host(client, "nophotos")
    event = await _event(client, host, title="Tennis, first one")
    body = (await client.get(f"/api/event-site/{event['slug']}")).json()
    assert body["portfolio"] == []
    assert "not posted photographs yet" in body["portfolio_empty"]


async def test_cancelled_and_unknown_events_do_not_pretend_to_be_on(client):
    host, _ = await _host(client, "cancelled")
    event = await _event(client, host, title="Called off")
    assert (await client.post(f"/api/events/{event['event_id']}/status",
                              params={"status": "cancelled"}, headers=host)).status_code == 200
    stopped = await client.get(f"/api/event-site/{event['slug']}")
    assert stopped.status_code == 410
    assert (await client.get("/api/event-site/does-not-exist-anywhere")).status_code == 404
