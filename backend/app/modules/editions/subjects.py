"""Read the record an edition is attached to — live, at request time.

This module is the reason an edition is a *presentation layer* rather than a
second copy of the thing it presents. Nothing here is stored on the edition:
the date of an event, the seats left at a co-buy, the price of a service and
the member count of a group are read from their own tables every time the
edition is opened. Change the event and the edition says the new date.

Three jobs, kept apart:

  · `attachable`  — what this person may publish an edition about (the
                    composer's picker).
  · `authorize`   — the same rule, enforced on write. Nobody may attach an
                    edition to somebody else's event, service or group.
  · `resolve`     — the public facts of the attached records, for the feed and
                    the viewer. A record that has gone, been archived or been
                    made private resolves to nothing and the edition renders
                    without it.

What a card may never carry: a phone number, an exact private address, a
handoff target, a stock level or anything else the record's own public
surface withholds. A card is a title, a line, a few facts and a link.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from typing import Iterable
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.events import Event
from app.models.groups import GroupMembership, VendorGroup
from app.models.tools import ToolListing
from app.models.vendor import Vendor, VendorProfile
from app.modules.schedule.models import BookableService
from app.modules.street.models import StreetLobby

NAIROBI = ZoneInfo("Africa/Nairobi")

#: How many of each kind the picker offers. A person with more than this has a
#: search problem the product does not need to solve in its first release.
PICKER_LIMIT = 40


# ── formatting ────────────────────────────────────────────────────────────────

def kes(value) -> str | None:
    """Money the way the rest of the product writes it. Zero is "Free"."""
    if value is None:
        return None
    amount = float(value)
    if amount <= 0:
        return "Free"
    return f"KSh {int(amount):,}"


def when(value: datetime | None) -> str | None:
    """A date a person can read at a glance.

    Naive timestamps are wall-clock already (the convention `events` and the
    calendar use); aware ones are UTC and are shown in Nairobi time.
    """
    if value is None:
        return None
    local = value if value.tzinfo is None else value.astimezone(NAIROBI)
    return f"{local.strftime('%a %d %b')} · {local.strftime('%I:%M %p').lstrip('0')}"


def fact(label: str, value) -> dict | None:
    if value is None or value == "":
        return None
    return {"label": label, "value": str(value)}


def first_image(images) -> str | None:
    """The first usable URL in a JSONB image list, whatever shape it is in."""
    for item in images or []:
        if isinstance(item, str) and item.strip():
            return item.strip()
        if isinstance(item, dict):
            for key in ("url", "image_url", "src"):
                if isinstance(item.get(key), str) and item[key].strip():
                    return item[key].strip()
    return None


def card(kind, row_id, *, title, subtitle=None, facts=(), url=None, cta=None,
         cover_url=None, state="live") -> dict:
    return {
        "kind": kind,
        "id": str(row_id) if row_id is not None else None,
        "title": title,
        "subtitle": subtitle or None,
        "facts": [f for f in facts if f],
        "url": url,
        "cta": cta,
        "cover_url": cover_url,
        # `closed` means the record exists but can no longer be acted on — a
        # co-buy whose window passed, a service that is not available now.
        "state": state,
    }


# ── one card per kind ─────────────────────────────────────────────────────────

def event_card(event: Event) -> dict:
    where = event.location or ("Online" if event.is_virtual else None)
    return card(
        "event", event.id,
        title=event.title,
        subtitle=" · ".join(part for part in (when(event.start_date), where) if part) or None,
        facts=[
            fact("When", when(event.start_date)),
            fact("Where", where),
            fact("Entry", kes(event.entry_fee)),
            fact("Places", f"{event.registered_count} of {event.max_vendors}"
                 if event.max_vendors else None),
        ],
        url=f"/e/{event.slug}/site" if event.slug else f"/event/{event.id}",
        cta="See the event",
        cover_url=first_image(event.images),
        state="closed" if event.status == "cancelled" else "live",
    )


def lobby_card(lobby: StreetLobby) -> dict:
    now = datetime.now(timezone.utc)
    is_open = lobby.status == "open" and lobby.expires_at > now
    return card(
        "co_buy", lobby.id,
        title=lobby.title,
        subtitle=f"{lobby.zone} · {lobby.joined_count} of {lobby.seats} seats",
        facts=[
            fact("Where", lobby.zone),
            fact("Seats", f"{lobby.joined_count} of {lobby.seats} taken"),
            fact("Closes", when(lobby.expires_at)),
        ],
        # A closed table has nowhere to send a reader; the edition says so
        # instead of linking to a list the table is no longer on.
        url="/street" if is_open else None,
        cta="Open the table" if is_open else None,
        state="live" if is_open else "closed",
    )


def seller_card(vendor: Vendor, profile: VendorProfile | None) -> dict:
    return card(
        "seller", vendor.id,
        title=vendor.business_name,
        subtitle=vendor.physical_location or None,
        facts=[
            fact("Where", vendor.physical_location),
            fact("Sells", ", ".join((vendor.business_categories or [])[:3])),
            fact("On Wasta since", vendor.created_at.year if vendor.created_at else None),
        ],
        url=f"/page/{vendor.vendor_handle}" if vendor.vendor_handle else None,
        cta="Visit the page",
        cover_url=(profile.logo_url or profile.banner_url) if profile else None,
    )


def tool_card(listing: ToolListing, owner: Vendor | None) -> dict:
    price = None
    if listing.price_per_unit:
        unit = (listing.price_unit or "").replace("_", " ")
        price = f"{kes(listing.price_per_unit)} {unit}".strip() if unit else kes(listing.price_per_unit)
    elif listing.price_mode == "ask_me":
        price = "Ask for a price"
    elif listing.price_mode == "negotiable":
        price = "Negotiable"
    return card(
        "service", listing.id,
        title=listing.title,
        subtitle=listing.location or None,
        facts=[
            fact("Price", price),
            fact("Where", listing.location),
            fact("Status", "Available" if listing.is_available else "Not available now"),
        ],
        url=f"/page/{owner.vendor_handle}" if owner and owner.vendor_handle else None,
        cta="See the service",
        cover_url=first_image(listing.images),
        state="live" if listing.is_available else "closed",
    )


def bookable_card(service: BookableService, owner: Vendor | None) -> dict:
    price = kes(service.price_kes) if service.price_kes is not None else None
    if price is None and service.price_mode == "ask_me":
        price = "Ask for a price"
    where = ", ".join(label for flag, label in (
        (service.delivery_clinic, "At the shop"),
        (service.delivery_home, "Home visit"),
        (service.delivery_remote, "Online"),
    ) if flag)
    return card(
        "service", service.id,
        title=service.name,
        subtitle=owner.business_name if owner else None,
        facts=[
            fact("Length", f"{service.duration_minutes} minutes"),
            fact("Price", price),
            fact("Where", where),
        ],
        url=f"/book/{service.vendor_id}",
        cta="Book a time",
        state="live",
    )


def group_card(group: VendorGroup) -> dict:
    kind = getattr(group.group_type, "value", group.group_type)
    return card(
        "group", group.id,
        title=group.name,
        subtitle=group.region or None,
        facts=[
            fact("Members", group.member_count or None),
            fact("Type", str(kind).replace("_", " ").title() if kind else None),
            fact("Region", group.region),
        ],
        url="/groups",
        cta="Open the group",
        cover_url=group.logo_url,
    )


def sponsored_card(destination_url: str | None, title: str) -> dict:
    """A sponsored edition has no record to read: its destination is the subject."""
    return card(
        "sponsored", None,
        title=title,
        subtitle="Sponsored",
        url=destination_url,
        cta="Visit the partner",
    )


# ── resolve: the public facts, batched per kind ───────────────────────────────

async def resolve(db: AsyncSession, pairs: Iterable[tuple[str, UUID | None]]) -> dict[UUID, dict]:
    """`{(kind, id)}` → `{id: card}`. Ids that resolve to nothing are absent.

    One query per kind however many editions are on the page, so a feed of
    twenty-four editions costs at most six lookups rather than twenty-four.
    """
    wanted: dict[str, set[UUID]] = defaultdict(set)
    for kind, subject_id in pairs:
        if subject_id is not None:
            wanted[kind].add(subject_id)

    out: dict[UUID, dict] = {}

    if wanted["event"]:
        rows = (await db.execute(select(Event).where(Event.id.in_(wanted["event"])))).scalars()
        for row in rows:
            out[row.id] = event_card(row)

    if wanted["co_buy"]:
        rows = (await db.execute(select(StreetLobby).where(StreetLobby.id.in_(wanted["co_buy"])))).scalars()
        for row in rows:
            out[row.id] = lobby_card(row)

    if wanted["seller"]:
        rows = (await db.execute(
            select(Vendor, VendorProfile)
            .outerjoin(VendorProfile, VendorProfile.vendor_id == Vendor.id)
            .where(Vendor.id.in_(wanted["seller"]))
        )).all()
        for vendor, profile in rows:
            if not (vendor.vendor_handle or "").startswith("closed_"):
                out[vendor.id] = seller_card(vendor, profile)

    if wanted["service"]:
        listings = (await db.execute(
            select(ToolListing).where(
                ToolListing.id.in_(wanted["service"]),
                ToolListing.archived_at.is_(None),
            )
        )).scalars().all()
        bookables = (await db.execute(
            select(BookableService).where(
                BookableService.id.in_(wanted["service"]),
                BookableService.archived_at.is_(None),
                BookableService.is_active.is_(True),
            )
        )).scalars().all()
        owner_ids = {row.vendor_id for row in listings} | {row.vendor_id for row in bookables}
        owners = {}
        if owner_ids:
            owners = {
                vendor.id: vendor for vendor in
                (await db.execute(select(Vendor).where(Vendor.id.in_(owner_ids)))).scalars()
            }
        for row in listings:
            out[row.id] = tool_card(row, owners.get(row.vendor_id))
        for row in bookables:
            out[row.id] = bookable_card(row, owners.get(row.vendor_id))

    if wanted["group"]:
        rows = (await db.execute(
            select(VendorGroup).where(
                VendorGroup.id.in_(wanted["group"]),
                VendorGroup.is_public.is_(True),
            )
        )).scalars()
        for row in rows:
            out[row.id] = group_card(row)

    return out


# ── authorize: who may publish an edition about this record ───────────────────

async def authorize(db: AsyncSession, actor: Vendor, kind: str, subject_id: UUID | None) -> None:
    """Raise unless `actor` may attach an edition to this record.

    404 when the record does not exist, 403 when it belongs to somebody else.
    A missing record is named as missing rather than as forbidden, because the
    person holding the phone is usually its owner.
    """
    if kind == "story":
        return
    if kind == "sponsored":
        return
    if subject_id is None:
        raise HTTPException(422, "Choose what this edition is about")

    if kind == "event":
        row = await db.get(Event, subject_id)
        if row is None:
            raise HTTPException(404, "That event could not be found")
        if row.organizer_id != actor.id:
            raise HTTPException(403, "Only the organiser can publish an edition for this event")
        return

    if kind == "co_buy":
        row = await db.get(StreetLobby, subject_id)
        if row is None:
            raise HTTPException(404, "That co-buy table could not be found")
        if row.host_vendor_id != actor.id:
            raise HTTPException(403, "Only the host can publish an edition for this table")
        return

    if kind == "seller":
        if subject_id != actor.id:
            raise HTTPException(403, "You can only introduce your own seller page")
        return

    if kind == "service":
        listing = await db.get(ToolListing, subject_id)
        if listing is not None:
            if listing.vendor_id != actor.id:
                raise HTTPException(403, "Only the owner can publish an edition for this service")
            return
        service = await db.get(BookableService, subject_id)
        if service is None:
            raise HTTPException(404, "That service could not be found")
        if service.vendor_id != actor.id:
            raise HTTPException(403, "Only the owner can publish an edition for this service")
        return

    if kind == "group":
        group = await db.get(VendorGroup, subject_id)
        if group is None:
            raise HTTPException(404, "That group could not be found")
        if group.created_by_vendor_id == actor.id:
            return
        admin = (await db.execute(
            select(GroupMembership.id).where(
                GroupMembership.group_id == subject_id,
                GroupMembership.vendor_id == actor.id,
                GroupMembership.is_active.is_(True),
                GroupMembership.role.in_(("admin", "moderator")),
            )
        )).first()
        if admin is None:
            raise HTTPException(403, "Only an admin of this group can publish an edition for it")
        return

    raise HTTPException(422, "Choose what this edition is about")


# ── attachable: the composer's picker ─────────────────────────────────────────

async def attachable(db: AsyncSession, actor: Vendor) -> dict:
    """Everything this person may attach an edition to, newest first.

    The composer asks this once and offers each kind under the door that needs
    it. An empty list is a real answer: the door then says what to create
    first, rather than showing a picker with nothing in it.
    """
    profile = await db.get(VendorProfile, actor.id)

    events = (await db.execute(
        select(Event).where(Event.organizer_id == actor.id)
        .order_by(Event.start_date.desc()).limit(PICKER_LIMIT)
    )).scalars().all()

    lobbies = (await db.execute(
        select(StreetLobby).where(StreetLobby.host_vendor_id == actor.id)
        .order_by(StreetLobby.created_at.desc()).limit(PICKER_LIMIT)
    )).scalars().all()

    listings = (await db.execute(
        select(ToolListing).where(
            ToolListing.vendor_id == actor.id,
            ToolListing.archived_at.is_(None),
        ).order_by(ToolListing.created_at.desc()).limit(PICKER_LIMIT)
    )).scalars().all()

    bookables = (await db.execute(
        select(BookableService).where(
            BookableService.vendor_id == actor.id,
            BookableService.archived_at.is_(None),
            BookableService.is_active.is_(True),
        ).order_by(BookableService.created_at.desc()).limit(PICKER_LIMIT)
    )).scalars().all()

    # A group is attachable by the person who made it, or by an admin or
    # moderator of it. Two cheap queries rather than a join that would repeat
    # a group once per member.
    admin_group_ids = set((await db.execute(
        select(GroupMembership.group_id).where(
            GroupMembership.vendor_id == actor.id,
            GroupMembership.is_active.is_(True),
            GroupMembership.role.in_(("admin", "moderator")),
        )
    )).scalars().all())
    mine = VendorGroup.created_by_vendor_id == actor.id
    if admin_group_ids:
        mine = or_(mine, VendorGroup.id.in_(admin_group_ids))
    groups = (await db.execute(
        select(VendorGroup).where(mine)
        .order_by(VendorGroup.created_at.desc()).limit(PICKER_LIMIT)
    )).scalars().all()

    return {
        "seller": [seller_card(actor, profile)],
        "events": [event_card(row) for row in events],
        "co_buys": [lobby_card(row) for row in lobbies],
        "services": [tool_card(row, actor) for row in listings]
                    + [bookable_card(row, actor) for row in bookables],
        "groups": [group_card(row) for row in groups],
    }
