"""Wasta Magazine HTTP routes.

Public reading is intentionally available without an account. Every write is
protected by the existing vendor authentication and the magazine service's
role checks; no role is accepted from a browser payload.
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.vendor import Vendor
from app.modules.magazine import service
from app.modules.magazine.schemas import (
    CommentIn,
    FeatureIn,
    RoleGrantIn,
    ReviewIn,
    ComicSeriesIn,
    ComicSeriesPatch,
    CreatorProfileIn,
    MagazinePublicationIn,
    MagazinePublicationPatch,
    ReportIn,
    ReportResolveIn,
    SeriesReorderIn,
)
from app.platform.security import oauth2_scheme_optional, vendor_id_from_token
from app.routes.auth import get_current_vendor

router = APIRouter()
Db = Annotated[AsyncSession, Depends(get_db)]
Member = Annotated[Vendor, Depends(get_current_vendor)]
Offset = Annotated[int, Query(ge=0, le=100000)]
Limit = Annotated[int, Query(ge=1, le=48)]
Search = Annotated[str, Query(max_length=100)]


async def viewer(
    token: Annotated[str | None, Depends(oauth2_scheme_optional)],
    db: Db,
) -> Vendor | None:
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


@router.get("/departments")
async def departments():
    return {
        "departments": service.DEPARTMENTS,
        "formats": [{"key": key, "label": label} for key, label in service.FORMAT_LABELS.items()],
        "pathways": [
            {"key": "community", "label": "Community publishing"},
            {"key": "editorial", "label": "Editorial review"},
            {"key": "featured", "label": "Administrator featured"},
        ],
    }


@router.get("/comics")
async def comics(db: Db, who: Viewer):
    return await service.series_list(db, who)


@router.post("/comics", status_code=201)
async def create_comic(body: ComicSeriesIn, actor: Member, db: Db):
    return await service.create_series(db, actor, body)


@router.get("/comics/{series_id}")
async def comic(series_id: UUID, db: Db, who: Viewer):
    return await service.series_detail(db, series_id, who)


@router.patch("/comics/{series_id}")
async def update_comic(series_id: UUID, body: ComicSeriesPatch, actor: Member, db: Db):
    return await service.update_series(db, actor, series_id, body)


@router.post("/comics/{series_id}/reorder")
async def reorder_comic(series_id: UUID, body: SeriesReorderIn, actor: Member, db: Db):
    return await service.reorder_episodes(db, actor, series_id, body)


@router.post("/comics/{series_id}/episodes", status_code=201)
async def episode(series_id: UUID, body: MagazinePublicationIn, actor: Member, db: Db):
    return await service.create_episode(db, actor, series_id, body)


@router.get("/creators")
async def creators(
    db: Db,
    who: Viewer,
    q: Search = "",
    offset: Offset = 0,
    limit: Limit = 24,
):
    return await service.creators(db, who, offset=offset, limit=limit, q=q.strip())


# This static route must precede /creators/{handle}; otherwise "following" is
# interpreted as a writer handle. It always reads the signed-in member's own
# relationships, never a public directory approximation.
@router.get("/creators/following")
async def following_creators(actor: Member, db: Db):
    return await service.creators(db, actor, following_only=True, limit=48)


@router.get("/creators/{handle}")
async def creator(handle: str, db: Db, who: Viewer):
    return await service.creator_profile(db, handle, who)


@router.put("/creators/me")
async def update_creator(body: CreatorProfileIn, actor: Member, db: Db):
    return await service.update_creator_profile(db, actor, body)


@router.post("/creators/{handle}/follow")
async def follow(handle: str, actor: Member, db: Db):
    return await service.follow_creator(db, actor, handle)


@router.get("/editorial/roles/me")
async def my_role(actor: Member, db: Db):
    return await service.my_role(db, actor)


@router.post("/editorial/roles", status_code=201)
async def grant_role(body: RoleGrantIn, actor: Member, db: Db):
    return await service.grant_role(db, actor, body.vendor_handle, body.role)


@router.get("/editorial/queue")
async def editorial_queue(actor: Member, db: Db):
    return await service.queue(db, actor)


@router.get("/editorial/reports")
async def editorial_reports(actor: Member, db: Db):
    return await service.reports(db, actor)


@router.post("/editorial/reports/{report_id}/resolve")
async def resolve_editorial_report(report_id: UUID, body: ReportResolveIn, actor: Member, db: Db):
    return await service.resolve_report(db, actor, report_id, body)


@router.post("/editorial/{edition_id}/review")
async def review(edition_id: UUID, body: ReviewIn, actor: Member, db: Db):
    return await service.review(db, actor, edition_id, body.decision, body.note, body.publish)


@router.post("/editorial/{edition_id}/feature")
async def feature(edition_id: UUID, body: FeatureIn, actor: Member, db: Db):
    return await service.feature(db, actor, edition_id, body.featured)


@router.post("/editorial/{edition_id}/takedown")
async def takedown(edition_id: UUID, actor: Member, db: Db, note: str = Query(default="", max_length=4000)):
    return await service.takedown(db, actor, edition_id, note)


@router.get("/editorial/{edition_id}/revisions")
async def revisions(edition_id: UUID, actor: Member, db: Db):
    return await service.revisions(db, actor, edition_id)


@router.get("/mine")
async def mine(actor: Member, db: Db):
    return await service.mine(db, actor)


@router.post("", status_code=201)
async def create(body: MagazinePublicationIn, actor: Member, db: Db):
    return await service.create(db, actor, body)


@router.get("")
async def feed(
    db: Db,
    who: Viewer,
    department: Annotated[str | None, Query(max_length=24)] = None,
    format: Annotated[str | None, Query(max_length=24)] = None,
    q: Search = "",
    creator: Annotated[str, Query(max_length=100)] = "",
    featured: bool = False,
    offset: Offset = 0,
    limit: Limit = 24,
):
    return await service.feed(
        db, who, department=department or "", format=format or "", q=q.strip(),
        creator=creator, featured=featured, offset=offset, limit=limit,
    )


@router.get("/bookmarks")
async def bookmarks(actor: Member, db: Db):
    return await service.saved(db, actor)


@router.post("/{slug}/report", status_code=201)
async def report_publication(slug: str, body: ReportIn, actor: Member, db: Db):
    return await service.report(db, actor, slug, body)


@router.get("/{slug}")
async def read(slug: str, db: Db, who: Viewer):
    return await service.detail(db, slug, who)


@router.patch("/{edition_id}")
async def update(edition_id: UUID, body: MagazinePublicationPatch, actor: Member, db: Db):
    return await service.update(db, actor, edition_id, body)


@router.post("/{edition_id}/submit")
async def submit(edition_id: UUID, actor: Member, db: Db):
    return await service.submit(db, actor, edition_id)


@router.post("/{edition_id}/publish")
async def publish(edition_id: UUID, actor: Member, db: Db):
    return await service.publish(db, actor, edition_id)


@router.post("/{edition_id}/unpublish")
async def unpublish(edition_id: UUID, actor: Member, db: Db):
    return await service.unpublish(db, actor, edition_id)


@router.delete("/{edition_id}")
async def remove(edition_id: UUID, actor: Member, db: Db):
    return await service.remove(db, actor, edition_id)


@router.post("/{slug}/like")
async def like(slug: str, actor: Member, db: Db):
    return await service.reaction(db, actor, slug, "like")


@router.post("/{slug}/bookmark")
async def bookmark(slug: str, actor: Member, db: Db):
    return await service.reaction(db, actor, slug, "bookmark")


@router.post("/{slug}/comments", status_code=201)
async def comment(slug: str, body: CommentIn, actor: Member, db: Db):
    return await service.comment(db, actor, slug, body.body)
