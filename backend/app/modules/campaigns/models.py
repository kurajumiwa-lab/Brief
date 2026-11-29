"""Non-event marketing briefs and offers. No payment or reach guarantees."""
import uuid
from datetime import datetime
from sqlalchemy import Boolean, Column, Date, String, Text, Integer, DateTime, ForeignKey, UniqueConstraint, CheckConstraint, Index
from sqlalchemy.dialects.postgresql import JSONB, UUID
from app.database import Base


class Campaign(Base):
    __tablename__ = 'marketing_campaigns'
    __table_args__ = (CheckConstraint("budget_kes > 0", name='ck_campaign_budget'),
                      CheckConstraint("status IN ('open','closed','awarded')", name='ck_campaign_status'),
                      Index('ix_campaigns_status_created', 'status', 'created_at'))
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id = Column(UUID(as_uuid=True), ForeignKey('vendors.id', ondelete='CASCADE'), nullable=False)
    title = Column(String(160), nullable=False)
    brief = Column(Text, nullable=False)
    location = Column(String(160), nullable=False)
    requirements = Column(JSONB, nullable=False, default=dict, server_default="{}")
    deadline = Column(Date, nullable=True)
    budget_kes = Column(Integer, nullable=False)
    status = Column(String(16), nullable=False, default='open')
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class CampaignOffer(Base):
    __tablename__ = 'marketing_campaign_offers'
    __table_args__ = (UniqueConstraint('campaign_id', 'vendor_id', name='uq_campaign_offer_vendor'),
                      CheckConstraint('price_kes > 0', name='ck_campaign_offer_price'),
                      CheckConstraint("status IN ('submitted','withdrawn','accepted','needs_revision','rejected')", name='ck_campaign_offer_status'))
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    campaign_id = Column(UUID(as_uuid=True), ForeignKey('marketing_campaigns.id', ondelete='CASCADE'), nullable=False, index=True)
    vendor_id = Column(UUID(as_uuid=True), ForeignKey('vendors.id', ondelete='CASCADE'), nullable=False)
    attached_card_id = Column(UUID(as_uuid=True), ForeignKey('vendor_rate_cards.id', ondelete='SET NULL'))
    booking_consent = Column(Boolean, nullable=False, default=False, server_default='false')
    revision_note = Column(Text, nullable=False, default='', server_default='')
    version = Column(Integer, nullable=False, default=1, server_default='1')
    message = Column(Text, nullable=False)
    price_kes = Column(Integer, nullable=False)
    status = Column(String(16), nullable=False, default='submitted')
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class CampaignInvitation(Base):
    """Directed to one creator. The campaign brief itself remains member-readable."""
    __tablename__ = 'campaign_invitations'
    __table_args__ = (UniqueConstraint('campaign_id', 'creator_id', name='uq_campaign_invitee'),)
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    campaign_id = Column(UUID(as_uuid=True), ForeignKey('marketing_campaigns.id', ondelete='CASCADE'), nullable=False)
    creator_id = Column(UUID(as_uuid=True), ForeignKey('vendors.id', ondelete='CASCADE'), nullable=False, index=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)


class CreatorBooking(Base):
    """Immutable agreement. Parties are determined by the campaign and its offer.
    No balance, PSP reference, or assertion that the work has been delivered.
    """
    __tablename__ = 'creator_bookings'
    __table_args__ = (CheckConstraint('price_kes > 0', name='ck_creator_booking_price'),)
    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    campaign_id = Column(UUID(as_uuid=True), ForeignKey('marketing_campaigns.id', ondelete='CASCADE'), nullable=False, unique=True)
    offer_id = Column(UUID(as_uuid=True), ForeignKey('marketing_campaign_offers.id', ondelete='CASCADE'), nullable=False, unique=True)
    price_kes = Column(Integer, nullable=False)
    scope = Column(Text, nullable=False)
    deliverables = Column(Text, nullable=False)
    deadline = Column(Date, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
