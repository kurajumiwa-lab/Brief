"""Activity invites: dynamic from the network made on the platform.

The owner asked for two things at once — dinner dates and sports, and an
invitation drawn from people he has actually met here. These tests hold both:
the activity types exist, and the guest list is a reason list, never a
directory.
"""

import uuid
from datetime import datetime, timedelta

import pytest

pytestmark = pytest.mark.asyncio
PASSWORD = "Correct-horse-9"


async def _who(client, label: str, *, categories=None) -> tuple[dict, str, str]:
    handle = f"inv-{label}-{uuid.uuid4().hex[:6]}"
    response = await client.post("/api/auth/register", json={
        "business_name": f"{label.title()} Ltd", "vendor_handle": handle,
        "email": f"{handle}@example.com", "password": PASSWORD,
        "business_categories": categories or ["fitness"],
        "physical_location": "Kisumu",
    })
    assert response.status_code == 201, response.text
    body = response.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, str(body["vendor_id"]), body["vendor_handle"]


async def _activity(client, host, title="Friday dinner date", kind="dinner_date") -> dict:
    start = datetime.utcnow() + timedelta(days=2)
    response = await client.post("/api/events/create", headers=host, json={
        "title": title, "event_type": kind,
        "start_date": start.isoformat(), "end_date": (start + timedelta(hours=3)).isoformat(),
        "max_vendors": 6, "entry_fee": 0,
    })
    assert response.status_code == 201, response.text
    return response.json()


async def test_every_activity_the_owner_named_is_a_real_event_type():
    from app.routes.events import ACTIVITY_EVENT_TYPES, EVENT_TYPES

    for kind in ("dinner_date", "pool", "tennis", "golf", "running", "gym", "cooking_club"):
        assert kind in ACTIVITY_EVENT_TYPES
        assert kind in EVENT_TYPES
    # The marketplace's own events did not disappear in the process.
    assert "trade_show" in EVENT_TYPES and "market_day" in EVENT_TYPES


async def test_a_dinner_date_and_a_tennis_game_can_be_hosted(client):
    host, _, _ = await _who(client, "acthost")
    dinner = await _activity(client, host, "Dinner date at the lake", "dinner_date")
    tennis = await _activity(client, host, "Saturday tennis doubles", "tennis")

    browse = await client.get("/api/events/browse", headers=host)
    assert browse.status_code == 200
    types = {row["event_type"] for row in browse.json()}
    assert {"dinner_date", "tennis"} <= types
    assert dinner["event_id"] != tennis["event_id"]

    # An unknown type is still refused rather than silently stored.
    start = datetime.utcnow() + timedelta(days=1)
    bad = await client.post("/api/events/create", headers=host, json={
        "title": "Nonsense", "event_type": "skydiving_with_sharks",
        "start_date": start.isoformat(), "end_date": (start + timedelta(hours=2)).isoformat(),
    })
    assert bad.status_code == 422


async def test_candidates_are_a_reason_list_not_a_user_directory(client):
    host, _, _ = await _who(client, "invhost")
    # Someone in the same niche, someone connected, and a stranger in another niche.
    same_niche, _, _ = await _who(client, "same", categories=["fitness"])
    connected, connected_id, _ = await _who(client, "conn", categories=["catering"])
    stranger, _, _ = await _who(client, "stranger", categories=["welding"])
    await client.post(f"/api/vendors/connect/{connected_id}", headers=host)

    rows = (await client.get("/api/events/invite-candidates", headers=host)).json()
    assert "note" in rows
    by_id = {row["vendor_id"]: row for row in rows["people"]}
    assert by_id[connected_id]["reason"] == "connection"
    assert by_id[connected_id]["reason_label"] == "Connected"
    niches = [row for row in rows["people"] if row["reason"] == "niche"]
    assert niches and all(row["reason_label"].startswith("Same niche") for row in niches)
    # A stranger in a different niche with no connection is not offered.
    assert all(row["reason"] in ("connection", "niche", "handle") for row in rows["people"])
    assert "never an imported address book" in rows["note"].lower() or \
           "never an imported address book" in rows["note"]


async def test_a_typed_handle_is_enough_but_a_stranger_is_not_listed_unasked(client):
    host, _, _ = await _who(client, "typer")
    met, met_id, met_handle = await _who(client, "metelsewhere", categories=["photography"])
    # No connection, no shared niche: they are not in the default list...
    default = (await client.get("/api/events/invite-candidates", headers=host)).json()["people"]
    assert all(row["vendor_id"] != met_id for row in default)
    # ...but naming their handle finds them, with the reason stated.
    handle = met_handle
    found = (await client.get("/api/events/invite-candidates",
                              params={"search": handle}, headers=host)).json()["people"]
    assert [row["reason"] for row in found if row["handle"] == handle] == ["handle"]


async def test_inviting_records_why_and_only_the_host_can_invite(client):
    host, _, _ = await _who(client, "invitehost")
    guest, guest_id, _ = await _who(client, "inviteguest", categories=["fitness"])
    outsider, _, _ = await _who(client, "inviteoutsider")
    event = await _activity(client, host, "Pool night", "pool")
    event_id = event["event_id"]

    invited = await client.post(f"/api/events/{event_id}/invites",
                                params={"invitee_id": guest_id}, headers=host,
                                json={"message": "Bring a cue."})
    assert invited.status_code == 201, invited.text
    assert invited.json()["status"] == "invited"
    assert invited.json()["reason"] == "niche"

    # Inviting the same person again returns the same row, not a second invite.
    again = await client.post(f"/api/events/{event_id}/invites",
                              params={"invitee_id": guest_id}, headers=host, json={})
    assert again.status_code == 201 and again.json()["id"] == invited.json()["id"]

    # A non-host cannot invite, and cannot read the guest list.
    assert (await client.post(f"/api/events/{event_id}/invites",
                              params={"invitee_id": guest_id}, headers=outsider, json={})).status_code == 403
    assert (await client.get(f"/api/events/{event_id}/invites", headers=outsider)).status_code == 403

    # The host cannot invite themselves.
    me_id = (await client.get("/api/vendors/me", headers=host)).json()["id"]
    assert (await client.post(f"/api/events/{event_id}/invites",
                              params={"invitee_id": me_id}, headers=host, json={})).status_code == 400


async def test_the_invitee_sees_it_accepts_it_and_nobody_else_can_answer(client):
    host, _, _ = await _who(client, "accHost")
    guest, guest_id, guest_handle = await _who(client, "accGuest", categories=["fitness"])
    other, _, _ = await _who(client, "accOther")
    event_id = (await _activity(client, host, "Run club 5k", "running"))["event_id"]
    invite_id = (await client.post(f"/api/events/{event_id}/invites",
                                   params={"invitee_id": guest_id}, headers=host,
                                   json={"message": "Easy pace, 6am."})).json()["id"]

    mine = (await client.get("/api/events/invites/mine", headers=guest)).json()["invites"]
    assert [row["id"] for row in mine] == [invite_id]
    assert mine[0]["event"]["title"] == "Run club 5k"
    assert mine[0]["event"]["to"] == f"/events?event={event_id}"

    # A different person cannot answer someone else's invitation.
    assert (await client.post(f"/api/events/invites/{invite_id}/respond",
                              params={"accept": "true"}, headers=other)).status_code == 404

    accepted = await client.post(f"/api/events/invites/{invite_id}/respond",
                                 params={"accept": "true"}, headers=guest)
    assert accepted.status_code == 200 and accepted.json()["status"] == "accepted"
    assert (await client.get("/api/events/invites/mine", headers=guest)).json()["invites"] == []

    listing = (await client.get(f"/api/events/{event_id}/invites", headers=host)).json()["invites"]
    assert listing[0]["status"] == "accepted"
    assert listing[0]["invitee"]["handle"] == guest_handle
