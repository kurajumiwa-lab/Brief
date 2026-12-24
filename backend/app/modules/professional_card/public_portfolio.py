"""Minimal, public portfolio projection: never return account or private contact fields."""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import get_db
from app.models.vendor import Vendor, VendorProfile
from app.services.gallery_showcase import public_gallery_items, tag_counts
from app.services.work_showcase import public_work_items

router = APIRouter()


@router.get('/network-pulse')
async def network_pulse(db: AsyncSession = Depends(get_db)):
    """The onboarding edge, counted (docs/onboarding-edge.md).

    Public market information — counts only, never names, never a zero dressed
    as a number the page will hide anyway. Each figure is a thing a business
    can join for free right now: a visible shelf, a run taking orders, a free
    expo stand ahead, a story published. Declared BEFORE `/{handle}` so a
    business handle can never shadow this path.
    """
    from app.models.business_presence import BusinessPresence
    from app.models.events import Event
    from app.models.stock import StockItem
    from app.modules.editions.models import Edition
    from app.modules.runs.models import MarketRun

    now = datetime.utcnow()

    businesses = (await db.execute(
        select(func.count(func.distinct(StockItem.vendor_id))).where(
            StockItem.visible_to_network.is_(True),
            StockItem.archived_at.is_(None),
        )
    )).scalar() or 0

    runs_taking_orders = (await db.execute(
        select(func.count(MarketRun.id)).where(
            MarketRun.status == "open",
            MarketRun.order_deadline > now,
        )
    )).scalar() or 0

    free_expos_ahead = (await db.execute(
        select(func.count(Event.id)).where(
            Event.status.in_(("upcoming", "active")),
            Event.start_date >= now,
            func.coalesce(Event.entry_fee, 0) == 0,
        )
    )).scalar() or 0

    stories_published = (await db.execute(
        select(func.count(Edition.id)).where(Edition.status == "published")
    )).scalar() or 0

    # Assisted onboarding, counted as PARTICIPATION (docs/assisted-onboarding.md):
    # claimed presences are businesses that showed up and took their place;
    # waiting presences are businesses the network has already vouched for
    # enough to write down. Registrations alone are never counted here.
    presences_claimed = (await db.execute(
        select(func.count(BusinessPresence.id)).where(BusinessPresence.status == "claimed")
    )).scalar() or 0
    presences_waiting = (await db.execute(
        select(func.count(BusinessPresence.id)).where(BusinessPresence.status == "submitted")
    )).scalar() or 0

    return {
        "businesses_with_visible_shelf": int(businesses),
        "runs_taking_orders": int(runs_taking_orders),
        "free_expos_ahead": int(free_expos_ahead),
        "stories_published": int(stories_published),
        "presences_claimed": int(presences_claimed),
        "presences_waiting": int(presences_waiting),
        "as_of": now.isoformat(),
    }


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
