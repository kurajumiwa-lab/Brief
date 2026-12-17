"""One table. An edition is the presentation layer; the record it presents is not copied here.

`subject_kind` + `subject_id` name a row in another table (`events`,
`street_lobbies`, `vendors`, `tool_listings` / `booking_services`,
`vendor_groups`). That is deliberately *not* a foreign key: one column cannot
point at five tables, and a cascade would delete a story because an event was
cancelled. Instead `subjects.py` reads the record at request time, and an
edition whose subject has gone simply renders without it — the slides are the
edition's own words and survive on their own.

`slides` is JSONB rather than a second table. A deck is small (2–12 slides),
always read whole and always written whole, so a row per slide would buy
ordering queries nobody runs and cost a transaction boundary on every save.
The shape of each slide is validated in `schemas.py`; the database only
promises it is an array.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base

#: What an edition can be attached to. `story` is free-standing and
#: `sponsored` points at an advertiser's destination instead of a record.
SUBJECT_KINDS = ("story", "event", "co_buy", "seller", "service", "group", "sponsored")
#: The kinds that name a row somewhere else in Wasta.
ATTACHED_KINDS = ("event", "co_buy", "seller", "service", "group")
#: The kinds that do not.
UNATTACHED_KINDS = ("story", "sponsored")

STATUSES = ("draft", "published", "removed")
COVER_TONES = ("forest", "clay", "gold", "ink", "sage")
SLIDE_KINDS = ("cover", "story", "list", "media", "quote", "action")
MEDIA_KINDS = ("image", "audio", "video")

#: The editorial sections the African Stories Network publishes under. The
#: subject kind says what record an edition is ATTACHED to; the section says
#: which desk it belongs to — the identity a reader follows and a publication
#: grows from. Optional: an edition about a co-buy need not join a desk.
SECTIONS = ("enterprise", "ideas", "experiences", "neighbourhoods", "networking-kitchen")

MAX_SLIDES = 12
MIN_SLIDES = 2


def utc_now() -> datetime:
    """Naive UTC, the convention every other timestamp in the schema uses."""
    return datetime.now(UTC).replace(tzinfo=None)


class Edition(Base):
    __tablename__ = "editions"
    __table_args__ = (
        CheckConstraint(f"subject_kind IN {SUBJECT_KINDS}", name="ck_editions_subject_kind"),
        CheckConstraint(f"status IN {STATUSES}", name="ck_editions_status"),
        CheckConstraint(f"cover_tone IN {COVER_TONES}", name="ck_editions_cover_tone"),
        CheckConstraint(
            f"section IS NULL OR section IN {SECTIONS}", name="ck_editions_section"
        ),
        CheckConstraint("jsonb_typeof(slides) = 'array'", name="ck_editions_slides_array"),
        # Either the kind names a record, or it is one of the two that cannot.
        # This is what stops a "story" carrying somebody else's event id.
        CheckConstraint(
            "(subject_kind IN ('story','sponsored') AND subject_id IS NULL) "
            "OR (subject_kind NOT IN ('story','sponsored') AND subject_id IS NOT NULL)",
            name="ck_editions_subject_pair",
        ),
        # A sponsored edition without a destination is a billboard with no road.
        CheckConstraint(
            "subject_kind <> 'sponsored' OR destination_url IS NOT NULL",
            name="ck_editions_sponsored_destination",
        ),
        # The three shapes the product actually queries: the public feed, a
        # publisher's own list, and "every edition about this one record".
        Index("ix_editions_feed", "status", "published_at"),
        Index("ix_editions_publisher", "publisher_id", "created_at"),
        Index("ix_editions_subject", "subject_kind", "subject_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4,
                server_default=text("gen_random_uuid()"))
    slug = Column(String(120), nullable=False, unique=True, index=True)
    publisher_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"),
                          nullable=False, index=True)

    subject_kind = Column(String(24), nullable=False)
    subject_id = Column(UUID(as_uuid=True), nullable=True)
    template_key = Column(String(40), nullable=False)
    # The editorial desk this story belongs to, when it belongs to one.
    section = Column(String(24), nullable=True, index=True)

    title = Column(String(200), nullable=False)
    summary = Column(String(400), nullable=False, default="", server_default="")
    cover_url = Column(String(500), nullable=True)
    # The plate a cover falls back to when there is no photograph, so an
    # edition without an image is still a designed object.
    cover_tone = Column(String(16), nullable=False, default="forest", server_default="forest")
    slides = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    # Only a sponsored edition carries one: where the reader is sent.
    destination_url = Column(String(500), nullable=True)

    status = Column(String(16), nullable=False, default="draft", server_default="draft")
    # Two counters, never money. They tell a publisher whether the edition was
    # opened and whether its call to action was used; nothing is inferred
    # beyond that, and neither figure ranks anything.
    opens = Column(Integer, nullable=False, default=0, server_default="0")
    taps = Column(Integer, nullable=False, default=0, server_default="0")

    created_at = Column(DateTime, nullable=False, default=utc_now, server_default=text("now()"))
    updated_at = Column(DateTime, nullable=False, default=utc_now, onupdate=utc_now,
                        server_default=text("now()"))
    published_at = Column(DateTime, nullable=True)
