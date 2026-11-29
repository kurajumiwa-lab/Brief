from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import case, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.vendor import Vendor
from app.modules.creators import service
from app.modules.creators.models import CreatorProfile
from app.modules.creators.schemas import Platform, WorkspaceIn
from app.modules.event_desk import service as cards
from app.modules.event_desk.schemas import PackagesIn
from app.routes.auth import get_current_vendor

router = APIRouter()


@router.put('/workspace')
async def save_workspace(
    body: WorkspaceIn, vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)
):
    if vendor.fraud_suspended_at is not None:
        raise HTTPException(403, 'This account cannot publish creator services')
    # The vendor exists even on the first save. Serialize concurrent creates
    # and make publication, package replacement and opt-in one transaction.
    await cards.lock_card_owner(db, vendor.id)
    await cards.upsert_rate_card(db, vendor, body.card)
    card = await cards.replace_packages(db, vendor, PackagesIn(packages=body.packages))
    profile = await db.get(CreatorProfile, vendor.id)
    if profile is None:
        profile = CreatorProfile(vendor_id=vendor.id)
        db.add(profile)
    for key, value in body.profile.model_dump().items():
        setattr(profile, key, value)
    await db.commit()
    return {'rate_card': card, 'creator_profile': service.profile_out(profile)}


@router.get('')
async def directory(
    campaign_id: UUID | None = None,
    city: str = Query('', max_length=100),
    niche: str = Query('', max_length=40),
    platform: Platform | None = None,
    language: str = Query('', max_length=40),
    audience: str = Query('', max_length=100),
    min_price: int | None = Query(None, ge=0, le=100_000_000),
    max_price: int | None = Query(None, ge=0, le=100_000_000),
    min_followers: int | None = Query(None, ge=0, le=10_000_000_000),
    min_engagement: float | None = Query(None, ge=0, le=100),
    limit: int = Query(20, ge=1, le=50),
    offset: int = Query(0, ge=0, le=10000),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    if min_price is not None and max_price is not None and min_price > max_price:
        raise HTTPException(422, 'Maximum price must be at least the minimum price')
    q = service.directory_query(vendor.id, min_price=min_price, max_price=max_price)
    if city.strip():
        q = q.where(func.lower(CreatorProfile.city) == city.strip().lower())
    for column, value in (
        (CreatorProfile.niches, niche),
        (CreatorProfile.platforms, platform),
        (CreatorProfile.languages, language),
    ):
        if value and value.strip():
            q = q.where(column.contains([value.strip().lower()]))
    if audience.strip():
        q = q.where(CreatorProfile.audience_description.icontains(audience.strip(), autoescape=True))
    for metric, minimum in (('followers', min_followers), ('engagement %', min_engagement)):
        if minimum is not None:
            q = q.where(service.metric_at_least(metric, minimum, platform))
    if campaign_id:
        from app.modules.campaigns.service import campaign_for

        campaign, _ = await campaign_for(db, campaign_id, vendor, owner_only=True)
        # Use the matching package minimum from the existing aggregate. Consider
        # every requested niche/platform, not just the first tag in a brief.
        fit = case((q.selected_columns.price <= campaign.budget_kes, 1), else_=0)
        location = campaign.location.strip().lower()
        if location not in ('nationwide', 'online', 'remote'):
            fit += case((func.lower(CreatorProfile.city) == location, 1), else_=0)
        for col, key in ((CreatorProfile.niches, 'niches'), (CreatorProfile.platforms, 'platforms')):
            for tag in set(campaign.requirements.get(key, [])):
                fit += case((col.contains([tag]), 1), else_=0)
        q = q.order_by(fit.desc())
    rows = (
        await db.execute(
            q.order_by(func.lower(Vendor.business_name), Vendor.id).offset(offset).limit(limit + 1)
        )
    ).all()
    return {
        'items': [
            {
                'handle': v.vendor_handle,
                'name': v.business_name,
                'headline': card.headline,
                'city': p.city,
                'niches': p.niches,
                'platforms': p.platforms,
                'languages': p.languages,
                'from_kes': price,
                'public_url': f'/rate-card/{v.vendor_handle}',
            }
            for p, v, card, price in rows[:limit]
        ],
        'next_offset': offset + limit if len(rows) > limit else None,
    }
