"""Professional profile card (Phase 5). Signed-in members only. 404 while PROFESSIONAL_PROFILE_ENABLED is off."""

import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models.vendor import Vendor
from app.modules.professional_card import page_settings, service, preset_content
from app.routes.auth import get_current_vendor


def _enabled() -> None:
    if not settings.PROFESSIONAL_PROFILE_ENABLED:
        raise HTTPException(404, "Not found")


router = APIRouter(dependencies=[Depends(_enabled)])


@router.get("/me/page")
async def my_page_settings(vendor: Vendor = Depends(get_current_vendor)):
    return {**page_settings.view(vendor.public_page), "display_name": vendor.business_name, "town": vendor.physical_location, "phone": vendor.phone}


@router.put("/me/page")
async def save_my_page_settings(body: page_settings.PageSettingsIn, vendor: Vendor = Depends(get_current_vendor),
                                db: AsyncSession = Depends(get_db)):
    """Owner only: the signed-in vendor edits their own Page. Nobody else can write it."""
    raw = {**page_settings.view(vendor.public_page), **body.model_dump(exclude_unset=True)}
    supplied = body.model_fields_set
    if "display_name" in supplied:
        name = (body.display_name or "").strip()
        if not name: raise HTTPException(422, "Display name cannot be blank")
        vendor.business_name = name
    if "town" in supplied:
        vendor.physical_location = (body.town or "").strip() or None
    if "phone" in supplied:
        phone = (body.phone or "").strip()
        if phone:
            if re.search(r"[^0-9+\s()\-]", phone) or phone.count("+") > 1 or ("+" in phone and not phone.startswith("+")):
                raise HTTPException(422, "Enter a valid Kenyan mobile number")
            digits = re.sub(r"\D", "", phone)
            if re.fullmatch(r"0[17]\d{8}", digits): digits = "254" + digits[1:]
            if not re.fullmatch(r"254[17]\d{8}", digits):
                raise HTTPException(422, "Enter a Kenyan mobile number beginning 07, 01 or +254")
            phone = "+" + digits
        else:
            phone = None
        if phone != vendor.phone:
            vendor.phone = phone
            vendor.phone_verified_at = None
    payment_type = raw.get("payment_type")
    payment_number = (raw.get("payment_number") or "").strip()
    account = (raw.get("payment_account") or "").strip()
    if payment_type and not re.fullmatch(r"[0-9]{4,20}", payment_number):
        raise HTTPException(422, "Enter a 4–20 digit Till or Paybill number")
    if not payment_type:
        raw["payment_number"] = raw["payment_account"] = None
    elif payment_type != "paybill":
        raw["payment_account"] = None
    elif re.search(r"[\x00-\x1f\x7f]", account):
        raise HTTPException(422, "Invalid payment account reference")
    vendor.public_page = page_settings.clean(raw)
    # Compatibility writes from older clients are still page-scoped: project them
    # onto this account's primary BusinessPage rather than leaving public identity
    # behind on the Vendor row.
    from app.models.business_page import BusinessPage
    primary = (await db.execute(select(BusinessPage).where(
        BusinessPage.owner_vendor_id == vendor.id, BusinessPage.is_primary.is_(True)
    ).with_for_update())).scalar_one_or_none()
    if primary is not None:
        page_settings_raw = vendor.public_page or {}
        primary.name = vendor.business_name
        primary.description = (page_settings_raw.get("about") or "").strip() or vendor.business_description
        primary.tagline = page_settings_raw.get("tagline")
        primary.location = None if vendor.hide_exact_location else vendor.physical_location
        primary.phone = vendor.phone
        primary.show_whatsapp = bool(page_settings_raw.get("show_whatsapp"))
        primary.settings = {
            **(primary.settings or {}),
            "preset": page_settings_raw.get("preset", "service"),
            "discoverable": bool(page_settings_raw.get("discoverable", True)),
            "sections": {
                "offers": bool((page_settings_raw.get("sections") or {}).get("offers", True)),
                "hours": bool((page_settings_raw.get("sections") or {}).get("hours", True)),
                "credentials": bool((page_settings_raw.get("sections") or {}).get("credentials", True)),
            },
            "payment_type": page_settings_raw.get("payment_type"),
            "payment_number": page_settings_raw.get("payment_number"),
            "payment_account": page_settings_raw.get("payment_account"),
        }
    await db.commit()
    await db.refresh(vendor)
    return {**page_settings.view(vendor.public_page), "display_name": vendor.business_name, "town": vendor.physical_location, "phone": vendor.phone}


@router.get("/page/{handle}")
async def public_page(handle: str, lat: Optional[float] = None, lng: Optional[float] = None,
                      radius_km: Optional[float] = None, db: AsyncSession = Depends(get_db)):
    """The public Page (/page/:handle). Resolve the page identity, never the operator account.

    `lat` / `lng` are where the visitor is looking from, so the page can say
    how far away it is. They are never stored and never change what is shown.
    """
    from app.modules.business_pages.service import draft_exists, public_card
    point = (lat, lng) if lat is not None and lng is not None else None
    card = await public_card(db, handle, point=point, radius_km=radius_km)
    if card is not None:
        return card
    if await draft_exists(db, handle):
        # A draft is its owner's work in progress. It is not the account's
        # older card either, so there is nothing here to fall back to.
        raise HTTPException(404, "Business not found")
    vendor = (await db.execute(select(Vendor).where(Vendor.vendor_handle == handle.lstrip("@").lower()))).scalar_one_or_none()
    if vendor is not None:
        from app.models.business_page import BusinessPage
        primary = (await db.execute(select(BusinessPage).where(
            BusinessPage.owner_vendor_id == vendor.id, BusinessPage.is_primary.is_(True)
        ))).scalar_one_or_none()
        if primary is not None and primary.handle != vendor.vendor_handle:
            from fastapi.responses import RedirectResponse
            return RedirectResponse(f"/api/professional/page/{primary.handle}", status_code=301, headers={"Cache-Control": "no-store"})
    if vendor is None:
        from app.services.profile_handles import resolve_alias
        from fastapi.responses import RedirectResponse
        canonical = await resolve_alias(db, handle)
        if canonical:
            return RedirectResponse(f"/api/professional/page/{canonical}", status_code=301, headers={"Cache-Control": "no-store"})
        raise HTTPException(404, "Business not found")
    card = await service.card_for_vendor(db, vendor.id)
    card["operator_handle"] = vendor.vendor_handle
    # The Page shows verified registrations only. Self-declared ones stay on the signed-in card.
    card["registrations"] = [r for r in card["registrations"] if r["status"] == "verified"]
    card = page_settings.apply_public(card, vendor.public_page)
    # A phone number is public only after an explicit Page opt-in.
    card["whatsapp_phone"] = vendor.phone if (vendor.public_page or {}).get("show_whatsapp") else None
    page = page_settings.view(vendor.public_page)
    # A service provider or host can publish a Till/Paybill too; the rail is
    # the owner's own and money never passes through the platform.
    card["payment_tag"] = {"type": page["payment_type"], "number": page["payment_number"], "account": page["payment_account"]} if page["payment_type"] and page["payment_number"] else None
    card["preset_content"] = await preset_content.content(db, vendor, card["preset"], card["sections"].get("offers", True))
    return card


@router.get("/{handle}")
async def professional_card(handle: str, _viewer: Vendor = Depends(get_current_vendor),
                            db: AsyncSession = Depends(get_db)):
    vid = (await db.execute(select(Vendor.id).where(Vendor.vendor_handle == handle.lstrip("@")))).scalar_one_or_none()
    if vid is None:
        raise HTTPException(404, "Business not found")
    return await service.card_for_vendor(db, vid)
