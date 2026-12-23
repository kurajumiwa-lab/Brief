"""
The heart: opportunity circulation.

The body does not wait for an organ to notice blood — the heart pushes it
everywhere, capillaries first. So does this: on every beat, live opportunities
(`market_opportunities`) and open work (`business_requests`, open hustle
call-ups — the working-unit map) are pushed to the
vendors who can act on them, near-first but *not* near-only — a request in
Kisumu reaches a supplier in Mombasa the same way oxygen reaches a toe.

Distance tiers (the capillary map):

    home    the same estate     — pain class: act today, it is next door
    near    the same town       — pain class
    region  the same county     — touch class: worth the trip
    afar    anywhere else       — touch class: the long circulation

Matching is honest text matching on estate/town/county names — every trader
knows their market; not every trader pins coordinates. A beat never repeats
itself: a vendor who already received one signal for one opportunity keeps
their peace (the body does not re-fire a reflex for the same stimulus).
"""

import logging
import re
from datetime import datetime, timedelta
from typing import List, Optional, Tuple
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.hustle import HustleJobCall
from app.models.notification import Notification, NotificationType
from app.models.vendor import Vendor, VendorRole
from app.modules.body.nervous import NerveClass
from app.modules.market_opportunities.models import MarketOpportunity
from app.modules.trade.models import BusinessRequest, RequestStatus
from app.services.notification_service import create_notification

log = logging.getLogger("brief.body.heart")

#: Capillaries are many; a beat is one pump. Per vessel per beat: the near
#: tiers get the first blood, afar gets a controlled share, nobody gets flooded.
TIER_BUDGET = {"home": 8, "near": 8, "region": 6, "afar": 6}
VESSELS_PER_BEAT = 20
TIER_NERVE = {
    "home": NerveClass.PAIN,
    "near": NerveClass.PAIN,
    "region": NerveClass.TOUCH,
    "afar": NerveClass.TOUCH,
}

_WORD = re.compile(r"[a-z0-9]+")


def _norm(text: Optional[str]) -> List[str]:
    return _WORD.findall((text or "").lower())


def tier_for(location: str, vendor: Vendor) -> str:
    """Where this vendor stands relative to an opportunity's place name."""
    place = _norm(location)
    if not place:
        return "afar"
    estate = _norm(getattr(vendor, "estate", None))
    town = _norm(getattr(vendor, "town", None))
    county = _norm(getattr(vendor, "county", None))
    if estate and any(w in place for w in estate):
        return "home"
    if town and any(w in place for w in town):
        return "near"
    if county and any(w in place for w in county):
        return "region"
    return "afar"


def _already_told(db_rows: list[Notification], key: str, vessel_id: UUID) -> set[UUID]:
    """Recipients already carrying a signal for this vessel (any prior beat)."""
    told = set()
    needle = str(vessel_id)
    for n in db_rows:
        if (n.data or {}).get(key) == needle:
            told.add(n.recipient_id)
    return told


async def _circulate(
    db: AsyncSession,
    *,
    vessels: list[tuple[UUID, str, str, UUID]],
    key: str,
) -> dict:
    """Push one class of vessel to the network. `vessels` = (id, title, location, owner)."""
    sent = {"home": 0, "near": 0, "region": 0, "afar": 0}
    if not vessels:
        return sent

    vendors = (await db.execute(
        select(Vendor).where(Vendor.current_role.in_((VendorRole.SOURCING, VendorRole.BOTH)))
        # a stable order: the beat must circulate the same way every time, not
        # however the database felt like returning rows today
        .order_by(Vendor.created_at.asc(), Vendor.id.asc())
    )).scalars().all()
    if not vendors:
        return sent

    prior = (await db.execute(
        select(Notification).where(Notification.notification_type == NotificationType.OPPORTUNITY_MATCH)
    )).scalars().all()

    for vessel_id, title, location, owner_id in vessels[:VESSELS_PER_BEAT]:
        told = _already_told(prior, key, vessel_id)
        buckets: dict[str, List[Vendor]] = {"home": [], "near": [], "region": [], "afar": []}
        for v in vendors:
            if v.id == owner_id or v.id in told:
                continue
            buckets[tier_for(location, v)].append(v)

        for tier in ("home", "near", "region", "afar"):
            for v in buckets[tier][:TIER_BUDGET[tier]]:
                near = tier in ("home", "near")
                await create_notification(
                    db, v.id, NotificationType.OPPORTUNITY_MATCH,
                    ("Near home: " if near else "From afar: ") + title[:150],
                    (f"{location} · {tier} for you" if location else tier),
                    sender_id=None,
                    data={
                        "organ": "heart",
                        key: str(vessel_id),
                        "tier": tier,
                        "nerve_class": TIER_NERVE[tier].value,
                    },
                )
                sent[tier] += 1
    return sent


async def beat(db: AsyncSession) -> dict:
    """One pump: circulate live opportunities and open work, near-first."""
    now = datetime.utcnow()
    opps = (await db.execute(
        select(MarketOpportunity).where(
            MarketOpportunity.active.is_(True),
            MarketOpportunity.reserved.is_(False),
        ).order_by(MarketOpportunity.created_at.desc()).limit(VESSELS_PER_BEAT)
    )).scalars().all()
    reqs = (await db.execute(
        select(BusinessRequest).where(
            BusinessRequest.status == RequestStatus.OPEN,
            BusinessRequest.created_at >= now - timedelta(days=30),
        ).order_by(BusinessRequest.created_at.desc()).limit(VESSELS_PER_BEAT)
    )).scalars().all()

    opp_sent = await _circulate(
        db,
        vessels=[(o.id, o.title, o.location, o.seller_id) for o in opps],
        key="opportunity_id",
    )
    req_sent = await _circulate(
        db,
        vessels=[(r.id, (r.description or "Open request")[:80], r.location, r.requester_vendor_id) for r in reqs],
        key="request_id",
    )
    # The working-unit map (docs/physiology-map.md, "what grows next"): hire
    # and work vessels beyond business_requests — open hustle call-ups
    # circulate the same way, near-first, under the same never-repeat rule.
    callups = (await db.execute(
        select(HustleJobCall).where(
            HustleJobCall.status == "open",
            HustleJobCall.expires_at > now,
            HustleJobCall.created_at >= now - timedelta(days=30),
        ).order_by(HustleJobCall.created_at.desc()).limit(VESSELS_PER_BEAT)
    )).scalars().all()
    callup_sent = await _circulate(
        db,
        vessels=[(c.id, (c.title or "Open work")[:80], c.location, c.vendor_id) for c in callups],
        key="callup_id",
    )
    near = (opp_sent["home"] + opp_sent["near"] + req_sent["home"] + req_sent["near"]
            + callup_sent["home"] + callup_sent["near"])
    afar = (opp_sent["region"] + opp_sent["afar"] + req_sent["region"] + req_sent["afar"]
            + callup_sent["region"] + callup_sent["afar"])
    result = {
        "beat_at": now.isoformat(),
        "vessels": {"opportunities": len(opps), "requests": len(reqs), "call_ups": len(callups)},
        "delivered": {"near_home": near, "from_afar": afar},
    }
    log.info("heart: beat — %s", result)
    return result


async def pulse_summary(db: AsyncSession) -> dict:
    """The heartbeat line for the home surface. Real counts, or silence."""
    opp_count = int((await db.execute(
        select(MarketOpportunity.id).where(
            MarketOpportunity.active.is_(True), MarketOpportunity.reserved.is_(False))
    )).scalars().all().__len__())
    req_count = int((await db.execute(
        select(BusinessRequest.id).where(BusinessRequest.status == RequestStatus.OPEN)
    )).scalars().all().__len__())
    since = datetime.utcnow() - timedelta(hours=24)
    signals = (await db.execute(
        select(Notification).where(
            Notification.notification_type == NotificationType.OPPORTUNITY_MATCH,
            Notification.created_at >= since,
        )
    )).scalars().all()
    near = sum(1 for n in signals if (n.data or {}).get("tier") in ("home", "near"))
    afar = len(signals) - near
    callup_count = int(len((await db.execute(
        select(HustleJobCall.id).where(
            HustleJobCall.status == "open",
            HustleJobCall.expires_at > datetime.utcnow())
    )).scalars().all()))
    return {
        "circulating": {"opportunities": opp_count, "requests": req_count, "call_ups": callup_count},
        "last_24h": {"near_home": near, "from_afar": afar},
    }
