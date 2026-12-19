"""
The body's HTTP surface: /api/body.

Organ map (each endpoint names the organ it serves):

    GET  /pulse                  heart      circulation vitals for the home line
    POST /beat                   heart      one pump, on demand
    GET  /lymph                  lymphatic  open quality findings for my desk
    POST /lymph/{id}/resolve     lymphatic  I corrected it myself
    GET  /notes, POST /notes     hippocampus working memory
    PATCH/DELETE /notes/{id}     hippocampus
    GET  /dna/review-duty        DNA        who writes next on the helix
    POST /dna/alarm              immune     a vendor raises an alarm on a customer
    GET  /nerves                 nervous    the priority map, for clients that sort

Every route reads real rows. When the body has nothing to say, it says nothing.
"""

from datetime import datetime
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.modules.body import dna, heart, lymph, memory
from app.modules.body.models import DnaAlarm
from app.modules.body.nervous import NERVE_BY_TYPE, NerveClass, classify
from app.routes.auth import get_current_vendor

router = APIRouter()


class NoteIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    subject_type: str = "general"
    subject_id: Optional[UUID] = None
    pinned: bool = False


class NotePatch(BaseModel):
    body: Optional[str] = Field(default=None, min_length=1, max_length=2000)
    pinned: Optional[bool] = None


class AlarmIn(BaseModel):
    subject_vendor_id: UUID
    reason_key: str
    detail: Optional[str] = Field(default=None, max_length=2000)


def _note_dict(n) -> dict:
    return {
        "id": str(n.id), "body": n.body, "subject_type": n.subject_type,
        "subject_id": str(n.subject_id) if n.subject_id else None,
        "pinned": n.pinned,
        "created_at": n.created_at.isoformat() if n.created_at else None,
        "updated_at": n.updated_at.isoformat() if n.updated_at else None,
    }


def _lymph_dict(r) -> dict:
    return {
        "id": str(r.id), "subject_type": r.subject_type, "subject_id": str(r.subject_id),
        "signal": r.signal, "state": r.state, "headline": r.headline, "advice": r.advice,
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "flagged_at": r.flagged_at.isoformat() if r.flagged_at else None,
        "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None,
    }


@router.get("/pulse")
async def pulse(db: AsyncSession = Depends(get_db)):
    """Heart: the circulation line (opportunities near home vs from afar)."""
    return await heart.pulse_summary(db)


@router.post("/beat")
async def beat(db: AsyncSession = Depends(get_db), vendor=Depends(get_current_vendor)):
    """Heart: one pump through the whole network, on demand."""
    result = await heart.beat(db)
    await db.commit()
    return result


@router.get("/lymph")
async def lymph_report(include_resolved: bool = False, db: AsyncSession = Depends(get_db),
                       vendor=Depends(get_current_vendor)):
    rows = await lymph.report_for(db, vendor.id, include_resolved=include_resolved)
    return {"reports": [_lymph_dict(r) for r in rows]}


@router.post("/lymph/{report_id}/resolve")
async def lymph_resolve(report_id: UUID, db: AsyncSession = Depends(get_db),
                        vendor=Depends(get_current_vendor)):
    if not await lymph.resolve(db, vendor.id, report_id):
        raise HTTPException(404, "no such finding on your desk")
    return {"resolved": True}


@router.get("/notes")
async def notes_list(subject_type: Optional[str] = None, subject_id: Optional[UUID] = None,
                     db: AsyncSession = Depends(get_db), vendor=Depends(get_current_vendor)):
    rows = await memory.notes_for(db, vendor.id, subject_type=subject_type, subject_id=subject_id)
    return {"notes": [_note_dict(n) for n in rows]}


@router.post("/notes")
async def notes_create(payload: NoteIn, db: AsyncSession = Depends(get_db),
                       vendor=Depends(get_current_vendor)):
    try:
        note = await memory.write_note(
            db, owner_id=vendor.id, body=payload.body,
            subject_type=payload.subject_type, subject_id=payload.subject_id,
            pinned=payload.pinned,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    await db.commit()
    return _note_dict(note)


@router.patch("/notes/{note_id}")
async def notes_update(note_id: UUID, payload: NotePatch, db: AsyncSession = Depends(get_db),
                       vendor=Depends(get_current_vendor)):
    try:
        note = await memory.update_note(db, vendor.id, note_id,
                                        body=payload.body, pinned=payload.pinned)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    if not note:
        raise HTTPException(404, "no such note")
    await db.commit()
    return _note_dict(note)


@router.delete("/notes/{note_id}")
async def notes_delete(note_id: UUID, db: AsyncSession = Depends(get_db),
                       vendor=Depends(get_current_vendor)):
    from app.modules.body.models import Note
    note = await db.get(Note, note_id)
    if not note or note.owner_id != vendor.id:
        raise HTTPException(404, "no such note")
    await db.delete(note)
    await db.commit()
    return {"deleted": True}


@router.get("/dna/review-duty")
async def dna_review_duty(customer_rating: Optional[int] = Query(default=None, ge=1, le=5),
                          vendor=Depends(get_current_vendor)):
    """DNA: the helix answers — who writes next after this trade."""
    return dna.review_duty(customer_rating_for_vendor=customer_rating)


@router.post("/dna/alarm")
async def dna_alarm(payload: AlarmIn, db: AsyncSession = Depends(get_db),
                    vendor=Depends(get_current_vendor)):
    try:
        alarm = await dna.raise_alarm(
            db, vendor_id=vendor.id, subject_vendor_id=payload.subject_vendor_id,
            reason_key=payload.reason_key, detail=payload.detail,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    await db.commit()
    return {"id": str(alarm.id), "status": alarm.status, "reason_key": alarm.reason_key}


@router.get("/nerves")
async def nerves(vendor=Depends(get_current_vendor)):
    """The nervous map: what each class means, so clients can sort by it."""
    return {
        "classes": [c.value for c in NerveClass],
        "by_type": {t.value: cls.value for t, cls in NERVE_BY_TYPE.items()},
        "default": NerveClass.TOUCH.value,
    }
