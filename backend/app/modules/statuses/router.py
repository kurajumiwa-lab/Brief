"""Shop statuses and follows.

Two audiences share one prefix, and the split is by route rather than by
trust:

  · **Anyone may read** the status row and a shop's own statuses, and a
    customer with no account is counted by the device key the review system
    already uses. Those routes take an OPTIONAL viewer, so a member sees what
    they have already seen and a stranger simply sees everything.
  · **Everything that writes** depends on `get_current_vendor` itself. Being
    under a public prefix in the gate is not a substitute for that.

    GET    /api/statuses/feed?lat&lng&radius_km   followed shops, then nearby
    GET    /api/statuses/shop/{handle}            what a shop's page shows
    POST   /api/statuses/{id}/seen                a customer viewed it
    POST   /api/statuses/{id}/tapped              a customer tapped it
    GET    /api/statuses/mine                     my statuses and their reach
    POST   /api/statuses                          post one
    DELETE /api/statuses/{id}                     remove mine
    POST   /api/statuses/{id}/pin                 pin to the page, or unpin
    POST   /api/statuses/{id}/stock               out of stock, or back
    POST   /api/statuses/{id}/view                a member viewed it
    POST   /api/statuses/{id}/tap                 a member tapped it
    GET    /api/statuses/{id}/viewers             who viewed mine (author only)
    GET    /api/statuses/radar                    quick counts
    GET    /api/statuses/suggestions              businesses worth following
    GET    /api/statuses/following                businesses I follow
    GET    /api/statuses/follow/{vendor_id}       my follow state
    POST   /api/statuses/follow/{vendor_id}       follow
    DELETE /api/statuses/follow/{vendor_id}       unfollow
"""

import uuid
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.vendor import Vendor
from app.modules.statuses import service
from app.modules.statuses.models import BusinessFollow
from app.platform.security import oauth2_scheme_optional, vendor_id_from_token
from app.routes.auth import get_current_vendor

router = APIRouter()

Db = Annotated[AsyncSession, Depends(get_db)]
Member = Annotated[Vendor, Depends(get_current_vendor)]
DeviceKey = Annotated[str, Header(..., alias="X-Customer-Key", min_length=16, max_length=200)]


class StatusIn(BaseModel):
    kind: str = Field("text", max_length=10)
    body: Optional[str] = Field(None, max_length=600)  # the service enforces 500 after trimming
    media_url: Optional[str] = Field(None, max_length=600)
    purpose: str = Field("note", max_length=16)
    price_amount: Optional[float] = Field(None, ge=0)
    price_currency: Optional[str] = Field(None, max_length=3)
    was_amount: Optional[float] = Field(None, ge=0)
    discount_percent: Optional[int] = Field(None, ge=1, le=90)
    stock_item_id: Optional[uuid.UUID] = None
    listing_id: Optional[uuid.UUID] = None
    hours: int = 24
    pinned: bool = False


class PinIn(BaseModel):
    pinned: bool = True


class StockIn(BaseModel):
    in_stock: bool = True


def _raise(exc: service.StatusError):
    raise HTTPException(status_code=exc.status, detail=str(exc))


async def viewer(
    token: Annotated[Optional[str], Depends(oauth2_scheme_optional)],
    db: Db,
) -> Optional[Vendor]:
    """The signed-in member if there is one, and never an error if there is not."""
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


@router.get("/feed")
async def feed(who: Viewer, db: Db,
               lat: Optional[float] = Query(None, ge=-90, le=90),
               lng: Optional[float] = Query(None, ge=-180, le=180),
               radius_km: float = Query(service.DEFAULT_RADIUS_KM, ge=1, le=200)):
    if (lat is None) != (lng is None):
        raise HTTPException(422, "A point needs both a latitude and a longitude.")
    return {"groups": await service.feed(db, who, lat=lat, lng=lng, radius_km=radius_km)}


@router.get("/shop/{handle}")
async def shop(handle: str, db: Db):
    try:
        return await service.shop_statuses(db, handle)
    except service.StatusError as exc:
        _raise(exc)


@router.get("/mine")
async def mine(vendor: Member, db: Db):
    return {"statuses": await service.mine(db, vendor)}


@router.get("/radar")
async def radar(vendor: Member, db: Db):
    return await service.radar(db, vendor)


@router.post("", status_code=201)
async def post(body: StatusIn, vendor: Member, db: Db):
    try:
        status = await service.post_status(
            db, vendor, body.kind, body.body, body.media_url,
            purpose=body.purpose, price_amount=body.price_amount, price_currency=body.price_currency,
            was_amount=body.was_amount, discount_percent=body.discount_percent,
            stock_item_id=body.stock_item_id, listing_id=body.listing_id,
            hours=body.hours, pinned=body.pinned,
        )
    except service.StatusError as exc:
        _raise(exc)
    await db.commit()
    return {"id": str(status.id), "expires_at": status.expires_at.isoformat()}


@router.delete("/{status_id}")
async def delete(status_id: uuid.UUID, vendor: Member, db: Db):
    try:
        await service.delete_status(db, vendor, status_id)
    except service.StatusError as exc:
        _raise(exc)
    await db.commit()
    return {"removed": True}


@router.post("/{status_id}/pin")
async def pin(status_id: uuid.UUID, body: PinIn, vendor: Member, db: Db):
    try:
        status = await service.set_pinned(db, vendor, status_id, body.pinned)
    except service.StatusError as exc:
        _raise(exc)
    await db.commit()
    return {"id": str(status.id), "pinned": status.pinned_at is not None}


@router.post("/{status_id}/stock")
async def stock(status_id: uuid.UUID, body: StockIn, vendor: Member, db: Db):
    try:
        status = await service.set_in_stock(db, vendor, status_id, body.in_stock)
    except service.StatusError as exc:
        _raise(exc)
    await db.commit()
    return {"id": str(status.id), "out_of_stock": status.out_of_stock_at is not None}


@router.post("/{status_id}/view")
async def view(status_id: uuid.UUID, vendor: Member, db: Db):
    try:
        new = await service.mark_viewed(db, vendor, status_id)
    except service.StatusError as exc:
        _raise(exc)
    await db.commit()
    return {"viewed": True, "new": new}


@router.post("/{status_id}/tap")
async def tap(status_id: uuid.UUID, vendor: Member, db: Db):
    try:
        new = await service.touch(db, status_id, "tap", viewer=vendor)
    except service.StatusError as exc:
        _raise(exc)
    await db.commit()
    return {"tapped": True, "new": new}


@router.post("/{status_id}/seen")
async def seen(status_id: uuid.UUID, x_customer_key: DeviceKey, db: Db):
    try:
        new = await service.touch(db, status_id, "view", device_key=x_customer_key)
    except service.StatusError as exc:
        _raise(exc)
    await db.commit()
    return {"viewed": True, "new": new}


@router.post("/{status_id}/tapped")
async def tapped(status_id: uuid.UUID, x_customer_key: DeviceKey, db: Db):
    try:
        new = await service.touch(db, status_id, "tap", device_key=x_customer_key)
    except service.StatusError as exc:
        _raise(exc)
    await db.commit()
    return {"tapped": True, "new": new}


@router.get("/{status_id}/viewers")
async def viewers(status_id: uuid.UUID, vendor: Member, db: Db):
    try:
        return {"viewers": await service.viewers(db, vendor, status_id)}
    except service.StatusError as exc:
        _raise(exc)


@router.get("/suggestions")
async def suggestions(vendor: Member, db: Db):
    return {"businesses": await service.suggestions(db, vendor)}


@router.get("/following")
async def following(vendor: Member, db: Db):
    ids = await service.following_ids(db, vendor.id)
    if not ids:
        return {"businesses": []}
    rows = await db.execute(select(Vendor).where(Vendor.id.in_(ids)).order_by(Vendor.business_name))
    return {"businesses": [
        {"vendor_id": str(v.id), "handle": v.vendor_handle, "business_name": v.business_name}
        for v in rows.scalars().all()
    ]}


@router.get("/follow/{vendor_id}")
async def follow_state(vendor_id: uuid.UUID, vendor: Member, db: Db):
    return await service.follow_state(db, vendor, vendor_id)


@router.post("/follow/{vendor_id}")
async def follow(vendor_id: uuid.UUID, response: Response, vendor: Member, db: Db):
    try:
        created = await service.follow(db, vendor, vendor_id)
    except service.StatusError as exc:
        _raise(exc)
    await db.commit()
    response.status_code = 201 if created else 200
    return {"following": True, "created": created}


@router.delete("/follow/{vendor_id}")
async def unfollow(vendor_id: uuid.UUID, vendor: Member, db: Db):
    removed = await service.unfollow(db, vendor, vendor_id)
    await db.commit()
    return {"following": False, "removed": removed}
