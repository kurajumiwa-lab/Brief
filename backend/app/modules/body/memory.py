"""
Hippocampus: working memory — notes.

The smallest organ and the one the user asked for by name: a note is what the
site remembers so a trader does not have to. Private to its owner, pinned when
it matters, attached to anything ('customer', 'request', 'listing', ...).
"""

import uuid
from datetime import datetime
from typing import Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.body.models import Note

ALLOWED_SUBJECTS = (
    "customer", "vendor", "request", "offer", "listing", "edition",
    "order", "opportunity", "general",
)


async def write_note(
    db: AsyncSession,
    *,
    owner_id: UUID,
    body: str,
    subject_type: str = "general",
    subject_id: Optional[UUID] = None,
    pinned: bool = False,
) -> Note:
    body = (body or "").strip()
    if not body or len(body) > 2000:
        raise ValueError("a note runs 1 to 2000 characters")
    if subject_type not in ALLOWED_SUBJECTS:
        raise ValueError(f"subject_type must be one of {ALLOWED_SUBJECTS}")
    note = Note(
        owner_id=owner_id,
        subject_type=subject_type,
        subject_id=subject_id,
        body=body,
        pinned=bool(pinned),
    )
    db.add(note)
    await db.flush()
    return note


async def notes_for(
    db: AsyncSession,
    owner_id: UUID,
    *,
    subject_type: Optional[str] = None,
    subject_id: Optional[UUID] = None,
) -> list[Note]:
    query = select(Note).where(Note.owner_id == owner_id)
    if subject_type:
        query = query.where(Note.subject_type == subject_type)
    if subject_id:
        query = query.where(Note.subject_id == subject_id)
    rows = (await db.execute(query.order_by(Note.pinned.desc(), Note.created_at.desc()))).scalars().all()
    return list(rows)


async def update_note(db: AsyncSession, owner_id: UUID, note_id: UUID, *,
                      body: Optional[str] = None, pinned: Optional[bool] = None) -> Optional[Note]:
    note = await db.get(Note, note_id)
    if not note or note.owner_id != owner_id:
        return None
    if body is not None:
        body = body.strip()
        if not body or len(body) > 2000:
            raise ValueError("a note runs 1 to 2000 characters")
        note.body = body
    if pinned is not None:
        note.pinned = bool(pinned)
    note.updated_at = datetime.utcnow()
    await db.flush()
    return note
