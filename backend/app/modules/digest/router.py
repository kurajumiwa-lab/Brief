"""The digestive system's HTTP surface: /api/digest.

    GET  /today                       the daily habit: one brief, one question
    GET  /items                       published briefs & Brief Editions (by kind/topic)
    GET  /items/{id}                  read a Brief Edition (source credited)
    POST /items/{id}/answer           Business Power: answer, learn, be counted
    POST /submissions                 the desk: a trader's story, in
    GET  /submissions/mine            my queue and its verdicts
    POST /submissions/{id}/review     the editor's verdict (operator only)

Answers require auth (progress is personal). Reading is free — the Editions
binding: never gatekeep, never paywall.
"""

from datetime import date
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.modules.digest import service
from app.modules.digest.models import DigestItem
from app.routes.auth import get_current_vendor

router = APIRouter()


class AnswerIn(BaseModel):
    answer_index: int = Field(ge=0, le=5)


class SubmissionIn(BaseModel):
    desk: str
    title: str = Field(min_length=8, max_length=160)
    body: str = Field(min_length=40, max_length=4000)


class ReviewIn(BaseModel):
    decision: str
    editor_note: Optional[str] = Field(default=None, max_length=1000)


@router.get("/today")
async def today(on: Optional[date] = None, db: AsyncSession = Depends(get_db)):
    return await service.today(db, on=on)


@router.get("/items")
async def items(kind: Optional[str] = Query(default=None),
                topic: Optional[str] = Query(default=None),
                limit: int = Query(default=20, ge=1, le=50),
                db: AsyncSession = Depends(get_db)):
    query = select(DigestItem).where(DigestItem.status == "published")
    if kind:
        query = query.where(DigestItem.kind == kind)
    if topic:
        query = query.where(DigestItem.topic == topic)
    rows = (await db.execute(
        query.order_by(DigestItem.publish_on.desc().nullslast(), DigestItem.created_at.desc())
        .limit(limit)
    )).scalars().all()
    return {"items": [service.to_dict(r) for r in rows]}


@router.get("/items/{item_id}")
async def item_detail(item_id: UUID, db: AsyncSession = Depends(get_db)):
    item = await service.item_for_reader(db, item_id)
    if not item:
        raise HTTPException(404, "no such published item")
    return service.to_dict(item)


@router.post("/items/{item_id}/answer")
async def answer(item_id: UUID, payload: AnswerIn,
                 db: AsyncSession = Depends(get_db), vendor=Depends(get_current_vendor)):
    try:
        result = await service.answer_quiz(
            db, vendor_id=vendor.id, item_id=item_id, answer_index=payload.answer_index)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    await db.commit()
    return result


@router.post("/submissions")
async def create_submission(payload: SubmissionIn, db: AsyncSession = Depends(get_db),
                            vendor=Depends(get_current_vendor)):
    try:
        row = await service.submit(db, vendor_id=vendor.id, desk=payload.desk,
                                   title=payload.title, body=payload.body)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    await db.commit()
    return {"id": str(row.id), "status": row.status, "desk": row.desk,
            "reward_points": row.reward_points}


@router.get("/submissions/mine")
async def my_submissions(db: AsyncSession = Depends(get_db), vendor=Depends(get_current_vendor)):
    rows = await service.submissions_for(db, vendor.id)
    return {"submissions": [
        {"id": str(r.id), "desk": r.desk, "title": r.title, "status": r.status,
         "reward_points": r.reward_points, "editor_note": r.editor_note,
         "published_edition_id": str(r.published_edition_id) if r.published_edition_id else None,
         "created_at": r.created_at.isoformat() if r.created_at else None}
        for r in rows
    ]}


@router.post("/submissions/{submission_id}/review")
async def review_submission(submission_id: UUID, payload: ReviewIn,
                            db: AsyncSession = Depends(get_db),
                            vendor=Depends(get_current_vendor)):
    if not settings.is_operator(vendor.vendor_handle):
        raise HTTPException(403, "the desk's editors review submissions")
    try:
        row = await service.review(db, submission_id=submission_id,
                                   decision=payload.decision, editor_note=payload.editor_note)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    await db.commit()
    return {"id": str(row.id), "status": row.status, "reward_points": row.reward_points}
