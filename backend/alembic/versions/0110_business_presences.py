"""Assisted onboarding: business presences and their disputes (docs/assisted-onboarding.md).

A business presence is the staging record that lets a trader become digitally
visible BEFORE owning an account: a pending page with a shareable handle,
created from five facts and recorded consent. On claim the row converges into
the existing business_pages table — same handle, same URL — so this is never
a second, disconnected business directory. presence_disputes records "this is
my business" reports, which honestly pause claiming until the verifier desk
(the same VERIFIER_HANDLES setting the standing passport uses) resolves them.
"""

from typing import Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0110_business_presences"
down_revision: Union[str, None] = "0109_run_parcel_states"


def upgrade() -> None:
    op.create_table(
        "business_presences",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("handle", sa.String(120), nullable=False, unique=True),
        sa.Column("trading_name", sa.String(200), nullable=False),
        sa.Column("category", sa.String(100), nullable=True),
        sa.Column("area", sa.String(240), nullable=True),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("photo_url", sa.String(500), nullable=True),
        sa.Column("contact_name", sa.String(160), nullable=False),
        sa.Column("contact_phone", sa.String(30), nullable=False),
        sa.Column("consent_at", sa.DateTime, nullable=False),
        sa.Column("consent_version", sa.String(40), nullable=False, server_default="2026-12-presence-v1"),
        sa.Column("status", sa.String(16), nullable=False, server_default="submitted"),
        sa.Column("submitted_by_vendor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True),
        sa.Column("helper_role", sa.String(24), nullable=False, server_default="self"),
        sa.Column("claim_token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("claimed_by_vendor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True),
        sa.Column("verification_basis", sa.String(40), nullable=True),
        sa.Column("page_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("business_pages.id", ondelete="SET NULL"), nullable=True),
        sa.Column("submitted_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.Column("claimed_at", sa.DateTime, nullable=True),
        sa.Column("verified_at", sa.DateTime, nullable=True),
        sa.Column("published_at", sa.DateTime, nullable=True),
        sa.Column("disputed_at", sa.DateTime, nullable=True),
        sa.Column("claim_paused", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("status IN ('submitted','claimed','withdrawn')", name="ck_business_presences_status"),
        sa.CheckConstraint("char_length(trading_name) BETWEEN 2 AND 200", name="ck_business_presences_name"),
        sa.CheckConstraint("char_length(handle) BETWEEN 2 AND 120", name="ck_business_presences_handle"),
        sa.CheckConstraint("consent_at IS NOT NULL", name="ck_business_presences_consent"),
    )
    op.create_index("ix_business_presences_status", "business_presences", ["status", "created_at"])
    op.create_index("ix_business_presences_helper", "business_presences", ["submitted_by_vendor_id", "created_at"])
    op.create_index("ix_business_presences_handle", "business_presences", ["handle"], unique=True)

    op.create_table(
        "presence_disputes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("presence_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("business_presences.id", ondelete="CASCADE"), nullable=False),
        sa.Column("reporter_name", sa.String(160), nullable=False),
        sa.Column("reporter_contact", sa.String(160), nullable=False),
        sa.Column("reason", sa.Text, nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="open"),
        sa.Column("resolution_note", sa.Text, nullable=True),
        sa.Column("resolved_by", sa.String(100), nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.Column("resolved_at", sa.DateTime, nullable=True),
        sa.CheckConstraint("status IN ('open','resolved','rejected')", name="ck_presence_disputes_status"),
    )
    op.create_index("ix_presence_disputes_presence", "presence_disputes", ["presence_id", "status"])


def downgrade() -> None:
    op.drop_table("presence_disputes")
    op.drop_index("ix_business_presences_handle", table_name="business_presences")
    op.drop_index("ix_business_presences_helper", table_name="business_presences")
    op.drop_index("ix_business_presences_status", table_name="business_presences")
    op.drop_table("business_presences")
