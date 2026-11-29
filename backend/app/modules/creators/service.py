"""Creator discovery reads the very same public packages shown on the shared link."""

from sqlalchemy import Numeric, case, cast, func, select
from sqlalchemy.dialects.postgresql import JSONB

from app.models.vendor import Vendor, VendorProfile
from app.modules.creators.models import CreatorProfile
from app.modules.creators.schemas import CreatorProfileIn
from app.services.member_blocks import blocked_ids
from app.modules.event_desk.models import RateCardPackage, VendorRateCard
from app.services.discovery_visibility import discoverable
from app.modules.social_connections.models import TikTokLink
from app.modules.social_connections.tiktok import configured, projection
from app.services.gallery_showcase import public_gallery_items


def profile_out(profile):
    if not profile:
        return None
    return CreatorProfileIn.model_validate(profile, from_attributes=True).model_dump()


async def public_extras(db, vendor):
    profile = await db.get(CreatorProfile, vendor.id)
    if not profile:
        return {}
    media = await db.scalar(select(VendorProfile).where(VendorProfile.vendor_id == vendor.id))
    tiktok = projection(await db.get(TikTokLink, vendor.id), public=True) if configured() else None
    return {
        'creator_profile': profile_out(profile),
        'portfolio_photos': public_gallery_items(media),
        'profile_confirmed': vendor.phone_verified_at is not None,
        'social_connection': 'connected' if tiktok else 'not_shared',
        'authorized_account': tiktok,
        'audience_source': 'self_reported',
    }


def directory_query(viewer_id, *, min_price=None, max_price=None):
    # Filter individual active packages before aggregating: two prices outside
    # a budget band must not look like one matching price inside that band.
    prices = select(RateCardPackage.rate_card_id, func.min(RateCardPackage.price_kes).label('price')).where(
        RateCardPackage.is_active.is_(True)
    )
    if min_price is not None:
        prices = prices.where(RateCardPackage.price_kes >= min_price)
    if max_price is not None:
        prices = prices.where(RateCardPackage.price_kes <= max_price)
    prices = prices.group_by(RateCardPackage.rate_card_id).subquery()
    return (
        select(CreatorProfile, Vendor, VendorRateCard, prices.c.price)
        .select_from(CreatorProfile)
        .join(Vendor, Vendor.id == CreatorProfile.vendor_id)
        .join(VendorRateCard, VendorRateCard.vendor_id == Vendor.id)
        .join(prices, prices.c.rate_card_id == VendorRateCard.id)
        .where(
            CreatorProfile.is_listed.is_(True),
            CreatorProfile.available.is_(True),
            VendorRateCard.is_public.is_(True),
            discoverable(Vendor),
            Vendor.fraud_suspended_at.is_(None),
            ~Vendor.vendor_handle.startswith('closed_', autoescape=True),
            Vendor.id != viewer_id,
            Vendor.id.not_in(blocked_ids(viewer_id)),
        )
    )


def metric_at_least(metric, minimum, platform):
    # Only explicitly dated, numeric self-reports qualify. Do not guess what
    # "48K", "last month", or a view count means. CASE makes the cast safe
    # regardless of the query planner's predicate evaluation order.
    claim = func.jsonb_array_elements(VendorRateCard.reach_claims).table_valued('value').alias('claim')
    obj = cast(claim.c.value, JSONB)
    value = obj['value'].astext
    numeric = case((value.op('~')(r'^[0-9]{1,12}(\.[0-9]{1,3})?$'), cast(value, Numeric)))
    q = (
        select(1)
        .select_from(claim)
        .where(
            func.lower(obj['metric'].astext) == metric,
            obj['reported_on'].astext.is_not(None),
            numeric >= minimum,
        )
    )
    if platform:
        q = q.where(func.lower(obj['platform'].astext) == platform)
    return q.correlate(VendorRateCard).exists()
