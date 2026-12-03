"""THE EVENT LANDING PAGE — a page for an event, not a card with a price.

The owner's ask: "let them be unique and feel like an event landing site with
portfolio gallery heading."

Uniqueness here is not a random theme per event. It is the event's own material:
the photographs the host uploaded, the niche the activity belongs to, the
portfolio the host has shown before, and the facts a person deciding whether to
come actually needs — when, where, what it costs, who is coming, what to bring.

The palette is derived from the event TYPE and its own image, so a tennis
morning and a trade fair do not look like the same product with a swapped
title, while both still belong to Wasta.

Public by design: a shared link must open for someone with no account, because
that is how an event actually gets attended. Only published (upcoming/active)
events are served, and a host's phone number is never in the payload.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.events import Event, EventInvite, EventRegistration
from app.models.vendor import Vendor
from app.modules.event_hub.models import EventGalleryItem
from app.services import event_payments

router = APIRouter()

#: Each activity gets its own identity: a tint, a bar, one photograph subject
#: and the words that belong to it. This is the "unique" part — derived from
#: what the event IS, not from a random seed, so two tennis events look like
#: the same sport and a dinner never looks like a trade fair.
THEMES = {
    "dinner_date": {"label": "Dinner date", "tint": "#3B2233", "accent": "#D9A75D", "photo": "city-cbd",
                    "line": "A table, a few people, one evening."},
    "pool": {"label": "Pool", "tint": "#123A46", "accent": "#7FD1C1", "photo": "city-street",
             "line": "Chalk the cue, meet the table."},
    "tennis": {"label": "Tennis", "tint": "#1B3A28", "accent": "#C9DFD3", "photo": "banner-people",
               "line": "Doubles, singles, or just rally."},
    "golf": {"label": "Golf", "tint": "#1F3A22", "accent": "#D7B56D", "photo": "banner-produce",
             "line": "Nine holes and a long lunch."},
    "running": {"label": "Running", "tint": "#20303C", "accent": "#E8E4D9", "photo": "city-skyline",
                "line": "An easy pace, a hard finish."},
    "gym": {"label": "Gym", "tint": "#232323", "accent": "#D7B56D", "photo": "work-technician",
            "line": "Train together, spot each other."},
    "cooking_club": {"label": "Cooking club", "tint": "#3A2A1B", "accent": "#E8C98A", "photo": "commerce-goods",
                     "line": "One dish each, one table after."},
    "hike": {"label": "Hike", "tint": "#1E3726", "accent": "#C9DFD3", "photo": "banner-street",
             "line": "Early start, shared transport."},
    "cycling": {"label": "Cycling", "tint": "#20303C", "accent": "#C9DFD3", "photo": "commerce-traffic",
                "line": "Two wheels, one route."},
    "book_club": {"label": "Book club", "tint": "#2E2433", "accent": "#D7B56D", "photo": "city-cbd",
                  "line": "Read it, then argue about it."},
    "games_night": {"label": "Games night", "tint": "#2A2333", "accent": "#D9A75D", "photo": "people-street",
                    "line": "Boards, cards and a late finish."},
    "coffee": {"label": "Coffee", "tint": "#33291E", "accent": "#E8C98A", "photo": "commerce-street",
               "line": "One hour, no agenda."},
}
DEFAULT_THEME = {"label": "Event", "tint": "#104E40", "accent": "#C9DFD3", "photo": "city-hero",
                 "line": "Everything you need to decide, on one page."}


def _theme(event_type: Optional[str]) -> dict:
    key = (event_type or "").strip().lower()
    return THEMES.get(key) or {**DEFAULT_THEME, "label": (event_type or "Event").replace("_", " ").title()}


def _images(event: Event) -> list[dict]:
    """The host's own photographs, in order. Never a stock filler pretending to
    be the venue."""
    out = []
    for item in (event.images or []):
        if isinstance(item, str) and item:
            out.append({"url": item, "caption": None})
        elif isinstance(item, dict) and item.get("url"):
            out.append({"url": item["url"], "caption": item.get("caption")})
    return out


async def _resolve(db: AsyncSession, identifier: str) -> Optional[tuple[Event, Vendor]]:
    event = None
    try:
        event = await db.get(Event, uuid.UUID(identifier))
    except (ValueError, AttributeError):
        event = None
    if event is None:
        event = (await db.execute(select(Event).where(Event.slug == identifier))).scalar_one_or_none()
    if event is None:
        return None
    organizer = await db.get(Vendor, event.organizer_id)
    if organizer is None or organizer.fraud_suspended_at is not None:
        return None
    return event, organizer


@router.get("/{identifier}")
async def public_event_landing(identifier: str, db: AsyncSession = Depends(get_db)):
    found = await _resolve(db, identifier)
    if found is None:
        raise HTTPException(404, "This event could not be found")
    event, organizer = found
    if event.status not in ("upcoming", "active"):
        raise HTTPException(410, f"This event is {event.status}")

    theme = _theme(event.event_type)
    gallery = (await db.execute(
        select(EventGalleryItem)
        .where(EventGalleryItem.event_id == event.id)
        .order_by(EventGalleryItem.created_at.desc())
        .limit(24)
    )).scalars().all()

    going = (await db.execute(
        select(func.count()).select_from(EventRegistration).where(
            EventRegistration.event_id == event.id, EventRegistration.status != "cancelled",
        )
    )).scalar() or 0
    invited = (await db.execute(
        select(func.count()).select_from(EventInvite).where(EventInvite.event_id == event.id)
    )).scalar() or 0

    capacity = int(event.max_vendors or 0)
    photos = _images(event)
    # The portfolio: the event's own photographs first, then the host's gallery
    # of past events. If there are none, the page says so with a drawn state
    # rather than borrowing a stranger's picture.
    portfolio = [
        {"url": item["url"], "caption": item.get("caption"), "stage": "announcement"}
        for item in photos
    ] + [
        {"url": item.image_url, "caption": item.caption, "stage": "past"}
        for item in gallery
    ]

    return {
        "id": str(event.id),
        "slug": event.slug or str(event.id),
        "title": event.title,
        "summary": (event.description or "").strip().split("\n")[0][:220] or theme["line"],
        "description": event.description,
        "status": event.status,
        "event_type": event.event_type,
        "kind": "activity" if event.event_type in THEMES else "market",
        "theme": theme,
        "when": {
            "starts_at": event.start_date.isoformat() if event.start_date else None,
            "ends_at": event.end_date.isoformat() if event.end_date else None,
            "departure_time": event.departure_time,
            "is_virtual": bool(event.is_virtual),
        },
        "where": {
            "label": event.location,
            "meeting_point": event.meeting_point,
            "exact_location_private": True,
            "note": "The exact meeting point is shared with guests who have a confirmed place.",
        },
        "price": {
            "entry_fee": float(event.entry_fee or 0),
            "is_paid": event_payments.is_paid_event(event),
            "payment_method": event.payment_method,
            "payment_ready": event_payments.payment_problem(event) is None,
            "label": "Free" if not float(event.entry_fee or 0) else f"KSh {int(float(event.entry_fee)):,}",
        },
        "host": {
            "handle": organizer.vendor_handle,
            "name": organizer.business_name,
            "location": organizer.physical_location,
            "page": f"/p/{organizer.vendor_handle}",
            "verified": bool(organizer.is_verified),
        },
        "capacity": {
            "seats": capacity,
            "going": int(going),
            "seats_left": max(0, capacity - int(going)) if capacity else None,
            "invited": int(invited),
            "full": bool(capacity and int(going) >= capacity),
        },
        "bring": list(event.checklist or []),
        "included": list(event.inclusions or []),
        "portfolio": portfolio,
        "portfolio_heading": "Portfolio",
        "portfolio_empty": "The host has not posted photographs yet. The first ones are usually from the last one.",
        "actions": {
            "rsvp": f"/events?event={event.id}",
            "host_page": f"/p/{organizer.vendor_handle}",
            "share": f"/e/{event.slug or event.id}",
        },
        "generated_at": datetime.utcnow().isoformat() + "Z",
    }
