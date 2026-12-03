"""Who you may invite, and why.

The owner's rule: an activity's invitation is "dynamic from the network made on
the platform". That means the candidate list is derived from real relationships
— a connection, a shared niche, or a handle someone typed because they met
outside the app — and never from an imported address book, an email domain or a
phone number lookup.

Four properties, all enforced here rather than in the UI:

1. **The candidate list is a reason list.** Every person who may be invited
   arrives with the reason they qualify ("Connected", "Same niche: Fitness").
   Someone with no reason is not on it.
2. **A stranger by handle is intentional.** Typing a handle is allowed because
   that is how you invite the person you met at the gym; typing an *email* or a
   *phone* is not, because that is how a directory gets built.
3. **The invitee is never invisible.** Blocked people are removed, and an invite
   is refused if either side has blocked the other.
4. **One invite per person per event.** Re-inviting returns the same row instead
   of sending a second notification.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.events import Event, EventInvite
from app.models.vendor import Vendor, vendor_connections


class InviteError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def _reason_label(reason: str, niche: Optional[str] = None) -> str:
    if reason == "connection":
        return "Connected"
    if reason == "niche":
        return f"Same niche: {niche}" if niche else "Same niche"
    return "You have their handle"


async def _blocked(db: AsyncSession, viewer: Vendor) -> set:
    from app.modules.outside.feed import blocked_author_ids
    rows = await blocked_author_ids(db, viewer)
    out = set()
    for value in rows or []:
        try:
            out.add(uuid.UUID(str(value)))
        except (ValueError, AttributeError):
            continue
    return out


async def candidates(db: AsyncSession, viewer: Vendor, *, search: str = "", limit: int = 50) -> list[dict]:
    """People this host may invite, each with the reason they qualify."""
    if viewer is None:
        raise InviteError("Sign in to invite people.", status=401)
    blocked = await _blocked(db, viewer)

    connection_ids = {
        row[0] for row in (await db.execute(
            select(vendor_connections.c.vendor_b_id).where(vendor_connections.c.vendor_a_id == viewer.id)
        )).all()
    } | {
        row[0] for row in (await db.execute(
            select(vendor_connections.c.vendor_a_id).where(vendor_connections.c.vendor_b_id == viewer.id)
        )).all()
    }

    my_niches = {str(c).strip().lower() for c in (viewer.business_categories or []) if str(c).strip()}
    rows = (await db.execute(
        select(Vendor)
        .where(Vendor.id != viewer.id, Vendor.fraud_suspended_at.is_(None))
        .order_by(Vendor.joined_at.desc())
        .limit(400)
    )).scalars().all()

    needle = " ".join((search or "").split()).lower().strip().lstrip("@")
    out: list[dict] = []
    for person in rows:
        if person.id in blocked:
            continue
        niche = next(
            (c for c in (person.business_categories or []) if str(c).strip().lower() in my_niches),
            None,
        )
        if person.id in connection_ids:
            reason, label = "connection", _reason_label("connection")
        elif niche:
            reason, label = "niche", _reason_label("niche", niche)
        elif needle and (needle in (person.vendor_handle or "").lower()
                         or needle in (person.business_name or "").lower()):
            # A handle is a person you already met; it is not a search directory.
            reason, label = "handle", _reason_label("handle")
        else:
            continue
        if needle and needle not in (person.vendor_handle or "").lower() \
                and needle not in (person.business_name or "").lower():
            continue
        out.append({
            "vendor_id": str(person.id),
            "handle": person.vendor_handle,
            "name": person.business_name,
            "niche": niche,
            "reason": reason,
            "reason_label": label,
            "connected": person.id in connection_ids,
        })
        if len(out) >= limit:
            break
    return out


async def invite(db: AsyncSession, host: Vendor, event: Event, invitee_id: uuid.UUID,
                 *, message: Optional[str] = None) -> EventInvite:
    if event.organizer_id != host.id:
        raise InviteError("Only the host can invite people to this event.", status=403)
    if invitee_id == host.id:
        raise InviteError("You are already hosting it.")
    invitee = await db.get(Vendor, invitee_id)
    if invitee is None or invitee.fraud_suspended_at is not None:
        raise InviteError("That person cannot be invited.", status=404)

    blocked = await _blocked(db, host)
    if invitee_id in blocked:
        raise InviteError("You blocked that person.", status=409)

    existing = (await db.execute(
        select(EventInvite).where(
            EventInvite.event_id == event.id, EventInvite.invitee_vendor_id == invitee_id,
        )
    )).scalar_one_or_none()
    if existing is not None and existing.status != "withdrawn":
        return existing

    is_connection = (await db.execute(
        select(func.count()).select_from(vendor_connections).where(or_(
            and_(vendor_connections.c.vendor_a_id == host.id, vendor_connections.c.vendor_b_id == invitee_id),
            and_(vendor_connections.c.vendor_a_id == invitee_id, vendor_connections.c.vendor_b_id == host.id),
        ))
    )).scalar() or 0
    my_niche = {str(c).strip().lower() for c in (host.business_categories or []) if str(c).strip()}
    shared = next((c for c in (invitee.business_categories or []) if str(c).strip().lower() in my_niche), None)
    reason = "connection" if is_connection else ("niche" if shared else "handle")

    row = existing or EventInvite(
        event_id=event.id, inviter_vendor_id=host.id, invitee_vendor_id=invitee_id,
    )
    row.reason = reason
    row.message = " ".join((message or "").split())[:300] or None
    row.status = "invited"
    row.responded_at = None
    db.add(row)
    await db.flush()
    return row


async def respond(db: AsyncSession, vendor: Vendor, invite_id: uuid.UUID, accept: bool) -> EventInvite:
    row = (await db.execute(
        select(EventInvite).where(
            EventInvite.id == invite_id, EventInvite.invitee_vendor_id == vendor.id,
        )
    )).scalar_one_or_none()
    if row is None:
        raise InviteError("That invitation was not found.", status=404)
    row.status = "accepted" if accept else "declined"
    row.responded_at = datetime.utcnow()
    await db.flush()
    return row


async def for_event(db: AsyncSession, event_id: uuid.UUID) -> list[dict]:
    rows = (await db.execute(
        select(EventInvite, Vendor)
        .join(Vendor, Vendor.id == EventInvite.invitee_vendor_id)
        .where(EventInvite.event_id == event_id)
        .order_by(EventInvite.created_at.desc())
    )).all()
    return [
        {
            "id": str(inv.id), "status": inv.status, "reason": inv.reason,
            "reason_label": _reason_label(inv.reason),
            "message": inv.message,
            "invitee": {"name": person.business_name, "handle": person.vendor_handle},
            "created_at": inv.created_at.isoformat() + "Z" if inv.created_at else None,
        }
        for inv, person in rows
    ]


async def mine(db: AsyncSession, vendor: Vendor) -> list[dict]:
    rows = (await db.execute(
        select(EventInvite, Event)
        .join(Event, Event.id == EventInvite.event_id)
        .where(EventInvite.invitee_vendor_id == vendor.id, EventInvite.status == "invited")
        .order_by(EventInvite.created_at.desc())
        .limit(50)
    )).all()
    return [
        {
            "id": str(inv.id), "status": inv.status, "reason_label": _reason_label(inv.reason),
            "message": inv.message,
            "event": {
                "id": str(ev.id), "title": ev.title, "event_type": ev.event_type,
                "start_date": ev.start_date.isoformat() if ev.start_date else None,
                "location": ev.location, "to": f"/events?event={ev.id}",
            },
            "created_at": inv.created_at.isoformat() + "Z" if inv.created_at else None,
        }
        for inv, ev in rows
    ]
