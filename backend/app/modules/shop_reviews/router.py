"""A member rates a shop. Mounted at /api/shop-reviews.

    GET    /api/shop-reviews/{shop_id}            the shop's reviews (public)
    GET    /api/shop-reviews/by-handle/{handle}   the same, by handle (public)
    POST   /api/shop-reviews/{shop_id}            write mine
    PUT    /api/shop-reviews/{shop_id}            edit mine
    DELETE /api/shop-reviews/{shop_id}            remove mine

A shop with a five-star average is shown first in Explore and Soko. That is
the whole reward: a review is a customer saying something, and a shop that
earns five stars gets the top of the list.
"""

import uuid
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.vendor import Vendor
from app.modules.shop_reviews import service
from app.platform.security import oauth2_scheme_optional, vendor_id_from_token
from app.routes.auth import get_current_vendor

router = APIRouter()

Db = Annotated[AsyncSession, Depends(get_db)]
Member = Annotated[Vendor, Depends(get_current_vendor)]


class ReviewIn(BaseModel):
    rating: int = Field(..., ge=1, le=5)
    comment: Optional[str] = Field(None, max_length=1000)


async def viewer(
    token: Annotated[Optional[str], Depends(oauth2_scheme_optional)],
    db: Db,
) -> Optional[Vendor]:
    if not token:
        return None
    vendor_id = vendor_id_from_token(token)
    if vendor_id is None:
        return None
    vendor = await db.get(Vendor, vendor_id)
    if vendor is None or (vendor.vendor_handle or "").startswith("closed_"):
        return None
    return vendor


Viewer = Annotated[Optional[Vendor], Depends(viewer)]


def _raise(exc: service.ReviewError):
    raise HTTPException(status_code=exc.status, detail=str(exc))


@router.get("/by-handle/{handle}")
async def by_handle(handle: str, who: Viewer, db: Db):
    try:
        return await service.read(db, await service._shop_by_handle(db, handle), who)
    except service.ReviewError as exc:
        _raise(exc)


@router.get("/{shop_id}")
async def read(shop_id: uuid.UUID, who: Viewer, db: Db):
    try:
        return await service.read(db, await service._shop(db, shop_id), who)
    except service.ReviewError as exc:
        _raise(exc)


@router.post("/{shop_id}", status_code=201)
async def write(shop_id: uuid.UUID, body: ReviewIn, vendor: Member, db: Db):
    try:
        review = await service.write(db, vendor, shop_id, body.rating, body.comment)
    except service.ReviewError as exc:
        _raise(exc)
    await db.commit()
    return {"id": str(review.id), "rating": int(review.rating), "comment": review.comment,
            "created_at": review.created_at.isoformat()}


@router.put("/{shop_id}")
async def edit(shop_id: uuid.UUID, body: ReviewIn, vendor: Member, db: Db):
    try:
        review = await service.edit(db, vendor, shop_id, body.rating, body.comment)
    except service.ReviewError as exc:
        _raise(exc)
    await db.commit()
    return {"id": str(review.id), "rating": int(review.rating), "comment": review.comment,
            "created_at": review.created_at.isoformat()}


@router.delete("/{shop_id}")
async def remove(shop_id: uuid.UUID, vendor: Member, db: Db):
    try:
        await service.remove(db, vendor, shop_id)
    except service.ReviewError as exc:
        _raise(exc)
    await db.commit()
    return {"removed": True}
