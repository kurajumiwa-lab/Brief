"""Digest services: the daily habit, the quiz bookkeeping, the desk, the pipeline."""

import logging
from datetime import date, datetime
from typing import Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.digest import content
from app.modules.digest.models import DigestItem, DigestProgress, StorySubmission

log = logging.getLogger("brief.digest")

#: The desk's standard honorarium, in network points (the platform holds no
#: money; the reward is points + byline + the desk — recorded, never promised
#: as cash).
SUBMISSION_REWARD_POINTS = 50


def to_dict(item: DigestItem, *, include_answer: bool = False) -> dict:
    d = {
        "id": str(item.id),
        "kind": item.kind,
        "topic": item.topic,
        "title": item.title,
        "body": item.body,
        "question": item.question,
        "options": item.options,
        "explanation": item.explanation if include_answer else None,
        "source_name": item.source_name,
        "source_url": item.source_url,
        "publish_on": item.publish_on.isoformat() if item.publish_on else None,
        "created_at": item.created_at.isoformat() if item.created_at else None,
    }
    return d


async def today(db: AsyncSession, *, on: Optional[date] = None) -> dict:
    """What the habit serves today: one brief, one Business Power question.

    Silence is honest: if nothing is published for today, the cards do not
    render — no empty counters, no recycled old content pretending to be new.
    """
    on = on or date.today()

    async def one(kind):
        return (await db.execute(
            select(DigestItem).where(
                DigestItem.kind == kind,
                DigestItem.status == "published",
                DigestItem.publish_on == on,
            ).limit(1)
        )).scalars().first()

    brief = await one("brief")
    quiz = await one("quiz")
    return {
        "date": on.isoformat(),
        "brief": to_dict(brief) if brief else None,
        "quiz": to_dict(quiz) if quiz else None,
    }


async def item_for_reader(db: AsyncSession, item_id: UUID) -> Optional[DigestItem]:
    item = await db.get(DigestItem, item_id)
    if not item or item.status != "published":
        return None
    return item


async def answer_quiz(db: AsyncSession, *, vendor_id: UUID, item_id: UUID,
                      answer_index: int) -> dict:
    """Record one real answer. Feedback is the explanation — the nutrient."""
    item = await db.get(DigestItem, item_id)
    if not item or item.kind != "quiz" or item.status != "published":
        raise ValueError("no such published question")
    if item.options is None or not (0 <= answer_index < len(item.options)):
        raise ValueError("answer_index out of range")

    correct = answer_index == item.answer_index
    existing = (await db.execute(
        select(DigestProgress).where(
            DigestProgress.vendor_id == vendor_id,
            DigestProgress.item_id == item_id,
        )
    )).scalars().first()
    if existing is None:
        db.add(DigestProgress(vendor_id=vendor_id, item_id=item_id,
                              answered_correctly=correct))
    elif not existing.answered_correctly and correct:
        existing.answered_correctly = True  # learning is allowed to improve
    await db.flush()
    return {
        "correct": correct,
        "answer_index": item.answer_index,
        "explanation": item.explanation,
        "first_try": existing is None,
    }


async def ingest(db: AsyncSession, *, source_name: str, source_text: str,
                 source_url: Optional[str] = None, kind: str = "brief",
                 topic: str = "trade", title: Optional[str] = None,
                 publish: bool = False) -> DigestItem:
    """Ingest → condense with fidelity → the editorial gate.

    The pipeline never publishes what fails Wallace's three-part test: the item
    is created as a draft either way, with the failures recorded in its
    explanation field for the editor. `publish=True` promotes it only when it
    passes.
    """
    if not (source_name or "").strip():
        raise ValueError("every digested item names its source")
    body = content.condense(source_text)
    title = (title or "").strip() or body[:80]
    passes, failures = content.editorial_test(title=title, body=body, kind=kind)
    item = DigestItem(
        kind=kind,
        topic=topic,
        status="draft",
        title=title[:160],
        body=body[:content.EDITION_BODY_MAX],
        source_name=source_name.strip()[:120],
        source_url=(source_url or None),
    )
    if kind == "brief_edition" and len(body) < 200:
        passes, failures = False, ["quotable: a Brief Edition needs at least 200 characters of substance"]
    if publish and passes:
        item.status = "published"
    elif failures:
        item.explanation = "editorial test: " + "; ".join(failures)
    db.add(item)
    await db.flush()
    log.info("digest: ingested %s (%s) passes=%s", item.title[:40], kind, passes)
    return item


async def rotate_daily(db: AsyncSession, *, on: Optional[date] = None) -> dict:
    """The autonomic habit-keeper: if today has no published brief or quiz,
    promote the next queued draft. The body keeps the habit; the editor keeps
    the taste."""
    on = on or date.today()
    promoted = {"brief": False, "quiz": False}
    for kind in ("brief", "quiz"):
        existing = (await db.execute(
            select(DigestItem.id).where(
                DigestItem.kind == kind, DigestItem.status == "published",
                DigestItem.publish_on == on)
        )).scalars().first()
        if existing:
            continue
        queued = (await db.execute(
            select(DigestItem).where(
                DigestItem.kind == kind,
                DigestItem.status.in_(("draft", "published")),
                DigestItem.publish_on.is_(None),
            ).order_by(DigestItem.created_at.asc()).limit(1)
        )).scalars().first()
        if queued:
            queued.status = "published"
            queued.publish_on = on
            promoted[kind] = True
    await db.flush()
    return promoted


# --- the submission desk ----------------------------------------------------

async def submit(db: AsyncSession, *, vendor_id: UUID, desk: str, title: str,
                 body: str) -> StorySubmission:
    body = (body or "").strip()
    if not (40 <= len(body) <= 4000):
        raise ValueError("a story runs 40 to 4000 characters")
    allowed = ("enterprise", "ideas", "experiences", "neighbourhoods", "networking-kitchen")
    if desk not in allowed:
        raise ValueError(f"desk must be one of {allowed}")
    row = StorySubmission(vendor_id=vendor_id, desk=desk,
                          title=(title or "").strip()[:160], body=body)
    db.add(row)
    await db.flush()
    return row


async def submissions_for(db: AsyncSession, vendor_id: UUID) -> list:
    return list((await db.execute(
        select(StorySubmission).where(StorySubmission.vendor_id == vendor_id)
        .order_by(StorySubmission.created_at.desc())
    )).scalars().all())


async def review(db: AsyncSession, *, submission_id: UUID, decision: str,
                 editor_note: Optional[str] = None) -> StorySubmission:
    """The editor's verdict. `accepted` records the honorarium (points) so the
    promise is bookkeeping, not vibes."""
    row = await db.get(StorySubmission, submission_id)
    if not row:
        raise ValueError("no such submission")
    if row.published_edition_id is not None:
        raise ValueError("Magazine-linked submissions are reviewed through the magazine editorial desk")
    if decision not in ("in_review", "accepted", "declined", "published"):
        raise ValueError("decision must be in_review, accepted, declined or published")
    row.status = decision
    row.editor_note = (editor_note or None)
    if decision == "accepted" and row.reward_points == 0:
        row.reward_points = SUBMISSION_REWARD_POINTS
    await db.flush()
    return row


# --- magazine contribution rewards -----------------------------------------
#
# Magazine and digest submissions share the same points bookkeeping, but the
# magazine keeps its own editorial review workflow. A magazine edition gets at
# most one StorySubmission reward row: `published_edition_id` is unique and the
# standard honorarium is only assigned when that row first reaches zero.
# Later review decisions change the visible status without creating or
# duplicating points. The earnings projection counts only accepted/published
# rows, so a later rejection does not leave an active reward behind.

MAGAZINE_REWARD_DESKS = {
    "stories": "enterprise",
    "business": "enterprise",
    "culture": "ideas",
    "african_voices": "ideas",
    "technology": "ideas",
    "lifestyle": "experiences",
    "satire": "ideas",
    "comics": "experiences",
    "cartoons": "experiences",
    "opinion": "ideas",
    "photo_video": "experiences",
}


def _magazine_submission_body(edition) -> str:
    """Keep the complete, safely stored publication text with its reward row."""
    parts = []
    for slide in edition.slides or []:
        for key in ("heading", "body"):
            value = str(slide.get(key) or "").strip()
            if value:
                parts.append(value)
        parts.extend(str(bullet).strip() for bullet in (slide.get("bullets") or []) if str(bullet).strip())
    # Even a title-only draft has a nonempty, truthful submission body. The
    # digest API's own 40-character minimum remains unchanged for digest writes.
    return "\n\n".join(parts) or (edition.title or "Magazine contribution").strip()


def _update_magazine_submission(row, edition) -> None:
    """Keep the reward row's public byline and desk tied to the real edition."""
    row.title = (edition.title or row.title or "Magazine contribution")[:160]
    row.body = _magazine_submission_body(edition)
    row.desk = MAGAZINE_REWARD_DESKS.get(edition.department, "ideas")
    row.editor_note = edition.editorial_note


async def sync_magazine_review(db: AsyncSession, *, edition, decision: str):
    """Synchronize one magazine review with its idempotent points record.

    The edition row is locked before the reward row is read or inserted. All
    magazine review transitions therefore serialize on the same row, making
    concurrent approvals idempotent as well as sequential ones. The reward is
    only created by an editor-driven approval of an editorial/featured path;
    reader interactions never call this function.

    A later rejection, withdrawal, removal, or move out of the reviewed path
    makes the existing row inactive in the earnings projection without
    deleting its historical points or creating a replacement reward.
    """
    from app.modules.digest.models import StorySubmission
    from app.modules.editions.models import Edition

    await db.get(Edition, edition.id, with_for_update=True)
    row = await db.scalar(
        select(StorySubmission)
        .where(StorySubmission.published_edition_id == edition.id)
        .with_for_update()
    )
    reviewed_path = edition.publication_path in {"editorial", "featured"}

    if decision in {"approved", "published"} and reviewed_path:
        if row is None:
            row = StorySubmission(
                vendor_id=edition.publisher_id,
                published_edition_id=edition.id,
                reward_points=SUBMISSION_REWARD_POINTS,
            )
            db.add(row)
        else:
            row.status = "accepted"
            if row.reward_points == 0:
                row.reward_points = SUBMISSION_REWARD_POINTS
        row.status = "accepted"
        _update_magazine_submission(row, edition)
        row.updated_at = datetime.utcnow()
        await db.flush()
        return row

    if row is None:
        return None
    # A rejected contribution is declined. A withdrawal or a move to community
    # publishing is returned to review; neither leaves an active reward behind.
    row.status = "declined" if decision == "rejected" or not reviewed_path else "in_review"
    _update_magazine_submission(row, edition)
    row.updated_at = datetime.utcnow()
    await db.flush()
    return row
