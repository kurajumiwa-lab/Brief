"""The invoicing engine's tables: seller tax profiles, serials, invoices, lines, events.

P1 of the KRA invoicing plan shipped its engine against `create_all`, and the
schema froze before these five tables ever got a revision — production had
`alembic_version` at 0100 and no `invoices` table at all, while every test
passed against a development database that grew them silently. This revision
closes the chain: the same DDL the tested models emit, one revision, so a
fresh `alembic upgrade head` produces exactly the schema the suite proves.

What the tables say in SQL (each is also enforced in the service):

  · `seller_tax_profiles.kra_pin` matches `^[AP][0-9]{9}[A-Z]$` — the KRA PIN
    shape, checked by the database, not only by pydantic;
  · `invoices` are KES-only, serial-issued together (`status='issued'` ⇔ a
    serial and an issue time exist), and a credit/debit must name its original
    while a sale must not;
  · `uq_invoices_seller_series_serial` is the gapless-numbers promise: one
    serial per seller per series, enforced unique;
  · `invoice_lines` carry the five eTIMS rate codes and non-negative cents.

Rollback drops the five tables — nothing else in the schema points at them.

Revision ID: 0103_invoicing_tables
Revises: 0102_networking_kitchen_section
Create Date: 2026-12-17
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0103_invoicing_tables"
down_revision: Union[str, None] = "0102_networking_kitchen_section"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UPGRADE_SQL = """
CREATE TABLE invoice_serials (
    vendor_id UUID NOT NULL,
    series VARCHAR(1) NOT NULL,
    next_serial BIGINT DEFAULT 1 NOT NULL,
    PRIMARY KEY (vendor_id, series),
    FOREIGN KEY(vendor_id) REFERENCES vendors (id) ON DELETE CASCADE
);
CREATE TABLE seller_tax_profiles (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    vendor_id UUID NOT NULL,
    kra_pin VARCHAR(11) NOT NULL,
    registered_name VARCHAR(200) NOT NULL,
    address VARCHAR(300) DEFAULT '' NOT NULL,
    phone VARCHAR(20) DEFAULT '' NOT NULL,
    vat_status VARCHAR(16) DEFAULT 'non_vat' NOT NULL,
    account_map JSONB DEFAULT '{}'::jsonb NOT NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_seller_tax_vat_status CHECK (vat_status IN ('vat_16', 'non_vat', 'out_of_scope')),
    CONSTRAINT ck_seller_tax_kra_pin CHECK (kra_pin ~ '^[AP][0-9]{9}[A-Z]$'),
    FOREIGN KEY(vendor_id) REFERENCES vendors (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ix_seller_tax_profiles_vendor_id ON seller_tax_profiles (vendor_id);
CREATE TABLE invoices (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    vendor_id UUID NOT NULL,
    series VARCHAR(1) NOT NULL,
    serial BIGINT,
    kind VARCHAR(8) DEFAULT 'sale' NOT NULL,
    original_invoice_id UUID,
    status VARCHAR(8) DEFAULT 'draft' NOT NULL,
    issued_at TIMESTAMP WITHOUT TIME ZONE,
    buyer_name VARCHAR(200) NOT NULL,
    buyer_pin VARCHAR(11),
    buyer_contact VARCHAR(200) DEFAULT '' NOT NULL,
    currency VARCHAR(3) DEFAULT 'KES' NOT NULL,
    totals JSONB DEFAULT '{}'::jsonb NOT NULL,
    qr_payload TEXT,
    control_number VARCHAR(64),
    source_movement_id UUID,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_invoices_kind CHECK (kind IN ('sale', 'credit', 'debit')),
    CONSTRAINT ck_invoices_status CHECK (status IN ('draft', 'issued', 'void')),
    CONSTRAINT ck_invoices_currency CHECK (currency IN ('KES')),
    CONSTRAINT ck_invoices_series_kind CHECK ((kind = 'sale' AND series = 'A') OR (kind = 'credit' AND series = 'C') OR (kind = 'debit' AND series = 'D')),
    CONSTRAINT ck_invoices_original_pair CHECK ((kind = 'sale' AND original_invoice_id IS NULL) OR (kind <> 'sale' AND original_invoice_id IS NOT NULL)),
    CONSTRAINT ck_invoices_serial_issued CHECK ((status = 'issued' AND serial IS NOT NULL AND issued_at IS NOT NULL) OR (status <> 'issued' AND serial IS NULL)),
    FOREIGN KEY(vendor_id) REFERENCES vendors (id) ON DELETE CASCADE,
    FOREIGN KEY(original_invoice_id) REFERENCES invoices (id) ON DELETE RESTRICT,
    FOREIGN KEY(source_movement_id) REFERENCES stock_movements (id) ON DELETE SET NULL
);
CREATE INDEX ix_invoices_original_invoice_id ON invoices (original_invoice_id);
CREATE INDEX ix_invoices_seller_status ON invoices (vendor_id, status, created_at);
CREATE INDEX ix_invoices_source_movement_id ON invoices (source_movement_id);
CREATE INDEX ix_invoices_vendor_id ON invoices (vendor_id);
CREATE UNIQUE INDEX uq_invoices_seller_series_serial ON invoices (vendor_id, series, serial);
CREATE TABLE invoice_events (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    invoice_id UUID NOT NULL,
    event VARCHAR(16) NOT NULL,
    actor_id UUID,
    at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    detail JSONB DEFAULT '{}'::jsonb NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_invoice_events_event CHECK (event IN ('created', 'issued', 'voided', 'credited', 'exported')),
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE,
    FOREIGN KEY(actor_id) REFERENCES vendors (id) ON DELETE SET NULL
);
CREATE INDEX ix_invoice_events_invoice_id ON invoice_events (invoice_id);
CREATE TABLE invoice_lines (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    invoice_id UUID NOT NULL,
    position INTEGER DEFAULT 0 NOT NULL,
    item_code VARCHAR(64) DEFAULT '' NOT NULL,
    description VARCHAR(300) NOT NULL,
    quantity NUMERIC(14, 3) NOT NULL,
    unit VARCHAR(24) DEFAULT 'units' NOT NULL,
    unit_price_cents BIGINT NOT NULL,
    rate_code VARCHAR(16) NOT NULL,
    taxable_cents BIGINT NOT NULL,
    tax_cents BIGINT NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_invoice_lines_rate_code CHECK (rate_code IN ('standard_16', 'special_8', 'zero', 'exempt', 'out_of_scope')),
    CONSTRAINT ck_invoice_lines_quantity CHECK (quantity > 0),
    CONSTRAINT ck_invoice_lines_unit_price CHECK (unit_price_cents >= 0),
    CONSTRAINT ck_invoice_lines_amounts CHECK (taxable_cents >= 0 AND tax_cents >= 0),
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE
);
CREATE INDEX ix_invoice_lines_invoice ON invoice_lines (invoice_id, position);
CREATE INDEX ix_invoice_lines_invoice_id ON invoice_lines (invoice_id);
"""

DOWNGRADE_SQL = """
DROP TABLE IF EXISTS invoice_lines;
DROP TABLE IF EXISTS invoice_events;
DROP TABLE IF EXISTS invoices;
DROP TABLE IF EXISTS seller_tax_profiles;
DROP TABLE IF EXISTS invoice_serials;
"""


def upgrade() -> None:
    op.execute(UPGRADE_SQL)


def downgrade() -> None:
    op.execute(DOWNGRADE_SQL)
