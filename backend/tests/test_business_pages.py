"""Page ownership, isolation, independent identity and page-owned goods/services."""
import uuid

import pytest

from app.config import settings as live_settings

pytestmark = pytest.mark.asyncio
PASSWORD = "Correct-horse-9"


async def _who(client, label):
    handle = f"bp-{label}-{uuid.uuid4().hex[:6]}"
    response = await client.post("/api/auth/register", json={
        "business_name": f"Account {label}", "vendor_handle": handle,
        "email": f"{handle}@example.com", "password": PASSWORD,
        "business_categories": ["retail"], "physical_location": "Nairobi",
    })
    assert response.status_code == 201, response.text
    data = response.json()
    return {"Authorization": f"Bearer {data['access_token']}"}


@pytest.fixture(autouse=True)
def _enabled(monkeypatch):
    monkeypatch.setattr(live_settings, "PROFESSIONAL_PROFILE_ENABLED", True)


async def _create(client, headers, label):
    handle = f"shop{label}{uuid.uuid4().hex[:6]}"
    response = await client.post("/api/business-pages/me/pages", headers=headers, json={
        "name": f"{label} Store", "handle": handle, "category": "Retail",
        "description": f"About {label}", "location": f"{label} town",
    })
    assert response.status_code == 201, response.text
    return response.json()


async def test_pages_have_independent_profiles_and_active_selection(client):
    headers = await _who(client, "independent")
    first = (await client.get("/api/business-pages/me/pages", headers=headers)).json()["pages"][0]
    second = await _create(client, headers, "tailor")
    discoverable = (await client.get("/api/business-pages/discover", params={"q": "tailor"})).json()["pages"]
    assert any(row["id"] == second["id"] and row["to"] == f"/page/{second['handle']}" for row in discoverable)
    response = await client.put(f"/api/business-pages/me/pages/{second['id']}", headers=headers, json={
        "name": "Amina Tailoring", "tagline": "Made for you", "discoverable": False,
    })
    assert response.status_code == 200, response.text
    assert response.json()["name"] == "Amina Tailoring"
    assert response.json()["tagline"] == "Made for you"
    original = (await client.get(f"/api/business-pages/me/pages/{first['id']}", headers=headers)).json()
    assert original["name"] == first["name"]
    assert original["tagline"] is None
    # Direct public access is allowed even when the page is omitted from discovery.
    direct = await client.get(f"/api/professional/page/{second['handle']}")
    assert direct.status_code == 200 and direct.json()["name"] == "Amina Tailoring"
    discovered = (await client.get("/api/business-pages/discover", params={"q": "Amina Tailoring"})).json()["pages"]
    assert not any(row["id"] == second["id"] for row in discovered)


async def test_page_and_offering_mutations_are_owner_scoped(client):
    owner = await _who(client, "owner")
    stranger = await _who(client, "stranger")
    assert (await client.get("/api/business-pages/me/pages")).status_code == 401
    assert (await client.post("/api/business-pages/me/pages", json={"name": "No owner", "handle": "no-owner"})).status_code == 401
    page = await _create(client, owner, "owner")
    collision = await client.post("/api/auth/register", json={
        "business_name": "Collision", "vendor_handle": page["handle"],
        "email": f"collision-{uuid.uuid4().hex[:8]}@example.com", "password": PASSWORD,
        "business_categories": ["retail"],
    })
    assert collision.status_code == 409
    other_page = await _create(client, stranger, "stranger")
    denied = await client.put(f"/api/business-pages/me/pages/{page['id']}", headers=stranger, json={"name": "Stolen"})
    assert denied.status_code == 404
    created = await client.post(f"/api/business-pages/me/pages/{page['id']}/offerings", headers=owner, json={
        "kind": "product", "name": "Handwoven basket", "price_kes": 850,
    })
    assert created.status_code == 201, created.text
    offering = created.json()
    assert offering["business_page_id"] == page["id"]
    hidden = await client.get(f"/api/business-pages/me/pages/{other_page['id']}/offerings", headers=stranger)
    assert hidden.status_code == 200 and hidden.json()["offerings"] == []
    foreign = await client.put(
        f"/api/business-pages/me/pages/{other_page['id']}/offerings/{offering['id']}",
        headers=stranger, json={"name": "Changed from another page"},
    )
    assert foreign.status_code == 404
    foreign_delete = await client.delete(
        f"/api/business-pages/me/pages/{other_page['id']}/offerings/{offering['id']}", headers=stranger,
    )
    assert foreign_delete.status_code == 404
    stolen_page = await client.delete(f"/api/business-pages/me/pages/{page['id']}", headers=stranger)
    assert stolen_page.status_code == 404
    public = await client.get(f"/api/professional/page/{page['handle']}")
    assert public.status_code == 200, public.text
    assert [item["name"] for item in public.json()["services"]] == ["Handwoven basket"]
    assert (await client.get(f"/api/professional/page/{other_page['handle']}")).json()["services"] == []
    assert (await client.delete(
        f"/api/business-pages/me/pages/{page['id']}/offerings/{offering['id']}", headers=owner,
    )).status_code == 204
    assert (await client.get(f"/api/professional/page/{page['handle']}")).json()["services"] == []


async def test_primary_switch_and_delete_do_not_transfer_account_legacy_data(client):
    owner = await _who(client, "primary")
    pages = (await client.get("/api/business-pages/me/pages", headers=owner)).json()["pages"]
    legacy = next(page for page in pages if page["is_primary"])
    legacy_offer = await client.post(f"/api/business-pages/me/pages/{legacy['id']}/offerings", headers=owner, json={
        "kind": "product", "name": "Legacy-only product",
    })
    assert legacy_offer.status_code == 201
    replacement = await _create(client, owner, "replacement")
    response = await client.post(f"/api/business-pages/me/pages/{replacement['id']}/primary", headers=owner)
    assert response.status_code == 200 and response.json()["is_primary"]
    assert (await client.delete(f"/api/business-pages/me/pages/{legacy['id']}", headers=owner)).status_code == 204
    current = (await client.get("/api/business-pages/me/pages", headers=owner)).json()["pages"]
    assert len(current) == 1 and current[0]["id"] == replacement["id"] and current[0]["is_primary"]
    public = await client.get(f"/api/professional/page/{replacement['handle']}")
    assert public.status_code == 200 and public.json()["services"] == []
    assert (await client.delete(
        f"/api/business-pages/me/pages/{replacement['id']}", headers=owner,
    )).status_code == 409
    old_url = await client.get(f"/api/professional/page/{legacy['handle']}", follow_redirects=False)
    assert old_url.status_code == 301 and replacement["handle"] in old_url.headers["location"]
