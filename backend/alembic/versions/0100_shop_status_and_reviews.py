"""Shop statuses that carry an offer, and a member's review of a shop.

Three things change, all additive:

    business_statuses   a status says what it is for (an offer, a reminder, a
                        pinned price, merch), may carry a price, a discount and
                        one product, can be pinned to the shop's page, can be
                        stamped out of stock, and counts who it reached
    status_touches      a tap, or a view by a customer with no account
    shop_reviews        any member rates any shop, one to five stars
    vendors             rating_avg / rating_count, so a listing can be ordered
                        by what customers said without an aggregate join

A rollback parks `shop_reviews` in a `_0100` schema when it holds rows: those
are people's words and a downgrade must not delete them. The columns on
`business_statuses` and `vendors` are derived — a status is gone in a day, and
a rating is a count of the reviews that remain — so they are simply dropped.

Revision ID: 0100_shop_status_and_reviews
Revises: 0099_commercial_network
Create Date: 2026-12-07
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0100_shop_status_and_reviews"
down_revision: Union[str, None] = "0099_commercial_network"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)
NOW = sa.text("now()")

STATUS_CHECKS = (
    ("ck_business_status_purpose", "purpose IN ('note','offer','reminder','price','merch')"),
    ("ck_business_status_price", "price_amount IS NULL OR price_amount >= 0"),
    ("ck_business_status_currency", "price_currency IS NULL OR price_currency IN ('KES','UGX','TZS')"),
    ("ck_business_status_was", "was_amount IS NULL OR (price_amount IS NOT NULL AND was_amount > price_amount)"),
    ("ck_business_status_discount", "discount_percent IS NULL OR (discount_percent BETWEEN 1 AND 90)"),
    ("ck_business_status_one_product", "stock_item_id IS NULL OR listing_id IS NULL"),
    ("ck_business_status_reach", "view_count >= 0 AND tap_count >= 0"),
)

STATUS_INDEXES = (
    ("ix_business_statuses_pinned", ["vendor_id", "pinned_at"]),
    ("ix_business_statuses_stock_item", ["stock_item_id"]),
    ("ix_business_statuses_listing", ["listing_id"]),
)

STATUS_FOREIGN_KEYS = (
    ("stock_item_id", "stock_items", "SET NULL"),
    ("listing_id", "commercial_listings", "SET NULL"),
)


def upgrade() -> None:
    # 0036 named the single-column index on `vendor_id` one way and the model
    # another. One name is enough; the index itself is already there.
    op.execute("ALTER INDEX IF EXISTS public.ix_business_statuses_vendor "
               "RENAME TO ix_business_statuses_vendor_id")

    # ── what a status is for, and the facts a buyer reads ──
    op.add_column("business_statuses",
                  sa.Column("purpose", sa.String(16), server_default="note", nullable=False))
    op.add_column("business_statuses", sa.Column("price_amount", sa.Numeric(12, 2), nullable=True))
    op.add_column("business_statuses", sa.Column("price_currency", sa.String(3), nullable=True))
    op.add_column("business_statuses", sa.Column("was_amount", sa.Numeric(12, 2), nullable=True))
    op.add_column("business_statuses", sa.Column("discount_percent", sa.SmallInteger(), nullable=True))
    op.add_column("business_statuses", sa.Column("stock_item_id", UUID, nullable=True))
    op.add_column("business_statuses", sa.Column("listing_id", UUID, nullable=True))
    op.add_column("business_statuses", sa.Column("pinned_at", sa.DateTime(), nullable=True))
    op.add_column("business_statuses", sa.Column("out_of_stock_at", sa.DateTime(), nullable=True))
    op.add_column("business_statuses",
                  sa.Column("view_count", sa.Integer(), server_default="0", nullable=False))
    op.add_column("business_statuses",
                  sa.Column("tap_count", sa.Integer(), server_default="0", nullable=False))
    for column, target, ondelete in STATUS_FOREIGN_KEYS:
        op.create_foreign_key(f"business_statuses_{column}_fkey", "business_statuses", target,
                              [column], ["id"], ondelete=ondelete)
    for name, sql in STATUS_CHECKS:
        op.create_check_constraint(name, "business_statuses", sql)
    for name, columns in STATUS_INDEXES:
        op.create_index(name, "business_statuses", columns, unique=False)

    # The views a status already has are not lost: the counter starts from them.
    op.execute("""
        UPDATE public.business_statuses s
           SET view_count = (SELECT count(*) FROM public.status_views v WHERE v.status_id = s.id)
    """)

    # ── a tap, or a view by a customer with no account ──
    op.create_table(
        "status_touches",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("status_id", UUID, nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("viewer_id", UUID, nullable=True),
        sa.Column("device_key_hash", sa.String(64), nullable=True),
        sa.Column("at", sa.DateTime(), server_default=NOW, nullable=False),
        sa.CheckConstraint("kind IN ('view', 'tap')", name="ck_status_touch_kind"),
        sa.CheckConstraint("(viewer_id IS NOT NULL) <> (device_key_hash IS NOT NULL)",
                           name="ck_status_touch_one_identity"),
    )
    op.create_foreign_key("status_touches_status_id_fkey", "status_touches", "business_statuses",
                          ["status_id"], ["id"], ondelete="CASCADE")
    op.create_foreign_key("status_touches_viewer_id_fkey", "status_touches", "vendors",
                          ["viewer_id"], ["id"], ondelete="CASCADE")
    op.create_index("uq_status_touch_viewer", "status_touches", ["status_id", "kind", "viewer_id"],
                    unique=True, postgresql_where=sa.text("viewer_id IS NOT NULL"))
    op.create_index("uq_status_touch_device", "status_touches", ["status_id", "kind", "device_key_hash"],
                    unique=True, postgresql_where=sa.text("device_key_hash IS NOT NULL"))
    op.create_index("ix_status_touches_status", "status_touches", ["status_id"], unique=False)

    # ── a member's review of a shop ──
    op.create_table(
        "shop_reviews",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("shop_vendor_id", UUID, nullable=False),
        sa.Column("reviewer_vendor_id", UUID, nullable=False),
        sa.Column("rating", sa.SmallInteger(), nullable=False),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column("status", sa.String(12), server_default="published", nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=NOW, nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=NOW, nullable=False),
        sa.UniqueConstraint("shop_vendor_id", "reviewer_vendor_id", name="uq_shop_review_pair"),
        sa.CheckConstraint("rating BETWEEN 1 AND 5", name="ck_shop_review_rating"),
        sa.CheckConstraint("comment IS NULL OR char_length(comment) <= 1000", name="ck_shop_review_comment"),
        sa.CheckConstraint("shop_vendor_id <> reviewer_vendor_id", name="ck_shop_review_not_self"),
        sa.CheckConstraint("status IN ('published', 'removed')", name="ck_shop_review_status"),
    )
    op.create_foreign_key("shop_reviews_shop_vendor_id_fkey", "shop_reviews", "vendors",
                          ["shop_vendor_id"], ["id"], ondelete="CASCADE")
    op.create_foreign_key("shop_reviews_reviewer_vendor_id_fkey", "shop_reviews", "vendors",
                          ["reviewer_vendor_id"], ["id"], ondelete="CASCADE")
    op.create_index("ix_shop_reviews_shop", "shop_reviews", ["shop_vendor_id", "status", "created_at"],
                    unique=False)

    # ── what customers said, on the shop ──
    op.add_column("vendors", sa.Column("rating_avg", sa.Numeric(3, 2), nullable=True))
    op.add_column("vendors", sa.Column("rating_count", sa.Integer(), server_default="0", nullable=False))
    # A shop already has reviews on MarketTrust; the rating starts from them.
    op.execute("""
        UPDATE public.vendors v
           SET rating_count = sub.n,
               rating_avg = round(sub.total::numeric / sub.n, 2)
          FROM (
                SELECT b.vendor_id, count(*) AS n, sum(r.rating) AS total
                  FROM public.business_reviews r
                  JOIN public.business_branches b ON b.id = r.branch_id
                 WHERE b.status = 'active' AND r.is_current AND r.status = 'published'
                 GROUP BY b.vendor_id
               ) sub
         WHERE v.id = sub.vendor_id
    """)


def _park_or_drop_reviews() -> None:
    """Park `shop_reviews` in `_0100` when it holds rows; drop an empty one."""
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM public.shop_reviews LIMIT 1) THEN
                EXECUTE 'CREATE SCHEMA IF NOT EXISTS _0100';
                EXECUTE 'ALTER TABLE public.shop_reviews SET SCHEMA _0100';
            ELSE
                EXECUTE 'DROP TABLE public.shop_reviews';
            END IF;
        END $$;
    """)


def downgrade() -> None:
    op.execute("ALTER INDEX IF EXISTS public.ix_business_statuses_vendor_id "
               "RENAME TO ix_business_statuses_vendor")
    op.drop_column("vendors", "rating_count")
    op.drop_column("vendors", "rating_avg")

    # Foreign keys first: a parked table that kept them would keep their names.
    op.execute("ALTER TABLE public.shop_reviews DROP CONSTRAINT IF EXISTS shop_reviews_shop_vendor_id_fkey")
    op.execute("ALTER TABLE public.shop_reviews DROP CONSTRAINT IF EXISTS shop_reviews_reviewer_vendor_id_fkey")
    _park_or_drop_reviews()

    op.drop_index("ix_status_touches_status", table_name="status_touches")
    op.drop_index("uq_status_touch_device", table_name="status_touches")
    op.drop_index("uq_status_touch_viewer", table_name="status_touches")
    op.drop_table("status_touches")

    for name, _columns in reversed(STATUS_INDEXES):
        op.drop_index(name, table_name="business_statuses")
    for name, _sql in reversed(STATUS_CHECKS):
        op.drop_constraint(name, "business_statuses", type_="check")
    for column, _target, _ondelete in STATUS_FOREIGN_KEYS:
        op.drop_constraint(f"business_statuses_{column}_fkey", "business_statuses", type_="foreignkey")
    for column in ("tap_count", "view_count", "out_of_stock_at", "pinned_at", "listing_id", "stock_item_id",
                   "discount_percent", "was_amount", "price_currency", "price_amount", "purpose"):
        op.drop_column("business_statuses", column)
