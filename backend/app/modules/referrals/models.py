"""Referral tables.

The money rule is structural, not a comment: there is no wallet, no balance and
no payout instruction on any row. `bounty_kes` is what the merchant promised;
`bounty_status` records whether the merchant says they paid it directly.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean, CheckConstraint, Column, DateTime, ForeignKey, Index, Integer,
    String, Text, UniqueConstraint, func,
)
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base

CAMPAIGN_STATUSES = ("active", "paused", "ended")
REFERRAL_STATUSES = ("pending", "qualified", "rejected")
BOUNTY_STATUSES = ("not_due", "due", "paid")
REFERRAL_COUNTRY_CODES = ("KE", "UG", "ET", "TZ")


def _in(column: str, values) -> str:
    return f"{column} IN (" + ", ".join(f"'{v}'" for v in values) + ")"


class ReferralCampaign(Base):
    """A merchant-funded bounty for bringing a *new paying customer*.

    `reward_points` are platform points, not cash. `reward_kes` is a bounty the
    merchant pays directly. At least one must be positive so a campaign can never
    ask people to work for nothing.
    """

    __tablename__ = "referral_campaigns"
    __table_args__ = (
        CheckConstraint(_in("status", CAMPAIGN_STATUSES), name="ck_referral_campaigns_status"),
        CheckConstraint(_in("country_code", REFERRAL_COUNTRY_CODES), name="ck_referral_campaigns_country"),
        CheckConstraint("reward_points >= 0", name="ck_referral_campaigns_points_nonneg"),
        CheckConstraint("reward_kes >= 0", name="ck_referral_campaigns_kes_nonneg"),
        CheckConstraint("reward_points > 0 OR reward_kes > 0", name="ck_referral_campaigns_reward"),
        CheckConstraint("max_referrals BETWEEN 1 AND 500", name="ck_referral_campaigns_max"),
        Index("ix_referral_campaigns_region_status", "region_slug", "status"),
        Index("ix_referral_campaigns_merchant", "merchant_vendor_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    merchant_vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False,
    )
    receipt_merchant_id = Column(
        UUID(as_uuid=True), ForeignKey("receipt_merchants.id", ondelete="CASCADE"), nullable=False,
    )
    title = Column(String(160), nullable=False)
    description = Column(Text, nullable=True)
    region_slug = Column(String(60), nullable=False, default="nyanza", server_default="nyanza")
    country_code = Column(String(2), nullable=False, default="KE", server_default="KE")
    reward_points = Column(Integer, nullable=False, default=0, server_default="0")
    reward_kes = Column(Integer, nullable=False, default=0, server_default="0")
    max_referrals = Column(Integer, nullable=False, default=10, server_default="10")
    status = Column(String(12), nullable=False, default="active", server_default="active")
    starts_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())
    ends_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())
    updated_at = Column(
        DateTime, nullable=False, default=datetime.utcnow, server_default=func.now(), onupdate=datetime.utcnow,
    )


class ReferralLink(Base):
    """A person's shareable code for one campaign. A code never proves a sale."""

    __tablename__ = "referral_links"
    __table_args__ = (
        UniqueConstraint("campaign_id", "referrer_vendor_id", name="uq_referral_links_person_campaign"),
        Index("ix_referral_links_referrer", "referrer_vendor_id"),
        Index("ix_referral_links_campaign", "campaign_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    campaign_id = Column(
        UUID(as_uuid=True), ForeignKey("referral_campaigns.id", ondelete="CASCADE"), nullable=False,
    )
    referrer_vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False,
    )
    code = Column(String(16), nullable=False, unique=True, index=True)
    active = Column(Boolean, nullable=False, default=True, server_default="true")
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())


class Referral(Base):
    """One invited person and the evidence that decides whether it counts.

    It begins `pending`. Only a verified receipt at the campaign's shop can move
    it to `qualified`, and a person who was already a customer before the invite
    is rejected rather than rewarded.
    """

    __tablename__ = "referrals"
    __table_args__ = (
        CheckConstraint(_in("status", REFERRAL_STATUSES), name="ck_referrals_status"),
        CheckConstraint(_in("bounty_status", BOUNTY_STATUSES), name="ck_referrals_bounty_status"),
        CheckConstraint("reward_points >= 0", name="ck_referrals_points_nonneg"),
        CheckConstraint("bounty_kes >= 0", name="ck_referrals_kes_nonneg"),
        CheckConstraint(
            "referrer_vendor_id <> referred_vendor_id", name="ck_referrals_not_self",
        ),
        UniqueConstraint("campaign_id", "referred_vendor_id", name="uq_referrals_campaign_person"),
        UniqueConstraint("receipt_id", name="uq_referrals_receipt"),
        Index("ix_referrals_referrer_status", "referrer_vendor_id", "status"),
        Index("ix_referrals_campaign_status", "campaign_id", "status"),
        Index("ix_referrals_referred", "referred_vendor_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    campaign_id = Column(
        UUID(as_uuid=True), ForeignKey("referral_campaigns.id", ondelete="CASCADE"), nullable=False,
    )
    link_id = Column(
        UUID(as_uuid=True), ForeignKey("referral_links.id", ondelete="SET NULL"), nullable=True,
    )
    referrer_vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False,
    )
    referred_vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False,
    )
    status = Column(String(12), nullable=False, default="pending", server_default="pending")
    qualified_at = Column(DateTime, nullable=True)
    receipt_id = Column(
        UUID(as_uuid=True), ForeignKey("receipts.id", ondelete="SET NULL"), nullable=True,
    )
    receipt_merchant_id = Column(
        UUID(as_uuid=True), ForeignKey("receipt_merchants.id", ondelete="SET NULL"), nullable=True,
    )
    receipt_total = Column(Integer, nullable=True)
    reward_points = Column(Integer, nullable=False, default=0, server_default="0")
    bounty_kes = Column(Integer, nullable=False, default=0, server_default="0")
    bounty_status = Column(String(12), nullable=False, default="not_due", server_default="not_due")
    bounty_marked_at = Column(DateTime, nullable=True)
    bounty_note = Column(String(255), nullable=True)
    rejected_reason = Column(String(255), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())
    updated_at = Column(
        DateTime, nullable=False, default=datetime.utcnow, server_default=func.now(), onupdate=datetime.utcnow,
    )


# ═════════════════════════════════════════════════════════════════════════════
# AFFILIATES (migration 0094)
# -----------------------------------------------------------------------------
# Anyone may join. The affiliate earns a share of the platform's OWN fee, which
# is why `platform_kes` and `affiliate_kes` both live on the earning row: the
# split is part of the record, not something a report has to reconstruct.
#
# There is no balance column anywhere. An affiliate's balance is
# `SUM(affiliate_kes) WHERE status = 'payable'`, computed on read.
# ═════════════════════════════════════════════════════════════════════════════

AFFILIATE_STATUSES = ("pending", "converted", "expired")
EARNING_STATUSES = ("payable", "paid", "void")


class AffiliateProfile(Base):
    """One row per member who joined the affiliate programme.

    `active` exists instead of deletion: leaving must not cascade earned money
    out of existence, so a departing affiliate keeps every payable row.
    """

    __tablename__ = "affiliate_profiles"
    __table_args__ = (
        UniqueConstraint("vendor_id", name="uq_affiliate_profiles_vendor"),
        Index("ix_affiliate_profiles_active", "active", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False)
    code = Column(String(16), nullable=False, unique=True, index=True)
    active = Column(Boolean, nullable=False, default=True, server_default="true")
    payout_note = Column(String(120), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())
    updated_at = Column(
        DateTime, nullable=False, default=datetime.utcnow, server_default=func.now(), onupdate=datetime.utcnow,
    )


class AffiliateAttribution(Base):
    """Who introduced whom. A claim, not a payment — it earns nothing by itself."""

    __tablename__ = "affiliate_attributions"
    __table_args__ = (
        CheckConstraint(_in("status", AFFILIATE_STATUSES), name="ck_affiliate_attributions_status"),
        CheckConstraint("affiliate_vendor_id <> buyer_vendor_id", name="ck_affiliate_not_self"),
        UniqueConstraint("affiliate_vendor_id", "buyer_vendor_id", name="uq_affiliate_attribution_pair"),
        Index("ix_affiliate_attributions_affiliate_status", "affiliate_vendor_id", "status"),
        Index("ix_affiliate_attributions_buyer", "buyer_vendor_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    affiliate_vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False,
    )
    buyer_vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False,
    )
    code = Column(String(16), nullable=False)
    merchant_id = Column(
        UUID(as_uuid=True), ForeignKey("receipt_merchants.id", ondelete="SET NULL"), nullable=True,
    )
    link_id = Column(
        UUID(as_uuid=True), ForeignKey("referral_links.id", ondelete="SET NULL"), nullable=True,
    )
    status = Column(String(12), nullable=False, default="pending", server_default="pending")
    converted_at = Column(DateTime, nullable=True)
    expires_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())
    updated_at = Column(
        DateTime, nullable=False, default=datetime.utcnow, server_default=func.now(), onupdate=datetime.utcnow,
    )


class AffiliateEarning(Base):
    """One verified purchase, split between the platform and the affiliate.

    `receipt_id` is unique: a receipt can pay an affiliate once, no matter how
    many times the engine runs. Both halves of the split are stored so the row
    can be audited without recomputing a rate that may since have changed.
    """

    __tablename__ = "affiliate_earnings"
    __table_args__ = (
        CheckConstraint(_in("status", EARNING_STATUSES), name="ck_affiliate_earnings_status"),
        CheckConstraint("platform_fee_kes >= 0", name="ck_affiliate_earnings_fee_nonneg"),
        CheckConstraint("affiliate_kes >= 0 AND platform_kes >= 0", name="ck_affiliate_earnings_split_nonneg"),
        CheckConstraint(
            "affiliate_kes + platform_kes = platform_fee_kes", name="ck_affiliate_earnings_split_exact",
        ),
        CheckConstraint("share_bps >= 0 AND share_bps < 5000", name="ck_affiliate_earnings_share_cap"),
        UniqueConstraint("receipt_id", name="uq_affiliate_earnings_receipt"),
        Index("ix_affiliate_earnings_affiliate_status", "affiliate_vendor_id", "status"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    affiliate_vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False,
    )
    attribution_id = Column(
        UUID(as_uuid=True), ForeignKey("affiliate_attributions.id", ondelete="SET NULL"), nullable=True,
    )
    buyer_vendor_id = Column(
        UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False,
    )
    receipt_id = Column(
        UUID(as_uuid=True), ForeignKey("receipts.id", ondelete="CASCADE"), nullable=False,
    )
    receipt_merchant_id = Column(
        UUID(as_uuid=True), ForeignKey("receipt_merchants.id", ondelete="SET NULL"), nullable=True,
    )
    platform_fee_kes = Column(Integer, nullable=False, default=0, server_default="0")
    share_bps = Column(Integer, nullable=False, default=0, server_default="0")
    affiliate_kes = Column(Integer, nullable=False, default=0, server_default="0")
    platform_kes = Column(Integer, nullable=False, default=0, server_default="0")
    status = Column(String(12), nullable=False, default="payable", server_default="payable")
    paid_reference = Column(String(120), nullable=True)
    paid_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=func.now())
    updated_at = Column(
        DateTime, nullable=False, default=datetime.utcnow, server_default=func.now(), onupdate=datetime.utcnow,
    )
