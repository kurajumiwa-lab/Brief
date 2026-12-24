"""Business-page ownership, handle safety, storefront serialization and offer CRUD."""
import re
import uuid
from datetime import datetime, timedelta
from typing import Optional
from urllib.parse import urlparse

from fastapi import HTTPException
from sqlalchemy import cast, func, or_, select, Text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.business_page import BusinessPage, BusinessPageOffering
from app.models.credential import VendorCredential
from app.models.vendor import ProfileHandleRedirect, Vendor
from app.modules.business_pages import hours as hours_rules
from app.modules.business_pages.taxonomy import (
    BUSINESS_CATEGORIES,
    MAX_TAG_LENGTH,
    MAX_TAGS,
    PAGE_STATUSES,
    POPULAR_FOLLOWERS,
)
from app.modules.outside.ranking import haversine_km
from app.modules.statuses.models import BusinessFollow
from app.services import h3_geo, location_privacy
from app.services.profile_handles import lock_namespace, valid_new_handle

#: How many listed pages are read before the category, tag and radius filters
#: are applied. The directory is a few hundred businesses, not a table of every
#: account, so this is a safety cap and not a page size.
MAX_DIRECTORY_ROWS = 500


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


def is_listed(page: BusinessPage) -> bool:
    """May a stranger browsing the directory be shown this page?

    Three separate answers have to be yes: the owner published it, it is
    switched on for discovery, and it is populated. A draft or an unpublished
    page still works at its own link — it is simply not offered to anyone.
    """
    return (
        page.status == "published"
        and is_listable(page)
        and bool((page.settings or {}).get("discoverable", True))
    )


def settings_for(page: BusinessPage) -> dict:
    raw = page.settings or {}
    sections = raw.get("sections") or {}
    return {
        "preset": raw.get("preset", "service"),
        "niche": niche_of(page),
        "population_gaps": population_gaps(page),
        "listable": is_listable(page),
        "listed": is_listed(page),
        "status": page.status,
        "discoverable": bool(raw.get("discoverable", True)),
        "show_offers": bool(sections.get("offers", True)),
        "show_hours": bool(sections.get("hours", True)),
        "show_credentials": bool(sections.get("credentials", True)),
        "show_whatsapp": bool(page.show_whatsapp),
        "payment_type": raw.get("payment_type"),
        "payment_number": raw.get("payment_number"),
        "payment_account": raw.get("payment_account"),
    }


def _iso(value: Optional[datetime]) -> Optional[str]:
    return value.isoformat() + "Z" if value else None


def _text(value: Optional[str]) -> Optional[str]:
    return (value or "").strip() or None


def place_label(page: BusinessPage) -> Optional[str]:
    """The one line that says where a page is.

    The owner's own words win. Without them the parts are joined, and a part
    that repeats one already said (an estate with the town's name) is left out.
    """
    typed = _text(page.location)
    if typed:
        return typed
    parts: list = []
    seen: set = set()
    for value in (page.estate, page.town, page.county):
        part = _text(value)
        if part and part.casefold() not in seen:
            seen.add(part.casefold())
            parts.append(part)
    return ", ".join(parts) or None


def category_names(page: BusinessPage) -> list:
    """Every category a page answers to: its niche first, then the rest."""
    names: list = []
    seen: set = set()
    for value in [page.category, *(page.categories or [])]:
        name = _text(value)
        if name and name.casefold() not in seen:
            seen.add(name.casefold())
            names.append(name)
    return names


def normalise_tags(raw) -> list:
    """The owner's tags, trimmed and de-duplicated. Never silently shortened."""
    tags: list = []
    seen: set = set()
    for value in raw or []:
        tag = " ".join(str(value or "").split())
        if not tag:
            continue
        if len(tag) > MAX_TAG_LENGTH:
            raise HTTPException(422, f"A tag cannot be longer than {MAX_TAG_LENGTH} characters")
        if tag.casefold() in seen:
            continue
        seen.add(tag.casefold())
        tags.append(tag)
    if len(tags) > MAX_TAGS:
        raise HTTPException(422, f"Up to {MAX_TAGS} tags")
    return tags


def _website(value: Optional[str]) -> Optional[str]:
    raw = _text(value)
    if raw is None:
        return None
    if not re.match(r"^https?://", raw, re.I):
        raw = "https://" + raw
    parsed = urlparse(raw)
    host = parsed.hostname or ""
    if parsed.scheme not in ("http", "https") or "." not in host or any(ch.isspace() for ch in raw):
        raise HTTPException(422, "Enter a web address such as example.co.ke")
    return raw


def _point(latitude: Optional[float], longitude: Optional[float]):
    if latitude is None and longitude is None:
        return None, None
    if not h3_geo.valid_point(latitude, longitude):
        raise HTTPException(422, "Latitude and longitude must be real coordinates")
    return float(latitude), float(longitude)


def _status(value: Optional[str]) -> str:
    if value not in PAGE_STATUSES:
        raise HTTPException(422, "status must be draft, published or unpublished")
    return value


def _gallery(raw) -> list:
    """Gallery photographs: a picture and, if it has one, a caption."""
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise HTTPException(422, "A gallery is a list of photographs")
    items: list = []
    for entry in raw:
        if not isinstance(entry, dict):
            raise HTTPException(422, "Each gallery photograph needs an image")
        url = _text(entry.get("image_url") or entry.get("url"))
        if not url:
            continue
        item = {"image_url": url}
        caption = _text(entry.get("caption"))
        if caption:
            item["caption"] = caption
        items.append(item)
    return items


def serialize_page(page: BusinessPage) -> dict:
    return {
        "id": str(page.id), "handle": page.handle, "name": page.name,
        "display_name": page.name, "category": page.category, "categories": page.categories or [],
        "description": page.description, "about": page.description, "tagline": page.tagline,
        "location": page.location, "town": page.town, "phone": page.phone,
        "show_whatsapp": page.show_whatsapp, "logo_url": page.logo_url,
        "cover_url": page.cover_url, "banner_url": page.cover_url,
        "gallery_items": page.gallery_items or [], "hours": page.hours or [],
        "tags": list(page.tags or []), "whatsapp": page.whatsapp, "website": page.website,
        "county": page.county, "estate": page.estate,
        # The owner's own payload carries the exact pin; the public card rounds it.
        "latitude": page.latitude, "longitude": page.longitude,
        "place": place_label(page),
        "published_at": _iso(page.published_at),
        "is_primary": bool(page.is_primary), "legacy_data": bool(page.legacy_data),
        "handle_changed_at": _iso(page.handle_changed_at),
        "created_at": _iso(page.created_at),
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
    status = _status(data.get("status") or "published")
    latitude, longitude = _point(data.get("latitude"), data.get("longitude"))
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
        gallery_items=_gallery(data.get("gallery_items")),
        hours=hours_rules.normalise_hours(data.get("hours")),
        county=_text(data.get("county")), town=_text(data.get("town")), estate=_text(data.get("estate")),
        latitude=latitude, longitude=longitude,
        tags=normalise_tags(data.get("tags")),
        whatsapp=_phone(data.get("whatsapp")), website=_website(data.get("website")),
        status=status, published_at=datetime.utcnow() if status == "published" else None,
        settings={
            "preset": data.get("preset") or "service",
            "discoverable": bool(data.get("discoverable", True)) if status == "published" else False,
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
        "tagline": "tagline", "location": "location",
        "logo_url": "logo_url", "cover_url": "cover_url", "banner_url": "cover_url",
    }
    for key, attr in mapping.items():
        if key in fields and not (key == "about" and "description" in fields) and not (key == "banner_url" and "cover_url" in fields):
            value = data.get(key)
            if key in {"category", "description", "about", "tagline", "location", "logo_url", "cover_url", "banner_url"}:
                value = (value or "").strip() or None
            setattr(page, attr, value)
    if "categories" in fields:
        page.categories = [str(v).strip() for v in (data.get("categories") or []) if str(v).strip()][:12]
    if "phone" in fields:
        page.phone = _phone(data.get("phone"))
    if "show_whatsapp" in fields:
        page.show_whatsapp = bool(data.get("show_whatsapp"))

    # ── the showcase: where it is, what it is found by, how to reach it ──
    for key in ("county", "town", "estate"):
        if key in fields:
            setattr(page, key, _text(data.get(key)))
    if "latitude" in fields or "longitude" in fields:
        if ("latitude" in fields) != ("longitude" in fields):
            raise HTTPException(422, "latitude and longitude come together")
        page.latitude, page.longitude = _point(data.get("latitude"), data.get("longitude"))
    if "tags" in fields:
        page.tags = normalise_tags(data.get("tags"))
    if "whatsapp" in fields:
        page.whatsapp = _phone(data.get("whatsapp"))
    if "website" in fields:
        page.website = _website(data.get("website"))
    if "gallery_items" in fields:
        page.gallery_items = _gallery(data.get("gallery_items"))
    if "hours" in fields:
        page.hours = hours_rules.normalise_hours(data.get("hours"))

    raw = dict(page.settings or {})
    sections = dict(raw.get("sections") or {})
    for key, section in (("show_offers", "offers"), ("show_hours", "hours"), ("show_credentials", "credentials")):
        if key in fields:
            sections[section] = bool(data.get(key))
    if sections:
        raw["sections"] = sections
    for key in ("preset", "payment_type", "payment_number", "payment_account"):
        if key in fields:
            raw[key] = data.get(key)

    # ── draft, published, unpublished ──
    # An older client knows only the discovery switch; it is read as the status
    # it has always meant. A status sent alongside it wins.
    if "status" in fields:
        status = _status(data.get("status"))
        page.status = status
        raw["discoverable"] = status == "published"
    elif "discoverable" in fields:
        raw["discoverable"] = bool(data.get("discoverable"))
        page.status = "published" if raw["discoverable"] else "unpublished"
    if page.status == "published" and page.published_at is None:
        page.published_at = datetime.utcnow()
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


async def _find_page(db: AsyncSession, handle: str) -> Optional[BusinessPage]:
    """The page at a handle, following the redirect an old link left behind."""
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
    return page


async def draft_exists(db: AsyncSession, handle: str) -> bool:
    """True when the handle is a page only its owner may see."""
    handle = str(handle or "").lstrip("@").lower()
    return await db.scalar(
        select(BusinessPage.id).where(BusinessPage.handle == handle, BusinessPage.status == "draft")
    ) is not None


async def _owner_signals(db: AsyncSession, owner_ids) -> dict:
    """What the badges are made of, for a set of operators, in two queries.

    `verified` is a credential an operator has checked — never a plan tier and
    never the owner's own claim. `followers` is the count "Popular" is drawn
    from, and it travels with the badge so the word is never the only thing
    carrying the claim.
    """
    if not owner_ids:
        return {}
    verified = dict((await db.execute(
        select(VendorCredential.vendor_id, func.count(VendorCredential.id))
        .where(VendorCredential.vendor_id.in_(owner_ids), VendorCredential.status == "verified")
        .group_by(VendorCredential.vendor_id)
    )).all())
    followers = dict((await db.execute(
        select(BusinessFollow.followed_id, func.count(BusinessFollow.id))
        .where(BusinessFollow.followed_id.in_(owner_ids))
        .group_by(BusinessFollow.followed_id)
    )).all())
    return {
        owner_id: {
            "verified": int(verified.get(owner_id, 0)) > 0,
            "followers": int(followers.get(owner_id, 0)),
        }
        for owner_id in owner_ids
    }


def showcase_fields(page: BusinessPage, signals: dict, point=None, radius_km=None) -> dict:
    """What a card or a page says about itself beyond its words and pictures."""
    # An area point, never the door. A page's pin is the owner's, and the
    # public payload rounds it to the same ~1 km grid the feed uses. The
    # distance is measured to that same point: a distance to the owner's
    # stored pin would be a bearing on it.
    shown_lat, shown_lng = location_privacy.area_point(page.latitude, page.longitude)
    distance = None
    if point is not None:
        distance = haversine_km(point[0], point[1], shown_lat, shown_lng)
        if distance is not None:
            distance = round(distance, 1)
    near = distance is not None and radius_km is not None and distance <= radius_km
    is_open = hours_rules.open_now(page.hours)
    badges = []
    if signals.get("verified"):
        badges.append("verified")
    if int(signals.get("followers", 0)) >= POPULAR_FOLLOWERS:
        badges.append("popular")
    if near:
        badges.append("near_you")
    if is_open is True:
        badges.append("open_now")
    return {
        "status": page.status,
        "tags": list(page.tags or []),
        "place": place_label(page),
        "county": page.county, "town": page.town, "estate": page.estate,
        "geo_lat": shown_lat,
        "geo_lng": shown_lng,
        "distance_km": distance,
        "near_you": near,
        "open_now": is_open,
        "verified": bool(signals.get("verified")),
        "followers": int(signals.get("followers", 0)),
        "badges": badges,
        "published_at": _iso(page.published_at),
    }


async def _card_for(db: AsyncSession, page: BusinessPage, owner: Vendor, *,
                    point=None, radius_km=None, is_owner=False) -> dict:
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
    signals = (await _owner_signals(db, [owner.id]))[owner.id]
    card.update({
        "id": str(page.id), "handle": page.handle, "operator_handle": owner.vendor_handle,
        "operator_id": str(owner.id), "is_owner": is_owner,
        "discoverable": options["discoverable"], "name": page.name,
        "description": (page.description or owner.business_description) if page.legacy_data else page.description,
        "tagline": page.tagline, "location": page.location,
        "categories": page.categories or ([page.category] if page.category else []),
        "category": page.category, "logo_url": page.logo_url, "banner_url": page.cover_url,
        "gallery_items": page.gallery_items or [], "preset": options["preset"],
        "sections": {"offers": options["show_offers"], "hours": options["show_hours"], "credentials": options["show_credentials"]},
        "hours": ((page.hours or card.get("hours", [])) if page.legacy_data else (page.hours or [])) if options["show_hours"] else [],
        "payment_tag": {"type": options["payment_type"], "number": options["payment_number"], "account": options["payment_account"]} if options["payment_type"] and options["payment_number"] else None,
        # One switch publishes the numbers: the call number and the WhatsApp
        # number. `whatsapp_phone` is what an older client reads.
        "whatsapp_phone": page.phone if page.show_whatsapp and page.phone else None,
        "phone": page.phone if page.show_whatsapp else None,
        "whatsapp": page.whatsapp if page.show_whatsapp else None,
        "website": page.website,
        **showcase_fields(page, signals, point, radius_km),
    })
    card["registrations"] = [entry for entry in card.get("registrations", []) if entry.get("status") == "verified"] if options["show_credentials"] else []
    return card


async def public_card(db: AsyncSession, handle: str, *, point=None, radius_km=None) -> Optional[dict]:
    """The page a stranger sees. A draft is not one: it answers with nothing."""
    page = await _find_page(db, handle)
    if page is None:
        # No real page at this address — but a PENDING PRESENCE may hold it
        # (assisted onboarding, docs/assisted-onboarding.md). The URL is the
        # same before and after the claim, so a link shared on WhatsApp keeps
        # working through the whole journey.
        from app.modules.onboarding.service import presence_card_by_handle
        return await presence_card_by_handle(db, handle)
    if page.status == "draft":
        return None
    owner = await db.get(Vendor, page.owner_vendor_id)
    if owner is None or owner.fraud_suspended_at is not None or owner.vendor_handle.startswith("closed_"):
        return None
    return await _card_for(db, page, owner, point=point, radius_km=radius_km)


async def owner_card(db: AsyncSession, owner_id: uuid.UUID, page_id: uuid.UUID) -> dict:
    """The same card, for its owner — at any status, so a draft can be previewed."""
    page = await owned_page(db, owner_id, page_id)
    owner = await db.get(Vendor, owner_id)
    return await _card_for(db, page, owner, is_owner=True)


def _listed_query():
    """Published, switched on, populated — and owned by an account still trading."""
    return (select(BusinessPage).join(Vendor, Vendor.id == BusinessPage.owner_vendor_id).where(
        Vendor.fraud_suspended_at.is_(None),
        ~Vendor.vendor_handle.like("closed\\_%", escape="\\"),
        BusinessPage.status == "published",
        func.coalesce(BusinessPage.settings["discoverable"].astext, "true") != "false",
        # A niche is required: an uncategorised page cannot be listed.
        BusinessPage.category.isnot(None),
        func.length(func.btrim(BusinessPage.category)) > 0,
        # Populated: something to read and something to look at.
        BusinessPage.description.isnot(None),
        func.length(func.btrim(BusinessPage.description)) > 0,
        or_(
            BusinessPage.logo_url.isnot(None),
            BusinessPage.cover_url.isnot(None),
            cast(BusinessPage.gallery_items, Text) != "[]",
        ),
    ))


def directory_card(page: BusinessPage, signals: dict, point=None, radius_km=None) -> dict:
    categories = page.categories or ([page.category] if page.category else [])
    gallery = [
        item.get("image_url") for item in (page.gallery_items or [])
        if isinstance(item, dict) and item.get("image_url")
    ]
    return {
        "id": str(page.id), "handle": page.handle, "name": page.name,
        "title": page.name, "description": page.description,
        "summary": page.tagline or page.description, "tagline": page.tagline,
        "category": page.category or (categories[0] if categories else None),
        "niche": page.category, "categories": categories, "location": page.location,
        "logo_url": page.logo_url, "cover_url": page.cover_url,
        "gallery_count": len(gallery), "gallery_url": gallery[0] if gallery else None,
        "to": f"/page/{page.handle}",
        **showcase_fields(page, signals, point, radius_km),
    }


async def directory(db: AsyncSession, *, q: Optional[str] = None, category: Optional[str] = None,
                    tags=(), point=None, radius_km=None, within_radius: bool = False,
                    sort: str = "newest", limit: int = 60) -> dict:
    """The directory of published, populated pages.

    Three rules, all of them the owner's:

    1. **Only populated pages.** A page missing its niche, a description or a
       photo is not listed. It stays privately viewable by its owner, with the
       precise list of what is missing (`population_gaps`).
    2. **Pages, never accounts.** This returns businesses. It does not return
       the people behind them for someone to browse.
    3. **The chips count what is really there.** Categories and tags are
       counted over every listed page, not over the current filter, so a chip
       never offers a result it cannot give.

    With no category, every listed page is returned. An owner who asked for
    pages "limited to niche" can still narrow to one; what changed is that a
    visitor no longer has to guess a niche before seeing anything.
    """
    listed = (await db.execute(_listed_query().with_only_columns(
        BusinessPage.category, BusinessPage.categories, BusinessPage.tags))).all()
    category_counts: dict = {}
    tag_counts: dict = {}
    for row in listed:
        seen: set = set()
        for value in [row.category, *(row.categories or [])]:
            name = _text(value)
            if name and name.casefold() not in seen:
                seen.add(name.casefold())
                category_counts.setdefault(name.casefold(), {"name": name, "pages": 0})["pages"] += 1
        seen_tags: set = set()
        for value in row.tags or []:
            tag = _text(value)
            if tag and tag.casefold() not in seen_tags:
                seen_tags.add(tag.casefold())
                tag_counts.setdefault(tag.casefold(), {"tag": tag, "pages": 0})["pages"] += 1

    query = _listed_query()
    needle = (q or "").strip()
    if needle:
        escaped = needle.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        query = query.where(or_(
            BusinessPage.name.ilike(pattern, escape="\\"),
            BusinessPage.handle.ilike(pattern, escape="\\"),
            BusinessPage.description.ilike(pattern, escape="\\"),
            BusinessPage.tagline.ilike(pattern, escape="\\"),
            BusinessPage.location.ilike(pattern, escape="\\"),
            BusinessPage.county.ilike(pattern, escape="\\"),
            BusinessPage.town.ilike(pattern, escape="\\"),
            BusinessPage.estate.ilike(pattern, escape="\\"),
            BusinessPage.category.ilike(pattern, escape="\\"),
            cast(BusinessPage.tags, Text).ilike(pattern, escape="\\"),
        ))
    rows = (await db.execute(
        query.order_by(BusinessPage.created_at.desc(), BusinessPage.id).limit(MAX_DIRECTORY_ROWS)
    )).scalars().all()

    wanted_category = (category or "").strip().casefold() or None
    wanted_tags = [str(tag).strip().casefold() for tag in tags if str(tag or "").strip()]
    chosen = []
    for page in rows:
        if wanted_category and wanted_category not in {name.casefold() for name in category_names(page)}:
            continue
        if wanted_tags:
            have = {str(tag).casefold() for tag in (page.tags or [])}
            if any(tag not in have for tag in wanted_tags):
                continue
        chosen.append(page)

    signals = await _owner_signals(db, {page.owner_vendor_id for page in chosen})
    cards = [directory_card(page, signals[page.owner_vendor_id], point, radius_km) for page in chosen]
    if within_radius:
        cards = [card for card in cards if card["near_you"]]

    if sort == "nearest":
        cards.sort(key=lambda card: (card["distance_km"] is None, card["distance_km"] or 0))
    elif sort == "popular":
        cards.sort(key=lambda card: -card["followers"])
    else:
        cards.sort(key=lambda card: (card["published_at"] or "", card["id"]), reverse=True)

    taxonomy_keys = {name.casefold() for name in BUSINESS_CATEGORIES}
    categories_out = [
        {"name": name, "pages": category_counts.get(name.casefold(), {}).get("pages", 0), "in_taxonomy": True}
        for name in BUSINESS_CATEGORIES
    ]
    others = sorted(
        (entry for key, entry in category_counts.items() if key not in taxonomy_keys),
        key=lambda entry: (-entry["pages"], entry["name"].casefold()),
    )
    categories_out.extend({**entry, "in_taxonomy": False} for entry in others)
    tags_out = sorted(tag_counts.values(), key=lambda entry: (-entry["pages"], entry["tag"].casefold()))

    return {
        "pages": cards[:limit],
        "total": len(cards),
        "categories": categories_out,
        "tags": tags_out,
        # The niche directory an older client reads: the categories in use.
        "niches": [
            {"niche": entry["name"], "pages": entry["pages"], "to": f"/discover?niche={entry['name']}"}
            for entry in sorted(category_counts.values(), key=lambda entry: (-entry["pages"], entry["name"].casefold()))
        ],
        "niche": (category or "").strip() or None,
        "category": (category or "").strip() or None,
    }
