"""Minimal, public portfolio projection: never return account or private contact fields."""
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.models.vendor import Vendor, VendorProfile
from app.services.gallery_showcase import public_gallery_items, tag_counts
from app.services.work_showcase import public_work_items

router = APIRouter()


@router.get('/{handle}')
async def portfolio(handle: str, db: AsyncSession = Depends(get_db)):
    normalized = handle.lstrip('@').lower()
    from app.models.business_page import BusinessPage
    from app.models.vendor import ProfileHandleRedirect
    page = (await db.execute(select(BusinessPage).where(BusinessPage.handle == normalized))).scalar_one_or_none()
    if page is None:
        account = (await db.execute(select(Vendor).where(Vendor.vendor_handle == normalized))).scalar_one_or_none()
        if account is not None:
            primary = (await db.execute(select(BusinessPage).where(
                BusinessPage.owner_vendor_id == account.id, BusinessPage.is_primary.is_(True)
            ))).scalar_one_or_none()
            if primary is not None and primary.handle != normalized:
                return RedirectResponse(f'/api/profiles/{primary.handle}', status_code=301, headers={'Cache-Control': 'no-store'})
        redirect = await db.get(ProfileHandleRedirect, normalized)
        if redirect is not None and redirect.business_page_id is not None:
            page = await db.get(BusinessPage, redirect.business_page_id)
            if page is not None:
                return RedirectResponse(f'/api/profiles/{page.handle}', status_code=301, headers={'Cache-Control': 'no-store'})
    if page is not None and not page.legacy_data:
        owner = await db.get(Vendor, page.owner_vendor_id)
        if owner is None or owner.fraud_suspended_at or owner.vendor_handle.startswith('closed_'):
            raise HTTPException(404, 'Business not found')
        # Secondary pages expose only their own public identity and portfolio data,
        # never account-level trade, contact, merchant, or capacity records.
        return {
            'id': str(page.id), 'vendor_handle': page.handle, 'business_name': page.name,
            'business_description': page.description, 'business_categories': page.categories or ([page.category] if page.category else []),
            'physical_location': page.location, 'account_kind': 'business', 'is_verified': False,
            'movements_completed': 0, 'confirmed_trade_proofs': 0, 'allow_direct_calls': False,
            'contact_phone': None, 'logo_url': page.logo_url, 'banner_url': page.cover_url,
            'avatar_url': page.logo_url, 'work_items': [], 'gallery_items': page.gallery_items or [],
            'gallery_tags': {}, 'claimed_merchants': [],
        }
    target = (await db.execute(select(Vendor).where(Vendor.vendor_handle == normalized))).scalar_one_or_none()
    if target is None:
        from app.services.profile_handles import resolve_alias
        canonical = await resolve_alias(db, handle)
        if canonical:
            return RedirectResponse(f'/api/profiles/{canonical}', status_code=301, headers={'Cache-Control': 'no-store'})
        raise HTTPException(404, 'Business not found')
    if target.fraud_suspended_at or target.vendor_handle.startswith('closed_'):
        raise HTTPException(404, 'Business not found')
    profile = (await db.execute(select(VendorProfile).where(VendorProfile.vendor_id == target.id))).scalar_one_or_none()
    cap = (profile.supply_capacity or {}) if profile else {}
    identity = cap.get('chat_identity') or {}
    gallery = public_gallery_items(profile) if profile else []
    from app.models.receipts import ReceiptMerchant
    from app.services.merchant_claims import status_label
    merchants = (await db.execute(select(ReceiptMerchant).where(
        ReceiptMerchant.claimed_by_vendor_id == target.id,
        ReceiptMerchant.claim_status.in_(("pending", "probationary", "verified", "contested")),
    ).order_by(ReceiptMerchant.created_at.desc()))).scalars().all()
    claims = [{"pin": m.pin, "name": m.name, "region": m.region,
               "claim_status": m.claim_status, "claim_status_label": status_label(m.claim_status),
               "probationary": m.claim_status == "probationary", "contested": m.claim_status == "contested",
               "verified": m.claim_status == "verified"} for m in merchants]
    # Deliberate allowlist. Do not expose email, raw phone, location coordinates,
    # private supply capacity, subscription/finance fields or other account data.
    return {
        'id': str(page.id if page is not None else target.id), 'vendor_handle': page.handle if page is not None else target.vendor_handle, 'business_name': page.name if page is not None else target.business_name,
        'business_description': page.description if page is not None else target.business_description, 'business_categories': (page.categories or ([page.category] if page.category else [])) if page is not None else target.business_categories or [],
        'physical_location': page.location if page is not None else (None if target.hide_exact_location else target.physical_location), 'account_kind': target.account_kind,
        'is_verified': bool(target.is_verified), 'movements_completed': target.movements_completed or 0,
        'confirmed_trade_proofs': target.confirmed_trade_proofs or 0,
        'allow_direct_calls': bool(target.allow_direct_calls),
        'contact_phone': target.phone if target.allow_direct_calls else None,
        'logo_url': (profile.logo_url or identity.get('logo_url')) if profile else None,
        'banner_url': profile.banner_url if profile else None,
        'avatar_url': (cap.get('avatar_url') or identity.get('avatar_url')) if profile else None,
        'work_items': public_work_items(profile) if profile else [],
        'gallery_items': gallery, 'gallery_tags': tag_counts(gallery), 'claimed_merchants': claims,
    }
