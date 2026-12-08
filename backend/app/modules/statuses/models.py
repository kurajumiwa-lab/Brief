"""Business follows and shop statuses.

A follow is business → business. A status is a shop's short-lived broadcast:
an offer, a reminder, a pinned price, or what is on the shelf. It is public —
a stranger reads it — and it ends when the seller said it would, unless it is
pinned, in which case it stays on the shop's page.

Who a status reached is recorded so the author, and only the author, can see
it: a member by their account, a customer by a hash of the device key the
review system already uses. A customer's name is never stored.
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, Numeric, SmallInteger, String, Text,
    UniqueConstraint, text,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class BusinessFollow(Base):
    __tablename__ = "business_follows"
    __table_args__ = (
        UniqueConstraint("follower_id", "followed_id", name="uq_business_follow_pair"),
        CheckConstraint("follower_id <> followed_id", name="ck_business_follow_not_self"),
        Index("ix_business_follows_followed", "followed_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    follower_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE",
                                                         name="business_follows_follower_id_fkey"),
                         nullable=False, index=True)
    followed_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE",
                                                        name="business_follows_followed_id_fkey"), nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))


class BusinessStatus(Base):
    """One broadcast. `kind` is what it carries (text, a photo, a video);
    `purpose` is what it is for (an offer, a reminder, a price, merch)."""

    __tablename__ = "business_statuses"
    __table_args__ = (
        CheckConstraint("kind IN ('text', 'photo', 'video')", name="ck_business_status_kind"),
        CheckConstraint("body IS NULL OR char_length(body) <= 500", name="ck_business_status_body"),
        CheckConstraint("purpose IN ('note','offer','reminder','price','merch')", name="ck_business_status_purpose"),
        CheckConstraint("price_amount IS NULL OR price_amount >= 0", name="ck_business_status_price"),
        CheckConstraint("price_currency IS NULL OR price_currency IN ('KES','UGX','TZS')",
                        name="ck_business_status_currency"),
        CheckConstraint("was_amount IS NULL OR (price_amount IS NOT NULL AND was_amount > price_amount)",
                        name="ck_business_status_was"),
        CheckConstraint("discount_percent IS NULL OR (discount_percent BETWEEN 1 AND 90)",
                        name="ck_business_status_discount"),
        CheckConstraint("stock_item_id IS NULL OR listing_id IS NULL", name="ck_business_status_one_product"),
        CheckConstraint("view_count >= 0 AND tap_count >= 0", name="ck_business_status_reach"),
        Index("ix_business_statuses_vendor_created", "vendor_id", "created_at"),
        Index("ix_business_statuses_expires", "expires_at"),
        Index("ix_business_statuses_pinned", "vendor_id", "pinned_at"),
        Index("ix_business_statuses_stock_item", "stock_item_id"),
        Index("ix_business_statuses_listing", "listing_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE",
                                                      name="business_statuses_vendor_id_fkey"),
                       nullable=False, index=True)
    kind = Column(String(10), nullable=False, default="text")
    body = Column(Text, nullable=True)
    media_url = Column(String(600), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    expires_at = Column(DateTime, nullable=False)
    removed_at = Column(DateTime, nullable=True)

    # ── what it is for, and the facts a buyer reads at a glance ──
    purpose = Column(String(16), nullable=False, default="note", server_default="note")
    price_amount = Column(Numeric(12, 2), nullable=True)
    price_currency = Column(String(3), nullable=True)
    #: The price it was, when this is a drop. Only ever with a price.
    was_amount = Column(Numeric(12, 2), nullable=True)
    discount_percent = Column(SmallInteger, nullable=True)

    # ── the product it is about, when it is about one. Never both. ──
    stock_item_id = Column(UUID(as_uuid=True), ForeignKey("stock_items.id", ondelete="SET NULL",
                                                          name="business_statuses_stock_item_id_fkey"), nullable=True)
    listing_id = Column(UUID(as_uuid=True), ForeignKey("commercial_listings.id", ondelete="SET NULL",
                                                       name="business_statuses_listing_id_fkey"), nullable=True)

    # ── the seller's own stamps ──
    #: Set when the seller pins the status to the shop's page. A pinned status
    #: outlives its expiry; nothing else does.
    pinned_at = Column(DateTime, nullable=True)
    #: Set when the seller says the product ran out. It is never deleted.
    out_of_stock_at = Column(DateTime, nullable=True)

    # ── reach, kept as counters so a shop reads its own numbers cheaply ──
    view_count = Column(Integer, nullable=False, default=0, server_default="0")
    tap_count = Column(Integer, nullable=False, default=0, server_default="0")


class StatusView(Base):
    """A member saw a status. One row per member per status, ever."""

    __tablename__ = "status_views"
    __table_args__ = (
        UniqueConstraint("status_id", "viewer_id", name="uq_status_view_pair"),
        Index("ix_status_views_viewer", "viewer_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    status_id = Column(UUID(as_uuid=True), ForeignKey("business_statuses.id", ondelete="CASCADE",
                                                      name="status_views_status_id_fkey"), nullable=False, index=True)
    viewer_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE",
                                                      name="status_views_viewer_id_fkey"), nullable=False)
    viewed_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))


class StatusTouch(Base):
    """A tap on a status, or a view by a customer with no account.

    A member is identified by their account; a customer by a hash of the
    device key. Exactly one of the two is ever set, and the database enforces
    that, so a row can never be attributed to both or to neither.
    """

    __tablename__ = "status_touches"
    __table_args__ = (
        CheckConstraint("kind IN ('view', 'tap')", name="ck_status_touch_kind"),
        CheckConstraint("(viewer_id IS NOT NULL) <> (device_key_hash IS NOT NULL)",
                        name="ck_status_touch_one_identity"),
        Index("uq_status_touch_viewer", "status_id", "kind", "viewer_id", unique=True,
              postgresql_where=text("viewer_id IS NOT NULL")),
        Index("uq_status_touch_device", "status_id", "kind", "device_key_hash", unique=True,
              postgresql_where=text("device_key_hash IS NOT NULL")),
        Index("ix_status_touches_status", "status_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    status_id = Column(UUID(as_uuid=True), ForeignKey("business_statuses.id", ondelete="CASCADE",
                                                      name="status_touches_status_id_fkey"), nullable=False)
    kind = Column(String(8), nullable=False)
    viewer_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE",
                                                      name="status_touches_viewer_id_fkey"), nullable=True)
    device_key_hash = Column(String(64), nullable=True)
    at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
