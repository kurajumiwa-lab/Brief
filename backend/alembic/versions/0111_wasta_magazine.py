"""Wasta Magazine: additive editorial metadata and creator relationships.

The existing ``editions`` rows are the magazine's content records. This
migration does not copy, delete or rewrite their slides, authors, slugs or
attached subjects. It only adds magazine metadata and backfills standalone
Stories into the Stories Desk. Every new table can be dropped on rollback;
the original edition content remains in place.

Revision ID: 0111_wasta_magazine
Revises: 0110_business_presences
Create Date: 2026-12-25
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0111_wasta_magazine"
down_revision: Union[str, None] = "0110_business_presences"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)


def upgrade() -> None:
    # Create the series before adding the edition foreign key.
    op.create_table(
        "magazine_comic_series",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("creator_id", UUID, sa.ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("slug", sa.String(120), nullable=False, unique=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text, nullable=False, server_default=""),
        sa.Column("cover_url", sa.String(500), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="draft"),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("status IN ('draft','published','removed')", name="ck_magazine_comic_series_status"),
    )
    op.create_index("ix_magazine_comic_series_creator", "magazine_comic_series", ["creator_id", "status"])

    # Additive columns only. NULL department/format keeps old attached Editions
    # out of the magazine until a publisher deliberately assigns a department.
    op.add_column("editions", sa.Column("format", sa.String(24), nullable=True))
    op.add_column("editions", sa.Column("department", sa.String(24), nullable=True))
    op.add_column("editions", sa.Column("publication_path", sa.String(24), nullable=False, server_default="community"))
    op.add_column("editions", sa.Column("review_status", sa.String(24), nullable=False, server_default="not_submitted"))
    op.add_column("editions", sa.Column("featured", sa.Boolean, nullable=False, server_default=sa.text("false")))
    op.add_column("editions", sa.Column("scheduled_for", sa.DateTime, nullable=True))
    op.add_column("editions", sa.Column("editorial_note", sa.Text, nullable=True))
    op.add_column("editions", sa.Column("attribution", sa.String(240), nullable=True))
    op.add_column("editions", sa.Column("image_permission", sa.String(40), nullable=False, server_default="not_applicable"))
    op.add_column("editions", sa.Column("rights_confirmed", sa.Boolean, nullable=False, server_default=sa.text("false")))
    op.add_column("editions", sa.Column("tags", postgresql.JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")))
    op.add_column("editions", sa.Column("comic_series_id", UUID, sa.ForeignKey("magazine_comic_series.id", ondelete="SET NULL"), nullable=True))
    op.add_column("editions", sa.Column("episode_number", sa.Integer, nullable=True))

    op.create_check_constraint(
        "ck_editions_format", "editions",
        "format IS NULL OR format IN ('article','satire','comic','cartoon','opinion','photo_story','video_story')",
    )
    op.create_check_constraint(
        "ck_editions_department", "editions",
        "department IS NULL OR department IN ('stories','satire','comics','cartoons','opinion','photo_video')",
    )
    op.create_check_constraint(
        "ck_editions_publication_path", "editions",
        "publication_path IN ('community','editorial','featured')",
    )
    op.create_check_constraint(
        "ck_editions_review_status", "editions",
        "review_status IN ('not_submitted','received','in_review','approved','rejected','published')",
    )
    op.create_check_constraint(
        "ck_editions_image_permission", "editions",
        "image_permission IN ('not_applicable','creator_owned','licensed','uploaded','permission_pending')",
    )
    op.create_check_constraint(
        "ck_editions_episode_number", "editions", "episode_number IS NULL OR episode_number > 0"
    )
    # PostgreSQL permits multiple NULLs, so standalone comics are unaffected.
    op.create_unique_constraint(
        "uq_editions_comic_episode", "editions", ["comic_series_id", "episode_number"]
    )
    op.create_index("ix_editions_magazine", "editions", ["department", "status", "published_at"])
    op.create_index("ix_editions_magazine_featured", "editions", ["featured", "published_at"])

    # Preserve every existing standalone story and its authorship. Attached
    # event/seller/service/group editions remain ordinary Editions promotions.
    op.execute(
        "UPDATE editions SET format = 'article', department = 'stories' "
        "WHERE subject_kind = 'story' AND department IS NULL"
    )
    op.execute(
        "UPDATE editions SET review_status = 'published' "
        "WHERE status = 'published' AND subject_kind = 'story' AND department IS NOT NULL"
    )

    op.create_table(
        "magazine_creator_profiles",
        sa.Column("vendor_id", UUID, sa.ForeignKey("vendors.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("display_name", sa.String(120), nullable=True),
        sa.Column("biography", sa.Text, nullable=False, server_default=""),
        sa.Column("avatar_url", sa.String(500), nullable=True),
        sa.Column("contributor_category", sa.String(40), nullable=False, server_default="writer"),
        sa.Column("is_listed", sa.Boolean, nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
    )
    op.create_table(
        "magazine_creator_follows",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("follower_id", UUID, sa.ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("creator_id", UUID, sa.ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("follower_id", "creator_id", name="uq_magazine_creator_follow"),
        sa.CheckConstraint("follower_id <> creator_id", name="ck_magazine_creator_follow_self"),
    )
    op.create_index("ix_magazine_creator_follows_creator", "magazine_creator_follows", ["creator_id", "created_at"])
    op.create_index("ix_magazine_creator_follows_follower", "magazine_creator_follows", ["follower_id"])

    op.create_table(
        "magazine_reactions",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("edition_id", UUID, sa.ForeignKey("editions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("account_id", UUID, sa.ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("edition_id", "account_id", "kind", name="uq_magazine_reaction"),
        sa.CheckConstraint("kind IN ('like','bookmark')", name="ck_magazine_reaction_kind"),
    )
    op.create_index("ix_magazine_reactions_edition", "magazine_reactions", ["edition_id", "kind"])
    op.create_index("ix_magazine_reactions_account", "magazine_reactions", ["account_id"])

    op.create_table(
        "magazine_comments",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("edition_id", UUID, sa.ForeignKey("editions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("account_id", UUID, sa.ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("body", sa.Text, nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="published"),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint("status IN ('published','hidden','removed')", name="ck_magazine_comment_status"),
        sa.CheckConstraint("length(btrim(body)) > 0", name="ck_magazine_comment_body"),
    )
    op.create_index("ix_magazine_comments_edition", "magazine_comments", ["edition_id", "created_at"])
    op.create_index("ix_magazine_comments_account", "magazine_comments", ["account_id"])

    op.create_table(
        "magazine_reports",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("edition_id", UUID, sa.ForeignKey("editions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("reporter_id", UUID, sa.ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("reason", sa.String(40), nullable=False),
        sa.Column("details", sa.Text, nullable=False, server_default=""),
        sa.Column("status", sa.String(16), nullable=False, server_default="open"),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.Column("resolved_by", UUID, sa.ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True),
        sa.Column("resolution_note", sa.Text, nullable=True),
        sa.Column("resolved_at", sa.DateTime, nullable=True),
        sa.CheckConstraint("status IN ('open','resolved','dismissed')", name="ck_magazine_report_status"),
        sa.CheckConstraint(
            "reason IN ('copyright','plagiarism','defamation','harassment','hate_speech','impersonation','image_permission','other')",
            name="ck_magazine_report_reason",
        ),
    )
    op.create_index("ix_magazine_reports_edition", "magazine_reports", ["edition_id", "status", "created_at"])
    op.create_index("ix_magazine_reports_reporter", "magazine_reports", ["reporter_id", "created_at"])

    op.create_table(
        "magazine_revisions",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("edition_id", UUID, sa.ForeignKey("editions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("actor_id", UUID, sa.ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True),
        sa.Column("action", sa.String(24), nullable=False),
        sa.Column("note", sa.Text, nullable=True),
        sa.Column("snapshot", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
    )
    op.create_index("ix_magazine_revisions_edition", "magazine_revisions", ["edition_id", "created_at"])

    op.create_table(
        "magazine_editorial_roles",
        sa.Column("vendor_id", UUID, sa.ForeignKey("vendors.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("role", sa.String(24), nullable=False),
        sa.Column("granted_by", UUID, sa.ForeignKey("vendors.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint(
            "role IN ('contributor','verified_creator','editor','editorial_admin','platform_admin')",
            name="ck_magazine_editorial_role",
        ),
    )


def downgrade() -> None:
    op.drop_table("magazine_editorial_roles")
    op.drop_table("magazine_reports")
    op.drop_table("magazine_revisions")
    op.drop_table("magazine_comments")
    op.drop_table("magazine_reactions")
    op.drop_table("magazine_creator_follows")
    op.drop_table("magazine_creator_profiles")

    # Drop the FK column before its referenced series table.
    op.drop_index("ix_editions_magazine_featured", table_name="editions")
    op.drop_index("ix_editions_magazine", table_name="editions")
    op.drop_constraint("uq_editions_comic_episode", "editions", type_="unique")
    op.drop_constraint("ck_editions_episode_number", "editions", type_="check")
    op.drop_constraint("ck_editions_review_status", "editions", type_="check")
    op.drop_constraint("ck_editions_image_permission", "editions", type_="check")
    op.drop_constraint("ck_editions_publication_path", "editions", type_="check")
    op.drop_constraint("ck_editions_department", "editions", type_="check")
    op.drop_constraint("ck_editions_format", "editions", type_="check")
    op.drop_column("editions", "episode_number")
    op.drop_column("editions", "comic_series_id")
    op.drop_column("editions", "tags")
    op.drop_column("editions", "editorial_note")
    op.drop_column("editions", "rights_confirmed")
    op.drop_column("editions", "image_permission")
    op.drop_column("editions", "attribution")
    op.drop_column("editions", "scheduled_for")
    op.drop_column("editions", "featured")
    op.drop_column("editions", "review_status")
    op.drop_column("editions", "publication_path")
    op.drop_column("editions", "department")
    op.drop_column("editions", "format")
    op.drop_table("magazine_comic_series")
