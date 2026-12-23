"""
The lymphatic system: quality drain for what creators publish.

The body does not insult a failing organ — it drains what is stagnant, returns
what is useful, and raises a fever when something must be fought. Same here:

    advice    the quiet first pass: a specific, fixable finding ("3 slides and
              2 opens in 48h") delivered as a note the creator can act on
    flagged   the correction window (7 days) passed and the finding stood —
              now the creator must correct it themselves; the flag is visible
              and names the exact fix
    resolved  the creator fixed or retired it

The scan covers publications (`editions`) and shelves (`stock_items`):

    stale_listing   a visible line untouched for STALE_LISTING_DAYS — prices
                    move; confirm the price or let the line rest
    quiet_shelf     a shelf with visible lines, none touched for
                    QUIET_SHELF_DAYS — one fresh line wakes a shelf

Every piece of advice is computed from real numbers; when nothing is wrong,
the lymph says nothing at all.
"""

import logging
from datetime import datetime, timedelta
from typing import List, Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.stock import StockItem
from app.modules.body.models import LymphReport
from app.modules.editions.models import Edition

log = logging.getLogger("brief.body.lymph")

CORRECTION_WINDOW_DAYS = 7
MATURE_HOURS = 48
LOW_REACH_OPENS = 3
MIN_SLIDES = 3
STALE_DRAFT_DAYS = 7
STALE_LISTING_DAYS = 30
QUIET_SHELF_DAYS = 14


def _slides(edition) -> int:
    try:
        return len(edition.slides or [])
    except TypeError:
        return 0


async def _upsert(db: AsyncSession, *, vendor_id, subject_type, subject_id, signal,
                  headline, advice) -> Optional[LymphReport]:
    row = (await db.execute(
        select(LymphReport).where(
            LymphReport.subject_type == subject_type,
            LymphReport.subject_id == subject_id,
            LymphReport.signal == signal,
        )
    )).scalars().first()
    now = datetime.utcnow()
    if row is None:
        row = LymphReport(
            vendor_id=vendor_id, subject_type=subject_type, subject_id=subject_id,
            signal=signal, state="advice", headline=headline[:200], advice=advice,
        )
        db.add(row)
    else:
        row.headline, row.advice = headline[:200], advice
        if row.state == "advice" and row.created_at and row.created_at < now - timedelta(days=CORRECTION_WINDOW_DAYS):
            row.state = "flagged"
            row.flagged_at = now
    return row


async def drain(db: AsyncSession) -> List[LymphReport]:
    """One drainage pass over every creator's publications."""
    now = datetime.utcnow()
    findings: List[LymphReport] = []
    editions = (await db.execute(select(Edition))).scalars().all()
    for ed in editions:
        if ed.status == "published":
            age_h = (now - (ed.published_at or ed.created_at or now)).total_seconds() / 3600
            opens = int(ed.opens or 0)
            taps = int(ed.taps or 0)
            if age_h >= MATURE_HOURS and opens < LOW_REACH_OPENS and taps == 0:
                findings.append(await _upsert(
                    db, vendor_id=ed.publisher_id, subject_type="edition", subject_id=ed.id,
                    signal="low_reach",
                    headline=f"Low reach: “{(ed.title or '')[:60]}”",
                    advice=(f"{opens} opens and {taps} taps in {int(age_h // 24)} days. "
                            "A stronger cover line and one clear next step usually turn this around — "
                            "or retire it so your desk stays sharp."),
                ))
            if _slides(ed) < MIN_SLIDES:
                findings.append(await _upsert(
                    db, vendor_id=ed.publisher_id, subject_type="edition", subject_id=ed.id,
                    signal="thin_story",
                    headline=f"Thin story: “{(ed.title or '')[:60]}”",
                    advice=(f"{_slides(ed)} slide(s). Readers finish short stories fast but remember little. "
                            f"Bring it to {MIN_SLIDES}+ slides: one idea, one proof, one invitation."),
                ))
        elif ed.status == "draft" and ed.created_at and ed.created_at < now - timedelta(days=STALE_DRAFT_DAYS):
            findings.append(await _upsert(
                db, vendor_id=ed.publisher_id, subject_type="edition", subject_id=ed.id,
                signal="stale_draft",
                headline=f"Unpublished draft: “{(ed.title or '')[:60]}”",
                advice=(f"A draft for {STALE_DRAFT_DAYS}+ days. Finish it, or let it go — "
                        "half-published ideas weigh on a desk."),
            ))
    # ── the shelf: what the network can actually source ──────────────────
    items = (await db.execute(
        select(StockItem).where(
            StockItem.visible_to_network.is_(True),
            StockItem.archived_at.is_(None),
        )
    )).scalars().all()

    visible_by_vendor: dict = {}
    for item in items:
        visible_by_vendor.setdefault(item.vendor_id, []).append(item)
        touched = item.updated_at or item.created_at or now
        age_days = (now - touched).days
        if age_days >= STALE_LISTING_DAYS:
            findings.append(await _upsert(
                db, vendor_id=item.vendor_id, subject_type="listing", subject_id=item.id,
                signal="stale_listing",
                headline=f"Untouched line: “{(item.name or '')[:60]}”",
                advice=(f"Visible to the network and untouched for {age_days} days. "
                        "Prices move — confirm the price, update the line, or let it rest "
                        "by hiding it. A stale quote is worse than no quote."),
            ))

    for vendor_id, lines in visible_by_vendor.items():
        latest = max((line.updated_at or line.created_at or now) for line in lines)
        quiet_days = (now - latest).days
        if quiet_days >= QUIET_SHELF_DAYS:
            first = min(lines, key=lambda line: line.created_at or now)
            findings.append(await _upsert(
                db, vendor_id=vendor_id, subject_type="shelf", subject_id=first.id,
                signal="quiet_shelf",
                headline="Your shelf has been quiet",
                advice=(f"{len(lines)} visible line{'s' if len(lines) != 1 else ''}, none touched "
                        f"in {quiet_days} days. One fresh line wakes a shelf — add what you "
                        "actually have today, even if it is one thing."),
            ))

    await db.flush()
    log.info("lymph: drained — %d findings", len(findings))
    return findings


async def report_for(db: AsyncSession, vendor_id, include_resolved: bool = False) -> List[LymphReport]:
    query = select(LymphReport).where(LymphReport.vendor_id == vendor_id)
    if not include_resolved:
        query = query.where(LymphReport.state != "resolved")
    return list((await db.execute(
        query.order_by(LymphReport.updated_at.desc()))).scalars().all())


async def resolve(db: AsyncSession, vendor_id, report_id: UUID) -> bool:
    row = await db.get(LymphReport, report_id)
    if not row or row.vendor_id != vendor_id:
        return False
    row.state = "resolved"
    row.resolved_at = datetime.utcnow()
    await db.commit()
    return True
