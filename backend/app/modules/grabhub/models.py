"""Merchant-reported outcomes. No wallet, PSP settlement, points or trust events."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


def utc_now():
    # The existing Postgres ledger convention is timestamp without time zone, in UTC.
    return datetime.now(UTC).replace(tzinfo=None)


class GrabOffer(Base):
    __tablename__ = 'grabhub_offers'
    __table_args__ = (
        CheckConstraint("goal IN ('sale','new_customer')", name='ck_grab_goal'),
        CheckConstraint('reward_kes > 0 AND reward_kes < price_kes', name='ck_grab_prices'),
        CheckConstraint('places BETWEEN 1 AND 100', name='ck_grab_places'),
        UniqueConstraint('id', 'merchant_id', name='uq_grab_offer_merchant'),
        Index('ix_grab_merchant_created', 'merchant_id', 'created_at'),
    )
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    merchant_id = Column(UUID(as_uuid=True), ForeignKey('vendors.id', ondelete='CASCADE'), nullable=False)
    title = Column(String(120), nullable=False)
    area = Column(String(100), nullable=False)
    instructions = Column(String(600), nullable=False)
    goal = Column(String(16), nullable=False)
    price_kes = Column(Integer, nullable=False)
    reward_kes = Column(Integer, nullable=False)
    places = Column(Integer, nullable=False)
    created_at = Column(DateTime, nullable=False, default=utc_now)
    expires_at = Column(DateTime, nullable=False)
    closed_at = Column(DateTime)


class GrabLink(Base):
    __tablename__ = 'grabhub_links'
    __table_args__ = (
        UniqueConstraint('offer_id', 'partner_id', name='uq_grab_offer_partner'),
        UniqueConstraint('code', 'offer_id', name='uq_grab_link_offer'),
    )
    code = Column(String(10), primary_key=True)
    offer_id = Column(UUID(as_uuid=True), ForeignKey('grabhub_offers.id', ondelete='CASCADE'), nullable=False)
    partner_id = Column(
        UUID(as_uuid=True), ForeignKey('vendors.id', ondelete='CASCADE'), nullable=False, index=True
    )
    retired_at = Column(DateTime)


class GrabResult(Base):
    __tablename__ = 'grabhub_results'
    __table_args__ = (
        # A merchant's ticket can never be reused on a different offer or by
        # a different referrer. Keep even reversed tickets for retry safety.
        UniqueConstraint('merchant_id', 'order_no', name='uq_grab_merchant_ticket'),
        ForeignKeyConstraint(
            ['offer_id', 'merchant_id'],
            ['grabhub_offers.id', 'grabhub_offers.merchant_id'],
            ondelete='CASCADE',
        ),
        ForeignKeyConstraint(
            ['code', 'offer_id'], ['grabhub_links.code', 'grabhub_links.offer_id'], ondelete='CASCADE'
        ),
        CheckConstraint(
            'order_no BETWEEN 1 AND 9999999 AND (customer_no IS NULL OR customer_no BETWEEN 1 AND 9999999)',
            name='ck_grab_book_numbers',
        ),
        CheckConstraint(
            "(reversed_at IS NULL AND reason IS NULL) OR (reversed_at IS NOT NULL AND reason IS NOT NULL AND reason IN ('refund','correction'))",
            name='ck_grab_reversal',
        ),
        Index('ix_grab_customer', 'merchant_id', 'customer_no'),
        Index('ix_grab_offer_result', 'offer_id', 'reversed_at'),
        Index('ix_grab_link_result', 'code', 'reversed_at'),
    )
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    merchant_id = Column(UUID(as_uuid=True), nullable=False)
    offer_id = Column(UUID(as_uuid=True), nullable=False)
    code = Column(String(10), nullable=False)
    order_no = Column(Integer, nullable=False)
    # A walk-in sale needs only an order number. Acquisitions require a stable shop customer number.
    customer_no = Column(Integer)
    created_at = Column(DateTime, nullable=False, default=utc_now)
    reversed_at = Column(DateTime)
    reason = Column(String(12))
