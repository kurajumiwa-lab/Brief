"""Member-visible briefs; invitations, negotiations and bookings are participant-only."""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.vendor import Vendor
from app.modules.campaigns import service as svc
from app.modules.campaigns.models import Campaign, CampaignInvitation, CampaignOffer, CreatorBooking
from app.modules.campaigns.schemas import BriefIn, FeedbackIn, InviteIn, OfferIn, RevisedOfferIn, VersionIn
from app.modules.creators.service import directory_query
from app.modules.event_desk.models import VendorRateCard
from app.routes.auth import get_current_vendor
from app.services.discovery_visibility import discoverable

router = APIRouter()


@router.post('', status_code=201)
async def create(
    body: BriefIn, vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)
):
    if vendor.fraud_suspended_at:
        raise HTTPException(403, 'This account cannot publish a campaign')
    row = Campaign(
        owner_id=vendor.id,
        **body.model_dump(exclude={'requirements'}),
        requirements=body.requirements.model_dump() if body.requirements else {},
    )
    db.add(row)
    await db.commit()
    return svc.campaign_out(row, vendor, vendor)


@router.get('')
async def browse(
    offset: int = Query(0, ge=0, le=10000),
    limit: int = Query(20, ge=1, le=50),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    q = (
        select(Campaign, Vendor)
        .join(Vendor, Vendor.id == Campaign.owner_id)
        .where(
            or_(
                Campaign.owner_id == vendor.id,
                svc.live_brief() & discoverable(Vendor) & svc.allowed_party(vendor.id),
            )
        )
    )
    rows = (
        await db.execute(
            q.order_by(Campaign.created_at.desc(), Campaign.id.desc()).offset(offset).limit(limit + 1)
        )
    ).all()
    return {
        'items': [svc.campaign_out(row, owner, vendor) for row, owner in rows[:limit]],
        'next_offset': offset + limit if len(rows) > limit else None,
        'creator_services': True,
    }


@router.get('/my-offers')
async def my_offers(vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    rows = (
        await db.execute(
            select(CampaignOffer, Campaign, Vendor)
            .join(Campaign, Campaign.id == CampaignOffer.campaign_id)
            .join(Vendor, Vendor.id == Campaign.owner_id)
            .where(CampaignOffer.vendor_id == vendor.id, svc.allowed_party(vendor.id))
            .order_by(CampaignOffer.created_at.desc())
            .limit(100)
        )
    ).all()
    return {
        'items': [
            {'campaign': svc.campaign_out(campaign, owner, vendor), 'offer': svc.offer_out(offer, vendor)}
            for offer, campaign, owner in rows
        ]
    }


@router.get('/my-invitations')
async def my_invitations(vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    rows = (
        await db.execute(
            select(CampaignInvitation, Campaign, Vendor)
            .join(Campaign, Campaign.id == CampaignInvitation.campaign_id)
            .join(Vendor, Vendor.id == Campaign.owner_id)
            .where(
                CampaignInvitation.creator_id == vendor.id,
                svc.allowed_party(vendor.id),
                discoverable(Vendor),
                svc.live_brief(),
            )
            .order_by(CampaignInvitation.created_at.desc())
            .limit(100)
        )
    ).all()
    return {'items': [svc.campaign_out(row, owner, vendor) for _, row, owner in rows]}


@router.get('/{campaign_id}')
async def detail(
    campaign_id: UUID, vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)
):
    row, owner = await svc.campaign_for(db, campaign_id, vendor)
    q = (
        select(CampaignOffer, Vendor, VendorRateCard.id)
        .join(Vendor, Vendor.id == CampaignOffer.vendor_id)
        .outerjoin(
            VendorRateCard,
            (VendorRateCard.id == CampaignOffer.attached_card_id) & VendorRateCard.is_public.is_(True),
        )
        .where(CampaignOffer.campaign_id == row.id)
    )
    invites = (
        select(Vendor.vendor_handle)
        .join(CampaignInvitation, CampaignInvitation.creator_id == Vendor.id)
        .where(CampaignInvitation.campaign_id == row.id)
    )
    booking = (
        select(CreatorBooking)
        .join(CampaignOffer, CreatorBooking.offer_id == CampaignOffer.id)
        .where(CreatorBooking.campaign_id == row.id)
    )
    if row.owner_id != vendor.id:
        q = q.where(CampaignOffer.vendor_id == vendor.id)
        invites = invites.where(CampaignInvitation.creator_id == vendor.id)
        booking = booking.where(CampaignOffer.vendor_id == vendor.id)
    offers = (await db.execute(q.order_by(CampaignOffer.created_at))).all()
    record = await db.scalar(booking)
    return {
        'campaign': svc.campaign_out(row, owner, vendor),
        'offers': [svc.offer_out(*r) for r in offers],
        'booking': svc.booking_out(record) if record else None,
        'invited_handles': (await db.scalars(invites)).all(),
    }


@router.post('/{campaign_id}/invitations', status_code=201)
async def invite(
    campaign_id: UUID,
    body: InviteIn,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    row = await svc.writable_campaign(db, campaign_id, vendor, owner_only=True)
    if not await db.scalar(select(Vendor.id).where(Vendor.id == vendor.id, discoverable(Vendor))):
        raise HTTPException(409, 'Make your business discoverable so creators can read your campaign')
    target = (
        await db.execute(
            directory_query(vendor.id).where(Vendor.vendor_handle == body.handle.lstrip('@').lower())
        )
    ).first()
    if not target:
        raise HTTPException(404, 'Creator is not available for invitations')
    creator = target[1]
    if await db.scalar(
        select(CampaignInvitation.id).where(
            CampaignInvitation.campaign_id == row.id, CampaignInvitation.creator_id == creator.id
        )
    ):
        raise HTTPException(409, 'Already invited to this campaign')
    db.add(CampaignInvitation(campaign_id=row.id, creator_id=creator.id))
    await svc.notify(db, row, creator.id, vendor.id, 'Invitation to collaborate')
    await db.commit()
    return {'handle': creator.vendor_handle, 'status': 'invited'}


@router.post('/{campaign_id}/offers', status_code=201)
async def offer(
    campaign_id: UUID,
    body: OfferIn,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    # Keep the existing API's client-error contract for a closed campaign.
    if vendor.fraud_suspended_at:
        raise HTTPException(403, 'This account cannot submit proposals')
    row, owner = await svc.campaign_for(db, campaign_id, vendor, lock=True, include_inactive=True)
    if row.owner_id == vendor.id or row.status != 'open' or not svc.due(row):
        raise HTTPException(400, 'Cannot offer on this campaign')
    if not await db.scalar(select(Vendor.id).where(Vendor.id == owner.id, svc.allowed_party(vendor.id))):
        raise HTTPException(404, 'Campaign not found')
    if body.booking_consent and (not row.deadline or not row.requirements.get('deliverables')):
        raise HTTPException(422, 'This brief has no delivery terms. Submit a selection-only offer instead.')
    if await db.scalar(
        select(CampaignOffer.id).where(
            CampaignOffer.campaign_id == row.id, CampaignOffer.vendor_id == vendor.id
        )
    ):
        raise HTTPException(409, 'You already submitted an offer for this campaign')
    item = CampaignOffer(campaign_id=row.id, vendor_id=vendor.id)
    await svc.apply_terms(db, item, body, vendor)
    db.add(item)
    await svc.notify(db, row, owner.id, vendor.id, 'New campaign proposal')
    await db.commit()
    return svc.offer_out(item, vendor, item.attached_card_id)


@router.post('/{campaign_id}/close')
async def close(
    campaign_id: UUID, vendor: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)
):
    row, owner = await svc.campaign_for(db, campaign_id, vendor, lock=True, owner_only=True)
    if row.status != 'open':
        raise HTTPException(409, 'Campaign is not open')
    await svc.finish(db, row)
    await db.commit()
    return svc.campaign_out(row, owner, vendor)


@router.post('/{campaign_id}/offers/{offer_id}/request-revision')
async def feedback(
    campaign_id: UUID,
    offer_id: UUID,
    body: FeedbackIn,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    row = await svc.writable_campaign(db, campaign_id, vendor, owner_only=True)
    item = await svc.offer_for(db, row, offer_id)
    svc.check_version(item, body.version, ['submitted'])
    await svc.require_available_party(db, item.vendor_id, vendor.id)
    if not item.booking_consent:
        raise HTTPException(409, 'This offer was made for selection only')
    await svc.notify(db, row, item.vendor_id, vendor.id, 'Revision requested')
    item.revision_note, item.status = body.note, 'needs_revision'
    item.version += 1
    await db.commit()
    return {'status': item.status}


@router.put('/{campaign_id}/offers/{offer_id}')
async def revise(
    campaign_id: UUID,
    offer_id: UUID,
    body: RevisedOfferIn,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    row = await svc.writable_campaign(db, campaign_id, vendor)
    item = await svc.offer_for(db, row, offer_id, creator_id=vendor.id)
    svc.check_version(item, body.version, ['needs_revision'])
    await svc.apply_terms(db, item, body, vendor)
    await svc.notify(db, row, row.owner_id, vendor.id, 'Revised campaign proposal')
    item.status = 'submitted'
    item.version += 1
    await db.commit()
    return svc.offer_out(item, vendor, item.attached_card_id)


@router.post('/{campaign_id}/offers/{offer_id}/book', status_code=201)
async def book(
    campaign_id: UUID,
    offer_id: UUID,
    body: VersionIn,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    row = await svc.writable_campaign(db, campaign_id, vendor, owner_only=True)
    item = await svc.offer_for(db, row, offer_id)
    svc.check_version(item, body.version, ['submitted'])
    await svc.require_available_party(db, item.vendor_id, vendor.id)
    if not item.booking_consent:
        raise HTTPException(409, 'Creator did not submit bookable terms')
    booking = CreatorBooking(
        campaign_id=row.id,
        offer_id=item.id,
        price_kes=item.price_kes,
        scope=item.message,
        deliverables=row.requirements.get('deliverables') or row.brief,
        deadline=row.deadline,
    )
    db.add(booking)
    await svc.notify(db, row, item.vendor_id, vendor.id, 'Campaign booking confirmed')
    await svc.finish(db, row, winner=item)
    await db.commit()
    return svc.booking_out(booking)


@router.post('/{campaign_id}/offers/{offer_id}/{action}')
async def decide(
    campaign_id: UUID,
    offer_id: UUID,
    action: Literal['accept', 'withdraw', 'reject'],
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    row = await svc.writable_campaign(db, campaign_id, vendor, owner_only=action != 'withdraw')
    item = await svc.offer_for(db, row, offer_id, creator_id=vendor.id if action == 'withdraw' else None)
    if item.status not in svc.PENDING:
        raise HTTPException(409, 'Offer is no longer open')
    if action == 'accept':
        await svc.require_available_party(db, item.vendor_id, vendor.id)
        if item.booking_consent or item.status != 'submitted':
            raise HTTPException(409, 'Review the current quote and explicitly confirm a booking')
        await svc.finish(db, row, winner=item)  # old selection-only clients; never manufacture consent
    else:
        item.status = 'withdrawn' if action == 'withdraw' else 'rejected'
    await db.commit()
    return {'status': item.status}
