"""Wasta Editions: a presentation layer attached to a record that already exists.

What these tests pin, in the order a reader meets them:

  · the feed, a published edition and the two counters need no account;
  · the attached record is read live, so the edition cannot go stale;
  · the template decides the subject, and ownership decides who may attach;
  · a draft, an unpublished edition and a removed one are invisible to the public;
  · a publisher who is dormant, suspended or blocked is out of the feed;
  · audio and video can be uploaded for a slide, and nothing else can.
"""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import update

from app.database import async_session
from app.models.events import Event
from app.models.groups import VendorGroup
from app.models.tools import ToolCategory, ToolListing
from app.models.vendor import Vendor, VendorRole
from app.modules.outside.models import OutsideContentReport
from app.modules.street.models import StreetLobby

from tests.test_offerings import _register

pytestmark = pytest.mark.asyncio
ROOT = "/api/editions"


def deck(*, title="Fresh from the market", cover="", extra=None, cta=True):
    """A three-slide story deck: cover, one scene, one action."""
    slides = [
        {"kind": "cover", "heading": cover},
        {"kind": "story", "heading": "What happened", "body": "We bought together and saved."},
    ]
    if extra is not None:
        slides.append(extra)
    if cta:
        slides.append({"kind": "action", "heading": "Next step"})
    return {"title": title, "slides": slides}


async def seed_event(vendor_id, *, title="Sourcing trip", slug=None, start=None, fee=500):
    start = start or datetime(2026, 12, 12, 6, 30)
    async with async_session() as db:
        event = Event(
            organizer_id=uuid.UUID(vendor_id), title=title, slug=slug or f"trip-{uuid.uuid4().hex[:8]}",
            start_date=start, end_date=start + timedelta(hours=8), location="KICC, Nairobi",
            entry_fee=fee, max_vendors=40, registered_count=7,
        )
        db.add(event)
        await db.commit()
        return str(event.id)


async def seed_lobby(vendor_id, *, title="Buy maize together", open_for_hours=3):
    now = datetime.now(timezone.utc)
    async with async_session() as db:
        lobby = StreetLobby(
            host_vendor_id=uuid.UUID(vendor_id), title=title, intent="co_buy",
            zone="Gikomba", seats=5, joined_count=2, status="open", handoff_channel="whatsapp",
            handoff_target="+254700000000", verification_code=uuid.uuid4().hex[:12],
            opens_at=now - timedelta(minutes=5), expires_at=now + timedelta(hours=open_for_hours),
        )
        db.add(lobby)
        await db.commit()
        return str(lobby.id)


async def feed_slugs(client, headers=None, **params):
    """The slugs on the public feed. Every test shares one database, so a test
    asks whether ITS edition is there, never whether the feed is empty."""
    r = await client.get(ROOT, headers=headers, params=params)
    assert r.status_code == 200, r.text
    return [item["slug"] for item in r.json()["items"]]


async def publish(client, headers, body):
    r = await client.post(ROOT, headers=headers, json=body | {"publish": True})
    assert r.status_code == 201, r.text
    return r.json()


async def test_the_public_space_needs_no_account(client):
    _, handle, author = await _register(client, "mama_mboga")
    edition = await publish(client, author, deck() | {"template": "story", "summary": "How we did it."})

    # A stranger sees the feed, the catalogue and the edition.
    feed = await client.get(ROOT)
    assert feed.status_code == 200, feed.text
    assert edition["slug"] in [item["slug"] for item in feed.json()["items"]]
    card = next(item for item in feed.json()["items"] if item["slug"] == edition["slug"])
    assert card["category"] == "story" and card["category_label"] == "Story"
    assert card["publisher"]["handle"] == handle
    assert card["slide_count"] == 3 and card["opens"] == 0

    catalogue = await client.get(ROOT + "/templates")
    assert {t["key"] for t in catalogue.json()["templates"]} == {
        "story", "event", "co_buy", "seller", "service", "group", "sponsored",
    }
    assert all(t["category"] and t["attachment"] for t in catalogue.json()["templates"])

    read = await client.get(f"{ROOT}/{edition['slug']}")
    assert read.status_code == 200
    body = read.json()
    assert body["is_mine"] is False and body["status"] == "published"
    assert [slide["kind"] for slide in body["slides"]] == ["cover", "story", "action"]
    # A story is attached to nothing, and says so rather than inventing a subject.
    assert body["subject"] is None and body["slides"][-1].get("cta_url") is None

    # The two counters are public, atomic, and only count a published edition.
    assert (await client.post(f"{ROOT}/{edition['slug']}/open")).json() == {"counted": True}
    assert (await client.post(f"{ROOT}/{edition['slug']}/tap")).json() == {"counted": True}
    assert (await client.post(f"{ROOT}/no-such-edition/open")).json() == {"counted": False}
    assert (await client.get(f"{ROOT}/{edition['slug']}")).json()["opens"] == 1
    assert (await client.get(f"{ROOT}/{edition['slug']}")).json()["taps"] == 1

    # The publisher's own desk is not public, and neither is a write.
    assert (await client.get(ROOT + "/mine")).status_code == 401
    assert (await client.get(ROOT + "/subjects")).status_code == 401
    assert (await client.post(ROOT, json=deck() | {"template": "story"})).status_code == 401
    assert (await client.post(f"{ROOT}/{edition['id']}/publish")).status_code == 401


async def test_an_edition_reads_its_event_live(client):
    organiser_id, _, organiser = await _register(client, "trip_host")
    event_id = await seed_event(organiser_id)
    edition = await publish(client, organiser, deck(title="Come with us") | {
        "template": "event", "subject_id": event_id,
    })

    subject = edition["subject"]
    assert subject["kind"] == "event" and subject["title"] == "Sourcing trip"
    assert subject["subtitle"] == "Sat 12 Dec · 6:30 AM · KICC, Nairobi"
    assert subject["url"].startswith("/e/trip-")
    assert {f["label"]: f["value"] for f in subject["facts"]} == {
        "When": "Sat 12 Dec · 6:30 AM", "Where": "KICC, Nairobi", "Entry": "KSh 500", "Places": "7 of 40",
    }
    # The call to action was never typed: it is the event's own destination.
    assert edition["slides"][-1]["cta_url"] == subject["url"]
    assert edition["slides"][-1]["cta_label"] == "See the event"

    # Move the event. The edition follows, because it stores none of this.
    async with async_session() as db:
        await db.execute(update(Event).where(Event.id == uuid.UUID(event_id)).values(
            title="Coast sourcing trip", start_date=datetime(2026, 12, 19, 9, 0), entry_fee=0,
        ))
        await db.commit()
    moved = (await client.get(f"{ROOT}/{edition['slug']}")).json()
    assert moved["subject"]["title"] == "Coast sourcing trip"
    assert moved["subject"]["subtitle"] == "Sat 19 Dec · 9:00 AM · KICC, Nairobi"
    assert {f["label"]: f["value"] for f in moved["subject"]["facts"]}["Entry"] == "Free"

    # A cancelled event does not advertise a booking.
    async with async_session() as db:
        await db.execute(update(Event).where(Event.id == uuid.UUID(event_id)).values(status="cancelled"))
        await db.commit()
    assert (await client.get(f"{ROOT}/{edition['slug']}")).json()["subject"]["state"] == "closed"


async def test_a_co_buy_edition_closes_with_its_table(client):
    host_id, _, host = await _register(client, "table_host")
    lobby_id = await seed_lobby(host_id)
    edition = await publish(client, host, deck(title="Maize, together") | {
        "template": "co_buy", "subject_id": lobby_id,
    })
    subject = edition["subject"]
    assert subject["kind"] == "co_buy" and subject["url"] == "/street"
    assert subject["cta"] == "Open the table"
    assert {f["label"]: f["value"] for f in subject["facts"]}["Seats"] == "2 of 5 taken"
    # The handoff target is the one thing a card must never carry.
    assert "+254700000000" not in (await client.get(f"{ROOT}/{edition['slug']}")).text

    async with async_session() as db:
        await db.execute(update(StreetLobby).where(StreetLobby.id == uuid.UUID(lobby_id))
                         .values(status="closed"))
        await db.commit()
    closed = (await client.get(f"{ROOT}/{edition['slug']}")).json()
    assert closed["subject"]["state"] == "closed" and closed["subject"]["url"] is None
    assert closed["slides"][-1].get("cta_url") is None


async def test_the_template_decides_the_subject_and_ownership_decides_who_may_attach(client):
    organiser_id, _, organiser = await _register(client, "trip_host")
    stranger_id, _, stranger = await _register(client, "passer_by")
    event_id = await seed_event(organiser_id)
    mine = deck() | {"template": "event", "subject_id": event_id}

    # A story is attached to nothing; an event edition needs its event.
    assert (await client.post(ROOT, headers=stranger, json=deck() | {
        "template": "story", "subject_id": event_id})).status_code == 422
    assert (await client.post(ROOT, headers=stranger, json=deck() | {"template": "event"})).status_code == 422
    assert (await client.post(ROOT, headers=stranger, json=deck() | {
        "template": "made_up"})).status_code == 422

    # Somebody else's event, and an event that does not exist.
    assert (await client.post(ROOT, headers=stranger, json=mine)).status_code == 403
    assert (await client.post(ROOT, headers=stranger, json=mine | {
        "subject_id": str(uuid.uuid4())})).status_code == 404
    # A seller edition is only ever about yourself.
    assert (await client.post(ROOT, headers=stranger, json=deck() | {
        "template": "seller", "subject_id": organiser_id})).status_code == 403
    # The attachment check the composer runs before the form is filled in.
    assert (await client.post(ROOT + "/attachment", headers=organiser, json={
        "template": "event", "subject_id": event_id})).json() == {"ok": True}
    assert (await client.post(ROOT + "/attachment", headers=stranger, json={
        "template": "event", "subject_id": event_id})).status_code == 403

    # A sponsored edition points at a destination and is labelled as sponsored.
    assert (await client.post(ROOT, headers=stranger, json=deck() | {
        "template": "sponsored"})).status_code == 422
    sponsored = await publish(client, stranger, deck(title="A partner offer") | {
        "template": "sponsored", "destination_url": "https://partner.example/offer",
    })
    assert sponsored["category"] == "sponsored" and sponsored["category_label"] == "Sponsored"
    assert sponsored["subject"]["url"] == "https://partner.example/offer"
    assert sponsored["slides"][-1]["cta_url"] == "https://partner.example/offer"

    # A link that runs code in a reader's browser is refused at the edge.
    for bad in ("javascript:alert(1)", "//evil.example", "http://insecure.example"):
        r = await client.post(ROOT, headers=stranger, json=deck() | {
            "template": "sponsored", "destination_url": bad})
        assert r.status_code == 422, bad


async def test_publishing_has_a_floor_and_the_rest_is_a_draft(client):
    author_id, _, author = await _register(client, "writer")
    empty = deck(cta=False, extra={"kind": "story", "heading": "", "body": ""})

    draft = await client.post(ROOT, headers=author, json=empty | {"template": "story"})
    assert draft.status_code == 201 and draft.json()["status"] == "draft"
    slug, eid = draft.json()["slug"], draft.json()["id"]

    # A draft is invisible to the public and visible to its author.
    assert (await client.get(f"{ROOT}/{slug}")).status_code == 404
    assert (await client.get(f"{ROOT}/{slug}", headers=author)).json()["is_mine"] is True
    assert slug not in await feed_slugs(client)
    assert (await client.post(f"{ROOT}/{slug}/open")).json() == {"counted": False}

    # It cannot be published while a slide is empty.
    refused = await client.post(f"{ROOT}/{eid}/publish", headers=author)
    assert refused.status_code == 422 and "Slide 3 is empty" in refused.json()["detail"]

    # Fill the slide in, publish, and it is public.
    fixed = deck(cta=False, extra={"kind": "story", "heading": "The turn", "body": "We saved 18%."})
    edited = await client.patch(f"{ROOT}/{eid}", headers=author, json={"slides": fixed["slides"]})
    assert edited.status_code == 200 and edited.json()["status"] == "draft"
    live = (await client.post(f"{ROOT}/{eid}/publish", headers=author)).json()
    assert live["status"] == "published" and live["published_at"]
    assert slug in await feed_slugs(client)

    # An edition that is already public cannot be edited into an empty one.
    assert (await client.patch(f"{ROOT}/{eid}", headers=author, json={"slides": empty["slides"]})).status_code == 422

    # Unpublish takes it out of the feed; remove hides it everywhere; publish restores it.
    assert (await client.post(f"{ROOT}/{eid}/unpublish", headers=author)).json()["status"] == "draft"
    assert slug not in await feed_slugs(client)
    assert (await client.delete(f"{ROOT}/{eid}", headers=author)).json()["status"] == "removed"
    assert (await client.get(f"{ROOT}/{slug}", headers=author)).status_code == 200
    assert (await client.get(f"{ROOT}/{slug}")).status_code == 404
    restored = (await client.post(f"{ROOT}/{eid}/publish", headers=author)).json()
    assert restored["status"] == "published" and restored["published_at"] == live["published_at"]

    # Nobody else may edit, publish or remove it.
    _, _, other = await _register(client, "meddler")
    for method, path in (("patch", f"{ROOT}/{eid}"), ("post", f"{ROOT}/{eid}/publish"),
                         ("delete", f"{ROOT}/{eid}")):
        call = getattr(client, method)
        r = await call(path, headers=other, **({"json": {"title": "Mine now"}} if method == "patch" else {}))
        assert r.status_code == 404, path


async def test_a_closing_slide_may_be_only_its_button(client):
    """The last slide is its button. A story has no record to open, so a
    publisher writes their own label and link — and that is a complete slide.
    A label with nowhere to go is not."""
    author_id, _, author = await _register(client, "button")

    made = await client.post(ROOT, headers=author, json={
        "template": "story", "title": "Why we buy together",
        "slides": [
            {"kind": "cover", "heading": ""},
            {"kind": "story", "heading": "What happened", "body": "Twenty of us, one order."},
            {"kind": "action", "cta_label": "See our table", "cta_url": "/street"},
        ],
    })
    assert made.status_code == 201, made.text
    eid = made.json()["id"]
    live = await client.post(f"{ROOT}/{eid}/publish", headers=author)
    assert live.status_code == 200, live.text
    # The cover took the edition's own title, and the button is the publisher's.
    slides = live.json()["slides"]
    assert slides[0]["heading"] == "Why we buy together"
    assert slides[-1]["cta_label"] == "See our table" and slides[-1]["cta_url"] == "/street"

    # A label with no link is a button that does nothing: still refused.
    half = await client.post(ROOT, headers=author, json={
        "template": "story", "title": "A half-written ending",
        "slides": [
            {"kind": "cover", "heading": "A half-written ending"},
            {"kind": "story", "heading": "What happened", "body": "Twenty of us, one order."},
            {"kind": "action", "cta_label": "See our table"},
        ],
    })
    assert half.status_code == 201
    refused = await client.post(f"{ROOT}/{half.json()['id']}/publish", headers=author)
    assert refused.status_code == 422 and "Slide 3 is empty" in refused.json()["detail"]


async def test_only_accounts_in_good_standing_publish_and_stay_in_the_feed(client):
    author_id, _, author = await _register(client, "writer")
    reader_id, _, reader = await _register(client, "reader")
    edition = await publish(client, author, deck() | {"template": "story"})
    slug = edition["slug"]

    # A block hides the publisher's editions from the reader, and not from anyone else.
    async with async_session() as db:
        db.add(OutsideContentReport(
            reporter_vendor_id=uuid.UUID(reader_id), content_kind="post",
            content_id=uuid.uuid4(), reason="not_interested", is_block=True,
            target_vendor_id=uuid.UUID(author_id),
        ))
        await db.commit()
    assert slug not in await feed_slugs(client, headers=reader)
    assert slug in await feed_slugs(client)

    # Going dormant takes a publisher out of the feed, and stops them publishing.
    async with async_session() as db:
        await db.execute(update(Vendor).where(Vendor.id == uuid.UUID(author_id))
                         .values(current_role=VendorRole.DORMANT))
        await db.commit()
    assert slug not in await feed_slugs(client)
    assert (await client.post(ROOT, headers=author, json=deck() | {
        "template": "story", "publish": True})).status_code == 403

    async with async_session() as db:
        await db.execute(update(Vendor).where(Vendor.id == uuid.UUID(author_id))
                         .values(current_role=VendorRole.BOTH))
        await db.commit()
    assert slug in await feed_slugs(client)

    # The feed filters by category, by publisher and by words.
    assert slug not in await feed_slugs(client, category="event")
    assert slug in await feed_slugs(client, category="story")
    assert (await client.get(ROOT, params={"category": "nonsense"})).status_code == 422
    assert slug in await feed_slugs(client, q="FROM THE")
    assert (await client.get(ROOT, params={"q": "nothing here"})).json()["total"] == 0
    assert (await client.get(ROOT, params={"publisher": edition["publisher"]["handle"]})).json()["total"] == 1
    assert (await client.get(ROOT, params={"publisher": "someone_else"})).json()["total"] == 0
    assert (await client.get(ROOT, params={"limit": 100})).status_code == 422


async def test_the_picker_offers_exactly_what_the_person_may_attach(client):
    owner_id, _, owner = await _register(client, "everything")
    stranger_id, _, stranger = await _register(client, "nobody")
    event_id = await seed_event(owner_id)
    lobby_id = await seed_lobby(owner_id)
    async with async_session() as db:
        group = VendorGroup(name="Kisumu growers", slug=f"growers-{uuid.uuid4().hex[:8]}",
                            created_by_vendor_id=uuid.UUID(owner_id), member_count=12,
                            region="Kisumu")
        listing = ToolListing(vendor_id=uuid.UUID(owner_id), category=ToolCategory.TRANSPORT,
                              title="Pickup to Nakuru", price_per_unit=6500, price_unit="per_trip",
                              location="Kisumu", is_available=True)
        db.add_all([group, listing])
        await db.commit()
        group_id, listing_id = str(group.id), str(listing.id)

    mine = (await client.get(ROOT + "/subjects", headers=owner)).json()
    assert [item["id"] for item in mine["events"]] == [event_id]
    assert [item["id"] for item in mine["co_buys"]] == [lobby_id]
    assert [item["id"] for item in mine["groups"]] == [group_id]
    assert [item["id"] for item in mine["services"]] == [listing_id]
    assert mine["seller"][0]["id"] == owner_id
    assert mine["services"][0]["facts"][0] == {"label": "Price", "value": "KSh 6,500 per trip"}

    theirs = (await client.get(ROOT + "/subjects", headers=stranger)).json()
    assert theirs["events"] == [] and theirs["co_buys"] == []
    assert theirs["groups"] == [] and theirs["services"] == []

    # And the write path agrees with the picker, for every kind.
    for template, subject_id in (("event", event_id), ("co_buy", lobby_id), ("group", group_id),
                                 ("service", listing_id), ("seller", owner_id)):
        r = await client.post(ROOT, headers=owner, json=deck() | {
            "template": template, "subject_id": subject_id})
        assert r.status_code == 201, (template, r.text)
        assert r.json()["subject"]["id"] == subject_id
        r = await client.post(ROOT, headers=stranger, json=deck() | {
            "template": template, "subject_id": subject_id})
        assert r.status_code == 403, template


async def test_a_slide_can_carry_audio_and_video_and_nothing_else(client):
    _, _, author = await _register(client, "broadcaster")

    audio = await client.post(ROOT + "/media", headers=author,
                              files={"file": ("note.mp3", b"ID3\x04fake-mp3-bytes", "audio/mpeg")})
    assert audio.status_code == 201, audio.text
    assert audio.json()["kind"] == "audio" and audio.json()["content_type"] == "audio/mpeg"
    assert audio.json()["url"].startswith("/static/uploads/")

    video = await client.post(ROOT + "/media", headers=author,
                              files={"file": ("clip", b"\x00\x00\x00\x18ftypmp42", "video/mp4")})
    assert video.status_code == 201 and video.json()["kind"] == "video"

    # The bytes are served back with the type they were stored as.
    served = await client.get(audio.json()["url"])
    assert served.status_code == 200 and served.headers["content-type"] == "audio/mpeg"
    assert served.content == b"ID3\x04fake-mp3-bytes"

    # A page that runs scripts is not media, and the product-photo door is unchanged.
    assert (await client.post(ROOT + "/media", headers=author, files={
        "file": ("page.html", b"<script>alert(1)</script>", "text/html")})).status_code == 400
    assert (await client.post("/api/files/upload", headers=author, files={
        "file": ("note.mp3", b"ID3", "audio/mpeg")})).status_code == 400
    assert (await client.post(ROOT + "/media", files={
        "file": ("note.mp3", b"ID3", "audio/mpeg")})).status_code == 401

    # A slide says what kind of file it carries, and a media slide needs one.
    def media_slide(url, kind=None):
        slide = {"kind": "media", "heading": "Listen", "media_url": url}
        return deck(cta=False, extra=slide | ({"media_kind": kind} if kind else {})) | {
            "template": "story"
        }

    with_audio = await publish(client, author, media_slide(audio.json()["url"], "audio"))
    assert with_audio["slides"][-1]["media_kind"] == "audio"
    # A file with no kind, a media slide with no file, and a link that runs code.
    assert (await client.post(ROOT, headers=author, json=media_slide(audio.json()["url"]))).status_code == 422
    assert (await client.post(ROOT, headers=author, json=media_slide("", "audio"))).status_code == 422
    assert (await client.post(ROOT, headers=author, json=media_slide("javascript:alert(1)", "audio"))).status_code == 422
    # A publisher may host a file on their own https site; that is their choice to make.
    assert (await client.post(ROOT, headers=author, json=media_slide("https://cdn.example/x.mp3", "audio"))).status_code == 201


async def test_a_story_joins_an_editorial_desk_and_the_feed_reads_by_desk(client):
    """The section is the desk a story publishes under — and it is a real
    filter, the one the African Stories Network destination is built on."""
    _, _, author = await _register(client, "desk_writer")
    filed = await publish(client, author, deck(title="Traders at the border") |
                          {"template": "story", "section": "enterprise"})
    aside = await publish(client, author, deck(title="A poem for the rains") |
                          {"template": "story", "section": "ideas"})

    assert filed["section"] == "enterprise" and aside["section"] == "ideas"

    desk = await feed_slugs(client, section="enterprise")
    assert filed["slug"] in desk and aside["slug"] not in desk

    # A story need not join a desk at all — and the unfiltered feed holds it.
    loose = await publish(client, author, deck(title="No desk for this one") | {"template": "story"})
    assert loose["section"] is None
    assert loose["slug"] in await feed_slugs(client)


async def test_the_desks_are_a_closed_list(client):
    _, _, author = await _register(client, "desk_rules")
    assert (await client.post(ROOT, headers=author,
                              json=deck() | {"template": "story", "section": "sports"})).status_code == 422
    assert (await client.get(ROOT, params={"section": "sports"})).status_code == 422


async def test_a_desk_can_be_joined_changed_and_left(client):
    _, _, author = await _register(client, "desk_moves")
    edition = await publish(client, author, deck(title="Moving between desks") |
                            {"template": "story", "section": "experiences"})

    moved = await client.patch(f"{ROOT}/{edition['id']}", headers=author,
                               json={"section": "neighbourhoods"})
    assert moved.status_code == 200 and moved.json()["section"] == "neighbourhoods"

    # The Networking Kitchen is a real desk — the first to grow past the
    # launch four, where culinary talent meets opportunity.
    kitchen = await client.patch(f"{ROOT}/{edition['id']}", headers=author,
                                 json={"section": "networking-kitchen"})
    assert kitchen.status_code == 200 and kitchen.json()["section"] == "networking-kitchen"

    left = await client.patch(f"{ROOT}/{edition['id']}", headers=author, json={"section": None})
    assert left.status_code == 200 and left.json()["section"] is None
