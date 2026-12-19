"""
The body's own tissues (physiology v1).

Three small tables, one per organ that needed somewhere to write:

    notes        hippocampus — private working memory on any subject
    lymph_reports lymphatic  — quality drain: advice, then flags, then resolved
    dna_alarms   immune     — a vendor raising an alarm about a customer

Everything else rides existing tissue: the nervous system classes rows in
`notifications`, and the heart circulates `market_opportunities` and
`business_requests`. The nervous column `nerve_class` lives on the
Notification model itself (see `app/models/notification.py`).
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean, CheckConstraint, Column, DateTime, ForeignKey, Index, String, Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


def _in(column: str, allowed) -> str:
    values = ", ".join(f"'{v}'" for v in allowed)
    return f"{column} IN ({values})"


class Note(Base):
    """Hippocampus: a working note pinned onto any subject in the network.

    Notes are private to the vendor who wrote them — the site remembers for
    you, the way short-term memory does, without telling anyone. `subject_type`
    is a plain string ('customer', 'request', 'listing', 'edition', ...) so new
    subjects never need a migration; `subject_id` names the row.
    """

    __tablename__ = "notes"
    __table_args__ = (
        CheckConstraint(_in("subject_type", (
            "customer", "vendor", "request", "offer", "listing", "edition",
            "order", "opportunity", "general",
        )), name="ck_notes_subject_type"),
        CheckConstraint("length(body) BETWEEN 1 AND 2000", name="ck_notes_body"),
        Index("ix_notes_owner_subject", "owner_id", "subject_type", "subject_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"),
                      nullable=False, index=True)
    subject_type = Column(String(24), nullable=False, default="general")
    subject_id = Column(UUID(as_uuid=True), nullable=True)
    body = Column(Text, nullable=False)
    pinned = Column(Boolean, nullable=False, default=False, server_default="false")

    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow,
                        onupdate=datetime.utcnow)


class LymphReport(Base):
    """Lymphatic system: one quality finding about one subject of one creator.

    Lifecycle mirrors the body: first the system *advises* (quiet, fixable),
    then it *flags* when the finding stood through a correction window and the
    creator must correct it themselves, then *resolved*. The advice text is
    specific — "your story has 3 slides and 2 opens" beats "engagement is low".
    """

    __tablename__ = "lymph_reports"
    __table_args__ = (
        CheckConstraint(_in("subject_type", ("edition", "listing", "shelf")),
                        name="ck_lymph_subject_type"),
        CheckConstraint(_in("state", ("advice", "flagged", "resolved")),
                        name="ck_lymph_state"),
        CheckConstraint(_in("signal", (
            "low_reach", "thin_story", "stale_draft", "stale_listing", "quiet_shelf",
        )), name="ck_lymph_signal"),
        UniqueConstraint("subject_type", "subject_id", "signal",
                         name="uq_lymph_subject_signal"),
        Index("ix_lymph_vendor_state", "vendor_id", "state", "updated_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"),
                       nullable=False)
    subject_type = Column(String(24), nullable=False)
    subject_id = Column(UUID(as_uuid=True), nullable=False)
    signal = Column(String(32), nullable=False)
    state = Column(String(16), nullable=False, default="advice")
    headline = Column(String(200), nullable=False)
    advice = Column(Text, nullable=False)

    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow,
                        onupdate=datetime.utcnow)
    flagged_at = Column(DateTime, nullable=True)
    resolved_at = Column(DateTime, nullable=True)


class DnaAlarm(Base):
    """DNA / immune: a vendor raising an alarm about a customer.

    The review double helix runs both ways, but the strands are asymmetric:
    the customer writes freely, the vendor is relieved of reciprocating after a
    great review — and keeps exactly one loud button, this one. An alarm is not
    a review: it is append-only, it names a reason, and it feeds the trust desk
    instead of any public score. Abuse of the alarm is itself a finding.
    """

    __tablename__ = "dna_alarms"
    __table_args__ = (
        CheckConstraint(_in("reason_key", (
            "non_payment", "abuse", "fraud_concern", "no_show", "other",
        )), name="ck_dna_alarm_reason"),
        CheckConstraint(_in("status", ("raised", "reviewed", "cleared")),
                        name="ck_dna_alarm_status"),
        CheckConstraint("vendor_id <> subject_vendor_id", name="ck_dna_alarm_self"),
        Index("ix_dna_alarm_subject", "subject_vendor_id", "status"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"),
                       nullable=False)
    subject_vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"),
                               nullable=False)
    reason_key = Column(String(40), nullable=False)
    detail = Column(Text, nullable=True)
    status = Column(String(16), nullable=False, default="raised")

    created_at = Column(DateTime, nullable=False, default=datetime.utcnow)
