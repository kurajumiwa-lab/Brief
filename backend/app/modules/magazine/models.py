"""Persistent magazine relationships, kept separate from trade and social graphs.

The words and pictures still live on ``editions``. These tables only answer
questions the Editions engine did not need to answer before: which comic
series an episode belongs to, who follows a creator, which member saved or
commented on a publication, and who may review or feature editorial work.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base

EDITORIAL_ROLES = (
    "contributor",
    "verified_creator",
    "editor",
    "editorial_admin",
    "platform_admin",
)


class MagazineComicSeries(Base):
    __tablename__ = "magazine_comic_series"
    __table_args__ = (
        CheckConstraint("status IN ('draft','published','removed')", name="ck_magazine_comic_series_status"),
        Index("ix_magazine_comic_series_creator", "creator_id", "status"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    creator_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    slug = Column(String(120), nullable=False, unique=True, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=False, default="", server_default="")
    cover_url = Column(String(500), nullable=True)
    status = Column(String(16), nullable=False, default="draft", server_default="draft")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    updated_at = Column(
        DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow,
        server_default=text("now()"),
    )


class MagazineCreatorProfile(Base):
    __tablename__ = "magazine_creator_profiles"

    vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), primary_key=True
    )
    display_name = Column(String(120), nullable=True)
    biography = Column(Text, nullable=False, default="", server_default="")
    avatar_url = Column(String(500), nullable=True)
    contributor_category = Column(String(40), nullable=False, default="writer", server_default="writer")
    is_listed = Column(Boolean, nullable=False, default=False, server_default="false")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    updated_at = Column(
        DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow,
        server_default=text("now()"),
    )


class MagazineCreatorFollow(Base):
    __tablename__ = "magazine_creator_follows"
    __table_args__ = (
        UniqueConstraint("follower_id", "creator_id", name="uq_magazine_creator_follow"),
        CheckConstraint("follower_id <> creator_id", name="ck_magazine_creator_follow_self"),
        Index("ix_magazine_creator_follows_creator", "creator_id", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    follower_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    creator_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))


class MagazineReaction(Base):
    """One like or one bookmark per member per publication."""

    __tablename__ = "magazine_reactions"
    __table_args__ = (
        UniqueConstraint("edition_id", "account_id", "kind", name="uq_magazine_reaction"),
        CheckConstraint("kind IN ('like','bookmark')", name="ck_magazine_reaction_kind"),
        Index("ix_magazine_reactions_edition", "edition_id", "kind"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    edition_id = Column(
        UUID(as_uuid=True), ForeignKey("editions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    account_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind = Column(String(16), nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))


class MagazineComment(Base):
    __tablename__ = "magazine_comments"
    __table_args__ = (
        CheckConstraint("status IN ('published','hidden','removed')", name="ck_magazine_comment_status"),
        CheckConstraint("length(btrim(body)) > 0", name="ck_magazine_comment_body"),
        Index("ix_magazine_comments_edition", "edition_id", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    edition_id = Column(
        UUID(as_uuid=True), ForeignKey("editions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    account_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    body = Column(Text, nullable=False)
    status = Column(String(16), nullable=False, default="published", server_default="published")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))


class MagazineReport(Base):
    """A reader's private report, with an administrator-only resolution queue."""

    __tablename__ = "magazine_reports"
    __table_args__ = (
        CheckConstraint("status IN ('open','resolved','dismissed')", name="ck_magazine_report_status"),
        CheckConstraint(
            "reason IN ('copyright','plagiarism','defamation','harassment','hate_speech','impersonation','image_permission','other')",
            name="ck_magazine_report_reason",
        ),
        Index("ix_magazine_reports_edition", "edition_id", "status", "created_at"),
        Index("ix_magazine_reports_reporter", "reporter_id", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    edition_id = Column(
        UUID(as_uuid=True), ForeignKey("editions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reporter_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False, index=True
    )
    reason = Column(String(40), nullable=False)
    details = Column(Text, nullable=False, default="", server_default="")
    status = Column(String(16), nullable=False, default="open", server_default="open")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    resolved_by = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True
    )
    resolution_note = Column(Text, nullable=True)
    resolved_at = Column(DateTime, nullable=True)


class MagazineRevision(Base):
    """An append-only editorial audit trail; snapshots are private to staff."""

    __tablename__ = "magazine_revisions"
    __table_args__ = (Index("ix_magazine_revisions_edition", "edition_id", "created_at"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    edition_id = Column(
        UUID(as_uuid=True), ForeignKey("editions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    actor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True
    )
    action = Column(String(24), nullable=False)
    note = Column(Text, nullable=True)
    snapshot = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))


class MagazineEditorialRole(Base):
    """A durable, explicit grant. Reader and contributor are implicit member roles."""

    __tablename__ = "magazine_editorial_roles"
    __table_args__ = (
        CheckConstraint(
            "role IN ('contributor','verified_creator','editor','editorial_admin','platform_admin')",
            name="ck_magazine_editorial_role",
        ),
    )

    vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), primary_key=True
    )
    role = Column(String(24), nullable=False)
    granted_by = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True
    )
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
