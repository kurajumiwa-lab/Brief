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
    town: Optional[Annotated[str, StringConstraints(max_length=240)]] = None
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


@router.get("/discover")
async def discover_pages(
    q: Optional[str] = Query(default=None, max_length=120),
    niche: Optional[str] = Query(default=None, max_length=100),
    limit: int = Query(default=40, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    """The niche directory. Pages are found BY niche, never as a wall of people.

    Three rules, all of them the owner's:

    1. **Niche only.** With no `niche`, this returns the niches themselves and
       how many pages each holds — a directory, not a feed of strangers.
       Pass a `niche` and you get that niche's pages, and nothing else.
    2. **Only populated pages.** A page missing its niche, a description or a
       photo is not listed. It stays privately viewable by its owner, with the
       precise list of what is missing (see `population_gaps`).
    3. **No user directory.** This endpoint returns pages. It does not return
       accounts for other people to browse.
    """
    base = select(BusinessPage).join(Vendor, Vendor.id == BusinessPage.owner_vendor_id).where(
        Vendor.fraud_suspended_at.is_(None),
        ~Vendor.vendor_handle.like("closed\\_%", escape="\\"),
        func.coalesce(BusinessPage.settings["discoverable"].astext, "true") != "false",
        # A niche is required: an uncategorised page cannot be listed.
        BusinessPage.category.isnot(None),
        func.length(func.btrim(BusinessPage.category)) > 0,
    )
    # Populated: something to read and something to look at.
    base = base.where(
        BusinessPage.description.isnot(None),
        func.length(func.btrim(BusinessPage.description)) > 0,
        or_(
            BusinessPage.logo_url.isnot(None),
            BusinessPage.cover_url.isnot(None),
            cast(BusinessPage.gallery_items, Text) != "[]",
        ),
    )

    if not (niche or "").strip():
        rows = (await db.execute(base.with_only_columns(BusinessPage.category).order_by(BusinessPage.category))).all()
        counts: dict[str, int] = {}
        for (category,) in rows:
            key = (category or "").strip()
            if key:
                counts[key] = counts.get(key, 0) + 1
        return {
            "niches": [
                {"niche": k, "pages": v, "to": f"/discover?niche={k}"}
                for k, v in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0].lower()))
            ],
            "pages": [],
            "note": "Pages are listed by niche. Pick one to see who is in it.",
        }

    wanted = niche.strip()
    query = base.where(func.lower(BusinessPage.category) == wanted.lower())
    needle = (q or "").strip()
    if needle:
        escaped = needle.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        query = query.where(or_(
            BusinessPage.name.ilike(pattern, escape="\\"),
            BusinessPage.handle.ilike(pattern, escape="\\"),
            BusinessPage.description.ilike(pattern, escape="\\"),
            BusinessPage.location.ilike(pattern, escape="\\"),
        ))
    rows = (await db.execute(query.order_by(
        BusinessPage.created_at.desc(), BusinessPage.id
    ).limit(limit))).scalars().all()
    results = []
    for page in rows:
        categories = page.categories or ([page.category] if page.category else [])
        results.append({
            "id": str(page.id), "handle": page.handle, "name": page.name,
            "title": page.name, "description": page.description, "summary": page.tagline or page.description,
            "category": page.category or (categories[0] if categories else None),
            "niche": page.category,
            "categories": categories, "location": page.location,
            "logo_url": page.logo_url, "cover_url": page.cover_url,
            "gallery_count": len(page.gallery_items or []),
            "to": f"/page/{page.handle}",
        })
    return {"niches": [], "niche": wanted, "pages": results}


@router.get("/page/{handle}")
async def get_public_page(handle: str, db: AsyncSession = Depends(get_db)):
    card = await service.public_card(db, handle)
    if card is None:
        raise HTTPException(404, "Business not found")
    return card
