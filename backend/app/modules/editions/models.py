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
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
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

# Wasta Magazine is a presentation layer over the same Edition records. These
# values deliberately live beside the edition schema: an existing story keeps
# its row, slug, slides and publisher when it joins the magazine.
MAGAZINE_DEPARTMENTS = (
    "stories", "business", "culture", "african_voices", "technology", "lifestyle",
    "satire", "comics", "cartoons", "opinion", "photo_video",
)
# Articles may choose an editorial desk. The other formats keep their fixed
# desk so a comic can never be relabelled as, for example, a business report.
ARTICLE_DEPARTMENTS = (
    "stories", "business", "culture", "african_voices", "technology", "lifestyle",
)
MAGAZINE_FORMATS = (
    "article", "satire", "comic", "cartoon", "opinion", "photo_story", "video_story",
)
PUBLICATION_PATHS = ("community", "editorial", "featured")
REVIEW_STATUSES = (
    "not_submitted", "received", "in_review", "approved", "rejected", "published",
)
IMAGE_PERMISSIONS = (
    "not_applicable", "creator_owned", "licensed", "uploaded", "permission_pending",
)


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
        CheckConstraint(
            f"format IS NULL OR format IN {MAGAZINE_FORMATS}",
            name="ck_editions_format",
        ),
        CheckConstraint(
            f"department IS NULL OR department IN {MAGAZINE_DEPARTMENTS}",
            name="ck_editions_department",
        ),
        CheckConstraint(
            f"publication_path IN {PUBLICATION_PATHS}",
            name="ck_editions_publication_path",
        ),
        CheckConstraint(
            f"review_status IN {REVIEW_STATUSES}",
            name="ck_editions_review_status",
        ),
        CheckConstraint(
            f"image_permission IN {IMAGE_PERMISSIONS}",
            name="ck_editions_image_permission",
        ),
        CheckConstraint(
            "episode_number IS NULL OR episode_number > 0",
            name="ck_editions_episode_number",
        ),
        # NULL series/episode pairs remain ordinary standalone comics. Within
        # one series, PostgreSQL enforces one row per reading position.
        UniqueConstraint(
            "comic_series_id", "episode_number", name="uq_editions_comic_episode"
        ),
        # The three shapes the product actually queries: the public feed, a
        # publisher's own list, and "every edition about this one record".
        Index("ix_editions_feed", "status", "published_at"),
        Index("ix_editions_publisher", "publisher_id", "created_at"),
        Index("ix_editions_subject", "subject_kind", "subject_id"),
        Index("ix_editions_magazine", "department", "status", "published_at"),
        Index("ix_editions_magazine_featured", "featured", "published_at"),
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

    # Wasta Magazine metadata. NULL on a legacy attached edition means it is
    # still an Editions promotion, not a magazine department. Standalone
    # stories are backfilled to article/stories by migration 0111.
    format = Column(String(24), nullable=True)
    department = Column(String(24), nullable=True)
    publication_path = Column(
        String(24), nullable=False, default="community", server_default="community"
    )
    review_status = Column(
        String(24), nullable=False, default="not_submitted", server_default="not_submitted"
    )
    featured = Column(Boolean, nullable=False, default=False, server_default="false")
    scheduled_for = Column(DateTime, nullable=True)
    editorial_note = Column(Text, nullable=True)
    attribution = Column(String(240), nullable=True)
    image_permission = Column(
        String(40), nullable=False, default="not_applicable", server_default="not_applicable"
    )
    rights_confirmed = Column(Boolean, nullable=False, default=False, server_default="false")
    tags = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    comic_series_id = Column(
        UUID(as_uuid=True),
        ForeignKey("magazine_comic_series.id", ondelete="SET NULL"),
        nullable=True,
    )
    episode_number = Column(Integer, nullable=True)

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
