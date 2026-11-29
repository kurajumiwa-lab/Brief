from fastapi import HTTPException
from sqlalchemy import or_, select, update

from app.models.vendor import Vendor
from app.modules.campaigns.models import Campaign, CampaignOffer
from app.modules.campaigns.schemas import today
from app.services.member_blocks import blocked_ids
from app.modules.event_desk.models import VendorRateCard
from app.services.discovery_visibility import discoverable

PENDING = ('submitted', 'needs_revision')


def due(row):
    return row.deadline is None or row.deadline >= today()


def campaign_out(row, owner, viewer):
    return {
        'id': str(row.id),
        'title': row.title,
        'brief': row.brief,
        'location': row.location,
        'budget_kes': row.budget_kes,
        'status': row.status,
        'created_at': row.created_at.isoformat() + 'Z',
        'deadline': row.deadline,
        'requirements': row.requirements,
        'open_for_proposals': row.status == 'open' and due(row),
        'owner': {'id': str(owner.id), 'name': owner.business_name, 'handle': owner.vendor_handle},
        'is_owner': row.owner_id == viewer.id,
    }


def offer_out(row, vendor, public_card_id=None):
    return {
        'id': str(row.id),
        'message': row.message,
        'price_kes': row.price_kes,
        'status': row.status,
        'version': row.version,
        'revision_note': row.revision_note,
        'booking_consent': row.booking_consent,
        'rate_card_url': f'/rate-card/{vendor.vendor_handle}'
        if public_card_id and row.attached_card_id == public_card_id and not vendor.fraud_suspended_at
        else None,
        'created_at': row.created_at.isoformat() + 'Z',
        'vendor': {'id': str(vendor.id), 'name': vendor.business_name, 'handle': vendor.vendor_handle},
    }


def booking_out(row):
    return {
        'id': str(row.id),
        'offer_id': str(row.offer_id),
        'price_kes': row.price_kes,
        'scope': row.scope,
        'deliverables': row.deliverables,
        'deadline': row.deadline,
        'confirmed_at': row.created_at.isoformat() + 'Z',
    }


def allowed_party(viewer_id):
    return (
        Vendor.fraud_suspended_at.is_(None)
        & ~Vendor.vendor_handle.startswith('closed_', autoescape=True)
        & Vendor.id.not_in(blocked_ids(viewer_id))
    )


def live_brief():
    return (Campaign.status == 'open') & or_(Campaign.deadline.is_(None), Campaign.deadline >= today())


async def campaign_for(db, cid, vendor, *, lock=False, owner_only=False, include_inactive=False):
    q = select(Campaign, Vendor).join(Vendor, Vendor.id == Campaign.owner_id).where(Campaign.id == cid)
    if owner_only:
        q = q.where(Campaign.owner_id == vendor.id)
    else:
        # Personal history remains accessible if the brand leaves discovery.
        participant = (
            select(CampaignOffer.id)
            .where(CampaignOffer.campaign_id == Campaign.id, CampaignOffer.vendor_id == vendor.id)
            .exists()
        )
        browseable = discoverable(Vendor)
        if not include_inactive:
            browseable &= live_brief()
        q = q.where(
            or_(Campaign.owner_id == vendor.id, allowed_party(vendor.id) & or_(participant, browseable))
        )
    if lock:
        q = q.with_for_update(of=Campaign)
    result = (await db.execute(q)).first()
    if not result:
        raise HTTPException(404, 'Campaign not found')
    return result


async def writable_campaign(db, cid, vendor, *, owner_only=False):
    if vendor.fraud_suspended_at:
        raise HTTPException(403, 'This account cannot manage campaigns')
    row, owner = await campaign_for(db, cid, vendor, lock=True, owner_only=owner_only)
    if row.status != 'open' or not due(row):
        raise HTTPException(409, 'Campaign is closed or its deadline has passed')
    if row.owner_id != vendor.id and not await db.scalar(
        select(Vendor.id).where(Vendor.id == owner.id, allowed_party(vendor.id))
    ):
        raise HTTPException(404, 'Campaign not found')
    return row


async def offer_for(db, row, oid, *, creator_id=None):
    q = select(CampaignOffer).where(CampaignOffer.campaign_id == row.id, CampaignOffer.id == oid)
    if creator_id is not None:
        q = q.where(CampaignOffer.vendor_id == creator_id)
    item = await db.scalar(q)
    if not item:
        raise HTTPException(404, 'Offer not found')
    return item


async def require_available_party(db, party_id, viewer_id):
    if not await db.scalar(select(Vendor.id).where(Vendor.id == party_id, allowed_party(viewer_id))):
        raise HTTPException(409, 'The other party is unavailable')


async def apply_terms(db, item, body, vendor):
    card = None
    if body.attach_rate_card:
        card = await db.scalar(
            select(VendorRateCard.id).where(
                VendorRateCard.vendor_id == vendor.id, VendorRateCard.is_public.is_(True)
            )
        )
        if not card:
            raise HTTPException(422, 'Publish your rate card first, or submit without attaching it')
    item.attached_card_id = card
    item.message, item.price_kes = body.message, body.price_kes
    item.booking_consent = body.booking_consent


async def finish(db, row, *, winner=None):
    row.status = 'awarded' if winner else 'closed'
    q = update(CampaignOffer).where(CampaignOffer.campaign_id == row.id, CampaignOffer.status.in_(PENDING))
    if winner:
        q = q.where(CampaignOffer.id != winner.id)
        winner.status = 'accepted'
    await db.execute(q.values(status='rejected'))


def check_version(item, version, statuses):
    if item.version != version or item.status not in statuses:
        raise HTTPException(409, 'Proposal changed. Review the latest terms before continuing.')


async def notify(db, row, recipient_id, sender_id, title):
    # Disclose no quote amount, negotiation text or private scope in a notification.
    from app.models.notification import NotificationType
    from app.services.notification_service import create_notification

    await create_notification(
        db,
        recipient_id,
        NotificationType.SYSTEM,
        title,
        row.title,
        sender_id=sender_id,
        data={'brand_campaign_id': str(row.id)},
    )
