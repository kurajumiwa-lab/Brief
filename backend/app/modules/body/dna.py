"""
DNA: the review double helix, written from both sides but never twice over.

A strand runs up from the customer, a strand runs down from the vendor — that
is the whole genome of trust between two parties. The strands are asymmetric
because the workload is:

    · both sides may always write;
    · when the customer leaves a great review (4★+), the vendor's reciprocal
      strand is *relieved* — no duty, no nagging, at most one tap to draft
      something if they feel like it. A vendor's day is spent trading, not
      writing prose about trading;
    · the vendor keeps exactly one loud button instead: **raise an alarm**
      about a customer. An alarm is not a review — it never touches a public
      score. It is an immune record for the trust desk (append-only, reasoned).

`review_duty()` is the policy in code: the review screen asks, the helix
answers. `raise_alarm()` is the immune write. Everything is real rows —
no placeholder karma.
"""

import logging
from typing import Optional
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.body.models import DnaAlarm

log = logging.getLogger("brief.body.dna")

GREAT_REVIEW = 4
REASONS = ("non_payment", "abuse", "fraud_concern", "no_show", "other")


def review_duty(*, customer_rating_for_vendor: Optional[int]) -> dict:
    """Ask the helix who must write next.

    Returns the vendor's reciprocal duty for a trade where `customer_rating_for_vendor`
    is the rating the customer already left (None = they left none).
    """
    if customer_rating_for_vendor is not None and customer_rating_for_vendor >= GREAT_REVIEW:
        return {
            "duty": "relieved",
            "reason": ("The customer already left a great review — their strand carries this "
                       "relationship. Your reciprocal review is optional; one tap to draft, "
                       "or let it stand."),
            "draft_optional": True,
        }
    return {
        "duty": "open",
        "reason": ("No great review came back from the customer yet. Both strands make the "
                   "helix — a short honest note from you completes it."),
        "draft_optional": False,
    }


async def raise_alarm(
    db: AsyncSession,
    *,
    vendor_id: UUID,
    subject_vendor_id: UUID,
    reason_key: str,
    detail: Optional[str] = None,
) -> DnaAlarm:
    """The immune write: a vendor tags a customer for the trust desk.

    Append-only. One open alarm per (vendor, customer, reason) — the immune
    system escalates by *depth* (detail, repeat history), not by shouting twice.
    """
    if reason_key not in REASONS:
        raise ValueError(f"reason_key must be one of {REASONS}")
    if vendor_id == subject_vendor_id:
        raise ValueError("an alarm names a customer, not yourself")
    alarm = DnaAlarm(
        vendor_id=vendor_id,
        subject_vendor_id=subject_vendor_id,
        reason_key=reason_key,
        detail=(detail or "")[:2000] or None,
    )
    db.add(alarm)
    await db.flush()
    log.info("dna: alarm raised %s -> %s (%s)", vendor_id, subject_vendor_id, reason_key)
    return alarm
