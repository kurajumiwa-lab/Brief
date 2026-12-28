"""
The digestive system's tissues (Reader's Digest study, `docs/readers-digest-study.md`).

Ingest → condense with fidelity → absorb → distribute. Four tables:

    digest_items      what the pipeline produces: daily briefs, Business Power
                      quizzes, and Brief Editions (condensed long-form reads)
    digest_progress   who answered what — real learning bookkeeping, never
                      shown as a counter until it exists
    story_submissions the paid-by-points submission desk: trader stories in,
                      editorial status out, rewards recorded
    (sources)         provenance lives on the items themselves (source_name,
                      source_url) — the digest never pretends to be the source
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean, CheckConstraint, Column, DateTime, Date, ForeignKey, Integer,
    Index, String, Text, UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


def _in(column: str, allowed) -> str:
    values = ", ".join(f"'{v}'" for v in allowed)
    return f"{column} IN ({values})"


class DigestItem(Base):
    """One piece of digested knowledge.

    kind:
        brief         a brief a day — one useful business fact, in a card
        quiz          Business Power — one question, four options, one truth
        brief_edition condensed long-form (an eTIMS guide, a market essay),
                      read in full at /digest/:id
    Every row carries its source: `source_name` is required, `source_url` when
    the source has one. The three-part editorial test (`content.py`) gates
    publication: quotable, applicable, of lasting interest.
    """

    __tablename__ = "digest_items"
    __table_args__ = (
        CheckConstraint(_in("kind", ("brief", "quiz", "brief_edition")),
                        name="ck_digest_item_kind"),
        CheckConstraint(_in("topic", ("tax", "money", "trade", "growth", "market", "trust")),
                        name="ck_digest_item_topic"),
        CheckConstraint(_in("status", ("draft", "published", "retired")),
                        name="ck_digest_item_status"),
        CheckConstraint("length(title) BETWEEN 8 AND 160", name="ck_digest_item_title"),
        CheckConstraint(
            "(kind = 'quiz' AND question IS NOT NULL AND jsonb_array_length(options) BETWEEN 2 AND 6 "
            "AND answer_index >= 0 AND answer_index < jsonb_array_length(options)) "
            "OR (kind <> 'quiz' AND question IS NULL)",
            name="ck_digest_item_quiz_shape",
        ),
        Index("ix_digest_item_daily", "kind", "status", "publish_on"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kind = Column(String(16), nullable=False)
    topic = Column(String(12), nullable=False, default="trade")
    status = Column(String(12), nullable=False, default="draft")
    publish_on = Column(Date, nullable=True)          # the day this serves; NULL = queued

    title = Column(String(160), nullable=False)
    body = Column(Text, nullable=False)               # brief: ≤1200; brief_edition: ≤6000
    question = Column(Text, nullable=True)            # quiz only
    options = Column(JSONB, nullable=True)            # quiz only: list of strings
    answer_index = Column(Integer, nullable=True)     # quiz only
    explanation = Column(Text, nullable=True)         # quiz only — the nutrient

    source_name = Column(String(120), nullable=False)
    source_url = Column(String(500), nullable=True)

    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow,
                        onupdate=datetime.utcnow)


class DigestSource(Base):
    """The ingest queue: a source waiting to be digested.

    The pipeline's honest input — raw source text with its name and URL. The
    autonomic sweep (`body/digest.py`) condenses each queued source, gates it
    on the three-part test, and stamps `digested_at`. Sources are how the
    digest stays sourced: nothing enters `digest_items` without provenance.
    """

    __tablename__ = "digest_sources"
    __table_args__ = (
        CheckConstraint(_in("kind", ("brief", "quiz", "brief_edition")),
                        name="ck_digest_source_kind"),
        CheckConstraint("length(source_text) BETWEEN 40 AND 20000", name="ck_digest_source_text"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source_name = Column(String(120), nullable=False)
    source_url = Column(String(500), nullable=True)
    source_text = Column(Text, nullable=False)
    kind = Column(String(16), nullable=False, default="brief")
    topic = Column(String(12), nullable=False, default="trade")
    title = Column(String(160), nullable=True)
    publish = Column(Boolean, nullable=False, default=False, server_default="false")
    digested_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class DigestProgress(Base):
    """Hippocampus bookkeeping for Business Power: one row per vendor per item."""

    __tablename__ = "digest_progress"
    __table_args__ = (
        UniqueConstraint("vendor_id", "item_id", name="uq_digest_progress"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"),
                       nullable=False, index=True)
    item_id = Column(UUID(as_uuid=True), ForeignKey("digest_items.id", ondelete="CASCADE"),
                     nullable=False, index=True)
    answered_correctly = Column(Boolean, nullable=False, default=False)
    answered_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class StorySubmission(Base):
    """The submission desk: a trader's story, the desk's verdict, the reward.

    The Reader's Digest paid its contributors ($100 a true story). The platform
    holds no money, so the reward here is points + the byline + the desk —
    recorded honestly on the row and announced by real notification. The
    editor (an operator) moves the status; the creator can always see their
    own queue.
    """

    __tablename__ = "story_submissions"
    __table_args__ = (
        CheckConstraint(_in("status", ("received", "in_review", "accepted", "published", "declined")),
                        name="ck_story_submission_status"),
        CheckConstraint(_in("desk", (
            "enterprise", "ideas", "experiences", "neighbourhoods", "networking-kitchen",
        )), name="ck_story_submission_desk"),
        # The digest API still requires 40–4000 characters. Magazine reviews
        # reuse this reward record with the full publication text, so the
        # database constraint only guarantees a nonempty submission body.
        CheckConstraint("length(btrim(body)) > 0", name="ck_story_submission_body"),
        CheckConstraint("reward_points >= 0", name="ck_story_submission_reward"),
        UniqueConstraint("published_edition_id", name="uq_story_submission_published_edition"),
        Index("ix_story_submission_author", "vendor_id", "status"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"),
                       nullable=False)
    desk = Column(String(24), nullable=False)
    title = Column(String(160), nullable=False)
    body = Column(Text, nullable=False)
    status = Column(String(16), nullable=False, default="received")
    reward_points = Column(Integer, nullable=False, default=0)
    editor_note = Column(Text, nullable=True)
    published_edition_id = Column(UUID(as_uuid=True), nullable=True)

    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow,
                        onupdate=datetime.utcnow)
