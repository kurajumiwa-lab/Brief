"""Owner and public API for independent business pages and page-owned offers."""
from typing import Literal, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import cast, func, or_, select, Text
from sqlalchemy.ext.asyncio import AsyncSession
from typing_extensions import Annotated

from app.config import settings
from app.database import get_db
from app.models.business_page import BusinessPage, BusinessPageOffering
from app.models.vendor import Vendor
from app.routes.auth import get_current_vendor
from app.modules.business_pages import service
from app.services import h3_geo
from app.services.profile_handles import valid_new_handle

def _enabled() -> None:
    if not settings.PROFESSIONAL_PROFILE_ENABLED:
        raise HTTPException(404, "Not found")


router = APIRouter(dependencies=[Depends(_enabled)])


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class PageCreate(StrictModel):
    name: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    handle: Annotated[str, StringConstraints(min_length=3, max_length=100)]
    category: Optional[Annotated[str, StringConstraints(max_length=100)]] = None
    categories: list[Annotated[str, StringConstraints(min_length=1, max_length=100)]] = Field(default_factory=list, max_length=12)
    description: Optional[Annotated[str, StringConstraints(max_length=4000)]] = None
    tagline: Optional[Annotated[str, StringConstraints(max_length=140)]] = None
    location: Optional[Annotated[str, StringConstraints(max_length=240)]] = None
    phone: Optional[Annotated[str, StringConstraints(max_length=30)]] = None
    show_whatsapp: bool = False
    logo_url: Optional[Annotated[str, StringConstraints(max_length=500)]] = None
    cover_url: Optional[Annotated[str, StringConstraints(max_length=500)]] = None
    gallery_items: list[dict] = Field(default_factory=list, max_length=30)
    hours: list[dict] = Field(default_factory=list, max_length=20)
    tags: list[Annotated[str, StringConstraints(min_length=1, max_length=40)]] = Field(default_factory=list, max_length=12)
    whatsapp: Optional[Annotated[str, StringConstraints(max_length=30)]] = None
    website: Optional[Annotated[str, StringConstraints(max_length=300)]] = None
    county: Optional[Annotated[str, StringConstraints(max_length=100)]] = None
    town: Optional[Annotated[str, StringConstraints(max_length=100)]] = None
    estate: Optional[Annotated[str, StringConstraints(max_length=120)]] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    # New pages are live by default, as they always were. The create flow in
    # the app asks for a draft so an owner can finish a page in private.
    status: Literal["draft", "published", "unpublished"] = "published"
    preset: Literal["service", "shop", "host", "creator"] = "service"
    discoverable: bool = True
    show_offers: bool = True
    show_hours: bool = True
    show_credentials: bool = True


class PageUpdate(StrictModel):
    name: Optional[Annotated[str, StringConstraints(min_length=1, max_length=200)]] = None
    display_name: Optional[Annotated[str, StringConstraints(min_length=1, max_length=200)]] = None
    handle: Optional[Annotated[str, StringConstraints(min_length=3, max_length=100)]] = None
    category: Optional[Annotated[str, StringConstraints(max_length=100)]] = None
    categories: Optional[list[Annotated[str, StringConstraints(min_length=1, max_length=100)]]] = Field(default=None, max_length=12)
    description: Optional[Annotated[str, StringConstraints(max_length=4000)]] = None
    about: Optional[Annotated[str, StringConstraints(max_length=4000)]] = None
    tagline: Optional[Annotated[str, StringConstraints(max_length=140)]] = None
    location: Optional[Annotated[str, StringConstraints(max_length=240)]] = None
    town: Optional[Annotated[str, StringConstraints(max_length=100)]] = None
    phone: Optional[Annotated[str, StringConstraints(max_length=30)]] = None
    show_whatsapp: Optional[bool] = None
    logo_url: Optional[Annotated[str, StringConstraints(max_length=500)]] = None
    cover_url: Optional[Annotated[str, StringConstraints(max_length=500)]] = None
    banner_url: Optional[Annotated[str, StringConstraints(max_length=500)]] = None
    gallery_items: Optional[list[dict]] = Field(default=None, max_length=30)
    hours: Optional[list[dict]] = Field(default=None, max_length=20)
    preset: Optional[Literal["service", "shop", "host", "creator"]] = None
    discoverable: Optional[bool] = None
    show_offers: Optional[bool] = None
    show_hours: Optional[bool] = None
    show_credentials: Optional[bool] = None
    payment_type: Optional[Literal["till", "paybill"]] = None
    payment_number: Optional[Annotated[str, StringConstraints(max_length=20)]] = None
    payment_account: Optional[Annotated[str, StringConstraints(max_length=100)]] = None
    tags: Optional[list[Annotated[str, StringConstraints(min_length=1, max_length=40)]]] = Field(default=None, max_length=12)
    whatsapp: Optional[Annotated[str, StringConstraints(max_length=30)]] = None
    website: Optional[Annotated[str, StringConstraints(max_length=300)]] = None
    county: Optional[Annotated[str, StringConstraints(max_length=100)]] = None
    estate: Optional[Annotated[str, StringConstraints(max_length=120)]] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    status: Optional[Literal["draft", "published", "unpublished"]] = None


class OfferingCreate(StrictModel):
    kind: Literal["product", "service", "rental", "event"]
    name: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    description: Optional[Annotated[str, StringConstraints(max_length=4000)]] = None
    category: Optional[Annotated[str, StringConstraints(max_length=100)]] = None
    price_kes: Optional[float] = Field(default=None, ge=0)
    price_mode: Literal["fixed", "negotiable", "ask_me"] = "fixed"
    price_unit: Optional[Annotated[str, StringConstraints(max_length=50)]] = None
    quantity_available: Optional[int] = Field(default=None, ge=0)
    is_available: bool = True
    images: list[dict] = Field(default_factory=list, max_length=20)


class OfferingUpdate(StrictModel):
    kind: Optional[Literal["product", "service", "rental", "event"]] = None
    name: Optional[Annotated[str, StringConstraints(min_length=1, max_length=200)]] = None
    description: Optional[Annotated[str, StringConstraints(max_length=4000)]] = None
    category: Optional[Annotated[str, StringConstraints(max_length=100)]] = None
    price_kes: Optional[float] = Field(default=None, ge=0)
    price_mode: Optional[Literal["fixed", "negotiable", "ask_me"]] = None
    price_unit: Optional[Annotated[str, StringConstraints(max_length=50)]] = None
    quantity_available: Optional[int] = Field(default=None, ge=0)
    is_available: Optional[bool] = None
    images: Optional[list[dict]] = Field(default=None, max_length=20)


def _check_handle(value: str) -> str:
    try:
        return valid_new_handle(value)
    except HTTPException as exc:
        raise HTTPException(422, exc.detail) from exc


@router.get("/me/pages")
async def list_my_pages(owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    rows = await service.list_owned(db, owner.id)
    return {"pages": [service.serialize_page(row) for row in rows], "active_page_id": str(rows[0].id) if rows else None}


@router.post("/me/pages", status_code=201)
async def create_my_page(body: PageCreate, owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    payload = body.model_dump()
    payload["handle"] = _check_handle(payload["handle"])
    await service.create_page(db, owner, payload)
    await db.commit()
    rows = await service.list_owned(db, owner.id)
    created = next(row for row in rows if row.handle == payload["handle"])
    return service.serialize_page(created)


@router.get("/me/pages/{page_id}/card")
async def get_my_page_card(page_id: uuid.UUID, owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    """The page as a stranger sees it — for its owner, at any status.

    A draft has no public address that works, so this is how an owner looks at
    one before publishing it.
    """
    return await service.owner_card(db, owner.id, page_id)


@router.get("/me/pages/{page_id}")
async def get_my_page(page_id: uuid.UUID, owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    return service.serialize_page(await service.owned_page(db, owner.id, page_id))


@router.put("/me/pages/{page_id}")
async def update_my_page(page_id: uuid.UUID, body: PageUpdate, owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    payload = body.model_dump(exclude_unset=True)
    if "handle" in payload:
        payload["handle"] = _check_handle(payload["handle"])
    page = await service.update_page(db, owner.id, page_id, payload)
    await db.commit()
    await db.refresh(page)
    return service.serialize_page(page)


@router.post("/me/pages/{page_id}/primary")
async def set_primary_page(page_id: uuid.UUID, owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    page = await service.set_primary(db, owner.id, page_id)
    await db.commit()
    await db.refresh(page)
    return service.serialize_page(page)


@router.delete("/me/pages/{page_id}", status_code=204)
async def delete_my_page(page_id: uuid.UUID, owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    await service.delete_page(db, owner.id, page_id)
    await db.commit()
    return None


@router.get("/me/pages/{page_id}/offerings")
async def list_page_offerings(page_id: uuid.UUID, owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    return {"offerings": await service.list_offerings(db, owner.id, page_id)}


@router.post("/me/pages/{page_id}/offerings", status_code=201)
async def create_page_offering(page_id: uuid.UUID, body: OfferingCreate, owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    result = await service.create_offering(db, owner.id, page_id, body.model_dump())
    await db.commit()
    return result


@router.put("/me/pages/{page_id}/offerings/{offering_id}")
async def update_page_offering(page_id: uuid.UUID, offering_id: uuid.UUID, body: OfferingUpdate, owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    result = await service.update_offering(db, owner.id, page_id, offering_id, body.model_dump(exclude_unset=True))
    await db.commit()
    return result


@router.delete("/me/pages/{page_id}/offerings/{offering_id}", status_code=204)
async def delete_page_offering(page_id: uuid.UUID, offering_id: uuid.UUID, owner: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    await service.delete_offering(db, owner.id, page_id, offering_id)
    await db.commit()
    return None


def _viewer_point(lat: Optional[float], lng: Optional[float]):
    """A point passed on the query string is a real point, or a 422."""
    if (lat is None) != (lng is None):
        raise HTTPException(422, "lat and lng come together")
    if lat is not None and not h3_geo.valid_point(lat, lng):
        raise HTTPException(422, "lat and lng must be real coordinates")
    return (lat, lng) if lat is not None else None


@router.get("/discover")
async def discover_pages(
    q: Optional[str] = Query(default=None, max_length=120),
    niche: Optional[str] = Query(default=None, max_length=100),
    category: Optional[str] = Query(default=None, max_length=100, description="the same thing as niche"),
    tags: Optional[str] = Query(default=None, max_length=400, description="comma-separated; a page must carry all of them"),
    lat: Optional[float] = Query(default=None, description="where the visitor is looking from"),
    lng: Optional[float] = Query(default=None),
    radius_km: Optional[float] = Query(default=None, ge=0.5, le=200, description="their search radius; what 'near you' means"),
    within_radius: bool = Query(default=False, description="only pages whose pin is inside that radius"),
    sort: Literal["newest", "nearest", "popular"] = Query(default="newest"),
    limit: int = Query(default=60, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    """The business directory: published, populated pages, with pictures.

    Only populated pages are listed, and only pages — never a directory of
    accounts. Categories and tags are returned with the counts of what is
    really listed, so a chip never offers a result it cannot give.
    """
    point = _viewer_point(lat, lng)
    if within_radius and (point is None or radius_km is None):
        raise HTTPException(422, "within_radius needs lat, lng and radius_km")
    tag_list = [tag.strip() for tag in (tags or "").split(",") if tag.strip()][:12]
    return await service.directory(
        db, q=q, category=category or niche, tags=tag_list, point=point,
        radius_km=radius_km, within_radius=within_radius, sort=sort, limit=limit,
    )


@router.get("/page/{handle}")
async def get_public_page(handle: str, lat: Optional[float] = None, lng: Optional[float] = None,
                          radius_km: Optional[float] = Query(default=None, ge=0.5, le=200),
                          db: AsyncSession = Depends(get_db)):
    card = await service.public_card(db, handle, point=_viewer_point(lat, lng), radius_km=radius_km)
    if card is None:
        raise HTTPException(404, "Business not found")
    return card
