"""The publishing engine: create, edit, publish, and the two public reads.

The rules that matter, in one place:

  · **A template decides the subject.** The client sends a template key, never
    a subject kind, so an edition cannot claim to be about an event and then
    point at a service. `subjects.authorize` then decides whether this person
    may publish about that record at all.

  · **A draft is always allowed; publishing has a floor.** Every slide must
    carry something, and an attached subject must still exist and still be
    theirs. Everything else is a draft, because a half-written edition is a
    normal state and not an error.

  · **Public reads never leak a draft.** The feed is published rows only; a
    single edition is readable by anyone once published and by its publisher
    before that. A publisher who has switched discovery off, gone dormant or
    been suspended is out of the feed, and a block between two people is
    honoured in both directions.

  · **Nothing here is money.** `opens` and `taps` are two counters. They are
    not a ranking signal, not a billable event and not a conversion claim.
"""

from __future__ import annotations

import re
import secrets
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import and_, func, or_, select
from sqlalchemy import update as sa_update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.vendor import Vendor, VendorProfile, VendorRole
from app.modules.editions import subjects, templates
from app.modules.editions.models import ATTACHED_KINDS, Edition, utc_now
from app.modules.editions.schemas import EditionIn, EditionPatch, SlideIn
from app.services.discovery_visibility import discoverable
from app.services.member_blocks import blocked_ids

SLUG_STRIP = re.compile(r"[^a-z0-9]+")


def require_publisher(actor: Vendor) -> None:
    """Only an account in good standing may publish."""
    if (actor.current_role == VendorRole.DORMANT
            or actor.fraud_suspended_at is not None
            or (actor.vendor_handle or "").startswith("closed_")):
        raise HTTPException(403, "An active trading account is required to publish an edition")


def _listing_publisher():
    """Edition joined to the account that published it, and that account's profile."""
    return (
        select(Edition, Vendor, VendorProfile)
        .join(Vendor, Vendor.id == Edition.publisher_id)
        .outerjoin(VendorProfile, VendorProfile.vendor_id == Vendor.id)
    )


def _in_good_standing():
    return and_(
        discoverable(Vendor),
        Vendor.fraud_suspended_at.is_(None),
        ~Vendor.vendor_handle.startswith("closed_", autoescape=True),
    )


async def _unique_slug(db: AsyncSession, title: str) -> str:
    base = SLUG_STRIP.sub("-", title.lower()).strip("-")[:60].strip("-") or "edition"
    for _ in range(6):
        slug = f"{base}-{secrets.token_hex(3)}"
        taken = (await db.execute(select(Edition.id).where(Edition.slug == slug))).first()
        if taken is None:
            return slug
    raise HTTPException(503, "Could not find a free address for this edition — try again")


def _stored_slides(slides: list[SlideIn], title: str) -> list[dict]:
    stored = [slide.stored() for slide in slides]
    # The cover is the title slide. If the person left it blank, the edition's
    # own title is the heading — one title, never two to keep in step.
    if not stored[0].get("heading"):
        stored[0]["heading"] = title
    return stored


def _has_content(slide: dict) -> bool:
    if slide.get("heading") or slide.get("body") or slide.get("bullets") or slide.get("media_url"):
        return True
    # The closing slide is its button: a label and a link are its content.
    return slide.get("kind") == "action" and bool(slide.get("cta_label") and slide.get("cta_url"))


def _require_complete(stored: list[dict]) -> None:
    for index, slide in enumerate(stored, start=1):
        if not _has_content(slide):
            raise HTTPException(
                422, f"Slide {index} is empty — add a heading, some words, a list or a file"
            )


def _subject_for(edition: Edition, resolved: dict[UUID, dict]) -> dict | None:
    if edition.subject_kind == "sponsored":
        return subjects.sponsored_card(edition.destination_url, edition.title)
    if edition.subject_id is None:
        return None
    return resolved.get(edition.subject_id)


def _slides_for(edition: Edition, subject: dict | None) -> list[dict]:
    """The stored slides, with the call to action pointed at the live record.

    A publisher may write their own button label and link. When they do not,
    the last slide's button is the attached record's own destination — which
    is the whole point of attaching: the edition converts into the thing it
    is about, and that thing's address is never typed twice.
    """
    slides = [dict(slide) for slide in (edition.slides or [])]
    for slide in slides:
        if slide.get("kind") != "action":
            continue
        if not slide.get("cta_url") and subject and subject.get("url"):
            slide["cta_url"] = subject["url"]
        if not slide.get("cta_label") and subject and subject.get("cta"):
            slide["cta_label"] = subject["cta"]
    return slides


def _publisher(vendor: Vendor, profile: VendorProfile | None) -> dict:
    return {
        "handle": vendor.vendor_handle,
        "name": vendor.business_name,
        "logo_url": profile.logo_url if profile else None,
    }


def _subject_brief(subject: dict | None) -> dict | None:
    if not subject:
        return None
    return {key: subject.get(key) for key in ("kind", "title", "subtitle", "url", "state")}


def _summary(edition: Edition, vendor: Vendor, profile: VendorProfile | None,
             subject: dict | None) -> dict:
    return {
        "id": str(edition.id),
        "slug": edition.slug,
        "title": edition.title,
        "summary": edition.summary,
        "category": edition.subject_kind,
        "category_label": templates.CATEGORIES[edition.subject_kind],
        "section": edition.section,
        "cover_url": edition.cover_url,
        "cover_tone": edition.cover_tone,
        "slide_count": len(edition.slides or []),
        "published_at": edition.published_at.isoformat() if edition.published_at else None,
        "publisher": _publisher(vendor, profile),
        "subject": _subject_brief(subject),
        "opens": edition.opens,
        "taps": edition.taps,
    }


async def _summaries(db: AsyncSession, rows, *, full: bool = False, viewer: Vendor | None = None,
                     mine: bool = False) -> list[dict]:
    resolved = await subjects.resolve(db, [(e.subject_kind, e.subject_id) for e, _, _ in rows])
    out = []
    for edition, vendor, profile in rows:
        subject = _subject_for(edition, resolved)
        item = _summary(edition, vendor, profile, subject)
        if full:
            item.update({
                "slides": _slides_for(edition, subject),
                "subject": subject,
                "template": edition.template_key,
                "status": edition.status,
                "destination_url": edition.destination_url,
                "created_at": edition.created_at.isoformat() if edition.created_at else None,
                "updated_at": edition.updated_at.isoformat() if edition.updated_at else None,
                "is_mine": bool(viewer and viewer.id == edition.publisher_id) or mine,
            })
        out.append(item)
    return out


# ── writes ────────────────────────────────────────────────────────────────────

async def create(db: AsyncSession, actor: Vendor, body: EditionIn) -> dict:
    require_publisher(actor)
    template = templates.get(body.template)
    if template is None:
        raise HTTPException(422, "Choose one of the templates")
    kind = template["subject_kind"]

    if kind == "sponsored" and not body.destination_url:
        raise HTTPException(422, "A sponsored edition needs a destination link")
    if kind not in ("story", "sponsored") and body.subject_id is None:
        raise HTTPException(422, f"Choose the {templates.CATEGORIES[kind].lower()} this edition is about")
    if kind == "story" and body.subject_id is not None:
        raise HTTPException(422, "A story is not attached to anything")
    await subjects.authorize(db, actor, kind, body.subject_id)

    stored = _stored_slides(body.slides, body.title)
    if body.publish:
        _require_complete(stored)

    now = utc_now()
    edition = Edition(
        slug=await _unique_slug(db, body.title),
        publisher_id=actor.id,
        subject_kind=kind,
        subject_id=body.subject_id if kind in ATTACHED_KINDS else None,
        template_key=template["key"],
        title=body.title,
        summary=body.summary,
        cover_url=body.cover_url or None,
        cover_tone=body.cover_tone,
        section=body.section,
        slides=stored,
        destination_url=body.destination_url or None,
        status="published" if body.publish else "draft",
        published_at=now if body.publish else None,
    )
    db.add(edition)
    await db.commit()
    return await _one(db, edition.id, actor, own=True)


async def owned(db: AsyncSession, actor: Vendor, edition_id: UUID) -> Edition:
    edition = (await db.execute(
        select(Edition).where(Edition.id == edition_id, Edition.publisher_id == actor.id)
    )).scalar_one_or_none()
    if edition is None:
        raise HTTPException(404, "That edition could not be found")
    return edition


async def update(db: AsyncSession, actor: Vendor, edition_id: UUID, patch: EditionPatch) -> dict:
    edition = await owned(db, actor, edition_id)
    sent = patch.model_dump(exclude_unset=True)
    if "title" in sent:
        edition.title = patch.title
    if "summary" in sent:
        edition.summary = patch.summary or ""
    if "cover_url" in sent:
        edition.cover_url = patch.cover_url or None
    if "cover_tone" in sent:
        edition.cover_tone = patch.cover_tone
    if "section" in sent:
        edition.section = patch.section
    if "destination_url" in sent:
        edition.destination_url = patch.destination_url or None
        if edition.subject_kind == "sponsored" and not edition.destination_url:
            raise HTTPException(422, "A sponsored edition needs a destination link")
    if patch.slides is not None:
        edition.slides = _stored_slides(patch.slides, edition.title)

    # An edition that is already public cannot be edited into an empty one.
    if edition.status == "published":
        _require_complete(edition.slides)
    await db.commit()
    return await _one(db, edition.id, actor, own=True)


async def publish(db: AsyncSession, actor: Vendor, edition_id: UUID) -> dict:
    edition = await owned(db, actor, edition_id)
    require_publisher(actor)
    await subjects.authorize(db, actor, edition.subject_kind, edition.subject_id)
    if edition.subject_kind == "sponsored" and not edition.destination_url:
        raise HTTPException(422, "A sponsored edition needs a destination link")
    _require_complete(edition.slides or [])
    edition.status = "published"
    # Keep the first publication date: republishing an edition is not a new one.
    edition.published_at = edition.published_at or utc_now()
    await db.commit()
    return await _one(db, edition.id, actor, own=True)


async def unpublish(db: AsyncSession, actor: Vendor, edition_id: UUID) -> dict:
    edition = await owned(db, actor, edition_id)
    edition.status = "draft"
    await db.commit()
    return await _one(db, edition.id, actor, own=True)


async def remove(db: AsyncSession, actor: Vendor, edition_id: UUID) -> dict:
    """Take an edition out of the public space. The row is kept.

    A removed edition is invisible in the feed, by direct link and to the
    public, but the publisher still sees it in their own list and can publish
    it again. Deleting the words someone wrote is not this product's job.
    """
    edition = await owned(db, actor, edition_id)
    edition.status = "removed"
    await db.commit()
    return await _one(db, edition.id, actor, own=True)


# ── reads ─────────────────────────────────────────────────────────────────────

async def _one(db: AsyncSession, edition_id: UUID, viewer: Vendor | None, *, own: bool) -> dict:
    row = (await db.execute(_listing_publisher().where(Edition.id == edition_id))).first()
    if row is None:
        raise HTTPException(404, "That edition could not be found")
    return (await _summaries(db, [row], full=True, viewer=viewer, mine=own))[0]


async def feed(db: AsyncSession, viewer: Vendor | None, *, category: str | None = None,
               section: str | None = None,
               q: str = "", publisher: str = "", offset: int = 0, limit: int = 24) -> dict:
    stmt = _listing_publisher().where(Edition.status == "published", _in_good_standing())
    if category:
        stmt = stmt.where(Edition.subject_kind == category)
    if section:
        stmt = stmt.where(Edition.section == section)
    if publisher:
        stmt = stmt.where(Vendor.vendor_handle == publisher.lower().lstrip("@"))
    if q:
        term = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        like = f"%{term}%"
        stmt = stmt.where(or_(Edition.title.ilike(like, escape="\\"),
                              Edition.summary.ilike(like, escape="\\")))
    if viewer is not None:
        stmt = stmt.where(Vendor.id.not_in(blocked_ids(viewer.id)))

    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = (await db.execute(
        stmt.order_by(Edition.published_at.desc(), Edition.id).offset(offset).limit(limit)
    )).all()
    return {
        "items": await _summaries(db, rows, viewer=viewer),
        "total": total or 0,
        "offset": offset,
        "limit": limit,
    }


async def detail(db: AsyncSession, slug: str, viewer: Vendor | None) -> dict:
    row = (await db.execute(_listing_publisher().where(Edition.slug == slug))).first()
    if row is None:
        raise HTTPException(404, "That edition could not be found")
    edition, vendor, _ = row
    is_mine = bool(viewer and viewer.id == edition.publisher_id)
    if edition.status != "published" and not is_mine:
        raise HTTPException(404, "That edition could not be found")
    if edition.status == "published" and not is_mine and (
        vendor.fraud_suspended_at is not None
        or (vendor.vendor_handle or "").startswith("closed_")
    ):
        raise HTTPException(404, "That edition could not be found")
    return (await _summaries(db, [row], full=True, viewer=viewer))[0]


async def mine(db: AsyncSession, actor: Vendor) -> dict:
    rows = (await db.execute(
        _listing_publisher()
        .where(Edition.publisher_id == actor.id)
        .order_by(Edition.updated_at.desc(), Edition.id)
    )).all()
    return {"items": await _summaries(db, rows, viewer=actor, mine=True)}


async def count(db: AsyncSession, slug: str, field: str) -> bool:
    """One atomic increment. False when there is no published edition to count."""
    column = getattr(Edition, field)
    result = await db.execute(
        sa_update(Edition)
        .where(Edition.slug == slug, Edition.status == "published")
        .values({field: column + 1})
        .returning(Edition.id)
    )
    counted = result.first() is not None
    await db.commit()
    return counted
