"""Wasta Editions — the routes. Public reads first, then the publisher's desk.

Two audiences share one prefix:

  · **Anyone.** The discovery feed, the template catalogue and a published
    edition are readable without an account, because an edition is a link
    people share in WhatsApp. Opening one and tapping its call to action are
    public too — they are two counters, not writes a person has to own.

  · **A publisher.** Creating, editing, publishing and seeing what is
    attachable all need a signed-in member, and every one of those routes
    depends on `get_current_vendor` itself rather than trusting the prefix.
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.vendor import Vendor
from app.modules.editions import service, subjects, templates
from app.modules.editions.models import SECTIONS, SUBJECT_KINDS
from app.modules.editions.schemas import AttachmentIn, EditionIn, EditionPatch
from app.platform.security import oauth2_scheme_optional, vendor_id_from_token
from app.routes.auth import get_current_vendor
from app.services.images import UnsupportedImage, prepare_image
from app.services.storage import StorageError, max_bytes, public_media_type, storage

router = APIRouter()

Db = Annotated[AsyncSession, Depends(get_db)]
Member = Annotated[Vendor, Depends(get_current_vendor)]
Offset = Annotated[int, Query(ge=0, le=100000)]
Limit = Annotated[int, Query(ge=1, le=48)]
Search = Annotated[str, Query(max_length=80)]

#: A slide's audio or video. Larger than a product photo because a thirty
#: second clip is a normal thing to put in a story, and still small enough to
#: live in the same durable store as the photographs.
AUDIO_VIDEO_MAX_BYTES = 25 * 1024 * 1024


async def viewer(
    token: Annotated[str | None, Depends(oauth2_scheme_optional)],
    db: Db,
) -> Vendor | None:
    """The signed-in member if there is one, and never an error if there is not.

    A public read must not become a 401 because a stale token was attached, so
    an unreadable token is simply nobody — the same thing a signed-out visitor
    sees. What a signed-in viewer adds is their own drafts and their blocks.
    """
    if not token:
        return None
    vendor_id = vendor_id_from_token(token)
    if vendor_id is None:
        return None
    vendor = await db.get(Vendor, vendor_id)
    if vendor is None or (vendor.vendor_handle or "").startswith("closed_"):
        return None
    return vendor


Viewer = Annotated[Vendor | None, Depends(viewer)]


# ── public ────────────────────────────────────────────────────────────────────

@router.get("")
async def discover(
    db: Db,
    who: Viewer,
    category: Annotated[str | None, Query(max_length=24)] = None,
    section: Annotated[str | None, Query(max_length=24)] = None,
    q: Search = "",
    publisher: Annotated[str, Query(max_length=100)] = "",
    offset: Offset = 0,
    limit: Limit = 24,
):
    """The public editorial feed: cover, publisher, category, section."""
    if category and category not in SUBJECT_KINDS:
        raise HTTPException(422, "Choose a category that exists")
    if section and section not in SECTIONS:
        raise HTTPException(422, "Choose a section that exists")
    return await service.feed(db, who, category=category, section=section,
                              q=q.strip(), publisher=publisher,
                              offset=offset, limit=limit)


@router.get("/templates")
async def catalogue():
    """The guided templates, and what each one attaches to."""
    return {
        "templates": templates.public_catalog(),
        "categories": [
            {"key": key, "label": templates.CATEGORIES[key]} for key in templates.CATEGORY_ORDER
        ],
    }


@router.get("/mine")
async def my_editions(actor: Member, db: Db):
    """Everything I have written, drafts and removed included."""
    return await service.mine(db, actor)


@router.get("/subjects")
async def my_subjects(actor: Member, db: Db):
    """What I may attach an edition to, grouped by the door that needs it."""
    return await subjects.attachable(db, actor)


@router.post("/attachment", status_code=200)
async def check_attachment(body: AttachmentIn, actor: Member, db: Db):
    """Can I attach an edition to this record? Answered before the form is filled in."""
    template = templates.get(body.template)
    if template is None:
        raise HTTPException(422, "Choose one of the templates")
    await subjects.authorize(db, actor, template["subject_kind"], body.subject_id)
    return {"ok": True}


@router.post("/media", status_code=201)
async def upload_media(actor: Member, file: UploadFile = File(...)):
    """One file for one slide.

    Images go through the same normalisation as every other photograph (HEIC
    becomes JPEG, a long edge is capped, EXIF orientation is applied). Audio
    and video are stored as they are. The answer says which kind of slide the
    file belongs to, so the composer never has to guess.
    """
    declared = (file.content_type or "").split(";", 1)[0].strip().lower()
    try:
        name, content_type = public_media_type(file.filename or "", declared)
    except StorageError as exc:
        raise HTTPException(400, str(exc))

    limit = max_bytes()
    ceiling = max(limit, AUDIO_VIDEO_MAX_BYTES)
    data = await file.read(ceiling + 1)
    if not data:
        raise HTTPException(400, "Empty file")
    if len(data) > ceiling:
        raise HTTPException(413, f"File is larger than {ceiling // (1024 * 1024)} MB")

    if content_type.startswith("image/"):
        try:
            data, name, content_type = prepare_image(data, name, content_type, max_bytes=limit)
        except UnsupportedImage as exc:
            raise HTTPException(400, str(exc))

    try:
        url = await storage.upload_public(data, name, content_type)
    except StorageError as exc:
        raise HTTPException(503, str(exc))
    except Exception as exc:  # bucket misconfiguration etc.
        raise HTTPException(503, f"Storage unavailable: {type(exc).__name__}")

    kind = ("image" if content_type.startswith("image/")
            else "audio" if content_type.startswith("audio/") else "video")
    return {"url": url, "kind": kind, "content_type": content_type, "size": len(data)}


@router.post("", status_code=201)
async def create(body: EditionIn, actor: Member, db: Db):
    return await service.create(db, actor, body)


@router.get("/{slug}")
async def read(slug: str, db: Db, who: Viewer):
    """One edition with its slides and the live record it is attached to."""
    return await service.detail(db, slug, who)


@router.patch("/{edition_id}")
async def edit(edition_id: UUID, body: EditionPatch, actor: Member, db: Db):
    return await service.update(db, actor, edition_id, body)


@router.post("/{edition_id}/publish")
async def publish(edition_id: UUID, actor: Member, db: Db):
    return await service.publish(db, actor, edition_id)


@router.post("/{edition_id}/unpublish")
async def unpublish(edition_id: UUID, actor: Member, db: Db):
    return await service.unpublish(db, actor, edition_id)


@router.delete("/{edition_id}")
async def remove(edition_id: UUID, actor: Member, db: Db):
    return await service.remove(db, actor, edition_id)


@router.post("/{slug}/open")
async def opened(slug: str, db: Db):
    """Count one open. Not a ranking signal and not billable — a publisher's
    own answer to "was this read?"."""
    return {"counted": await service.count(db, slug, "opens")}


@router.post("/{slug}/tap")
async def tapped(slug: str, db: Db):
    """Count one tap on the call to action."""
    return {"counted": await service.count(db, slug, "taps")}
