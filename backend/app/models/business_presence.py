"""The assisted onboarding edge — a business presence before an account.

THE PRINCIPLE (2026-12-24, the person's own words): "a trader should not need
digital expertise to become digitally visible", and "never make the trader
complete tomorrow's work today". So a presence is created with the least a
neighbour knows about a shop — its trading name, who to ask for, where it is —
and nothing else is demanded. The record then carries the whole journey:

    submit → a pending presence with a shareable page (the same URL forever)
    claim  → the trader proves the handed-over claim link; ownership recorded
    verify → that claim IS the ownership check; the deeper paperwork ladder is
             the existing standing passport, linked, never demanded up front
    publish → the claim creates the REAL business page under the claimer's
             account — this staging row converges, it never becomes a second,
             disconnected business record

Private by construction: `contact_name` and `contact_phone` exist only so the
claim link can reach the right person. No public payload may ever carry them,
and nothing is stored without `consent_at` — the moment the submitter attested
the named person agreed to be contacted about this page.
"""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, ForeignKey, Index, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.database import Base


PRESENCE_STATUSES = ("submitted", "claimed", "withdrawn")


class BusinessPresence(Base):
    __tablename__ = "business_presences"
    __table_args__ = (
        Index("ix_business_presences_status", "status", "created_at"),
        Index("ix_business_presences_helper", "submitted_by_vendor_id", "created_at"),
        CheckConstraint("status IN ('submitted','claimed','withdrawn')", name="ck_business_presences_status"),
        CheckConstraint("char_length(trading_name) BETWEEN 2 AND 200", name="ck_business_presences_name"),
        CheckConstraint("char_length(handle) BETWEEN 2 AND 120", name="ck_business_presences_handle"),
        # Consent is not optional. A row without it cannot exist.
        CheckConstraint("consent_at IS NOT NULL", name="ck_business_presences_consent"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    # The public identity of the pending page. Reserved at submit time and
    # kept forever: the link shared on WhatsApp today must open the claimed
    # page next month. Unique against business_pages.handle at submit.
    handle = Column(String(120), unique=True, nullable=False, index=True)
    trading_name = Column(String(200), nullable=False)
    category = Column(String(100), nullable=True)
    area = Column(String(240), nullable=True)          # "Kondele, Kisumu" — the line a neighbour says
    description = Column(Text, nullable=True)
    photo_url = Column(String(500), nullable=True)

    # PRIVATE — for delivering the claim, never for publication.
    contact_name = Column(String(160), nullable=False)
    contact_phone = Column(String(30), nullable=False)
    consent_at = Column(DateTime, nullable=False)
    consent_version = Column(String(40), nullable=False, default="2026-12-presence-v1")

    status = Column(String(16), nullable=False, default="submitted", server_default="submitted")

    # Who opened the door. `self` (or no account) vs an accountable helper:
    # a patron, an organiser, a verified member (field representative), or a
    # plain member — resolved server-side from real records, never claimed.
    submitted_by_vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True)
    helper_role = Column(String(24), nullable=False, default="self", server_default="self")

    # The claim: a random link, stored only as its hash; the raw token is
    # shown once, to the submitter, to hand over. Possession of the link IS
    # the ownership check — `verification_basis` says so in words.
    claim_token_hash = Column(String(128), unique=True, nullable=False)
    claimed_by_vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True)
    verification_basis = Column(String(40), nullable=True)   # "claim_link"

    # The converged record: the real business page this presence became.
    page_id = Column(UUID(as_uuid=True), ForeignKey("business_pages.id", ondelete="SET NULL"), nullable=True)

    # The journey, as facts a person can see and a count can be built on.
    submitted_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    claimed_at = Column(DateTime, nullable=True)
    verified_at = Column(DateTime, nullable=True)      # ownership, at claim time
    published_at = Column(DateTime, nullable=True)     # the real page listed

    # A dispute pauses claiming and is said out loud on the public page.
    disputed_at = Column(DateTime, nullable=True)
    claim_paused = Column(Boolean, nullable=False, default=False, server_default="false")

    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)

    page = relationship("BusinessPage", lazy="noload")


class PresenceDispute(Base):
    """"This is my business" — recorded, never silently swallowed.

    Open disputes pause the claim button and mark the public page honestly.
    Resolution belongs to the same verifier desk the standing passport uses
    (settings.is_verifier) — a role that is a setting, not a database grant.
    """

    __tablename__ = "presence_disputes"
    __table_args__ = (
        Index("ix_presence_disputes_presence", "presence_id", "status"),
        CheckConstraint("status IN ('open','resolved','rejected')", name="ck_presence_disputes_status"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    presence_id = Column(UUID(as_uuid=True), ForeignKey("business_presences.id", ondelete="CASCADE"), nullable=False)
    reporter_name = Column(String(160), nullable=False)
    reporter_contact = Column(String(160), nullable=False)   # PRIVATE
    reason = Column(Text, nullable=False)
    status = Column(String(16), nullable=False, default="open", server_default="open")
    resolution_note = Column(Text, nullable=True)
    resolved_by = Column(String(100), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)

    presence = relationship("BusinessPresence", lazy="noload")
