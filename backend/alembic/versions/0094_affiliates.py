"""Affiliates: anyone may join, earning a share of the platform's own fee.

Revision ID: 0094_affiliates
Revises: 0093_vendor_created_at
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0094_affiliates"
down_revision: Union[str, None] = "0093_vendor_created_at"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "affiliate_profiles",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("vendor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("code", sa.String(16), nullable=False),
        sa.Column("active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("payout_note", sa.String(120), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["vendor_id"], ["vendors.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("vendor_id", name="uq_affiliate_profiles_vendor"),
        sa.UniqueConstraint("code"),
    )
    op.create_index("ix_affiliate_profiles_code", "affiliate_profiles", ["code"])
    op.create_index("ix_affiliate_profiles_active", "affiliate_profiles", ["active", "created_at"])

    op.create_table(
        "affiliate_attributions",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("affiliate_vendor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("buyer_vendor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("code", sa.String(16), nullable=False),
        sa.Column("merchant_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("link_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("status", sa.String(12), server_default="pending", nullable=False),
        sa.Column("converted_at", sa.DateTime(), nullable=True),
        sa.Column("expires_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["affiliate_vendor_id"], ["vendors.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["buyer_vendor_id"], ["vendors.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["merchant_id"], ["receipt_merchants.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["link_id"], ["referral_links.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("status IN ('pending','converted','expired')", name="ck_affiliate_attributions_status"),
        sa.CheckConstraint("affiliate_vendor_id <> buyer_vendor_id", name="ck_affiliate_not_self"),
        sa.UniqueConstraint("affiliate_vendor_id", "buyer_vendor_id", name="uq_affiliate_attribution_pair"),
    )
    op.create_index("ix_affiliate_attributions_affiliate_status", "affiliate_attributions",
                    ["affiliate_vendor_id", "status"])
    op.create_index("ix_affiliate_attributions_buyer", "affiliate_attributions", ["buyer_vendor_id"])

    op.create_table(
        "affiliate_earnings",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("affiliate_vendor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("attribution_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("buyer_vendor_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("receipt_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("receipt_merchant_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("platform_fee_kes", sa.Integer(), server_default="0", nullable=False),
        sa.Column("share_bps", sa.Integer(), server_default="0", nullable=False),
        sa.Column("affiliate_kes", sa.Integer(), server_default="0", nullable=False),
        sa.Column("platform_kes", sa.Integer(), server_default="0", nullable=False),
        sa.Column("status", sa.String(12), server_default="payable", nullable=False),
        sa.Column("paid_reference", sa.String(120), nullable=True),
        sa.Column("paid_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["affiliate_vendor_id"], ["vendors.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["attribution_id"], ["affiliate_attributions.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["buyer_vendor_id"], ["vendors.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["receipt_id"], ["receipts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["receipt_merchant_id"], ["receipt_merchants.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("status IN ('payable','paid','void')", name="ck_affiliate_earnings_status"),
        sa.CheckConstraint("platform_fee_kes >= 0", name="ck_affiliate_earnings_fee_nonneg"),
        sa.CheckConstraint("affiliate_kes >= 0 AND platform_kes >= 0", name="ck_affiliate_earnings_split_nonneg"),
        sa.CheckConstraint("affiliate_kes + platform_kes = platform_fee_kes",
                           name="ck_affiliate_earnings_split_exact"),
        # The owner's ceiling, enforced by the database as well as the service.
        sa.CheckConstraint("share_bps >= 0 AND share_bps < 5000", name="ck_affiliate_earnings_share_cap"),
        sa.UniqueConstraint("receipt_id", name="uq_affiliate_earnings_receipt"),
    )
    op.create_index("ix_affiliate_earnings_affiliate_status", "affiliate_earnings",
                    ["affiliate_vendor_id", "status"])


def downgrade() -> None:
    op.drop_table("affiliate_earnings")
    op.drop_table("affiliate_attributions")
    op.drop_table("affiliate_profiles")
