"""Wasta Magazine services over the existing Editions publishing engine.

No second content table is introduced for articles, satire, cartoons, photo
stories or videos: each is an Edition with magazine metadata. Comic series,
creator follows, reactions and editorial grants are the only new relationships.
"""

from __future__ import annotations

import re
import secrets
from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import and_, cast, func, or_, select, Text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.vendor import Vendor, VendorProfile, VendorRole
from app.modules.editions import service as editions
from app.modules.editions.models import (
    ARTICLE_DEPARTMENTS,
    MAGAZINE_DEPARTMENTS,
    MAGAZINE_FORMATS,
    Edition,
    utc_now,
)
from app.modules.magazine.models import (
    MagazineComment,
    MagazineComicSeries,
    MagazineCreatorFollow,
    MagazineCreatorProfile,
    MagazineEditorialRole,
    MagazineReaction,
    MagazineReport,
    MagazineRevision,
)
from app.modules.magazine.schemas import (
    FORMAT_DEPARTMENT,
    ComicSeriesIn,
    CreatorProfileIn,
    MagazinePublicationIn,
    MagazinePublicationPatch,
    ReportIn,
    ReportResolveIn,
    SeriesReorderIn,
    ComicSeriesPatch,
)

SLUG_STRIP = re.compile(r"[^a-z0-9]+")


def _clean_handle(value: str | None) -> str:
    """The same nonempty @/case/whitespace normalization at every API seam."""
    return (value or "").strip().lower().lstrip("@")


DEPARTMENTS = (
    {
        "key": "stories", "name": "The Stories Desk",
        "tagline": "People, enterprise and personal journeys.",
        "format": "article",
    },
    {
        "key": "business", "name": "Business & Enterprise",
        "tagline": "The people, ideas and enterprise behind African ambition.",
        "format": "article",
    },
    {
        "key": "culture", "name": "Culture & Creative Life",
        "tagline": "Tradition, creativity and the stories that shape a place.",
        "format": "article",
    },
    {
        "key": "african_voices", "name": "African Voices",
        "tagline": "First-person perspectives from across the continent and diaspora.",
        "format": "article",
    },
    {
        "key": "technology", "name": "Technology & Innovation",
        "tagline": "Tools, ideas and the people building what comes next.",
        "format": "article",
    },
    {
        "key": "lifestyle", "name": "Lifestyle & Community",
        "tagline": "Everyday rituals, wellbeing and life in the network.",
        "format": "article",
    },
    {
        "key": "satire", "name": "Satire Desk",
        "tagline": "Parody and social commentary — clearly labelled.",
        "format": "satire",
    },
    {
        "key": "comics", "name": "Wasta Comics",
        "tagline": "Original series, episodes and panel-by-panel stories.",
        "format": "comic",
    },
    {
        "key": "cartoons", "name": "Cartoon Corner",
        "tagline": "Single panels, caricatures and editorial cartoons.",
        "format": "cartoon",
    },
    {
        "key": "opinion", "name": "Opinion & Perspectives",
        "tagline": "Independent voices, clearly distinguished from reporting.",
        "format": "opinion",
    },
    {
        "key": "photo_video", "name": "Photo & Video Stories",
        "tagline": "Photographs, documentaries and short visual stories.",
        "format": "photo_story",
    },
)
FORMAT_LABELS = {
    "article": "Article / Story",
    "satire": "Satire",
    "comic": "Comic",
    "cartoon": "Cartoon",
    "opinion": "Opinion",
    "photo_story": "Photo Story",
    "video_story": "Video Story",
}
DEPARTMENT_LABELS = {item["key"]: item["name"] for item in DEPARTMENTS}
EDITOR_ROLES = {"editor", "editorial_admin", "platform_admin"}
ADMIN_ROLES = {"editorial_admin", "platform_admin"}


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _naive_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _require_publishable_rights(edition: Edition) -> None:
    """Never make a work public while its image permission is unresolved."""
    if edition.image_permission == "permission_pending":
        raise HTTPException(422, "Confirm image permission before publishing this work")


def _require_format_media(edition: Edition) -> None:
    """Keep an edit from turning a visual publication into an invalid one."""
    slides = edition.slides or []
    if edition.format in {"comic", "cartoon", "photo_story", "video_story"}:
        if not any(slide.get("media_url") for slide in slides):
            label = "panel" if edition.format == "comic" else "artwork or media"
            raise HTTPException(422, f"A {edition.format.replace('_', ' ')} needs at least one uploaded {label}")
    if edition.format == "video_story" and not any(
        slide.get("media_kind") == "video" for slide in slides
    ):
        raise HTTPException(422, "A video story needs at least one video file")


async def editorial_role(db: AsyncSession, actor: Vendor) -> str:
    """Resolve a role without ever granting it from a client-supplied value.

    Existing platform operators are platform administrators for this desk.
    Other elevated roles are durable rows granted by an administrator. An
    active member is a contributor; a dormant member is only a reader.
    """
    handle = (actor.vendor_handle or "").lower()
    # Editorial authority is an active-account privilege. Check account
    # standing before durable grants or configured operator lists so a dormant,
    # suspended or closed account cannot retain review access through an old row.
    if (
        actor.current_role == VendorRole.DORMANT
        or actor.fraud_suspended_at is not None
        or handle.startswith("closed_")
    ):
        return "reader"
    if settings.is_operator(handle):
        return "platform_admin"
    if settings.market_ops_role(handle) == "admin":
        return "editorial_admin"
    grant = await db.get(MagazineEditorialRole, actor.id)
    if grant:
        return grant.role
    return "contributor"


def _can_review(role: str) -> bool:
    return role in EDITOR_ROLES


def _can_admin(role: str) -> bool:
    return role in ADMIN_ROLES


async def require_editor(db: AsyncSession, actor: Vendor) -> str:
    role = await editorial_role(db, actor)
    if not _can_review(role):
        raise HTTPException(403, "Editorial review requires an editor or administrator")
    return role


async def require_admin(db: AsyncSession, actor: Vendor) -> str:
    role = await editorial_role(db, actor)
    if not _can_admin(role):
        raise HTTPException(403, "This action requires an editorial or platform administrator")
    return role


async def _owned_or_staff(db: AsyncSession, actor: Vendor, edition: Edition) -> str:
    role = await editorial_role(db, actor)
    if edition.publisher_id != actor.id and not _can_review(role):
        raise HTTPException(403, "Only the author or an editor can change this publication")
    return role


async def release_due(db: AsyncSession) -> None:
    """Publish magazine drafts whose scheduled time has arrived.

    Keeping a scheduled item as a draft means the existing Editions feed also
    remains safe: it only reads published rows. The next magazine read releases
    due items atomically enough for this low-volume editorial surface.
    """
    now = utc_now()
    rows = (await db.execute(
        select(Edition)
        .join(Vendor, Vendor.id == Edition.publisher_id)
        .where(
            Edition.status == "draft",
            Edition.department.is_not(None),
            editions._in_good_standing(),
            Edition.scheduled_for.is_not(None),
            Edition.scheduled_for <= now,
            Edition.image_permission != "permission_pending",
            or_(
                Edition.publication_path == "community",
                and_(
                    Edition.publication_path.in_(["editorial", "featured"]),
                    Edition.review_status.in_(["approved", "published"]),
                ),
            ),
        )
    )).scalars().all()
    if not rows:
        return
    for edition in rows:
        edition.status = "published"
        edition.published_at = edition.scheduled_for or now
        edition.review_status = "published"
        if edition.publication_path in {"editorial", "featured"}:
            from app.modules.digest import service as digest_service
            await digest_service.sync_magazine_review(db, edition=edition, decision="approved")
    await db.commit()


async def _engagement(db: AsyncSession, edition_ids: list[UUID], viewer: Vendor | None) -> dict:
    if not edition_ids:
        return {}
    result = {}
    reactions = (await db.execute(
        select(MagazineReaction.edition_id, MagazineReaction.kind, func.count())
        .where(MagazineReaction.edition_id.in_(edition_ids))
        .group_by(MagazineReaction.edition_id, MagazineReaction.kind)
    )).all()
    counts = {}
    for edition_id, kind, count in reactions:
        counts.setdefault(edition_id, {"like": 0, "bookmark": 0})[kind] = count
    comments = (await db.execute(
        select(MagazineComment.edition_id, func.count())
        .join(Vendor, Vendor.id == MagazineComment.account_id)
        .where(
            MagazineComment.edition_id.in_(edition_ids),
            MagazineComment.status == "published",
            editions._in_good_standing(),
        )
        .group_by(MagazineComment.edition_id)
    )).all()
    comment_counts = {edition_id: count for edition_id, count in comments}
    viewer_rows = []
    if viewer is not None:
        viewer_rows = (await db.execute(
            select(MagazineReaction.edition_id, MagazineReaction.kind)
            .where(
                MagazineReaction.edition_id.in_(edition_ids),
                MagazineReaction.account_id == viewer.id,
            )
        )).all()
    viewer_kinds = {}
    for edition_id, kind in viewer_rows:
        viewer_kinds.setdefault(edition_id, set()).add(kind)
    for edition_id in edition_ids:
        result[edition_id] = {
            "likes": counts.get(edition_id, {}).get("like", 0),
            "bookmarks": counts.get(edition_id, {}).get("bookmark", 0),
            "comments": comment_counts.get(edition_id, 0),
            "liked": "like" in viewer_kinds.get(edition_id, set()),
            "bookmarked": "bookmark" in viewer_kinds.get(edition_id, set()),
        }
    return result


async def _profiles(db: AsyncSession, vendor_ids: list[UUID]) -> dict[UUID, MagazineCreatorProfile]:
    if not vendor_ids:
        return {}
    rows = (await db.execute(
        select(MagazineCreatorProfile).where(MagazineCreatorProfile.vendor_id.in_(vendor_ids))
    )).scalars().all()
    return {row.vendor_id: row for row in rows}


def _reading_minutes(edition: Edition) -> int:
    """Estimate reading time only from the publication's stored text."""
    parts = [edition.title or "", edition.summary or ""]
    for slide in edition.slides or []:
        parts.extend((str(slide.get("heading") or ""), str(slide.get("body") or "")))
        parts.extend(str(bullet) for bullet in (slide.get("bullets") or []))
    words = len(" ".join(parts).split())
    return max(1, (words + 219) // 220)


async def _present(
    db: AsyncSession,
    rows,
    *,
    viewer: Vendor | None = None,
    full: bool = False,
    private: bool = False,
    mine: bool = False,
) -> list[dict]:
    if not rows:
        return []
    items = await editions._summaries(db, rows, full=full, viewer=viewer, mine=mine)
    edition_ids = [row[0].id for row in rows]
    engagement = await _engagement(db, edition_ids, viewer)
    profiles = await _profiles(db, [row[1].id for row in rows])
    following = set()
    if viewer is not None:
        creator_ids = [row[1].id for row in rows]
        following = set((await db.execute(
            select(MagazineCreatorFollow.creator_id).where(
                MagazineCreatorFollow.follower_id == viewer.id,
                MagazineCreatorFollow.creator_id.in_(creator_ids),
            )
        )).scalars().all())
    viewer_role = await editorial_role(db, viewer) if viewer is not None else "reader"
    out = []
    for item, (edition, vendor, profile) in zip(items, rows):
        creator_profile = profiles.get(vendor.id)
        item["format_label"] = FORMAT_LABELS.get(item.get("format"), "Edition")
        item["reading_minutes"] = _reading_minutes(edition)
        item["department_label"] = DEPARTMENT_LABELS.get(edition.department, "Editions")
        item["reading_url"] = f"/magazine/{edition.slug}"
        item["is_satire"] = edition.format == "satire" or edition.department == "satire"
        item["engagement"] = engagement.get(edition.id, {
            "likes": 0, "bookmarks": 0, "comments": 0, "liked": False, "bookmarked": False,
        })
        item["creator"] = {
            "handle": vendor.vendor_handle,
            "name": creator_profile.display_name if creator_profile and creator_profile.display_name else vendor.business_name,
            "logo_url": profile.logo_url if profile else None,
            "avatar_url": creator_profile.avatar_url if creator_profile else None,
            "contributor_category": creator_profile.contributor_category if creator_profile else "contributor",
            "listed": bool(creator_profile and creator_profile.is_listed),
            "following": vendor.id in following,
        }
        can_see_private = bool(
            private and viewer is not None
            and (viewer.id == edition.publisher_id or _can_review(viewer_role))
        )
        if full:
            item["comments"] = await _comments_for(db, edition.id)
            item["viewer"] = {
                "is_author": bool(viewer and viewer.id == edition.publisher_id),
                "can_review": bool(viewer and _can_review(viewer_role)),
            }
        if can_see_private:
            item.update({
                "editorial_note": edition.editorial_note,
                "review_status": edition.review_status,
                "publication_path": edition.publication_path,
                "scheduled_for": _iso(edition.scheduled_for),
                "image_permission": edition.image_permission,
                "rights_confirmed": edition.rights_confirmed,
            })
        else:
            # These fields describe a workflow or a rights declaration, not a
            # public article. Do not leak them in a feed or reader response.
            for key in (
                "editorial_note", "review_status", "publication_path", "scheduled_for",
                "image_permission", "rights_confirmed",
            ):
                item.pop(key, None)
        out.append(item)
    return out


async def _comments_for(db: AsyncSession, edition_id: UUID) -> list[dict]:
    rows = (await db.execute(
        select(MagazineComment, Vendor, VendorProfile)
        .join(Vendor, Vendor.id == MagazineComment.account_id)
        .outerjoin(VendorProfile, VendorProfile.vendor_id == Vendor.id)
        .where(
            MagazineComment.edition_id == edition_id,
            MagazineComment.status == "published",
            editions._in_good_standing(),
        )
        .order_by(MagazineComment.created_at.desc())
        .limit(50)
    )).all()
    return [
        {
            "id": str(comment.id),
            "body": comment.body,
            "created_at": _iso(comment.created_at),
            "author": {
                "handle": vendor.vendor_handle,
                "name": vendor.business_name,
                "logo_url": profile.logo_url if profile else None,
            },
        }
        for comment, vendor, profile in rows
    ]


async def _row_by_slug(db: AsyncSession, slug: str):
    return (await db.execute(
        editions._listing_publisher().where(
            Edition.slug == slug, Edition.department.is_not(None)
        )
    )).first()


async def _row_by_id(db: AsyncSession, edition_id: UUID):
    # Magazine writes must never turn an ordinary attached Editions promotion
    # into a magazine record or change its workflow through a magazine URL.
    return (await db.execute(
        editions._listing_publisher().where(
            Edition.id == edition_id, Edition.department.is_not(None)
        )
    )).first()


async def _good_vendor_ids(db: AsyncSession, vendor_ids) -> set[UUID]:
    """Resolve browse visibility with the exact Editions account predicate."""
    ids = list(set(vendor_ids))
    if not ids:
        return set()
    rows = await db.execute(
        select(Vendor.id).where(Vendor.id.in_(ids), editions._in_good_standing())
    )
    return set(rows.scalars().all())


async def _is_publicly_readable(db: AsyncSession, edition: Edition, vendor: Vendor) -> bool:
    """A public magazine read uses the same browse predicate as Editions.

    In particular, dormancy and ``public_page.discoverable=false`` hide a
    direct magazine link too; only the author or an editor may still open it.
    """
    if edition.status != "published":
        return False
    if edition.publication_path != "community" and edition.review_status not in {"approved", "published"}:
        return False
    return vendor.id in await _good_vendor_ids(db, [vendor.id])


async def _public_row_by_slug(db: AsyncSession, slug: str):
    row = await _row_by_slug(db, slug)
    if row is None or not await _is_publicly_readable(db, row[0], row[1]):
        raise HTTPException(404, "That magazine publication could not be found")
    return row


async def feed(
    db: AsyncSession,
    viewer: Vendor | None,
    *,
    department: str = "",
    format: str = "",
    q: str = "",
    creator: str = "",
    featured: bool = False,
    offset: int = 0,
    limit: int = 24,
) -> dict:
    await release_due(db)
    if department and department not in MAGAZINE_DEPARTMENTS:
        raise HTTPException(422, "Choose a magazine department that exists")
    if format and format not in MAGAZINE_FORMATS:
        raise HTTPException(422, "Choose a magazine format that exists")
    stmt = editions._listing_publisher().where(
        Edition.status == "published",
        Edition.department.is_not(None),
        Edition.subject_kind == "story",
        editions._in_good_standing(),
        editions._public_magazine_status(),
    )
    if department:
        stmt = stmt.where(Edition.department == department)
    if format:
        stmt = stmt.where(Edition.format == format)
    if featured:
        stmt = stmt.where(Edition.featured.is_(True))
    if creator:
        stmt = stmt.where(Vendor.vendor_handle == _clean_handle(creator))
    if q.strip():
        term = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        like = f"%{term}%"
        stmt = stmt.where(or_(
            Edition.title.ilike(like, escape="\\"),
            Edition.summary.ilike(like, escape="\\"),
            cast(Edition.tags, Text).ilike(like, escape="\\"),
        ))
    if viewer is not None:
        from app.services.member_blocks import blocked_ids
        stmt = stmt.where(Vendor.id.not_in(blocked_ids(viewer.id)))
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = (await db.execute(
        stmt.order_by(Edition.featured.desc(), Edition.published_at.desc(), Edition.id)
        .offset(offset).limit(limit)
    )).all()
    return {
        "items": await _present(db, rows, viewer=viewer),
        "total": total or 0,
        "offset": offset,
        "limit": limit,
        "departments": list(DEPARTMENTS),
    }


async def detail(db: AsyncSession, slug: str, viewer: Vendor | None) -> dict:
    await release_due(db)
    row = await _row_by_slug(db, slug)
    if row is None:
        raise HTTPException(404, "That magazine publication could not be found")
    edition, vendor, _ = row
    is_author = bool(viewer and viewer.id == edition.publisher_id)
    can_review = bool(viewer and _can_review(await editorial_role(db, viewer)))
    private_view = is_author or can_review
    if not private_view and not await _is_publicly_readable(db, edition, vendor):
        raise HTTPException(404, "That magazine publication could not be found")
    return (await _present(db, [row], viewer=viewer, full=True, private=True))[0]


async def _create(
    db: AsyncSession,
    actor: Vendor,
    body: MagazinePublicationIn,
    *,
    series: MagazineComicSeries | None = None,
) -> dict:
    editions.require_publisher(actor)
    role = await editorial_role(db, actor)
    if body.publication_path == "featured" and not _can_admin(role):
        raise HTTPException(403, "Only an administrator can choose featured publishing")
    if body.format == "comic" and series is not None:
        if series.creator_id != actor.id and not _can_review(role):
            raise HTTPException(403, "Only the series creator or an editor can add an episode")
    if body.format == "comic" and body.comic_series_id is not None and series is None:
        series = await db.get(MagazineComicSeries, body.comic_series_id)
        if series is None:
            raise HTTPException(404, "That comic series could not be found")
        if series.creator_id != actor.id and not _can_review(role):
            raise HTTPException(403, "Only the series creator or an editor can add an episode")
    if body.format == "comic" and body.episode_number is not None and series is None:
        raise HTTPException(422, "Choose the comic series for this episode")
    if series is not None:
        if series.status == "removed":
            raise HTTPException(422, "A removed comic series cannot accept episodes")
        body = body.model_copy(update={"comic_series_id": series.id, "format": "comic", "department": "comics"})
    stored = editions._stored_slides(body.slides, body.title)
    should_complete = body.publish or bool(body.scheduled_for)
    if should_complete:
        editions._require_complete(stored)
    now = utc_now()
    scheduled = _naive_utc(body.scheduled_for)
    is_scheduled = bool(scheduled and scheduled > now)
    editorial_submission = body.publication_path in {"editorial", "featured"}
    publish_now = body.publish and not is_scheduled and not editorial_submission
    if publish_now and body.image_permission == "permission_pending":
        raise HTTPException(422, "Confirm image permission before publishing this work")
    if body.format == "comic" and series is not None:
        episode_number = body.episode_number
        if episode_number is None:
            latest = await db.scalar(
                select(func.max(Edition.episode_number)).where(Edition.comic_series_id == series.id)
            )
            episode_number = (latest or 0) + 1
    else:
        episode_number = None
    if series is not None and episode_number is not None:
        duplicate = await db.scalar(
            select(Edition.id).where(
                Edition.comic_series_id == series.id,
                Edition.episode_number == episode_number,
            )
        )
        if duplicate is not None:
            raise HTTPException(422, "That episode number is already used in this series")
    edition = Edition(
        slug=await editions._unique_slug(db, body.title),
        publisher_id=actor.id,
        subject_kind="story",
        subject_id=None,
        template_key="story",
        title=body.title,
        summary=body.summary,
        cover_url=body.cover_url,
        cover_tone=body.cover_tone,
        section=None,
        slides=stored,
        format=body.format,
        department=body.department,
        publication_path=body.publication_path,
        review_status=(
            "received" if editorial_submission else "published" if publish_now else "not_submitted"
        ),
        featured=body.publication_path == "featured",
        scheduled_for=scheduled if is_scheduled else None,
        tags=body.tags,
        attribution=body.attribution or None,
        image_permission=body.image_permission,
        rights_confirmed=body.rights_confirmed,
        comic_series_id=series.id if series is not None else None,
        episode_number=episode_number,
        status="published" if publish_now else "draft",
        published_at=now if publish_now else None,
    )
    db.add(edition)
    await db.flush()
    db.add(MagazineRevision(
        edition_id=edition.id,
        actor_id=actor.id,
        action="created",
        note="Editorial submission" if editorial_submission else "Magazine draft",
        snapshot={"title": edition.title, "format": edition.format, "department": edition.department},
    ))
    await db.commit()
    row = await _row_by_id(db, edition.id)
    return (await _present(db, [row], viewer=actor, full=True, private=True, mine=True))[0]


async def create(db: AsyncSession, actor: Vendor, body: MagazinePublicationIn) -> dict:
    return await _create(db, actor, body)


async def update(db: AsyncSession, actor: Vendor, edition_id: UUID, patch: MagazinePublicationPatch) -> dict:
    row = await _row_by_id(db, edition_id)
    if row is None:
        raise HTTPException(404, "That magazine publication could not be found")
    edition = row[0]
    role = await _owned_or_staff(db, actor, edition)
    # An account that has gone dormant or been suspended cannot keep editing
    # work which will become visible again when its standing returns.
    editions.require_publisher(actor)
    sent = patch.model_dump(exclude_unset=True)
    if "department" in sent:
        if patch.department is None:
            raise HTTPException(422, "A magazine department cannot be cleared")
        if edition.format != "article":
            if patch.department != edition.department:
                raise HTTPException(422, "This format keeps its fixed magazine department")
        elif patch.department not in ARTICLE_DEPARTMENTS:
            raise HTTPException(422, "Choose an article department that exists")
    if "publication_path" in sent and patch.publication_path != edition.publication_path:
        if patch.publication_path is None:
            raise HTTPException(422, "A publication pathway cannot be cleared")
        if not _can_review(role):
            raise HTTPException(403, "Only an editor can change a publication pathway")
        if (patch.publication_path == "featured" or edition.publication_path == "featured") and not _can_admin(role):
            raise HTTPException(403, "Only an administrator can change featured publishing")
        if edition.publication_path in {"editorial", "featured"} and edition.publisher_id == actor.id:
            # An editor-author must not move their own reviewed submission to
            # community publishing and then approve it as though it were new.
            raise HTTPException(403, "Another editor must change a submission's publication pathway")
        previous_path = edition.publication_path
        edition.publication_path = patch.publication_path
        if patch.publication_path in {"editorial", "featured"}:
            edition.review_status = "received"
            edition.featured = False
            if edition.status == "published":
                # A community article is not silently promoted into reviewed
                # editorial work while remaining publicly visible.
                edition.status = "draft"
                edition.published_at = None
        elif edition.status != "published":
            edition.review_status = "not_submitted"
        if previous_path == "featured" and patch.publication_path != "featured":
            edition.featured = False
    db.add(MagazineRevision(
        edition_id=edition.id,
        actor_id=actor.id,
        action="edited",
        snapshot={
            "title": edition.title, "summary": edition.summary,
            "department": edition.department,
            "slides": edition.slides, "scheduled_for": _iso(edition.scheduled_for),
            "attribution": edition.attribution, "image_permission": edition.image_permission,
            "rights_confirmed": edition.rights_confirmed,
        },
    ))
    if "title" in sent:
        edition.title = patch.title
    if "summary" in sent:
        edition.summary = patch.summary or ""
    if "department" in sent:
        edition.department = patch.department
    if "cover_url" in sent:
        edition.cover_url = patch.cover_url
    if "cover_tone" in sent:
        edition.cover_tone = patch.cover_tone
    if "tags" in sent:
        edition.tags = patch.tags or []
    if "attribution" in sent:
        edition.attribution = patch.attribution or None
    if "image_permission" in sent:
        edition.image_permission = patch.image_permission
    if "rights_confirmed" in sent:
        edition.rights_confirmed = patch.rights_confirmed
    if edition.image_permission == "permission_pending" and edition.rights_confirmed:
        raise HTTPException(422, "Permission cannot be confirmed while it is still pending")
    if patch.slides is not None:
        edition.slides = editions._stored_slides(patch.slides, edition.title)
    was_published = edition.status == "published"
    material_edit = any(key in sent for key in (
        "title", "summary", "department", "cover_url", "cover_tone", "tags", "slides",
        "attribution", "image_permission", "rights_confirmed",
    ))
    if "scheduled_for" in sent:
        scheduled = _naive_utc(patch.scheduled_for)
        edition.scheduled_for = scheduled
    if was_published and material_edit and edition.publication_path in {"editorial", "featured"}:
        # A material edit to reviewed work returns to the queue instead of
        # silently changing the public article without another review.
        edition.status = "draft"
        edition.published_at = None
        edition.review_status = "received"
    if was_published and sent.get("image_permission") == "permission_pending":
        # An unresolved permission immediately withdraws public visibility;
        # it cannot remain live while an author sorts out the rights.
        edition.status = "draft"
        edition.published_at = None
        edition.review_status = (
            "received" if edition.publication_path in {"editorial", "featured"} else "not_submitted"
        )
    if (
        was_published and "scheduled_for" in sent
        and edition.scheduled_for and edition.scheduled_for > utc_now()
        and edition.status == "published"
    ):
        edition.status = "draft"
        edition.published_at = None
        if edition.publication_path in {"editorial", "featured"}:
            edition.review_status = "received"
        else:
            edition.review_status = "not_submitted"
    if edition.status == "published" or edition.scheduled_for is not None:
        # A future schedule is an armed release, not a way to save an empty
        # deck for later. Visual formats must retain their required media too.
        editions._require_complete(edition.slides or [])
    _require_format_media(edition)
    from app.modules.digest import service as digest_service
    if edition.publication_path in {"editorial", "featured"}:
        if edition.review_status in {"approved", "published"}:
            decision = "approved"
        elif edition.review_status == "rejected":
            decision = "rejected"
        else:
            decision = "in_review"
    else:
        # If a reviewed publication moves to community publishing, retire any
        # existing magazine reward row instead of leaving it active.
        decision = "in_review"
    await digest_service.sync_magazine_review(db, edition=edition, decision=decision)
    await db.commit()
    row = await _row_by_id(db, edition.id)
    return (await _present(db, [row], viewer=actor, full=True, private=True, mine=True))[0]


async def publish(db: AsyncSession, actor: Vendor, edition_id: UUID) -> dict:
    row = await _row_by_id(db, edition_id)
    if row is None:
        raise HTTPException(404, "That magazine publication could not be found")
    edition = row[0]
    role = await _owned_or_staff(db, actor, edition)
    if edition.publication_path in {"editorial", "featured"}:
        if not _can_review(role):
            raise HTTPException(403, "This submission must be approved by an editor")
        if edition.publication_path == "featured" and not _can_admin(role):
            raise HTTPException(403, "Only an administrator can publish featured work")
        if edition.publisher_id == actor.id:
            raise HTTPException(403, "An author cannot approve their own editorial submission")
        if edition.review_status not in {"approved", "published"}:
            raise HTTPException(403, "An editorial submission must be approved before publishing")
    # The account whose work is being published must be eligible; an active
    # editor must not be able to launch a suspended author's submission.
    editions.require_publisher(row[1])
    editions._require_complete(edition.slides or [])
    _require_format_media(edition)
    scheduled = _naive_utc(edition.scheduled_for)
    if scheduled and scheduled > utc_now():
        edition.status = "draft"
        edition.published_at = None
        if edition.publication_path in {"editorial", "featured"}:
            # Publishing an already-approved future release must not send it
            # back to the beginning of the queue.
            edition.review_status = (
                "approved"
                if edition.review_status in {"approved", "published"}
                else "received"
            )
        else:
            edition.review_status = "not_submitted"
    else:
        _require_publishable_rights(edition)
        edition.status = "published"
        edition.published_at = edition.published_at or utc_now()
        edition.review_status = "published"
        if edition.comic_series_id:
            series = await db.get(MagazineComicSeries, edition.comic_series_id)
            if series:
                series.status = "published"
    from app.modules.digest import service as digest_service
    if edition.publication_path in {"editorial", "featured"}:
        # Cover an approved row created before the reward link existed and
        # keep scheduled approvals synchronized. Repeated publishes reuse the
        # unique reward row rather than awarding another honorarium.
        decision = "approved" if edition.review_status in {"approved", "published"} else "in_review"
    else:
        decision = "in_review"
    await digest_service.sync_magazine_review(db, edition=edition, decision=decision)
    await db.commit()
    row = await _row_by_id(db, edition.id)
    return (await _present(db, [row], viewer=actor, full=True, private=True, mine=True))[0]


async def unpublish(db: AsyncSession, actor: Vendor, edition_id: UUID) -> dict:
    row = await _row_by_id(db, edition_id)
    if row is None:
        raise HTTPException(404, "That magazine publication could not be found")
    edition = row[0]
    await _owned_or_staff(db, actor, edition)
    edition.status = "draft"
    # Keep the first publication date as history. Publishing again uses the
    # existing timestamp; withdrawal is enforced by status, not by rewriting
    # the author's publication history.
    edition.scheduled_for = None
    edition.review_status = (
        "received" if edition.publication_path in {"editorial", "featured"} else "not_submitted"
    )
    from app.modules.digest import service as digest_service
    await digest_service.sync_magazine_review(db, edition=edition, decision="in_review")
    await db.commit()
    row = await _row_by_id(db, edition.id)
    return (await _present(db, [row], viewer=actor, full=True, private=True, mine=True))[0]


async def remove(db: AsyncSession, actor: Vendor, edition_id: UUID) -> dict:
    row = await _row_by_id(db, edition_id)
    if row is None:
        raise HTTPException(404, "That magazine publication could not be found")
    edition = row[0]
    await _owned_or_staff(db, actor, edition)
    edition.status = "removed"
    from app.modules.digest import service as digest_service
    await digest_service.sync_magazine_review(db, edition=edition, decision="in_review")
    db.add(MagazineRevision(edition_id=edition.id, actor_id=actor.id, action="removed"))
    await db.commit()
    row = await _row_by_id(db, edition.id)
    return (await _present(db, [row], viewer=actor, full=True, private=True, mine=True))[0]


async def mine(db: AsyncSession, actor: Vendor) -> dict:
    await release_due(db)
    rows = (await db.execute(
        editions._listing_publisher()
        .where(Edition.publisher_id == actor.id, Edition.department.is_not(None))
        .order_by(Edition.updated_at.desc(), Edition.id)
    )).all()
    return {"items": await _present(db, rows, viewer=actor, full=True, private=True, mine=True)}


async def submit(db: AsyncSession, actor: Vendor, edition_id: UUID) -> dict:
    row = await _row_by_id(db, edition_id)
    if row is None or row[0].publisher_id != actor.id:
        raise HTTPException(404, "That magazine publication could not be found")
    edition = row[0]
    if edition.status == "published":
        raise HTTPException(422, "This publication is already public; unpublish it before requesting a new review")
    editions.require_publisher(actor)
    editions._require_complete(edition.slides or [])
    _require_format_media(edition)
    edition.publication_path = "editorial"
    edition.review_status = "received"
    edition.status = "draft"
    edition.scheduled_for = None
    from app.modules.digest import service as digest_service
    await digest_service.sync_magazine_review(db, edition=edition, decision="in_review")
    await db.commit()
    row = await _row_by_id(db, edition.id)
    return (await _present(db, [row], viewer=actor, full=True, private=True, mine=True))[0]


async def queue(db: AsyncSession, actor: Vendor) -> dict:
    await require_editor(db, actor)
    rows = (await db.execute(
        editions._listing_publisher()
        .where(
            Edition.department.is_not(None),
            or_(
                Edition.review_status.in_(["received", "in_review"]),
                (Edition.publication_path == "editorial") & (Edition.status == "draft"),
            ),
        )
        .order_by(Edition.updated_at.asc(), Edition.id)
    )).all()
    return {"items": await _present(db, rows, viewer=actor, full=True, private=True)}


async def review(db: AsyncSession, actor: Vendor, edition_id: UUID, decision: str, note: str = "", publish: bool = False) -> dict:
    role = await require_editor(db, actor)
    row = await _row_by_id(db, edition_id)
    if row is None:
        raise HTTPException(404, "That magazine publication could not be found")
    edition = row[0]
    if edition.publisher_id == actor.id and edition.publication_path in {"editorial", "featured"}:
        raise HTTPException(403, "An author cannot approve their own editorial submission")
    if edition.publication_path == "featured" and not _can_admin(role):
        raise HTTPException(403, "Only an administrator can approve featured publishing")
    edition.review_status = decision
    edition.editorial_note = note or None
    # The reward write shares this transaction. It is driven only by an
    # editor's acceptance, never by a reader interaction or a browser flag.
    from app.modules.digest import service as digest_service
    if decision == "approved" and publish:
        editions.require_publisher(row[1])
        editions._require_complete(edition.slides or [])
        _require_format_media(edition)
        scheduled = _naive_utc(edition.scheduled_for)
        if scheduled and scheduled > utc_now():
            # Approval can prepare a future release, but it must not make the
            # submission public before its scheduled time.
            edition.status = "draft"
            edition.published_at = None
            edition.review_status = "approved"
        else:
            _require_publishable_rights(edition)
            edition.status = "published"
            edition.published_at = edition.published_at or utc_now()
            edition.review_status = "published"
    if decision == "rejected" and edition.status == "published":
        edition.status = "draft"
        edition.published_at = None
    await digest_service.sync_magazine_review(db, edition=edition, decision=decision)
    db.add(MagazineRevision(
        edition_id=edition.id, actor_id=actor.id, action=f"review_{decision}", note=note or None,
    ))
    await db.commit()
    row = await _row_by_id(db, edition.id)
    return (await _present(db, [row], viewer=actor, full=True, private=True))[0]


async def feature(db: AsyncSession, actor: Vendor, edition_id: UUID, featured: bool = True) -> dict:
    await require_admin(db, actor)
    row = await _row_by_id(db, edition_id)
    if row is None:
        raise HTTPException(404, "That magazine publication could not be found")
    edition = row[0]
    if featured and edition.status != "published":
        raise HTTPException(422, "Publish a submission before featuring it")
    if featured and edition.review_status not in {"approved", "published"}:
        raise HTTPException(422, "An editorial submission must be approved before featuring it")
    edition.featured = featured
    if featured:
        edition.publication_path = "featured"
    db.add(MagazineRevision(
        edition_id=edition.id, actor_id=actor.id, action="featured" if featured else "unfeatured",
    ))
    await db.commit()
    row = await _row_by_id(db, edition.id)
    return (await _present(db, [row], viewer=actor, full=True, private=True))[0]


async def takedown(db: AsyncSession, actor: Vendor, edition_id: UUID, note: str = "") -> dict:
    await require_admin(db, actor)
    row = await _row_by_id(db, edition_id)
    if row is None:
        raise HTTPException(404, "That magazine publication could not be found")
    edition = row[0]
    edition.status = "removed"
    edition.editorial_note = note or None
    from app.modules.digest import service as digest_service
    await digest_service.sync_magazine_review(db, edition=edition, decision="rejected")
    db.add(MagazineRevision(edition_id=edition.id, actor_id=actor.id, action="takedown", note=note or None))
    await db.commit()
    row = await _row_by_id(db, edition.id)
    return (await _present(db, [row], viewer=actor, full=True, private=True))[0]


async def revisions(db: AsyncSession, actor: Vendor, edition_id: UUID) -> dict:
    await require_editor(db, actor)
    rows = (await db.execute(
        select(MagazineRevision).where(MagazineRevision.edition_id == edition_id)
        .order_by(MagazineRevision.created_at.desc())
    )).scalars().all()
    return {"items": [{
        "id": str(row.id), "action": row.action, "note": row.note,
        "snapshot": row.snapshot, "created_at": _iso(row.created_at),
    } for row in rows]}


async def create_series(db: AsyncSession, actor: Vendor, body: ComicSeriesIn) -> dict:
    editions.require_publisher(actor)
    base = SLUG_STRIP.sub("-", body.title.lower()).strip("-")[:60].strip("-") or "comic-series"
    slug = f"{base}-{secrets.token_hex(3)}"
    series = MagazineComicSeries(
        creator_id=actor.id,
        slug=slug,
        title=body.title,
        description=body.description,
        cover_url=body.cover_url,
        status="published" if body.publish else "draft",
    )
    db.add(series)
    await db.commit()
    return await series_detail(db, series.id, actor)


async def series_detail(db: AsyncSession, series_id: UUID, viewer: Vendor | None) -> dict:
    await release_due(db)
    series = await db.get(MagazineComicSeries, series_id)
    if series is None:
        raise HTTPException(404, "That comic series could not be found")
    creator = await db.get(Vendor, series.creator_id)
    if creator is None:
        raise HTTPException(404, "That comic series could not be found")
    is_creator = bool(viewer and viewer.id == series.creator_id)
    role = await editorial_role(db, viewer) if viewer is not None else "reader"
    can_staff = _can_review(role)
    if series.status != "published" and not (is_creator or can_staff):
        raise HTTPException(404, "That comic series could not be found")
    episodes = (await db.execute(
        editions._listing_publisher()
        .where(Edition.comic_series_id == series.id)
        .order_by(Edition.episode_number.asc(), Edition.published_at.desc())
    )).all()
    good_ids = await _good_vendor_ids(
        db, {row[1].id for row in episodes} | {creator.id}
    )
    if series.status == "published" and not (is_creator or can_staff) and creator.id not in good_ids:
        raise HTTPException(404, "That comic series could not be found")
    visible = []
    for row in episodes:
        edition, vendor, _ = row
        can_see_private = bool(viewer and (viewer.id == edition.publisher_id or can_staff))
        if edition.status == "published":
            public_workflow = (
                edition.publication_path == "community"
                or edition.review_status in {"approved", "published"}
            )
            if can_see_private or (vendor.id in good_ids and public_workflow):
                visible.append(row)
        elif can_see_private:
            visible.append(row)
    return {
        "id": str(series.id), "slug": series.slug, "title": series.title,
        "description": series.description, "cover_url": series.cover_url,
        "status": series.status, "creator": {
            "handle": creator.vendor_handle if creator else None,
            "name": creator.business_name if creator else None,
        },
        "viewer": {"is_creator": is_creator, "can_review": can_staff},
        "episodes": await _present(db, visible, viewer=viewer, full=True, private=True),
    }


async def series_list(db: AsyncSession, viewer: Vendor | None) -> dict:
    await release_due(db)
    rows = (await db.execute(
        select(MagazineComicSeries, Vendor)
        .join(Vendor, Vendor.id == MagazineComicSeries.creator_id)
        .where(MagazineComicSeries.status == "published", editions._in_good_standing())
        .order_by(MagazineComicSeries.updated_at.desc(), Vendor.id)
    )).all()
    items = []
    for series, creator in rows:
        count = await db.scalar(
            select(func.count()).select_from(Edition)
            .join(Vendor, Vendor.id == Edition.publisher_id)
            .where(
                Edition.comic_series_id == series.id,
                Edition.status == "published",
                editions._in_good_standing(),
                editions._public_magazine_status(),
            )
        )
        if not count:
            continue
        items.append({
            "id": str(series.id), "slug": series.slug, "title": series.title,
            "description": series.description, "cover_url": series.cover_url,
            "episode_count": count,
            "creator": {"handle": creator.vendor_handle, "name": creator.business_name},
        })
    return {"items": items}


async def create_episode(db: AsyncSession, actor: Vendor, series_id: UUID, body: MagazinePublicationIn) -> dict:
    series = await db.get(MagazineComicSeries, series_id)
    if series is None:
        raise HTTPException(404, "That comic series could not be found")
    if body.format != "comic":
        raise HTTPException(422, "A series episode must use the comic format")
    # Revalidate after binding the route's series. model_copy(update=...) does
    # not run Pydantic validators, and must not bypass the panel requirement.
    bound = body.model_dump()
    bound.update({"format": "comic", "department": "comics", "comic_series_id": series.id})
    return await _create(db, actor, MagazinePublicationIn.model_validate(bound), series=series)


async def creator_profile(db: AsyncSession, handle: str, viewer: Vendor | None) -> dict:
    vendor = (await db.execute(select(Vendor).where(Vendor.vendor_handle == _clean_handle(handle)))).scalar_one_or_none()
    if vendor is None:
        raise HTTPException(404, "That creator could not be found")
    profile = await db.get(MagazineCreatorProfile, vendor.id)
    is_owner = bool(viewer and viewer.id == vendor.id)
    can_staff = bool(
        viewer and _can_review(await editorial_role(db, viewer))
    )
    private_view = is_owner or can_staff
    discoverable = vendor.id in await _good_vendor_ids(db, [vendor.id])

    # A public creator directory/count is a discovery surface. The owner and
    # editors can still inspect their own or a contributor's complete work,
    # including work hidden by dormancy or the public-page setting.
    count_query = (
        select(func.count())
        .select_from(Edition)
        .join(Vendor, Vendor.id == Edition.publisher_id)
        .where(
            Edition.publisher_id == vendor.id,
            Edition.status == "published",
            Edition.department.is_not(None),
        )
    )
    if not private_view:
        count_query = count_query.where(
            editions._in_good_standing(),
            editions._public_magazine_status(),
        )
    published_count = await db.scalar(count_query)
    if not private_view and (
        not discoverable or (not (profile and profile.is_listed) and not published_count)
    ):
        raise HTTPException(404, "That creator could not be found")
    followers = await db.scalar(
        select(func.count()).select_from(MagazineCreatorFollow).where(MagazineCreatorFollow.creator_id == vendor.id)
    )
    following = False
    if viewer is not None:
        following = await db.scalar(
            select(MagazineCreatorFollow.id).where(
                MagazineCreatorFollow.follower_id == viewer.id,
                MagazineCreatorFollow.creator_id == vendor.id,
            )
        ) is not None
    vendor_profile = (await db.execute(
        select(VendorProfile).where(VendorProfile.vendor_id == vendor.id)
    )).scalar_one_or_none()
    return {
        "handle": vendor.vendor_handle,
        "name": profile.display_name if profile and profile.display_name else vendor.business_name,
        "logo_url": vendor_profile.logo_url if vendor_profile else None,
        "biography": profile.biography if profile and (profile.is_listed or private_view) else "",
        "avatar_url": profile.avatar_url if profile else None,
        "contributor_category": profile.contributor_category if profile else "contributor",
        "listed": bool(profile and profile.is_listed),
        "followers": followers or 0,
        "following": following,
        "publications": published_count or 0,
    }


async def update_creator_profile(db: AsyncSession, actor: Vendor, body: CreatorProfileIn) -> dict:
    editions.require_publisher(actor)
    profile = await db.get(MagazineCreatorProfile, actor.id)
    if profile is None:
        profile = MagazineCreatorProfile(vendor_id=actor.id)
        db.add(profile)
    profile.display_name = body.display_name
    profile.biography = body.biography or ""
    profile.avatar_url = body.avatar_url
    profile.contributor_category = body.contributor_category
    profile.is_listed = body.is_listed
    await db.commit()
    return await creator_profile(db, actor.vendor_handle, actor)


async def follow_creator(db: AsyncSession, actor: Vendor, handle: str) -> dict:
    editions.require_publisher(actor)
    creator = (await db.execute(select(Vendor).where(Vendor.vendor_handle == _clean_handle(handle)))).scalar_one_or_none()
    if creator is None:
        raise HTTPException(404, "That creator could not be found")
    if creator.id == actor.id:
        raise HTTPException(422, "You cannot follow your own creator profile")
    if creator.id not in await _good_vendor_ids(db, [creator.id]):
        raise HTTPException(404, "That creator could not be found")
    existing = await db.scalar(
        select(MagazineCreatorFollow).where(
            MagazineCreatorFollow.follower_id == actor.id,
            MagazineCreatorFollow.creator_id == creator.id,
        )
    )
    if existing:
        await db.delete(existing)
        following = False
    else:
        db.add(MagazineCreatorFollow(follower_id=actor.id, creator_id=creator.id))
        following = True
    await db.commit()
    return {"handle": creator.vendor_handle, "following": following}


async def reaction(db: AsyncSession, actor: Vendor, slug: str, kind: str) -> dict:
    editions.require_publisher(actor)
    if kind not in {"like", "bookmark"}:
        raise HTTPException(422, "Choose like or bookmark")
    row = await _public_row_by_slug(db, slug)
    edition = row[0]
    existing = await db.scalar(
        select(MagazineReaction).where(
            MagazineReaction.edition_id == edition.id,
            MagazineReaction.account_id == actor.id,
            MagazineReaction.kind == kind,
        )
    )
    if existing:
        await db.delete(existing)
        active = False
    else:
        db.add(MagazineReaction(edition_id=edition.id, account_id=actor.id, kind=kind))
        active = True
    await db.commit()
    return {"edition_id": str(edition.id), "kind": kind, "active": active}


async def comment(db: AsyncSession, actor: Vendor, slug: str, body: str) -> dict:
    editions.require_publisher(actor)
    row = await _public_row_by_slug(db, slug)
    if not body.strip():
        raise HTTPException(422, "Write a comment before posting")
    item = MagazineComment(edition_id=row[0].id, account_id=actor.id, body=body.strip())
    db.add(item)
    await db.commit()
    return {
        "id": str(item.id), "body": item.body, "created_at": _iso(item.created_at),
        "author": {"handle": actor.vendor_handle, "name": actor.business_name},
    }


async def grant_role(db: AsyncSession, actor: Vendor, handle: str, role: str) -> dict:
    actor_role = await require_admin(db, actor)
    if role in {"editorial_admin", "platform_admin"} and actor_role != "platform_admin":
        raise HTTPException(403, "Only a platform administrator can grant administrator roles")
    vendor = (await db.execute(select(Vendor).where(Vendor.vendor_handle == _clean_handle(handle)))).scalar_one_or_none()
    if vendor is None:
        raise HTTPException(404, "That member could not be found")
    grant = await db.get(MagazineEditorialRole, vendor.id)
    if grant is None:
        grant = MagazineEditorialRole(vendor_id=vendor.id)
        db.add(grant)
    grant.role = role
    grant.granted_by = actor.id
    await db.commit()
    return {"handle": vendor.vendor_handle, "role": role}


async def my_role(db: AsyncSession, actor: Vendor) -> dict:
    role = await editorial_role(db, actor)
    return {
        "role": role,
        "can_publish": bool(
            actor.current_role != VendorRole.DORMANT
            and actor.fraud_suspended_at is None
            and not (actor.vendor_handle or "").startswith("closed_")
        ),
        "can_review": _can_review(role),
        "can_admin": _can_admin(role),
    }


async def saved(db: AsyncSession, actor: Vendor) -> dict:
    """The member's saved magazine readings, newest save first."""
    rows = (await db.execute(
        editions._listing_publisher()
        .join(MagazineReaction, MagazineReaction.edition_id == Edition.id)
        .where(
            MagazineReaction.account_id == actor.id,
            MagazineReaction.kind == "bookmark",
            Edition.status == "published",
            Edition.department.is_not(None),
            editions._in_good_standing(),
            editions._public_magazine_status(),
        )
        .order_by(MagazineReaction.created_at.desc(), Edition.id)
    )).all()
    return {"items": await _present(db, rows, viewer=actor), "total": len(rows)}


async def report(db: AsyncSession, actor: Vendor, slug: str, body: ReportIn) -> dict:
    editions.require_publisher(actor)
    row = await _public_row_by_slug(db, slug)
    edition = row[0]
    existing = await db.scalar(
        select(MagazineReport.id).where(
            MagazineReport.edition_id == edition.id,
            MagazineReport.reporter_id == actor.id,
            MagazineReport.status == "open",
        )
    )
    if existing is not None:
        raise HTTPException(422, "You already have an open report for this publication")
    item = MagazineReport(
        edition_id=edition.id, reporter_id=actor.id, reason=body.reason,
        details=body.details.strip(),
    )
    db.add(item)
    await db.flush()
    db.add(MagazineRevision(
        edition_id=edition.id, actor_id=actor.id, action="reported",
        note=f"Reader report: {body.reason}", snapshot={"report_id": str(item.id)},
    ))
    await db.commit()
    return {"id": str(item.id), "status": item.status, "reason": item.reason}


async def reports(db: AsyncSession, actor: Vendor) -> dict:
    await require_editor(db, actor)
    rows = (await db.execute(
        select(MagazineReport, Edition, Vendor)
        .join(Edition, Edition.id == MagazineReport.edition_id)
        .join(Vendor, Vendor.id == MagazineReport.reporter_id)
        .order_by(MagazineReport.status.desc(), MagazineReport.created_at.asc())
    )).all()
    return {"items": [{
        "id": str(report_id.id), "reason": report_id.reason,
        "details": report_id.details, "status": report_id.status,
        "created_at": _iso(report_id.created_at),
        "resolved_at": _iso(report_id.resolved_at),
        "resolution_note": report_id.resolution_note,
        "reporter": {"handle": reporter.vendor_handle, "name": reporter.business_name},
        "publication": {
            "id": str(edition.id), "slug": edition.slug, "title": edition.title,
            "status": edition.status,
        },
    } for report_id, edition, reporter in rows]}


async def resolve_report(db: AsyncSession, actor: Vendor, report_id: UUID, body: ReportResolveIn) -> dict:
    await require_admin(db, actor)
    item = await db.get(MagazineReport, report_id)
    if item is None:
        raise HTTPException(404, "That report could not be found")
    item.status = body.decision
    item.resolved_by = actor.id
    item.resolution_note = body.note or None
    item.resolved_at = utc_now()
    db.add(MagazineRevision(
        edition_id=item.edition_id, actor_id=actor.id,
        action=f"report_{body.decision}", note=body.note or None,
        snapshot={"report_id": str(item.id), "reason": item.reason},
    ))
    await db.commit()
    return {"id": str(item.id), "status": item.status, "resolved_at": _iso(item.resolved_at)}


async def update_series(db: AsyncSession, actor: Vendor, series_id: UUID, patch: ComicSeriesPatch) -> dict:
    editions.require_publisher(actor)
    series = await db.get(MagazineComicSeries, series_id)
    if series is None:
        raise HTTPException(404, "That comic series could not be found")
    role = await editorial_role(db, actor)
    if series.creator_id != actor.id and not _can_review(role):
        raise HTTPException(403, "Only the series creator or an editor can change it")
    sent = patch.model_dump(exclude_unset=True)
    for key, value in sent.items():
        setattr(series, key, value)
    series.updated_at = utc_now()
    await db.commit()
    return await series_detail(db, series.id, actor)


async def reorder_episodes(db: AsyncSession, actor: Vendor, series_id: UUID, body: SeriesReorderIn) -> dict:
    editions.require_publisher(actor)
    series = await db.get(MagazineComicSeries, series_id)
    if series is None:
        raise HTTPException(404, "That comic series could not be found")
    role = await editorial_role(db, actor)
    if series.creator_id != actor.id and not _can_review(role):
        raise HTTPException(403, "Only the series creator or an editor can reorder episodes")
    rows = (await db.execute(
        select(Edition).where(Edition.comic_series_id == series.id)
    )).scalars().all()
    by_id = {row.id: row for row in rows}
    if set(body.episode_ids) != set(by_id):
        raise HTTPException(422, "Include every episode in the series exactly once")
    # Avoid transient unique-constraint collisions during a swap by moving all
    # rows above the current maximum first, then assigning 1..N.
    maximum = max((row.episode_number or 0 for row in rows), default=0)
    for index, row in enumerate(rows):
        row.episode_number = maximum + index + 1
    await db.flush()
    for number, episode_id in enumerate(body.episode_ids, start=1):
        by_id[episode_id].episode_number = number
    await db.commit()
    return await series_detail(db, series.id, actor)


async def creators(
    db: AsyncSession,
    viewer: Vendor | None,
    offset: int = 0,
    limit: int = 24,
    q: str = "",
    following_only: bool = False,
) -> dict:
    """Real contributor profiles, with public counts and follow relationships.

    The public directory lists opted-in profiles. The authenticated following
    view starts from the follower's actual relationships instead of pretending
    that the public directory is a followed-writers feed.
    """
    if following_only and viewer is None:
        raise HTTPException(401, "Sign in to see followed writers")
    stmt = (
        select(MagazineCreatorProfile, Vendor)
        .join(Vendor, Vendor.id == MagazineCreatorProfile.vendor_id)
        .where(editions._in_good_standing())
    )
    if following_only:
        stmt = stmt.join(
            MagazineCreatorFollow,
            and_(
                MagazineCreatorFollow.creator_id == Vendor.id,
                MagazineCreatorFollow.follower_id == viewer.id,
            ),
        )
    else:
        stmt = stmt.where(MagazineCreatorProfile.is_listed.is_(True))
    if q.strip():
        term = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        like = f"%{term}%"
        stmt = stmt.where(or_(
            Vendor.vendor_handle.ilike(like, escape="\\"),
            Vendor.business_name.ilike(like, escape="\\"),
            MagazineCreatorProfile.display_name.ilike(like, escape="\\"),
            MagazineCreatorProfile.biography.ilike(like, escape="\\"),
            MagazineCreatorProfile.contributor_category.ilike(like, escape="\\"),
        ))
    total = await db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = (await db.execute(
        stmt.order_by(MagazineCreatorProfile.updated_at.desc(), Vendor.id)
        .offset(offset).limit(limit)
    )).all()
    items = []
    for profile, vendor in rows:
        count = await db.scalar(
            select(func.count())
            .select_from(Edition)
            .join(Vendor, Vendor.id == Edition.publisher_id)
            .where(
                Edition.publisher_id == vendor.id,
                Edition.status == "published",
                Edition.department.is_not(None),
                editions._in_good_standing(),
                editions._public_magazine_status(),
            )
        )
        followers = await db.scalar(
            select(func.count()).select_from(MagazineCreatorFollow).where(
                MagazineCreatorFollow.creator_id == vendor.id
            )
        )
        following = bool(viewer and await db.scalar(
            select(MagazineCreatorFollow.id).where(
                MagazineCreatorFollow.follower_id == viewer.id,
                MagazineCreatorFollow.creator_id == vendor.id,
            )
        ))
        items.append({
            "handle": vendor.vendor_handle, "name": profile.display_name or vendor.business_name,
            # An unlisted profile can have a basic public author page, but its
            # private biography is not exposed by the directory.
            "biography": profile.biography if profile.is_listed else "",
            "avatar_url": profile.avatar_url,
            "contributor_category": profile.contributor_category,
            "publications": count or 0,
            "followers": followers or 0,
            "following": following,
        })
    return {"items": items, "total": total or 0, "offset": offset, "limit": limit}
