"""Tax invoices for Kenyan sellers: profiles, gapless serials, invoice lines, events.

Tables (design in `docs/kra-invoicing-and-journal-export-brief.md`, §5):

- ``seller_tax_profiles`` — KRA PIN, registered name, VAT status, and the
  accountant's account_map (read by journal export, Phase 1.5).
- ``invoice_serials`` — one counter row per (seller, series); allocation locks
  it, which is what makes issued numbers gapless and duplicate-proof.
- ``invoices`` — the document. ``qr_payload``/``control_number`` stay NULL
  until KRA's channel returns them (Phase 2); until then every rendered
  document is labelled pre-fiscalisation.
- ``invoice_lines`` — stored, server-computed taxable/tax cents per line.
- ``invoice_events`` — append-only audit trail.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0102_invoicing"
down_revision = "0101_editions_sections"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "seller_tax_profiles",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True,
                  server_default=sa.text("gen_random_uuid()")),
        sa.Column("vendor_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kra_pin", sa.String(11), nullable=False),
        sa.Column("registered_name", sa.String(200), nullable=False),
        sa.Column("address", sa.String(300), nullable=False, server_default=""),
        sa.Column("phone", sa.String(20), nullable=False, server_default=""),
        sa.Column("vat_status", sa.String(16), nullable=False, server_default="non_vat"),
        sa.Column("account_map", postgresql.JSONB, nullable=False,
                  server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("vat_status IN ('vat_16','non_vat','out_of_scope')",
                           name="ck_seller_tax_vat_status"),
        sa.CheckConstraint("kra_pin ~ '^[AP][0-9]{9}[A-Z]$'", name="ck_seller_tax_kra_pin"),
    )
    op.create_index("ix_seller_tax_profiles_vendor", "seller_tax_profiles", ["vendor_id"],
                    unique=True)

    op.create_table(
        "invoice_serials",
        sa.Column("vendor_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("vendors.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("series", sa.String(1), primary_key=True),
        sa.Column("next_serial", sa.BigInteger, nullable=False, server_default=sa.text("1")),
    )

    op.create_table(
        "invoices",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True,
                  server_default=sa.text("gen_random_uuid()")),
        sa.Column("vendor_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("series", sa.String(1), nullable=False),
        sa.Column("serial", sa.BigInteger, nullable=True),
        sa.Column("kind", sa.String(8), nullable=False, server_default="sale"),
        sa.Column("original_invoice_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("invoices.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("status", sa.String(8), nullable=False, server_default="draft"),
        sa.Column("issued_at", sa.DateTime, nullable=True),
        sa.Column("buyer_name", sa.String(200), nullable=False),
        sa.Column("buyer_pin", sa.String(11), nullable=True),
        sa.Column("buyer_contact", sa.String(200), nullable=False, server_default=""),
        sa.Column("currency", sa.String(3), nullable=False, server_default="KES"),
        sa.Column("totals", postgresql.JSONB, nullable=False,
                  server_default=sa.text("'{}'::jsonb")),
        sa.Column("qr_payload", sa.Text, nullable=True),
        sa.Column("control_number", sa.String(64), nullable=True),
        sa.Column("source_movement_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("stock_movements.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("kind IN ('sale','credit','debit')", name="ck_invoices_kind"),
        sa.CheckConstraint("status IN ('draft','issued','void')", name="ck_invoices_status"),
        sa.CheckConstraint("currency IN ('KES')", name="ck_invoices_currency"),
        sa.CheckConstraint(
            "(kind = 'sale' AND series = 'A') OR (kind = 'credit' AND series = 'C') "
            "OR (kind = 'debit' AND series = 'D')", name="ck_invoices_series_kind"),
        sa.CheckConstraint(
            "(kind = 'sale' AND original_invoice_id IS NULL) "
            "OR (kind <> 'sale' AND original_invoice_id IS NOT NULL)",
            name="ck_invoices_original_pair"),
        sa.CheckConstraint(
            "(status = 'issued' AND serial IS NOT NULL AND issued_at IS NOT NULL) "
            "OR (status <> 'issued' AND serial IS NULL)", name="ck_invoices_serial_issued"),
    )
    op.create_index("uq_invoices_seller_series_serial", "invoices",
                    ["vendor_id", "series", "serial"], unique=True)
    op.create_index("ix_invoices_seller_status", "invoices",
                    ["vendor_id", "status", "created_at"])
    op.create_index("ix_invoices_original", "invoices", ["original_invoice_id"])
    op.create_index("ix_invoices_source_movement", "invoices", ["source_movement_id"])

    op.create_table(
        "invoice_lines",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True,
                  server_default=sa.text("gen_random_uuid()")),
        sa.Column("invoice_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("position", sa.Integer, nullable=False, server_default=sa.text("0")),
        sa.Column("item_code", sa.String(64), nullable=False, server_default=""),
        sa.Column("description", sa.String(300), nullable=False),
        sa.Column("quantity", sa.Numeric(14, 3), nullable=False, server_default="1"),
        sa.Column("unit", sa.String(24), nullable=False, server_default="units"),
        sa.Column("unit_price_cents", sa.BigInteger, nullable=False),
        sa.Column("rate_code", sa.String(16), nullable=False),
        sa.Column("taxable_cents", sa.BigInteger, nullable=False),
        sa.Column("tax_cents", sa.BigInteger, nullable=False),
        sa.CheckConstraint("rate_code IN ('standard_16','special_8','zero','exempt','out_of_scope')",
                           name="ck_invoice_lines_rate_code"),
        sa.CheckConstraint("quantity > 0", name="ck_invoice_lines_quantity"),
        sa.CheckConstraint("unit_price_cents >= 0", name="ck_invoice_lines_unit_price"),
        sa.CheckConstraint("taxable_cents >= 0 AND tax_cents >= 0", name="ck_invoice_lines_amounts"),
    )
    op.create_index("ix_invoice_lines_invoice", "invoice_lines", ["invoice_id", "position"])

    op.create_table(
        "invoice_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True,
                  server_default=sa.text("gen_random_uuid()")),
        sa.Column("invoice_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False),
        sa.Column("event", sa.String(16), nullable=False),
        sa.Column("actor_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True),
        sa.Column("at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.Column("detail", postgresql.JSONB, nullable=False,
                  server_default=sa.text("'{}'::jsonb")),
        sa.CheckConstraint("event IN ('created','issued','voided','credited','exported')",
                           name="ck_invoice_events_event"),
    )
    op.create_index("ix_invoice_events_invoice", "invoice_events", ["invoice_id", "at"])


def downgrade() -> None:
    op.drop_table("invoice_events")
    op.drop_table("invoice_lines")
    op.drop_table("invoices")
    op.drop_table("invoice_serials")
    op.drop_table("seller_tax_profiles")
