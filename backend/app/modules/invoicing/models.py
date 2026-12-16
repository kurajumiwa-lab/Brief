"""Tax invoices for Kenyan sellers — the document, its numbering, its history.

Three ideas hold this module together:

**A number is a promise.** `invoice_serials` allocates serials per seller per
series under a row lock, so an issued invoice is gapless and unique by
construction. An issued invoice never changes again — corrections are credit
notes that name their original (the regulations require the reference), never
edits.

**Compliance is layered, and the layer is labelled.** Everything this module
writes today is a *commercial invoice, pre-fiscalisation*: every mandatory
field we can produce ourselves (PINs, serials, dated lines, rate codes,
totals). The KRA control number and QR code arrive only after transmission to
KRA (Phase 2), and the two nullable columns for them exist so the document
shape never changes when the channel lands. The product says "tax invoice"
only when `control_number` is present.

**Tax maths lives on the server.** Lines carry the rate code the seller's tax
status allows; taxable and tax amounts are computed here, half-up per line,
and stored. A client's totals are never trusted.

Timestamps follow the app's naive-UTC convention (see `modules/editions`).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database import Base

#: The tax rate codes an invoice line may carry. Semantics of `special_8`
#: and the exempt/out-of-scope split are on the VERIFY list — a tax agent
#: confirms them before Phase 2; the engine enforces the set as given.
RATE_CODES = ("standard_16", "special_8", "zero", "exempt", "out_of_scope")
RATE_PERCENT = {"standard_16": 16, "special_8": 8, "zero": 0, "exempt": 0, "out_of_scope": 0}

#: Which rate codes a seller's status may issue. A seller outside the VAT
#: net must never charge VAT on a document we generate.
VAT_STATUSES = ("vat_16", "non_vat", "out_of_scope")
RATES_BY_STATUS = {
    "vat_16": RATE_CODES,
    "non_vat": ("zero", "exempt", "out_of_scope"),
    "out_of_scope": ("out_of_scope",),
}

INVOICE_KINDS = ("sale", "credit", "debit")
#: One letter per kind: the printed series. The counter is per (seller, series).
SERIES_BY_KIND = {"sale": "A", "credit": "C", "debit": "D"}
INVOICE_STATUSES = ("draft", "issued", "void")
INVOICE_EVENTS = ("created", "issued", "voided", "credited", "exported")
CURRENCIES = ("KES",)  # UGX/TZS pricing exists in the app; invoicing is KES-only in P1.

MAX_LINES = 50


def utc_now() -> datetime:
    """Naive UTC — the convention every other timestamp in the schema uses."""
    return datetime.now(UTC).replace(tzinfo=None)


class SellerTaxProfile(Base):
    """One seller's tax identity: who invoices, under what status."""

    __tablename__ = "seller_tax_profiles"
    __table_args__ = (
        CheckConstraint(f"vat_status IN {VAT_STATUSES}", name="ck_seller_tax_vat_status"),
        CheckConstraint("kra_pin ~ '^[AP][0-9]{9}[A-Z]$'", name="ck_seller_tax_kra_pin"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4,
                server_default=text("gen_random_uuid()"))
    vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"),
                       nullable=False, unique=True, index=True)
    kra_pin = Column(String(11), nullable=False)
    registered_name = Column(String(200), nullable=False)
    address = Column(String(300), nullable=False, default="", server_default="")
    phone = Column(String(20), nullable=False, default="", server_default="")
    vat_status = Column(String(16), nullable=False, default="non_vat", server_default="non_vat")
    # The accountant's bridge (journal export) reads this mapping; P1 only
    # stores it. Shape: {"Sales": "4000", "Cash": "1000", ...}.
    account_map = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))
    created_at = Column(DateTime, nullable=False, default=utc_now, server_default=text("now()"))
    updated_at = Column(DateTime, nullable=False, default=utc_now, onupdate=utc_now,
                        server_default=text("now()"))


class InvoiceSerial(Base):
    """The next number of a series, per seller. Allocation locks this row."""

    __tablename__ = "invoice_serials"

    vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"),
                       primary_key=True)
    series = Column(String(1), primary_key=True)
    next_serial = Column(BigInteger, nullable=False, default=1, server_default=text("1"))


class Invoice(Base):
    __tablename__ = "invoices"
    __table_args__ = (
        CheckConstraint(f"kind IN {INVOICE_KINDS}", name="ck_invoices_kind"),
        CheckConstraint(f"status IN {INVOICE_STATUSES}", name="ck_invoices_status"),
        CheckConstraint("currency IN ('KES')", name="ck_invoices_currency"),
        # The series letter is the kind — printed and filed together.
        CheckConstraint(
            "(kind = 'sale' AND series = 'A') OR (kind = 'credit' AND series = 'C') "
            "OR (kind = 'debit' AND series = 'D')",
            name="ck_invoices_series_kind",
        ),
        # A credit or debit note must name its original; a sale must not.
        CheckConstraint(
            "(kind = 'sale' AND original_invoice_id IS NULL) "
            "OR (kind <> 'sale' AND original_invoice_id IS NOT NULL)",
            name="ck_invoices_original_pair",
        ),
        # A number exists only once issued; issued is forever.
        CheckConstraint(
            "(status = 'issued' AND serial IS NOT NULL AND issued_at IS NOT NULL) "
            "OR (status <> 'issued' AND serial IS NULL)",
            name="ck_invoices_serial_issued",
        ),
        Index("uq_invoices_seller_series_serial", "vendor_id", "series", "serial",
              unique=True),
        Index("ix_invoices_seller_status", "vendor_id", "status", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4,
                server_default=text("gen_random_uuid()"))
    vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"),
                       nullable=False, index=True)
    series = Column(String(1), nullable=False)
    serial = Column(BigInteger, nullable=True)
    kind = Column(String(8), nullable=False, default="sale", server_default="sale")
    original_invoice_id = Column(UUID(as_uuid=True), ForeignKey("invoices.id", ondelete="RESTRICT"),
                                 nullable=True, index=True)

    status = Column(String(8), nullable=False, default="draft", server_default="draft")
    issued_at = Column(DateTime, nullable=True)

    buyer_name = Column(String(200), nullable=False)
    buyer_pin = Column(String(11), nullable=True)
    buyer_contact = Column(String(200), nullable=False, default="", server_default="")

    currency = Column(String(3), nullable=False, default="KES", server_default="KES")
    # {rates: {code: {taxable_cents, tax_cents}}, taxable_cents, tax_cents, gross_cents}
    totals = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))

    # Phase 2 — fiscalisation fills these; until then the document is
    # labelled pre-fiscalisation wherever it is shown or printed.
    qr_payload = Column(Text, nullable=True)
    control_number = Column(String(64), nullable=True)

    source_movement_id = Column(UUID(as_uuid=True), ForeignKey("stock_movements.id", ondelete="SET NULL"),
                                nullable=True, index=True)

    created_at = Column(DateTime, nullable=False, default=utc_now, server_default=text("now()"))
    updated_at = Column(DateTime, nullable=False, default=utc_now, onupdate=utc_now,
                        server_default=text("now()"))

    lines = relationship("InvoiceLine", cascade="all, delete-orphan",
                         order_by="InvoiceLine.position", lazy="selectin")


class InvoiceLine(Base):
    __tablename__ = "invoice_lines"
    __table_args__ = (
        CheckConstraint(f"rate_code IN {RATE_CODES}", name="ck_invoice_lines_rate_code"),
        CheckConstraint("quantity > 0", name="ck_invoice_lines_quantity"),
        CheckConstraint("unit_price_cents >= 0", name="ck_invoice_lines_unit_price"),
        CheckConstraint("taxable_cents >= 0 AND tax_cents >= 0", name="ck_invoice_lines_amounts"),
        Index("ix_invoice_lines_invoice", "invoice_id", "position"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4,
                server_default=text("gen_random_uuid()"))
    invoice_id = Column(UUID(as_uuid=True), ForeignKey("invoices.id", ondelete="CASCADE"),
                        nullable=False, index=True)
    position = Column(Integer, nullable=False, default=0, server_default=text("0"))

    item_code = Column(String(64), nullable=False, default="", server_default="")
    description = Column(String(300), nullable=False)
    quantity = Column(Numeric(14, 3), nullable=False, default=1)
    unit = Column(String(24), nullable=False, default="units", server_default="units")
    unit_price_cents = Column(BigInteger, nullable=False)

    rate_code = Column(String(16), nullable=False)
    # Server-computed, stored: taxable = round(qty × unit price), tax = by rate.
    taxable_cents = Column(BigInteger, nullable=False)
    tax_cents = Column(BigInteger, nullable=False)


class InvoiceEvent(Base):
    """Append-only. The audit trail an accountant (or KRA) would want."""

    __tablename__ = "invoice_events"
    __table_args__ = (
        CheckConstraint(f"event IN {INVOICE_EVENTS}", name="ck_invoice_events_event"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4,
                server_default=text("gen_random_uuid()"))
    invoice_id = Column(UUID(as_uuid=True), ForeignKey("invoices.id", ondelete="CASCADE"),
                        nullable=False, index=True)
    event = Column(String(16), nullable=False)
    actor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="SET NULL"),
                      nullable=True)
    at = Column(DateTime, nullable=False, default=utc_now, server_default=text("now()"))
    detail = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))
