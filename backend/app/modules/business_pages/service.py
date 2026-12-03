"""Business-page ownership, handle safety, storefront serialization and offer CRUD."""
import re
import uuid
from datetime import datetime, timedelta
from typing import Optional

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.business_page import BusinessPage, BusinessPageOffering
from app.models.vendor import ProfileHandleRedirect, Vendor
from app.services.profile_handles import lock_namespace, valid_new_handle


#: THE NICHE RULE. A page belongs to exactly one niche or it is not listed.
#: The owner's asks were "pages limited to niche or contacts already made" and
#: "most haven't populated them and keep me guessing what I'll be meeting".
#: Both are the same defect: a half-built page was still being shown to
#: strangers. So a page is listable only when it names its niche AND says what
#: it does AND has something on it to look at.
def niche_of(page: BusinessPage) -> Optional[str]:
    raw = (page.category or "").strip()
    return raw or None


def population_gaps(page: BusinessPage) -> list[str]:
    """What is missing before this page may be shown to anyone. Ordered."""
    gaps: list[str] = []
    if not niche_of(page):
        gaps.append("a niche")
    if not (page.description or "").strip():
        gaps.append("a description of what you do")
    if not (page.logo_url or page.cover_url or (page.gallery_items or [])):
        gaps.append("a photo")
    return gaps


def is_listable(page: BusinessPage) -> bool:
    return not population_gaps(page)


def settings_for(page: BusinessPage) -> dict:
    raw = page.settings or {}
    sections = raw.get("sections") or {}
    return {
        "preset": raw.get("preset", "service"),
        "niche": niche_of(page),
        "population_gaps": population_gaps(page),
        "listable": is_listable(page),
        "discoverable": bool(raw.get("discoverable", True)),
        "show_offers": bool(sections.get("offers", True)),
        "show_hours": bool(sections.get("hours", True)),
        "show_credentials": bool(sections.get("credentials", True)),
        "show_whatsapp": bool(page.show_whatsapp),
        "payment_type": raw.get("payment_type"),
        "payment_number": raw.get("payment_number"),
        "payment_account": raw.get("payment_account"),
    }


def serialize_page(page: BusinessPage) -> dict:
    return {
        "id": str(page.id), "handle": page.handle, "name": page.name,
        "display_name": page.name, "category": page.category, "categories": page.categories or [],
        "description": page.description, "about": page.description, "tagline": page.tagline,
        "location": page.location, "town": page.location, "phone": page.phone,
        "show_whatsapp": page.show_whatsapp, "logo_url": page.logo_url,
        "cover_url": page.cover_url, "banner_url": page.cover_url,
        "gallery_items": page.gallery_items or [], "hours": page.hours or [],
        "is_primary": bool(page.is_primary), "legacy_data": bool(page.legacy_data),
        "handle_changed_at": page.handle_changed_at.isoformat() + "Z" if page.handle_changed_at else None,
        "created_at": page.created_at.isoformat() + "Z" if page.created_at else None,
        **settings_for(page),
    }


def _phone(value: Optional[str]) -> Optional[str]:
    raw = (value or "").strip()
    if not raw:
        return None
    if re.search(r"[^0-9+\s()\-]", raw) or raw.count("+") > 1 or ("+" in raw and not raw.startswith("+")):
        raise HTTPException(422, "Enter a valid Kenyan mobile number")
    digits = re.sub(r"\D", "", raw)
    if re.fullmatch(r"0[17]\d{8}", digits):
        digits = "254" + digits[1:]
    if not re.fullmatch(r"254[17]\d{8}", digits):
        raise HTTPException(422, "Enter a Kenyan mobile number beginning 07, 01 or +254")
    return "+" + digits


async def _assert_handle_available(db: AsyncSession, owner_id: uuid.UUID, handle: str, *, page_id=None, primary=False):
    vendor_id = await db.scalar(select(Vendor.id).where(Vendor.vendor_handle == handle))
    if vendor_id is not None and (vendor_id != owner_id or not primary):
        raise HTTPException(409, "HANDLE_TAKEN")
    query = select(BusinessPage.id).where(BusinessPage.handle == handle)
    if page_id is not None:
        query = query.where(BusinessPage.id != page_id)
    if await db.scalar(query) is not None:
        raise HTTPException(409, "HANDLE_TAKEN")
    alias = await db.get(ProfileHandleRedirect, handle)
    if alias is not None and (alias.vendor_id != owner_id or alias.business_page_id != page_id):
        raise HTTPException(409, "HANDLE_TAKEN")
    return alias


async def list_owned(db: AsyncSession, owner_id: uuid.UUID) -> list[BusinessPage]:
    return list((await db.execute(select(BusinessPage).where(
        BusinessPage.owner_vendor_id == owner_id
    ).order_by(BusinessPage.is_primary.desc(), BusinessPage.created_at, BusinessPage.id))).scalars().all())


async def owned_page(db: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID, *, lock=False) -> BusinessPage:
    query = select(BusinessPage).where(BusinessPage.id == page_id, BusinessPage.owner_vendor_id == owner_id)
    if lock:
        query = query.with_for_update()
    page = (await db.execute(query)).scalar_one_or_none()
    if page is None:
        raise HTTPException(404, "Business page not found")
    return page


async def create_page(db: AsyncSession, owner: Vendor, data: dict) -> BusinessPage:
    name = (data.get("name") or "").strip()
    if not name:
        raise HTTPException(422, "Business or service name is required")
    handle = valid_new_handle(data.get("handle") or "")
    await lock_namespace(db)
    await _assert_handle_available(db, owner.id, handle)
    page = BusinessPage(
        owner_vendor_id=owner.id, handle=handle, name=name,
        category=(data.get("category") or "").strip() or None,
        categories=[str(v).strip() for v in data.get("categories", []) if str(v).strip()][:12],
        description=(data.get("description") or "").strip() or None,
        tagline=(data.get("tagline") or "").strip() or None,
        location=(data.get("location") or "").strip() or None,
        phone=_phone(data.get("phone")), show_whatsapp=bool(data.get("show_whatsapp", False)),
        logo_url=(data.get("logo_url") or "").strip() or None,
        cover_url=(data.get("cover_url") or "").strip() or None,
        gallery_items=data.get("gallery_items") or [], hours=data.get("hours") or [],
        settings={
            "preset": data.get("preset") or "service",
            "discoverable": bool(data.get("discoverable", True)),
            "sections": {
                "offers": bool(data.get("show_offers", True)),
                "hours": bool(data.get("show_hours", True)),
                "credentials": bool(data.get("show_credentials", True)),
            },
        },
        is_primary=False, legacy_data=False,
    )
    db.add(page)
    await db.flush()
    return page


async def update_page(db: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID, data: dict) -> BusinessPage:
    page = await owned_page(db, owner_id, page_id, lock=True)
    fields = set(data)
    if "handle" in fields:
        new_handle = (data.get("handle") or "").strip().lower()
        if new_handle != page.handle:
            new_handle = valid_new_handle(new_handle)
            await lock_namespace(db)
            owner = await db.get(Vendor, owner_id)
            alias = await _assert_handle_available(db, owner_id, new_handle, page_id=page.id, primary=page.is_primary)
            if page.handle_changed_at and page.handle_changed_at > datetime.utcnow() - timedelta(days=30):
                raise HTTPException(429, "HANDLE_COOLDOWN_ACTIVE")
            if alias is not None:
                await db.delete(alias)
                await db.flush()
            db.add(ProfileHandleRedirect(old_handle=page.handle, vendor_id=owner_id, business_page_id=page.id))
            page.handle = new_handle
            page.handle_changed_at = datetime.utcnow()
            if page.is_primary and owner is not None:
                owner.vendor_handle = new_handle
                owner.handle_changed_at = page.handle_changed_at
    if "name" in fields or "display_name" in fields:
        name = (data.get("name") if "name" in fields else data.get("display_name") or "").strip()
        if not name:
            raise HTTPException(422, "Business or service name cannot be blank")
        page.name = name
    mapping = {
        "category": "category", "description": "description", "about": "description",
        "tagline": "tagline", "location": "location", "town": "location",
        "logo_url": "logo_url", "cover_url": "cover_url", "banner_url": "cover_url",
        "gallery_items": "gallery_items", "hours": "hours",
    }
    for key, attr in mapping.items():
        if key in fields and not (key == "about" and "description" in fields) and not (key == "town" and "location" in fields) and not (key == "banner_url" and "cover_url" in fields):
            value = data.get(key)
            if key in {"category", "description", "about", "tagline", "location", "town", "logo_url", "cover_url", "banner_url"}:
                value = (value or "").strip() or None
            setattr(page, attr, value)
    if "categories" in fields:
        page.categories = [str(v).strip() for v in (data.get("categories") or []) if str(v).strip()][:12]
    if "phone" in fields:
        page.phone = _phone(data.get("phone"))
    if "show_whatsapp" in fields:
        page.show_whatsapp = bool(data.get("show_whatsapp"))
    raw = dict(page.settings or {})
    sections = dict(raw.get("sections") or {})
    for key, section in (("show_offers", "offers"), ("show_hours", "hours"), ("show_credentials", "credentials")):
        if key in fields:
            sections[section] = bool(data.get(key))
    if sections:
        raw["sections"] = sections
    for key in ("preset", "discoverable", "payment_type", "payment_number", "payment_account"):
        if key in fields:
            raw[key] = data.get(key)
    payment_type = raw.get("payment_type")
    payment_number = (raw.get("payment_number") or "").strip()
    payment_account = (raw.get("payment_account") or "").strip()
    if payment_type and not re.fullmatch(r"[0-9]{4,20}", payment_number):
        raise HTTPException(422, "Enter a 4–20 digit Till or Paybill number")
    if not payment_type:
        raw["payment_number"] = raw["payment_account"] = None
    elif payment_type != "paybill":
        raw["payment_account"] = None
    elif re.search(r"[\x00-\x1f\x7f]", payment_account):
        raise HTTPException(422, "Invalid payment account reference")
    page.settings = raw
    page.updated_at = datetime.utcnow()
    await db.flush()
    return page


async def set_primary(db: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID) -> BusinessPage:
    await db.execute(select(Vendor.id).where(Vendor.id == owner_id).with_for_update())
    page = await owned_page(db, owner_id, page_id, lock=True)
    if page.is_primary:
        return page
    current = (await db.execute(select(BusinessPage).where(
        BusinessPage.owner_vendor_id == owner_id, BusinessPage.is_primary.is_(True)
    ).with_for_update())).scalar_one_or_none()
    if current is not None:
        current.is_primary = False
        await db.flush()
    page.is_primary = True
    page.updated_at = datetime.utcnow()
    await db.flush()
    return page


async def delete_page(db: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID) -> None:
    await db.execute(select(Vendor.id).where(Vendor.id == owner_id).with_for_update())
    page = await owned_page(db, owner_id, page_id, lock=True)
    count = await db.scalar(select(func.count(BusinessPage.id)).where(BusinessPage.owner_vendor_id == owner_id))
    if count <= 1:
        raise HTTPException(409, "Keep at least one business page on the account")
    if page.is_primary:
        other = (await db.execute(select(BusinessPage).where(
            BusinessPage.owner_vendor_id == owner_id, BusinessPage.id != page.id
        ).order_by(BusinessPage.created_at, BusinessPage.id).limit(1).with_for_update())).scalar_one_or_none()
        page.is_primary = False
        await db.flush()
        if other is not None:
            other.is_primary = True
            # Account-wide historical records must not transfer to the replacement storefront.
            other.legacy_data = False
            await db.flush()
    await db.delete(page)
    await db.flush()


async def owned_offering(db: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID, offering_id: uuid.UUID, *, lock=False):
    page = await owned_page(db, owner_id, page_id)
    query = select(BusinessPageOffering).where(
        BusinessPageOffering.id == offering_id, BusinessPageOffering.business_page_id == page.id,
    )
    if lock:
        query = query.with_for_update()
    row = (await db.execute(query)).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "Offering not found")
    return row


def serialize_offering(row: BusinessPageOffering) -> dict:
    return {
        "id": str(row.id), "business_page_id": str(row.business_page_id), "kind": row.kind,
        "name": row.name, "description": row.description, "category": row.category,
        "price_kes": row.price_kes, "price_mode": row.price_mode, "price_unit": row.price_unit,
        "quantity_available": row.quantity_available, "is_available": row.is_available,
        "images": row.images or [], "created_at": row.created_at.isoformat() + "Z" if row.created_at else None,
        "updated_at": row.updated_at.isoformat() + "Z" if row.updated_at else None,
    }


async def list_offerings(db: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID):
    page = await owned_page(db, owner_id, page_id)
    rows = (await db.execute(select(BusinessPageOffering).where(
        BusinessPageOffering.business_page_id == page.id
    ).order_by(BusinessPageOffering.created_at.desc(), BusinessPageOffering.id))).scalars().all()
    return [serialize_offering(row) for row in rows]


async def create_offering(db: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID, data: dict):
    page = await owned_page(db, owner_id, page_id)
    name = (data.get("name") or "").strip()
    if not name:
        raise HTTPException(422, "Offering name is required")
    row = BusinessPageOffering(
        business_page_id=page.id, kind=data["kind"], name=name,
        description=(data.get("description") or "").strip() or None,
        category=(data.get("category") or "").strip() or None,
        price_kes=data.get("price_kes"), price_mode=data.get("price_mode") or "fixed",
        price_unit=(data.get("price_unit") or "").strip() or None,
        quantity_available=data.get("quantity_available"), is_available=bool(data.get("is_available", True)),
        images=data.get("images") or [],
    )
    db.add(row)
    await db.flush()
    return serialize_offering(row)


async def update_offering(db: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID, offering_id: uuid.UUID, data: dict):
    row = await owned_offering(db, owner_id, page_id, offering_id, lock=True)
    for key in ("kind", "name", "description", "category", "price_kes", "price_mode", "price_unit", "quantity_available", "is_available", "images"):
        if key in data:
            value = data[key]
            if key == "name":
                value = (value or "").strip()
                if not value:
                    raise HTTPException(422, "Offering name cannot be blank")
            elif key in {"description", "category", "price_unit"}:
                value = (value or "").strip() or None
            setattr(row, key, value)
    row.updated_at = datetime.utcnow()
    await db.flush()
    return serialize_offering(row)


async def delete_offering(db: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID, offering_id: uuid.UUID):
    row = await owned_offering(db, owner_id, page_id, offering_id, lock=True)
    await db.delete(row)
    await db.flush()


async def public_card(db: AsyncSession, handle: str) -> Optional[dict]:
    handle = str(handle or "").lstrip("@").lower()
    page = (await db.execute(select(BusinessPage).where(BusinessPage.handle == handle))).scalar_one_or_none()
    if page is None:
        alias = await db.get(ProfileHandleRedirect, handle)
        if alias is not None and alias.business_page_id is not None:
            page = await db.get(BusinessPage, alias.business_page_id)
        elif alias is not None:
            target = await db.scalar(select(Vendor.vendor_handle).where(Vendor.id == alias.vendor_id))
            if target:
                page = (await db.execute(select(BusinessPage).where(BusinessPage.handle == target))).scalar_one_or_none()
        else:
            from app.services.profile_handles import resolve_alias
            target = await resolve_alias(db, handle)
            if target:
                page = (await db.execute(select(BusinessPage).where(BusinessPage.handle == target))).scalar_one_or_none()
    if page is None:
        return None
    owner = await db.get(Vendor, page.owner_vendor_id)
    if owner is None or owner.fraud_suspended_at is not None or owner.vendor_handle.startswith("closed_"):
        return None
    options = settings_for(page)
    from app.modules.professional_card import service as legacy_service
    if page.legacy_data:
        card = await legacy_service.card_for_vendor(db, owner.id)
    else:
        card = {"services": [], "hours": [], "registrations": [], "completed_appointments": 0}
    rows = (await db.execute(select(BusinessPageOffering).where(
        BusinessPageOffering.business_page_id == page.id,
        BusinessPageOffering.is_available.is_(True),
        (BusinessPageOffering.quantity_available.is_(None) | (BusinessPageOffering.quantity_available > 0)),
    ).order_by(BusinessPageOffering.created_at.desc()))).scalars().all()
    offerings = [{
        "id": str(row.id), "name": row.name, "description": row.description,
        "kind": row.kind, "category": row.category, "duration_minutes": 0,
        "price_kes": row.price_kes, "price_mode": row.price_mode, "price_unit": row.price_unit,
        "modes": [{"mode": "in_shop", "price_mode": row.price_mode, "price_kes": row.price_kes, "price_unit": row.price_unit}],
        "is_available": row.is_available,
    } for row in rows]
    if offerings:
        card["services"] = offerings + (card.get("services", []) if page.legacy_data else [])
    if not options["show_offers"]:
        card["services"] = []
        card["preset_content"] = {"shops": [], "catalog": [], "offers": [], "rounds": []}
    else:
        from app.modules.professional_card import preset_content
        card["preset_content"] = (await preset_content.content(db, owner, options["preset"], True)
                                  if page.legacy_data else {"shops": [], "catalog": [], "offers": [], "rounds": []})
    card.update({
        "handle": page.handle, "operator_handle": owner.vendor_handle,
        "discoverable": options["discoverable"], "name": page.name,
        "description": (page.description or owner.business_description) if page.legacy_data else page.description,
        "tagline": page.tagline, "location": page.location,
        "categories": page.categories or ([page.category] if page.category else []),
        "category": page.category, "logo_url": page.logo_url, "banner_url": page.cover_url,
        "gallery_items": page.gallery_items or [], "preset": options["preset"],
        "sections": {"offers": options["show_offers"], "hours": options["show_hours"], "credentials": options["show_credentials"]},
        "hours": ((page.hours or card.get("hours", [])) if page.legacy_data else (page.hours or [])) if options["show_hours"] else [],
        "payment_tag": {"type": options["payment_type"], "number": options["payment_number"], "account": options["payment_account"]} if options["payment_type"] and options["payment_number"] else None,
        "whatsapp_phone": page.phone if page.show_whatsapp and page.phone else None,
    })
    card["registrations"] = [entry for entry in card.get("registrations", []) if entry.get("status") == "verified"] if options["show_credentials"] else []
    return card
