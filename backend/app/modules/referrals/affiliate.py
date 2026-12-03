"""AFFILIATES — anyone can join, and earns a share of what Wasta earns.

The owner's rule, in two halves:

  1. **Anyone can become an affiliate.** Not merchants only, not creators with
     an audience — every member has the same door.
  2. **An affiliate is paid a share of Wasta's own fee, capped below 50%.**
     It is never a cut of the seller's price. If Wasta charges a 5% platform
     fee on a KES 10,000 trade and the share is 40%, the affiliate earns
     KES 200, the seller still receives exactly what they would have without
     the affiliate, and Wasta keeps KES 300.

Two structural rules carry over from the rest of the platform and are enforced
here rather than documented:

* **No balance, ever.** An affiliate balance is a SUM over append-only
  `affiliate_earnings` rows. Nothing is stored as a mutable wallet, so there is
  no number in the database that can be withdrawn by the platform.
* **The platform does not move the money.** A qualified earning becomes
  `payable`; the platform records the transfer reference the affiliate was paid
  by (`paid_reference`, `paid_at`) and the row keeps its own audit trail. That
  is the same contract the referral bounties already use.

Evidence, not taps: an earning only exists when a *server-verified* receipt at
the attributed merchant arrives (`record_earning_for_receipt`). A click or a
code alone earns nothing — it produces a pending attribution that expires.
"""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta
from typing import Optional

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.config import settings
from app.models.notification import NotificationType
from app.models.receipts import Receipt, ReceiptMerchant
from app.models.vendor import Vendor
from app.services.notification_service import create_notification

from app.modules.referrals.models import (
    AffiliateAttribution, AffiliateEarning, AffiliateProfile, ReferralLink,
)

#: The ceiling the owner set. A share above this is refused at the door and
#: again at the database, so a future admin screen cannot exceed it either.
MAX_SHARE_BPS = 4_999  # 49.99%

#: An attribution that was never converted expires rather than sitting forever
#: and making a dashboard look like pipeline it does not have.
ATTRIBUTION_TTL_DAYS = 30

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


class AffiliateError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def _iso(value: Optional[datetime]) -> Optional[str]:
    return value.isoformat(timespec="seconds") + "Z" if value else None


def _code() -> str:
    return "A" + "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))


def share_bps_now() -> int:
    """The configured share of the platform fee, clamped to the ceiling.

    Read from settings on every call so the owner can change the share without
    a deploy — and so the clamp is impossible to forget.
    """
    raw = int(getattr(settings, "AFFILIATE_SHARE_BPS", 3_000) or 0)
    return max(0, min(raw, MAX_SHARE_BPS))


# ── the profile ──────────────────────────────────────────────────────────────


async def profile_for(db: AsyncSession, vendor: Vendor) -> Optional[AffiliateProfile]:
    return (await db.execute(
        select(AffiliateProfile).where(AffiliateProfile.vendor_id == vendor.id)
    )).scalar_one_or_none()


async def join(db: AsyncSession, vendor: Vendor, *, payout_note: Optional[str] = None) -> AffiliateProfile:
    """Every member may join. Joining twice returns the same profile."""
    row = await profile_for(db, vendor)
    if row is not None:
        return row
    note = " ".join((payout_note or "").split())[:120] or None
    row = AffiliateProfile(vendor_id=vendor.id, code=_code(), payout_note=note)
    db.add(row)
    await db.flush()
    return row


async def leave(db: AsyncSession, vendor: Vendor) -> None:
    """Leaving stops new attributions. Earned money is never forfeited.

    Deleting the profile would cascade the earnings away, which would be the
    platform keeping money it owes. So leaving sets `active = false` and leaves
    every payable row exactly where it is.
    """
    row = await profile_for(db, vendor)
    if row is None:
        raise AffiliateError("You are not an affiliate yet.", status=404)
    row.active = False
    row.updated_at = datetime.utcnow()
    await db.flush()


# ── attribution ──────────────────────────────────────────────────────────────


async def attribute(db: AsyncSession, buyer: Vendor, code: str, *, merchant_id: Optional[uuid.UUID] = None,
                    link_id: Optional[uuid.UUID] = None) -> AffiliateAttribution:
    """Tie a buyer to the affiliate who introduced them.

    Rules that make this honest:

    * you cannot attribute yourself (a founder cannot be their own customer);
    * the first affiliate to attribute a buyer inside the window keeps them,
      because re-attributing would let people trade the same customer;
    * the affiliate must be active.
    """
    cleaned = (code or "").strip().upper()
    if not cleaned:
        raise AffiliateError("An affiliate code is required.")
    affiliate = (await db.execute(
        select(AffiliateProfile).where(AffiliateProfile.code == cleaned)
    )).scalar_one_or_none()
    if affiliate is None:
        raise AffiliateError("That affiliate code does not exist.", status=404)
    if not affiliate.active:
        raise AffiliateError("That affiliate is no longer active.", status=409)
    if affiliate.vendor_id == buyer.id:
        raise AffiliateError("You cannot attribute yourself to your own code.")

    existing = (await db.execute(
        select(AffiliateAttribution).where(
            AffiliateAttribution.affiliate_vendor_id == affiliate.vendor_id,
            AffiliateAttribution.buyer_vendor_id == buyer.id,
        )
    )).scalar_one_or_none()
    if existing is not None:
        return existing

    row = AffiliateAttribution(
        affiliate_vendor_id=affiliate.vendor_id,
        buyer_vendor_id=buyer.id,
        code=cleaned,
        merchant_id=merchant_id,
        link_id=link_id,
        expires_at=datetime.utcnow() + timedelta(days=ATTRIBUTION_TTL_DAYS),
    )
    db.add(row)
    await db.flush()
    return row


# ── earnings ─────────────────────────────────────────────────────────────────


def split(platform_fee_kes: int, share_bps: Optional[int] = None) -> dict:
    """One fee, split between the platform and the affiliate. Pure and exact.

    Integer arithmetic throughout: the affiliate share never rounds up past the
    percentage, and the platform keeps the remainder — the same way a till
    splits a bill.
    """
    fee = max(0, int(platform_fee_kes or 0))
    bps = share_bps_now() if share_bps is None else max(0, min(int(share_bps), MAX_SHARE_BPS))
    affiliate_kes = fee * bps // 10_000
    return {
        "platform_fee_kes": fee,
        "share_bps": bps,
        "affiliate_kes": affiliate_kes,
        "platform_kes": fee - affiliate_kes,
    }


async def record_earning_for_receipt(
    db: AsyncSession, *, receipt: Receipt, buyer: Vendor, platform_fee_kes: int,
) -> Optional[AffiliateEarning]:
    """Create (or find) the earning for one verified receipt.

    Called by the receipt engine, after the receipt has been verified and its
    platform fee computed. There is deliberately no client-reachable route that
    creates an earning: money that can be claimed by posting to an endpoint is
    not evidence.
    """
    if int(platform_fee_kes or 0) <= 0:
        return None
    # Idempotency check FIRST: a receipt pays an affiliate once, even if the
    # engine runs again after the attribution has already been converted.
    already = (await db.execute(
        select(AffiliateEarning).where(AffiliateEarning.receipt_id == receipt.id)
    )).scalar_one_or_none()
    if already is not None:
        return already

    now = datetime.utcnow()
    attribution = (await db.execute(
        select(AffiliateAttribution).where(
            AffiliateAttribution.buyer_vendor_id == buyer.id,
            AffiliateAttribution.status == "pending",
        ).order_by(AffiliateAttribution.created_at.asc()).limit(1)
    )).scalar_one_or_none()
    if attribution is None:
        return None
    if attribution.expires_at and attribution.expires_at < now:
        attribution.status = "expired"
        await db.flush()
        return None
    # A merchant-scoped attribution only pays on that merchant's receipts.
    if attribution.merchant_id and receipt.merchant_id != attribution.merchant_id:
        return None

    money = split(platform_fee_kes)
    if money["affiliate_kes"] <= 0:
        return None

    row = AffiliateEarning(
        affiliate_vendor_id=attribution.affiliate_vendor_id,
        attribution_id=attribution.id,
        buyer_vendor_id=buyer.id,
        receipt_id=receipt.id,
        receipt_merchant_id=receipt.merchant_id,
        platform_fee_kes=money["platform_fee_kes"],
        share_bps=money["share_bps"],
        affiliate_kes=money["affiliate_kes"],
        platform_kes=money["platform_kes"],
        status="payable",
    )
    db.add(row)
    attribution.status = "converted"
    attribution.converted_at = now
    attribution.updated_at = now
    await db.flush()

    await create_notification(
        db, attribution.affiliate_vendor_id, NotificationType.SYSTEM,
        "You earned an affiliate share",
        f"KSh {money['affiliate_kes']:,} from a verified purchase. Wasta keeps "
        f"KSh {money['platform_kes']:,} of its own fee; the seller's price is untouched.",
        data={"earning_id": str(row.id)},
    )
    return row


async def mark_earning_paid(
    db: AsyncSession, vendor: Vendor, earning_id: uuid.UUID, *, reference: str,
) -> AffiliateEarning:
    """The affiliate records that the money reached them, with a reference.

    This is a statement about a transfer that already happened, not a payout
    instruction: the platform holds no funds, so it can only record what the
    affiliate attests to. The reference is required for exactly that reason.
    """
    row = (await db.execute(
        select(AffiliateEarning).where(
            AffiliateEarning.id == earning_id,
            AffiliateEarning.affiliate_vendor_id == vendor.id,
        )
    )).scalar_one_or_none()
    if row is None:
        raise AffiliateError("That earning was not found.", status=404)
    if row.status == "paid":
        return row
    if row.status != "payable":
        raise AffiliateError("Only a payable earning can be marked paid.", status=409)
    cleaned = " ".join((reference or "").split())[:120]
    if len(cleaned) < 3:
        raise AffiliateError("Add the M-Pesa or bank reference so the record is auditable.")
    row.status = "paid"
    row.paid_reference = cleaned
    row.paid_at = datetime.utcnow()
    row.updated_at = row.paid_at
    await db.flush()
    return row


async def overview(db: AsyncSession, vendor: Vendor) -> dict:
    affiliate = await profile_for(db, vendor)
    if affiliate is None:
        return {
            "joined": False,
            "share_bps": share_bps_now(),
            "max_share_bps": MAX_SHARE_BPS,
            "code": None,
            "summary": {"earned_kes": 0, "payable_kes": 0, "paid_kes": 0, "converted": 0, "pending": 0},
            "earnings": [],
            "rules": _rules(),
        }

    referrer = aliased(Vendor)
    rows = (await db.execute(
        select(AffiliateEarning, referrer)
        .join(referrer, referrer.id == AffiliateEarning.buyer_vendor_id)
        .where(AffiliateEarning.affiliate_vendor_id == vendor.id)
        .order_by(AffiliateEarning.created_at.desc())
        .limit(100)
    )).all()

    totals = (await db.execute(
        select(
            func.coalesce(func.sum(AffiliateEarning.affiliate_kes), 0),
            func.coalesce(func.sum(AffiliateEarning.affiliate_kes).filter(AffiliateEarning.status == "payable"), 0),
            func.coalesce(func.sum(AffiliateEarning.affiliate_kes).filter(AffiliateEarning.status == "paid"), 0),
            func.count(AffiliateEarning.id),
        ).where(AffiliateEarning.affiliate_vendor_id == vendor.id)
    )).one()

    converted = (await db.execute(
        select(func.count(AffiliateAttribution.id)).where(
            AffiliateAttribution.affiliate_vendor_id == vendor.id,
            AffiliateAttribution.status == "converted",
        )
    )).scalar() or 0
    pending = (await db.execute(
        select(func.count(AffiliateAttribution.id)).where(
            AffiliateAttribution.affiliate_vendor_id == vendor.id,
            AffiliateAttribution.status == "pending",
        )
    )).scalar() or 0

    return {
        "joined": bool(affiliate.active),
        "share_bps": share_bps_now(),
        "max_share_bps": MAX_SHARE_BPS,
        "code": affiliate.code if affiliate.active else None,
        "path": f"/a/{affiliate.code}" if affiliate.active else None,
        "payout_note": affiliate.payout_note,
        "summary": {
            "earned_kes": int(totals[0] or 0),
            "payable_kes": int(totals[1] or 0),
            "paid_kes": int(totals[2] or 0),
            "earnings": int(totals[3] or 0),
            "converted": int(converted),
            "pending": int(pending),
        },
        "earnings": [
            {
                "id": str(e.id),
                "status": e.status,
                "buyer": {"name": b.business_name, "handle": b.vendor_handle},
                "platform_fee_kes": int(e.platform_fee_kes or 0),
                "share_bps": int(e.share_bps or 0),
                "affiliate_kes": int(e.affiliate_kes or 0),
                "platform_kes": int(e.platform_kes or 0),
                "paid_reference": e.paid_reference,
                "paid_at": _iso(e.paid_at),
                "created_at": _iso(e.created_at),
            }
            for e, b in rows
        ],
        "rules": _rules(),
    }


def _rules() -> list[str]:
    return [
        "Anyone with an account can be an affiliate. There is no application and no audience needed.",
        f"An affiliate earns up to {MAX_SHARE_BPS / 100:.0f}% of WASTA'S OWN FEE — never a cut of the seller's price. "
        "The seller is paid exactly what they would have been paid without you.",
        "A share only exists once a verified receipt arrives. A code or a click earns nothing.",
        "Wasta holds no money for you. An earning is recorded, then paid directly, and you record the reference.",
    ]
