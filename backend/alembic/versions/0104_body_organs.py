"""The body's tissues: nerve priority on notifications, plus notes, lymph and alarms.

The physiology layer (module `body`) needed somewhere to write. Three tables —
`notes` (hippocampus), `lymph_reports` (the quality drain), `dna_alarms` (the
immune record) — and one column: `notifications.nerve_class`, the priority
brain's stamp on every signal (reflex / pain / touch / proprioception). The
column defaults to 'touch', so every notification ever written is honestly
classed as routine contact until the classifier in `app.modules.body.nervous`
promotes new writes at birth.

Rollback drops the three tables and the column — nothing outside the body
module reads them.

Revision ID: 0104_body_organs
Revises: 0103_invoicing_tables
Create Date: 2026-12-17
"""

from typing import Sequence, Union

from alembic import op

revision: str = "0104_body_organs"
down_revision: Union[str, None] = "0103_invoicing_tables"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UPGRADE_SQL = """
ALTER TABLE notifications ADD COLUMN nerve_class VARCHAR(16) DEFAULT 'touch' NOT NULL;
ALTER TABLE notifications ADD CONSTRAINT ck_notifications_nerve_class
    CHECK (nerve_class IN ('reflex', 'pain', 'touch', 'proprioception'));
CREATE INDEX ix_notifications_nerve_urgent ON notifications (recipient_id, nerve_class, is_read, created_at);

CREATE TABLE notes (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    owner_id UUID NOT NULL,
    subject_type VARCHAR(24) DEFAULT 'general' NOT NULL,
    subject_id UUID,
    body TEXT NOT NULL,
    pinned BOOLEAN DEFAULT false NOT NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_notes_subject_type CHECK (subject_type IN ('customer', 'vendor', 'request', 'offer', 'listing', 'edition', 'order', 'opportunity', 'general')),
    CONSTRAINT ck_notes_body CHECK (length(body) BETWEEN 1 AND 2000),
    FOREIGN KEY(owner_id) REFERENCES vendors (id) ON DELETE CASCADE
);
CREATE INDEX ix_notes_owner_subject ON notes (owner_id, subject_type, subject_id);
CREATE INDEX ix_notes_owner_id ON notes (owner_id);

CREATE TABLE lymph_reports (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    vendor_id UUID NOT NULL,
    subject_type VARCHAR(24) NOT NULL,
    subject_id UUID NOT NULL,
    signal VARCHAR(32) NOT NULL,
    state VARCHAR(16) DEFAULT 'advice' NOT NULL,
    headline VARCHAR(200) NOT NULL,
    advice TEXT NOT NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    flagged_at TIMESTAMP WITHOUT TIME ZONE,
    resolved_at TIMESTAMP WITHOUT TIME ZONE,
    PRIMARY KEY (id),
    CONSTRAINT ck_lymph_subject_type CHECK (subject_type IN ('edition', 'listing', 'shelf')),
    CONSTRAINT ck_lymph_state CHECK (state IN ('advice', 'flagged', 'resolved')),
    CONSTRAINT ck_lymph_signal CHECK (signal IN ('low_reach', 'thin_story', 'stale_draft', 'stale_listing', 'quiet_shelf')),
    CONSTRAINT uq_lymph_subject_signal UNIQUE (subject_type, subject_id, signal),
    FOREIGN KEY(vendor_id) REFERENCES vendors (id) ON DELETE CASCADE
);
CREATE INDEX ix_lymph_vendor_state ON lymph_reports (vendor_id, state, updated_at);

CREATE TABLE dna_alarms (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    vendor_id UUID NOT NULL,
    subject_vendor_id UUID NOT NULL,
    reason_key VARCHAR(40) NOT NULL,
    detail TEXT,
    status VARCHAR(16) DEFAULT 'raised' NOT NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_dna_alarm_reason CHECK (reason_key IN ('non_payment', 'abuse', 'fraud_concern', 'no_show', 'other')),
    CONSTRAINT ck_dna_alarm_status CHECK (status IN ('raised', 'reviewed', 'cleared')),
    CONSTRAINT ck_dna_alarm_self CHECK (vendor_id <> subject_vendor_id),
    FOREIGN KEY(vendor_id) REFERENCES vendors (id) ON DELETE CASCADE,
    FOREIGN KEY(subject_vendor_id) REFERENCES vendors (id) ON DELETE CASCADE
);
CREATE INDEX ix_dna_alarm_subject ON dna_alarms (subject_vendor_id, status);
"""

DOWNGRADE_SQL = """
DROP TABLE IF EXISTS dna_alarms;
DROP TABLE IF EXISTS lymph_reports;
DROP TABLE IF EXISTS notes;
DROP INDEX IF EXISTS ix_notifications_nerve_urgent;
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS ck_notifications_nerve_class;
ALTER TABLE notifications DROP COLUMN IF EXISTS nerve_class;
"""


def upgrade() -> None:
    op.execute(UPGRADE_SQL)


def downgrade() -> None:
    op.execute(DOWNGRADE_SQL)
