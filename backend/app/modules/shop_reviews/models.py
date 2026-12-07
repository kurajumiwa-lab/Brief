"""A member's review of a shop.

MarketTrust already lets a customer with a till code rate a checked shop, and
a member rate a branch. This is the cheap one: any member, any shop, one to
five stars and a sentence. It is what a listing shows and what earns a shop
priority, so it is kept beside the reviews that already exist rather than
replacing them.
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint, Column, DateTime, ForeignKey, Index, SmallInteger, String, Text, UniqueConstraint, text,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class ShopReview(Base):
    __tablename__ = "shop_reviews"
    __table_args__ = (
        UniqueConstraint("shop_vendor_id", "reviewer_vendor_id", name="uq_shop_review_pair"),
        CheckConstraint("rating BETWEEN 1 AND 5", name="ck_shop_review_rating"),
        CheckConstraint("comment IS NULL OR char_length(comment) <= 1000", name="ck_shop_review_comment"),
        CheckConstraint("shop_vendor_id <> reviewer_vendor_id", name="ck_shop_review_not_self"),
        CheckConstraint("status IN ('published', 'removed')", name="ck_shop_review_status"),
        Index("ix_shop_reviews_shop", "shop_vendor_id", "status", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    shop_vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE",
                                                           name="shop_reviews_shop_vendor_id_fkey"), nullable=False)
    reviewer_vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE",
                                                               name="shop_reviews_reviewer_vendor_id_fkey"),
                                nullable=False)
    rating = Column(SmallInteger, nullable=False)
    comment = Column(Text, nullable=True)
    status = Column(String(12), nullable=False, default="published", server_default="published")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow,
                        server_default=text("now()"))
