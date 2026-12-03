"""Wasta Editions: a presentation layer attached to a record that already exists.

Revision ID: 0096_wasta_editions
Revises: 0095_event_invites

One table. `subject_kind` + `subject_id` name a row in another table and are
deliberately not a foreign key: one column cannot reference five tables, and a
cascade would delete a story because an event was cancelled. The application
reads the record at request time and renders an edition without it when the
record has gone.
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0096_wasta_editions"
down_revision: Union[str, None] = "0095_event_invites"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "editions",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("slug", sa.String(120), nullable=False),
        sa.Column("publisher_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("subject_kind", sa.String(24), nullable=False),
        sa.Column("subject_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("template_key", sa.String(40), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("summary", sa.String(400), server_default="", nullable=False),
        sa.Column("cover_url", sa.String(500), nullable=True),
        sa.Column("cover_tone", sa.String(16), server_default="forest", nullable=False),
        sa.Column("slides", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False),
        sa.Column("destination_url", sa.String(500), nullable=True),
        sa.Column("status", sa.String(16), server_default="draft", nullable=False),
        sa.Column("opens", sa.Integer(), server_default="0", nullable=False),
        sa.Column("taps", sa.Integer(), server_default="0", nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.Column("published_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["publisher_id"], ["vendors.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint(
            "subject_kind IN ('story','event','co_buy','seller','service','group','sponsored')",
            name="ck_editions_subject_kind",
        ),
        sa.CheckConstraint("status IN ('draft','published','removed')", name="ck_editions_status"),
        sa.CheckConstraint(
            "cover_tone IN ('forest','clay','gold','ink','sage')", name="ck_editions_cover_tone"
        ),
        sa.CheckConstraint("jsonb_typeof(slides) = 'array'", name="ck_editions_slides_array"),
        sa.CheckConstraint(
            "(subject_kind IN ('story','sponsored') AND subject_id IS NULL) "
            "OR (subject_kind NOT IN ('story','sponsored') AND subject_id IS NOT NULL)",
            name="ck_editions_subject_pair",
        ),
        sa.CheckConstraint(
            "subject_kind <> 'sponsored' OR destination_url IS NOT NULL",
            name="ck_editions_sponsored_destination",
        ),
    )
    op.create_index("ix_editions_slug", "editions", ["slug"], unique=True)
    op.create_index("ix_editions_publisher_id", "editions", ["publisher_id"])
    op.create_index("ix_editions_feed", "editions", ["status", "published_at"])
    op.create_index("ix_editions_publisher", "editions", ["publisher_id", "created_at"])
    op.create_index("ix_editions_subject", "editions", ["subject_kind", "subject_id"])


def downgrade() -> None:
    op.drop_table("editions")
