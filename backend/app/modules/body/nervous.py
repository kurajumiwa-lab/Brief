"""
The nervous system: every signal a vendor receives is classed, not flat.

Four classes, borrowed from the literal body because they describe literal
delivery behaviour, not decoration:

    reflex        drop everything — money, safety, a dispute in motion
    pain          act today — a deal, a booking, an opportunity near home
    touch         routine contact — follows, invites, confirmations
    proprioception  background vitals — the platform humming; no badge

`classify()` is the working code's priority brain: every notification that
passes through `app.services.notification_service` gets its class here at
birth. Clients that sort by class (urgent first) stop treating a follower and
a failed payment as the same event. New notification types land in `touch` by
default and earn their promotion in this table — a deliberate act, the way a
reflex arc is.
"""

from enum import Enum as PyEnum
from typing import Iterable, List, Optional

from app.models.notification import NotificationType


class NerveClass(str, PyEnum):
    REFLEX = "reflex"
    PAIN = "pain"
    TOUCH = "touch"
    PROPRIOCEPTION = "proprioception"


#: How loud each class is, for sorting (lower = louder).
_RANK = {
    NerveClass.REFLEX: 0,
    NerveClass.PAIN: 1,
    NerveClass.TOUCH: 2,
    NerveClass.PROPRIOCEPTION: 3,
}

_REFLEX = (
    NotificationType.PAYMENT_UPDATE,
    NotificationType.TRADE_PROOF_DISPUTED,
    NotificationType.DEAL_ACCEPTED,
    NotificationType.DEAL_DECLINED,
    NotificationType.SOURCE_CANCELLED,
    NotificationType.EVENT_PAYMENT_REJECTED,
    NotificationType.EVENT_HOLD_EXPIRED,
    NotificationType.LIST_REJECTED,
    NotificationType.CLAIM_VERIFICATION_REQUESTED,
)
_PAIN = (
    NotificationType.SOURCE_REQUEST,
    NotificationType.DEAL_PROPOSAL,
    NotificationType.DEAL_COUNTERED,
    NotificationType.BOOKING_REQUEST,
    NotificationType.DELIVERY_QUOTE_REQUEST,
    NotificationType.GROUP_JOIN_REQUEST,
    NotificationType.CLAIM_REJECTED,
    NotificationType.CLAIM_EXPIRING,
    NotificationType.STOCK_LOW,
    NotificationType.TRADE_PROOF_REQUEST,
    NotificationType.EVENT_PAYMENT_SUBMITTED,
    NotificationType.EVENT_WAITLIST_PROMOTED,
    NotificationType.FLASH_DROP_CLAIM,
    NotificationType.LISTING_ENQUIRY,
    NotificationType.OPPORTUNITY_MATCH,
    NotificationType.LICENCE_UPDATE,
)
_PROPRIOCEPTION = (
    NotificationType.SOURCE_RECEIVED,
    NotificationType.STOCK_VERIFIED,
    NotificationType.PARASITISM_MILESTONE,
    NotificationType.BENEFIT_UPDATE,
    NotificationType.GOVERNANCE_UPDATE,
    NotificationType.APPEAL_UPDATE,
    NotificationType.CLAIM_VERIFIED,
    NotificationType.BOOKING_UPDATE,
    NotificationType.ROUTE_UPDATE,
)
# Everything else is routine contact: invites, follows, reminders, social
# confirmations, system announcements. Stated by omission on purpose.

NERVE_BY_TYPE = {}
NERVE_BY_TYPE.update({t: NerveClass.REFLEX for t in _REFLEX})
NERVE_BY_TYPE.update({t: NerveClass.PAIN for t in _PAIN})
NERVE_BY_TYPE.update({t: NerveClass.PROPRIOCEPTION for t in _PROPRIOCEPTION})


def classify(notification_type, data: Optional[dict] = None) -> NerveClass:
    """The priority brain: type first, then the body's own overrides.

    `data` may carry `nerve_class` — used by organs that know better than the
    table (the heart classifies an opportunity *near home* as pain and the same
    opportunity from afar as touch). The override must name a real class;
    a typo falls back to the table rather than lying about urgency.
    """
    override = (data or {}).get("nerve_class")
    if isinstance(override, str):
        try:
            return NerveClass(override)
        except ValueError:
            pass
    return NERVE_BY_TYPE.get(notification_type, NerveClass.TOUCH)


def urgent_first(rows: Iterable) -> List:
    """Sort notifications the way the spine orders a queue: reflex first."""
    def key(row):
        cls = getattr(row, "nerve_class", None)
        try:
            rank = _RANK[NerveClass(cls)]
        except (ValueError, KeyError, TypeError):
            rank = _RANK[NerveClass.TOUCH]
        return (rank, -(row.created_at.timestamp() if row.created_at else 0))
    return sorted(rows, key=key)
