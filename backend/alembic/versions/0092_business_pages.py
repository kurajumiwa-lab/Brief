"""Move public storefront identity onto owner-managed business pages.

Revision ID: 0092_business_pages
Revises: 0091_grabhub_pilot
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0092_business_pages"
down_revision: Union[str, None] = "0091_grabhub_pilot"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "business_pages",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("owner_vendor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("handle", sa.String(100), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("category", sa.String(100), nullable=True),
        sa.Column("categories", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("tagline", sa.String(140), nullable=True),
        sa.Column("location", sa.String(240), nullable=True),
        sa.Column("phone", sa.String(30), nullable=True),
        sa.Column("show_whatsapp", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("logo_url", sa.String(500), nullable=True),
        sa.Column("cover_url", sa.String(500), nullable=True),
        sa.Column("gallery_items", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False),
        sa.Column("hours", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False),
        sa.Column("settings", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("is_primary", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("legacy_data", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("handle_changed_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["owner_vendor_id"], ["vendors.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("handle", name="uq_business_pages_handle"),
        sa.CheckConstraint("char_length(name) BETWEEN 1 AND 200", name="ck_business_pages_name"),
    )
    op.create_index("ix_business_pages_handle", "business_pages", ["handle"], unique=False)
    op.create_index("ix_business_pages_owner", "business_pages", ["owner_vendor_id", "created_at"], unique=False)
    op.create_index("uq_business_pages_primary_owner", "business_pages", ["owner_vendor_id"], unique=True, postgresql_where=sa.text("is_primary"))

    op.create_table(
        "business_page_offerings",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("business_page_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("category", sa.String(100), nullable=True),
        sa.Column("price_kes", sa.Numeric(12, 2), nullable=True),
        sa.Column("price_mode", sa.String(12), server_default="fixed", nullable=False),
        sa.Column("price_unit", sa.String(50), nullable=True),
        sa.Column("quantity_available", sa.Integer(), nullable=True),
        sa.Column("is_available", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("images", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["business_page_id"], ["business_pages.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("kind IN ('product', 'service', 'rental', 'event')", name="ck_business_page_offerings_kind"),
        sa.CheckConstraint("price_mode IN ('fixed', 'negotiable', 'ask_me')", name="ck_business_page_offerings_price_mode"),
        sa.CheckConstraint("price_kes IS NULL OR price_kes >= 0", name="ck_business_page_offerings_price"),
    )
    op.create_index("ix_business_page_offerings_page_available", "business_page_offerings", ["business_page_id", "is_available", "created_at"], unique=False)

    # Safe, lossless storefront backfill: every current account gets one primary
    # page at its existing public URL. The original vendor/profile columns remain
    # readable during the rollout; new writes go to business_pages.
    op.execute(sa.text("""
        INSERT INTO business_pages
          (owner_vendor_id, handle, name, category, categories, description, tagline, location,
           phone, show_whatsapp, logo_url, cover_url, gallery_items, hours, settings, is_primary, legacy_data)
        SELECT v.id, v.vendor_handle, COALESCE(NULLIF(trim(v.business_name), ''), v.vendor_handle),
               COALESCE(v.business_categories->>0, 'Local business'),
               COALESCE(v.business_categories, '[]'::jsonb),
               COALESCE(NULLIF(v.public_page->>'about', ''), v.business_description),
               NULLIF(v.public_page->>'tagline', ''),
               CASE WHEN v.hide_exact_location THEN NULL ELSE left(v.physical_location, 240) END,
               v.phone, COALESCE((v.public_page->>'show_whatsapp')::boolean, false),
               vp.logo_url, vp.banner_url, COALESCE(vp.gallery_items, '[]'::jsonb),
               COALESCE((
                 SELECT jsonb_agg(jsonb_build_object('day', days.label, 'windows', day_hours.windows) ORDER BY days.idx)
                 FROM (VALUES (0,'Mon'),(1,'Tue'),(2,'Wed'),(3,'Thu'),(4,'Fri'),(5,'Sat'),(6,'Sun')) AS days(idx,label)
                 JOIN LATERAL (
                   SELECT jsonb_agg(to_jsonb(lpad((ar.start_minute / 60)::text, 2, '0') || ':' || lpad((ar.start_minute % 60)::text, 2, '0') || '–' || lpad((ar.end_minute / 60)::text, 2, '0') || ':' || lpad((ar.end_minute % 60)::text, 2, '0')) ORDER BY ar.start_minute) AS windows
                   FROM availability_rules ar WHERE ar.vendor_id = v.id AND ar.weekday = days.idx
                 ) day_hours ON day_hours.windows IS NOT NULL
               ), '[]'::jsonb),
               jsonb_build_object(
                 'preset', COALESCE(v.public_page->>'preset', 'service'),
                 'discoverable', COALESCE((v.public_page->>'discoverable')::boolean, true),
                 'sections', COALESCE(v.public_page->'sections', jsonb_build_object('offers', true, 'hours', true, 'credentials', true)),
                 'payment_type', v.public_page->'payment_type',
                 'payment_number', v.public_page->'payment_number',
                 'payment_account', v.public_page->'payment_account'
               ), true, true
        FROM vendors v
        LEFT JOIN vendor_profiles vp ON vp.vendor_id = v.id
        ON CONFLICT (handle) DO NOTHING
    """))

    # Old handle aliases now land on that owner's primary storefront. Page-specific
    # aliases can point to a non-primary page without changing the account handle.
    op.add_column("profile_handle_redirects", sa.Column("business_page_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key("fk_profile_handle_redirects_page", "profile_handle_redirects", "business_pages", ["business_page_id"], ["id"], ondelete="SET NULL")
    op.create_index("ix_profile_handle_redirects_page", "profile_handle_redirects", ["business_page_id"], unique=False)
    op.execute(sa.text("""
        UPDATE profile_handle_redirects r SET business_page_id = p.id
        FROM business_pages p
        WHERE p.owner_vendor_id = r.vendor_id AND p.is_primary
    """))


def downgrade() -> None:
    op.drop_index("ix_profile_handle_redirects_page", table_name="profile_handle_redirects")
    op.drop_constraint("fk_profile_handle_redirects_page", "profile_handle_redirects", type_="foreignkey")
    op.drop_column("profile_handle_redirects", "business_page_id")
    op.drop_index("ix_business_page_offerings_page_available", table_name="business_page_offerings")
    op.drop_table("business_page_offerings")
    op.drop_index("uq_business_pages_primary_owner", table_name="business_pages")
    op.drop_index("ix_business_pages_owner", table_name="business_pages")
    op.drop_index("ix_business_pages_handle", table_name="business_pages")
    op.drop_table("business_pages")
