"""Event invites chosen from the network: why this person, not a broadcast.

Revision ID: 0095_event_invites
Revises: 0094_affiliates
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0095_event_invites"
down_revision: Union[str, None] = "0094_affiliates"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "event_invites",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("event_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("inviter_vendor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("invitee_vendor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("reason", sa.String(24), server_default="connection", nullable=False),
        sa.Column("message", sa.String(300), nullable=True),
        sa.Column("status", sa.String(12), server_default="invited", nullable=False),
        sa.Column("responded_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["event_id"], ["events.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["inviter_vendor_id"], ["vendors.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["invitee_vendor_id"], ["vendors.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("event_id", "invitee_vendor_id", name="uq_event_invites_event_invitee"),
        sa.CheckConstraint("status IN ('invited','accepted','declined','withdrawn')", name="ck_event_invites_status"),
        sa.CheckConstraint("inviter_vendor_id <> invitee_vendor_id", name="ck_event_invites_not_self"),
    )
    op.create_index("ix_event_invites_invitee_status", "event_invites", ["invitee_vendor_id", "status"])
    op.create_index("ix_event_invites_event", "event_invites", ["event_id"])


def downgrade() -> None:
    op.drop_table("event_invites")
