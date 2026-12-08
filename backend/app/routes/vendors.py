import uuid
from datetime import datetime, timedelta
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.discovery_visibility import discoverable
from app.database import get_db
from app.models.vendor import ACCOUNT_KINDS, Vendor, VendorProfile, VendorRole, vendor_connections
from app.routes.auth import get_current_vendor
from app.platform.security import (
    DORMANCY_CONFIRMATION_MINUTES,
    create_dormancy_confirmation_token,
)
from app.services import discovery, patron_service, stock_engine, vendor_network
from app.services.role_switch import (
    RoleChangeConfirmation,
    assert_role_change_allowed,
    current_role_value,
)
from app.services.media_urls import MediaUrlError, clean_image_urls
from app.services.work_showcase import (
    MAX_WORK_ITEMS,
    WorkItem,
    clean_work_items,
    public_work_items,
)
from app.services.gallery_showcase import (
    MAX_GALLERY_ITEMS,
    GalleryItem,
    clean_gallery_items,
    public_gallery_items,
    tag_counts,
)

router = APIRouter()


def _account_tier(v: Vendor) -> dict:
    # Imported lazily: the catalogue is static data, and this keeps the
    # vendors router free of a module-load dependency cycle.
    from app.modules.catalog.service import account_tier_for_plan

    return account_tier_for_plan(getattr(v, "plan_tier", None))


class VendorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    business_name: str
    display_name: Optional[str] = None
    account_kind: str = "business"
    hide_exact_location: bool = True
    home_storefront_config: dict = {}
    vendor_handle: str
    current_role: str
    business_categories: list
    business_description: Optional[str]
    physical_location: Optional[str]
    # Where the business is, in the parts a customer searches by, and how far
    # it serves. None of these is an exact pin: `hide_exact_location` still
    # governs the door.
    county: Optional[str] = None
    town: Optional[str] = None
    estate: Optional[str] = None
    country: str = "KE"
    service_radius_km: Optional[float] = None
    allow_direct_calls: bool = False
    network_score: float
    parasitism_index: float
    total_sourced: int
    total_supplied: int
    total_stock_moved: int
    has_pos_connected: bool
    is_patron: bool
    is_verified: bool
    connected: bool = False
    # Published contact route. Only filled by the public page endpoint, and only
    # when the owner has switched direct calls on. It is never part of a list.
    contact_phone: Optional[str] = None
    # v2.6 halal-trade: 'halal_sharia' vendors are gated out of interest products
    finance_mode: str = "conventional"
    # v2.12 plan & server-side entitlements
    plan_tier: str = "starter"
    # v2.14 public account-tier label (Junior — Free account, …). This
    # describes the subscription only; verification stays `is_verified`.
    account_tier: Optional[dict] = None
    plan_seats_limit: int = 1
    plan_watches_limit: int = 10
    # SRM-lite (v2.1 §4.4)
    fulfillment_rate: Optional[float] = None   # % of confirmed movements delivered; None until there is a sample
    movements_completed: int = 0
    confirmed_trade_proofs: int = 0
    fulfillment_mark: Optional[dict] = None
    reliability_score: Optional[float] = None  # filled where the performance row is loaded
    # Storefront media & gallery photos
    logo_url: Optional[str] = None
    banner_url: Optional[str] = None
    avatar_url: Optional[str] = None
    portfolio_images: list = []
    # Selected work: what this business has done, shown on its shop front.
    work_items: list = []
    # The gallery board: the photographs the page is read by, with their chips.
    gallery_items: list = []
    gallery_tags: dict = {}
    # Claimed receipt merchants so `/p/:handle` can show probationary/verified/contested
    # shop status and offer a "Contest this claim" button to the real shop owner.
    claimed_merchants: list = []


class VendorUpdate(BaseModel):
    # The dedicated switch endpoint is preferred. `PUT /me` is kept for all
    # existing profile editors, but it enforces the same server-side dormancy
    # guard when a caller includes `current_role`. Unknown legacy fields stay
    # ignored rather than breaking existing profile forms; they can never
    # satisfy the explicit confirmation fields below.
    business_name: Optional[str] = None
    display_name: Optional[str] = None
    account_kind: Optional[str] = None
    hide_exact_location: Optional[bool] = None
    home_storefront_config: Optional[dict] = None
    current_role: Optional[VendorRole] = None
    business_categories: Optional[list[str]] = None
    business_description: Optional[str] = None
    physical_location: Optional[str] = None
    county: Optional[str] = Field(None, max_length=100)
    town: Optional[str] = Field(None, max_length=100)
    estate: Optional[str] = Field(None, max_length=120)
    country: Optional[str] = Field(None, max_length=40)
    # 0 clears it: "I have not said how far I serve".
    service_radius_km: Optional[float] = Field(None, ge=0, le=200)
    phone: Optional[str] = None
    allow_direct_calls: Optional[bool] = None
    geo_lat: Optional[float] = None
    geo_lng: Optional[float] = None
    finance_mode: Optional[str] = None  # 'conventional' | 'halal_sharia'
    # Required only when `current_role` is dormant. See `role_switch.py`.
    expected_current_role: Optional[VendorRole] = None
    confirm_dormant: Optional[bool] = None
    confirmation_token: Optional[str] = Field(default=None, max_length=2048)


class ProfileUpdate(BaseModel):
    primary_goods: Optional[list[str]] = None
    sourcing_interests: Optional[list[str]] = None
    supply_capacity: Optional[dict] = None
    preferred_regions: Optional[list[str]] = None
    min_order_value: Optional[float] = None
    accepts_bulk: Optional[bool] = None
    offers_credit: Optional[bool] = None
    warehouse_address: Optional[str] = None
    operating_hours: Optional[dict] = None
    logo_url: Optional[str] = None
    banner_url: Optional[str] = None
    avatar_url: Optional[str] = None
    portfolio_images: Optional[list[str]] = None

    @field_validator("portfolio_images", mode="before")
    @classmethod
    def _check_gallery(cls, value):
        # A gallery photo is a served path or an absolute URL. A `data:` URL here
        # is the "my photos are invisible" bug: it draws only in the tab that
        # made it, and it is megabytes wide in every profile response.
        if value is None:
            return None
        try:
            return clean_image_urls(value)
        except MediaUrlError as exc:
            raise ValueError(str(exc))

    @field_validator("logo_url", "banner_url", "avatar_url", mode="before")
    @classmethod
    def _check_single(cls, value):
        if value in (None, ""):
            return value
        try:
            return clean_image_urls([value], max_images=1)[0]
        except MediaUrlError as exc:
            raise ValueError(str(exc))
    work_items: Optional[List[WorkItem]] = Field(default=None, max_length=MAX_WORK_ITEMS)
    gallery_items: Optional[List[GalleryItem]] = Field(default=None, max_length=MAX_GALLERY_ITEMS)
    chat_identity: Optional[dict] = None


def vendor_out(v: Vendor, connected: bool = False) -> VendorOut:
    return VendorOut(
        id=str(v.id),
        business_name=v.business_name,
        display_name=v.business_name,
        account_kind=getattr(v, "account_kind", None) or "business",
        hide_exact_location=bool(getattr(v, "hide_exact_location", True)),
        home_storefront_config=dict(getattr(v, "home_storefront_config", None) or {}),
        vendor_handle=v.vendor_handle,
        current_role=v.current_role.value,
        business_categories=v.business_categories or [],
        business_description=v.business_description,
        physical_location=v.physical_location,
        county=v.county,
        town=v.town,
        estate=v.estate,
        country=getattr(v, "country", None) or "KE",
        service_radius_km=v.service_radius_km,
        allow_direct_calls=bool(v.allow_direct_calls),
        network_score=v.network_score,
        parasitism_index=v.parasitism_index,
        total_sourced=v.total_sourced,
        total_supplied=v.total_supplied,
        total_stock_moved=v.total_stock_moved,
        has_pos_connected=v.has_pos_connected,
        is_patron=v.is_patron,
        is_verified=v.is_verified,
        connected=connected,
        finance_mode=getattr(v, "finance_mode", None) or "conventional",
        plan_tier=getattr(v, "plan_tier", None) or "starter",
        account_tier=_account_tier(v),
        plan_seats_limit=int(getattr(v, "plan_seats_limit", 1) or 1),
        plan_watches_limit=int(getattr(v, "plan_watches_limit", 10) or 10),
        fulfillment_rate=stock_engine.fulfillment_rate(v),
        movements_completed=int(getattr(v, "movements_completed", 0) or 0),
        confirmed_trade_proofs=int(getattr(v, "confirmed_trade_proofs", 0) or 0),
        fulfillment_mark=stock_engine.fulfillment_mark(v),
    )


@router.get("/me", response_model=VendorOut)
async def get_my_profile(vendor: Vendor = Depends(get_current_vendor)):
    return vendor_out(vendor)


@router.put("/me", response_model=VendorOut)
async def update_profile(
    data: VendorUpdate,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    payload = data.model_dump(exclude_none=True)
    sent = data.model_dump(exclude_unset=True)

    # The place is stored as parts, not as typed punctuation. An empty string
    # is how a form says "not set", and a radius of 0 says the same thing.
    if isinstance(payload.get("physical_location"), str):
        payload["physical_location"] = payload["physical_location"].strip() or None
    for field in ("county", "town", "estate"):
        if field in payload:
            payload[field] = payload[field].strip() or None
    if "country" in sent:
        from app.modules.commercial.models import normalise_market_country
        country = normalise_market_country(sent["country"])
        if country is None:
            raise HTTPException(422, "country must be Kenya, Uganda or Tanzania")
        payload["country"] = country
    if payload.get("service_radius_km") == 0:
        payload["service_radius_km"] = None
    elif payload.get("service_radius_km") is not None and payload["service_radius_km"] < 0.5:
        raise HTTPException(422, "service_radius_km must be 0 (not set) or between 0.5 and 200 km")

    # The shop's coordinates are one point. Half a point is not a point, and a
    # point outside the world is a typo — both are refused rather than stored.
    if "geo_lat" in sent or "geo_lng" in sent:
        if ("geo_lat" in sent) != ("geo_lng" in sent):
            raise HTTPException(422, "geo_lat and geo_lng come together")
        lat, lng = sent.get("geo_lat"), sent.get("geo_lng")
        if lat is None or lng is None:
            payload["geo_lat"] = payload["geo_lng"] = None
        elif not (-90 <= lat <= 90 and -180 <= lng <= 180):
            raise HTTPException(422, "geo_lat and geo_lng must be real coordinates")

    # A role write through the general profile endpoint is guarded by exactly
    # the same server-side confirmation as the dedicated switch endpoint.
    # Validate BEFORE mutating the ORM object: a rejected request must not
    # leave a partially changed vendor in the session.
    requested_role = payload.pop("current_role", None)
    confirmation = RoleChangeConfirmation(
        expected_current_role=payload.pop("expected_current_role", None),
        confirm_dormant=bool(payload.pop("confirm_dormant", False)),
        confirmation_token=payload.pop("confirmation_token", None),
    )
    if requested_role is not None:
        requested_role = VendorRole(requested_role)
        assert_role_change_allowed(vendor, requested_role, confirmation)
        payload["current_role"] = requested_role

    if "finance_mode" in payload and payload["finance_mode"] not in ("conventional", "halal_sharia"):
        raise HTTPException(400, "finance_mode must be 'conventional' or 'halal_sharia'")
    if "account_kind" in payload:
        payload["account_kind"] = payload["account_kind"].strip().lower()
        if payload["account_kind"] not in ACCOUNT_KINDS:
            raise HTTPException(400, f"account_kind must be one of: {', '.join(ACCOUNT_KINDS)}")
    display_name = payload.pop("display_name", None)
    if display_name and "business_name" not in payload:
        payload["business_name"] = display_name.strip()
    if "phone" in payload and payload["phone"] != vendor.phone:
        vendor.phone_verified_at = None
    for field, value in payload.items():
        setattr(vendor, field, value)
    await db.commit()
    await db.refresh(vendor)
    return vendor_out(vendor)


def _extended_profile_dict(profile: VendorProfile) -> dict:
    cap = dict(profile.supply_capacity or {})
    chat_identity = cap.get("chat_identity") or {}
    avatar_url = cap.get("avatar_url") or chat_identity.get("avatar_url") or None
    return {
        "primary_goods": profile.primary_goods or [],
        "sourcing_interests": profile.sourcing_interests or [],
        "supply_capacity": cap,
        "preferred_regions": profile.preferred_regions or [],
        "min_order_value": profile.min_order_value,
        "accepts_bulk": profile.accepts_bulk,
        "offers_credit": profile.offers_credit,
        "warehouse_address": profile.warehouse_address,
        "operating_hours": profile.operating_hours,
        "logo_url": profile.logo_url,
        "banner_url": profile.banner_url,
        "avatar_url": avatar_url,
        "portfolio_images": list(profile.portfolio_images or []),
        "work_items": public_work_items(profile),
        "gallery_items": public_gallery_items(profile),
        "chat_identity": {
            "mode": chat_identity.get("mode", "business_logo"),
            "scope": chat_identity.get("scope", "organization"),
            "sender_name": chat_identity.get("sender_name", ""),
            "sender_role": chat_identity.get("sender_role", "Owner"),
            "avatar_url": avatar_url,
            "logo_url": profile.logo_url or chat_identity.get("logo_url") or None,
            "locations": chat_identity.get(
                "locations",
                {"conversation_list": True, "message_header": True, "messages": True},
            ),
            "personal_override": chat_identity.get("personal_override"),
        },
    }


@router.get("/me/profile")
async def get_my_extended_profile(
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    profile = (await db.execute(select(VendorProfile).where(VendorProfile.vendor_id == vendor.id))).scalars().first()
    if profile is None:
        profile = VendorProfile(vendor_id=vendor.id)
        db.add(profile)
        await db.commit()
        await db.refresh(profile)
    return _extended_profile_dict(profile)


@router.put("/me/profile")
async def update_extended_profile(
    data: ProfileUpdate,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    profile = (await db.execute(select(VendorProfile).where(VendorProfile.vendor_id == vendor.id))).scalars().first()
    if profile is None:
        profile = VendorProfile(vendor_id=vendor.id)
        db.add(profile)
    payload = data.model_dump(exclude_none=True)
    # Work items arrive as validated models; JSONB stores plain dicts.
    cleaned_work = clean_work_items(data.work_items)
    if cleaned_work is not None:
        payload["work_items"] = cleaned_work
    else:
        payload.pop("work_items", None)
    # Same contract as work: not mentioning the board never clears it.
    cleaned_gallery = clean_gallery_items(data.gallery_items)
    if cleaned_gallery is not None:
        payload["gallery_items"] = cleaned_gallery
    else:
        payload.pop("gallery_items", None)
    avatar_url = payload.pop("avatar_url", None)
    chat_identity = payload.pop("chat_identity", None)
    for field, value in payload.items():
        setattr(profile, field, value)
    if avatar_url is not None or chat_identity is not None:
        cap = dict(profile.supply_capacity or {})
        if avatar_url is not None:
            cap["avatar_url"] = avatar_url
        if chat_identity is not None:
            merged_identity = dict(cap.get("chat_identity") or {})
            merged_identity.update(chat_identity)
            if avatar_url is not None:
                merged_identity["avatar_url"] = avatar_url
            if "logo_url" in chat_identity and chat_identity["logo_url"] is not None and "logo_url" not in payload:
                profile.logo_url = chat_identity["logo_url"]
            cap["chat_identity"] = merged_identity
        profile.supply_capacity = cap
    await db.commit()
    await db.refresh(profile)
    out = _extended_profile_dict(profile)
    out["message"] = "Profile updated"
    return out


@router.post("/switch-role/dormant/confirmation")
async def dormancy_confirmation(
    response: Response,
    vendor: Vendor = Depends(get_current_vendor),
):
    """Start the server-backed two-step confirmation for going dormant.

    This endpoint does not change the account. It records the *current* role
    in a signed five-minute token, which must accompany the later mutation.
    A stale tab, a replayed request or a client that skipped this call cannot
    delist the business.
    """
    current = current_role_value(vendor)
    token = create_dormancy_confirmation_token(vendor.id, current)
    expires_at = datetime.utcnow() + timedelta(minutes=DORMANCY_CONFIRMATION_MINUTES)
    # A confirmation token is a short-lived intent, not a cacheable profile read.
    response.headers["Cache-Control"] = "no-store"
    return {
        "confirmation_token": token,
        "current_role": current,
        "expires_at": expires_at.isoformat() + "Z",
        "confirm_dormant": True,
    }


@router.post("/switch-role/{role}")
async def switch_role(
    role: VendorRole,
    confirmation: Optional[RoleChangeConfirmation] = Body(default=None),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Switch operating mode. Dormancy is an independently confirmed transition.

    Leaving dormant and switching between active modes stay one-step actions.
    Entering dormant requires the signed token from the confirmation endpoint
    plus an explicit acknowledgement and the caller's expected current role.
    """
    previous_role = assert_role_change_allowed(vendor, role, confirmation)
    vendor.current_role = role
    await db.commit()
    return {
        "message": f"Now operating as: {role.value}",
        "role": role.value,
        "previous_role": previous_role,
    }


@router.get("/network", response_model=List[VendorOut])
async def browse_vendor_network(
    category: Optional[str] = None,
    role: Optional[VendorRole] = None,
    location: Optional[str] = None,
    search: Optional[str] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Browse the vendor network. Everyone here is a vendor."""
    query = select(Vendor).where(Vendor.id != vendor.id, discoverable(Vendor))

    if category:
        query = query.where(Vendor.business_categories.contains([category]))
    if role:
        query = query.where(Vendor.current_role == role)
    if location:
        query = query.where(Vendor.physical_location.ilike(f"%{location}%"))
    if search:
        query = query.where(or_(
            Vendor.business_name.ilike(f"%{search}%"),
            Vendor.vendor_handle.ilike(f"%{search}%"),
            Vendor.business_description.ilike(f"%{search}%"),
        ))

    query = query.order_by(Vendor.network_score.desc(), Vendor.joined_at.desc()).offset(skip).limit(limit)
    vendors = (await db.execute(query)).scalars().all()
    connected = {c["vendor_id"] for c in await vendor_network.list_connections(db, vendor.id)}
    return [vendor_out(v, connected=str(v.id) in connected) for v in vendors]


@router.get("/connections")
async def my_connections(
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Who you are connected to, ranked by how much you feed each other."""
    return await vendor_network.list_connections(db, vendor.id)


@router.get("/suggested")
async def suggested_vendors(
    limit: int = Query(10, ge=1, le=50),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Vendors whose business complements yours, scored and explained (§4.5).

    Delegates to the discovery algorithm, so the dashboard, the network page
    and `/discover` all rank with the same weights.
    """
    return await discovery.discover(db, vendor, limit=limit)


@router.get("/discover")
async def discover_vendors(
    limit: int = Query(12, ge=1, le=50),
    category: Optional[str] = None,
    location: Optional[str] = None,
    role: Optional[VendorRole] = None,
    min_score: float = Query(0, ge=0, le=100),
    include_connected: bool = False,
    explain: bool = True,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """The discovery algorithm (v2.1 §4.5): who to meet next, and why.

    Every candidate carries its 0-100 score, the six weighted factors behind it
    and the human reasons a vendor actually reads. Connected vendors are left
    out unless `include_connected=true`.
    """
    return await discovery.discover(
        db, vendor, limit=limit, category=category, location=location,
        role=role.value if role else None, min_score=min_score,
        include_connected=include_connected, explain=explain,
    )


@router.get("/discover/weights")
async def discovery_weights(vendor: Vendor = Depends(get_current_vendor)):
    """The weights behind the score, so the ranking is auditable, not mystical."""
    return {"factors": discovery.factor_weights(),
            "notes": "Each factor returns 0..weight; the total is capped at 100."}


@router.get("/graph")
async def parasitism_graph(
    depth: int = Query(2, ge=1, le=3),
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """The connection graph around you: nodes are vendors, edges carry the pair score."""
    return await vendor_network.network_graph(db, vendor.id, depth=depth)


@router.get("/stats")
async def network_stats(
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    total = (await db.execute(select(func.count(Vendor.id)))).scalar() or 0
    by_role = dict((await db.execute(
        select(Vendor.current_role, func.count(Vendor.id)).group_by(Vendor.current_role)
    )).all())
    connections = (await db.execute(select(func.count()).select_from(vendor_connections))).scalar() or 0
    return {
        "vendors": total,
        "by_role": {k.value if hasattr(k, "value") else str(k): v for k, v in by_role.items()},
        "connections": connections,
    }


@router.get("/{handle}/performance")
async def vendor_performance(
    handle: str,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """SRM-lite metrics for a vendor (v2.1 §4.4): fulfilment, responsiveness, volume, reliability."""
    from app.models.performance import VendorPerformance
    from app.services import performance_service

    target = (await db.execute(select(Vendor).where(Vendor.vendor_handle == handle.lstrip("@").lower()))).scalars().first()
    if not target:
        raise HTTPException(404, "Business not found")
    perf = (await db.execute(select(VendorPerformance).where(VendorPerformance.vendor_id == target.id))).scalar_one_or_none()
    return {"vendor_handle": target.vendor_handle, "fulfillment_rate": stock_engine.fulfillment_rate(target),
            **performance_service.to_dict(perf)}


@router.get("/{handle}", response_model=VendorOut)
async def vendor_by_handle(
    handle: str,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    target = (await db.execute(select(Vendor).where(Vendor.vendor_handle == handle.lstrip("@").lower()))).scalars().first()
    if not target:
        from app.services.profile_handles import resolve_alias
        from fastapi.responses import RedirectResponse
        canonical = await resolve_alias(db, handle)
        if canonical:
            return RedirectResponse(f"/api/vendors/{canonical}", status_code=301, headers={"Cache-Control": "no-store"})
        raise HTTPException(404, "Business not found")
    out = vendor_out(target, connected=await vendor_network.are_connected(db, vendor.id, target.id))
    out.reliability_score = await _reliability(db, target.id)
    # A page may offer WhatsApp and a call button, but only from a number the
    # owner deliberately published. Lists and search never receive it.
    if target.allow_direct_calls and target.phone:
        out.contact_phone = target.phone
    profile = (await db.execute(select(VendorProfile).where(VendorProfile.vendor_id == target.id))).scalars().first()
    if profile is not None:
        cap = dict(profile.supply_capacity or {})
        chat_identity = cap.get("chat_identity") or {}
        out.logo_url = profile.logo_url or chat_identity.get("logo_url") or None
        out.banner_url = profile.banner_url
        out.avatar_url = cap.get("avatar_url") or chat_identity.get("avatar_url") or None
        out.portfolio_images = list(profile.portfolio_images or [])
        out.work_items = public_work_items(profile)
        out.gallery_items = public_gallery_items(profile)
        out.gallery_tags = tag_counts(out.gallery_items)
    from app.models.receipts import ReceiptMerchant
    from app.services.merchant_claims import status_label

    merchants = (
        await db.execute(
            select(ReceiptMerchant)
            .where(
                ReceiptMerchant.claimed_by_vendor_id == target.id,
                ReceiptMerchant.claim_status.in_(
                    ("pending", "probationary", "verified", "contested")
                ),
            )
            .order_by(ReceiptMerchant.created_at.desc())
        )
    ).scalars().all()
    out.claimed_merchants = [
        {
            "pin": m.pin,
            "name": m.name,
            "region": m.region,
            "claim_status": m.claim_status,
            "claim_status_label": status_label(m.claim_status),
            "probationary": m.claim_status == "probationary",
            "contested": m.claim_status == "contested",
            "verified": m.claim_status == "verified",
        }
        for m in merchants
    ]
    return out


async def _reliability(db: AsyncSession, vendor_id: UUID) -> Optional[float]:
    from app.models.performance import VendorPerformance
    return (await db.execute(
        select(VendorPerformance.reliability_score).where(VendorPerformance.vendor_id == vendor_id))).scalar_one_or_none()


@router.post("/connect/{target_vendor_id}")
async def connect_with_vendor(
    target_vendor_id: UUID,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Connect with another vendor (parasitism link)"""
    if target_vendor_id == vendor.id:
        raise HTTPException(400, "You are already your own best customer")
    target = await db.get(Vendor, target_vendor_id)
    if not target:
        raise HTTPException(404, "Business not found")
    if await vendor_network.are_connected(db, vendor.id, target_vendor_id):
        raise HTTPException(400, "Already connected")

    await db.execute(vendor_connections.insert().values(
        vendor_a_id=vendor.id, vendor_b_id=target_vendor_id, connection_type="mutual",
    ))
    await db.commit()
    return {"message": f"Connected with @{target.vendor_handle}"}


@router.delete("/connect/{target_vendor_id}")
async def disconnect_vendor(
    target_vendor_id: UUID,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    vc = vendor_connections
    result = await db.execute(vc.delete().where(or_(
        (vc.c.vendor_a_id == vendor.id) & (vc.c.vendor_b_id == target_vendor_id),
        (vc.c.vendor_a_id == target_vendor_id) & (vc.c.vendor_b_id == vendor.id),
    )))
    await db.commit()
    if result.rowcount == 0:
        raise HTTPException(404, "Not connected")
    return {"message": "Disconnected"}


@router.post("/become-patron")
async def become_patron(
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Become a patron - organize vendor lists and events"""
    try:
        patron = await patron_service.become_patron(db, vendor)
    except patron_service.PatronError as exc:
        raise HTTPException(exc.status_code, str(exc))
    await db.commit()
    return {
        "message": "You are now a patron. Create vendor lists and organize events.",
        **patron_service.limits_for(patron),
    }


@router.get("/me/patron")
async def my_patron_status(
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    patron = await patron_service.get_patron(db, vendor)
    if not patron:
        return {"is_patron": False}
    return {
        "is_patron": True,
        "patron_id": str(patron.id),
        "total_vendors_managed": patron.total_vendors_managed,
        "total_events_organized": patron.total_events_organized,
        "reputation_score": patron.reputation_score,
        **patron_service.limits_for(patron),
    }


# ── Data-subject rights (v2.15) ────────────────────────────────────────────
# Kenya's Data Protection Act 2019 gives a person the right to a copy of their
# own data and to have it erased. Both are scoped to the authenticated vendor:
# there is no id parameter, so a token can only ever act on itself.

@router.get("/me/export")
async def export_my_records(
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Everything this account put into the network, as one JSON document.

    Financial and audit records are included because they are the member's own
    trade history; records that belong to the *other* side of a transaction are
    summarised, not copied (their notes and evidence are theirs).
    """
    from app.models.stock import StockItem, StockMovement
    from app.models.chat import ChatMessage, chat_room_participants
    from app.modules.standing.models import BusinessClaim
    from app.modules.trade.models import BusinessRequest, RequestOffer

    def _row(obj, fields):
        return {f: getattr(obj, f, None) for f in fields}

    stock = (await db.execute(select(StockItem).where(StockItem.vendor_id == vendor.id))).scalars().all()
    movements = (await db.execute(
        select(StockMovement).where(
            or_(StockMovement.from_vendor_id == vendor.id, StockMovement.to_vendor_id == vendor.id)
        )
    )).scalars().all()
    requests = (await db.execute(
        select(BusinessRequest).where(BusinessRequest.requester_vendor_id == vendor.id)
    )).scalars().all()
    offers = (await db.execute(
        select(RequestOffer).where(RequestOffer.responder_vendor_id == vendor.id)
    )).scalars().all()
    claims = (await db.execute(
        select(BusinessClaim).where(BusinessClaim.vendor_id == vendor.id)
    )).scalars().all()
    messages = (await db.execute(
        select(ChatMessage).where(ChatMessage.sender_id == vendor.id).limit(5000)
    )).scalars().all()
    rooms = (await db.execute(
        select(chat_room_participants.c.room_id).where(chat_room_participants.c.vendor_id == vendor.id)
    )).scalars().all()

    iso = lambda value: value.isoformat() if hasattr(value, "isoformat") else value
    return {
        "exported_at": datetime.utcnow().isoformat() + "Z",
        "format_version": 1,
        "account": {
            "id": str(vendor.id),
            "vendor_handle": vendor.vendor_handle,
            "business_name": vendor.business_name,
            "account_kind": vendor.account_kind,
            "email": vendor.email,
            "phone": vendor.phone,
            "physical_location": vendor.physical_location,
            "business_description": vendor.business_description,
            "business_categories": vendor.business_categories,
            "joined_at": iso(vendor.joined_at),
            "plan_tier": vendor.plan_tier,
            "current_role": getattr(vendor.current_role, "value", vendor.current_role),
        },
        "stock_items": [
            {k: iso(v) for k, v in _row(s, ("id", "name", "sku", "category", "quantity_in_stock",
                                          "quantity_available", "unit_of_measure", "unit_price",
                                          "cost_price", "status", "updated_at")).items()}
            for s in stock
        ],
        "stock_movements": [
            {k: iso(v) for k, v in _row(m, ("id", "stock_item_id", "from_vendor_id", "to_vendor_id",
                                            "quantity", "unit_price", "total_value", "movement_type",
                                            "status", "created_at")).items()}
            for m in movements
        ],
        "requests": [
            {k: iso(v) for k, v in _row(r, ("id", "request_type", "description", "location",
                                            "budget_kes", "status", "created_at", "closed_at")).items()}
            for r in requests
        ],
        "offers_made": [
            {k: iso(v) for k, v in _row(o, ("id", "request_id", "price_kes", "note", "lead_time",
                                            "status", "created_at")).items()}
            for o in offers
        ],
        "claims": [
            {k: iso(v) for k, v in _row(c, ("id", "claim_key", "status", "method", "reference",
                                            "issued_on", "expires_on", "created_at")).items()}
            for c in claims
        ],
        "chat": {
            "rooms_joined": len(rooms),
            "messages_sent": [{k: iso(v) for k, v in _row(m, ("id", "room_id", "created_at")).items()}
                              for m in messages],
        },
        "notes": [
            "Amounts are in Kenya Shillings (integer) unless stated otherwise.",
            "Counterparty identities, evidence files and notes written by other "
            "members are not included: they are that member's data, not yours.",
            "Account closure keeps financial and audit records; see POST /api/vendors/me/close.",
        ],
    }


class CloseAccountRequest(BaseModel):
    confirmation: str          # must be the vendor handle, typed by the owner
    reason: Optional[str] = None


@router.post("/me/close")
async def close_my_account(
    data: CloseAccountRequest,
    vendor: Vendor = Depends(get_current_vendor),
    db: AsyncSession = Depends(get_db),
):
    """Close this account and erase its identifying fields.

    Erasure is not the same as deleting everything: an append-only ledger and a
    counterparty's records of a real trade have to survive (the audit trail is
    the product's promise). So this anonymises the *identity* — handle, name,
    email, phone, location, description — while stock, movements and claims are
    withdrawn rather than rewritten. Trading history stays attributable to an
    opaque id, which is what an accountant or a dispute needs.

    A closed account cannot sign in: the password hash is replaced with a value
    that can never match.
    """
    from app.modules.chatgpt.models import MCPGrant
    from app.modules.social_connections.service import owner_lock, unlink_locked
    from sqlalchemy import delete
    vendor = await owner_lock(db, vendor.id)
    expected = (vendor.vendor_handle or "").strip().lower()
    if (data.confirmation or "").strip().lower().lstrip("@") != expected:
        raise HTTPException(
            400,
            "Type your handle to confirm: closing an account cannot be undone",
        )

    from app.models.stock import StockItem
    from app.modules.standing.models import BusinessClaim, ClaimStatus

    # Do not leave encrypted provider credentials or a renewable assistant grant
    # on a retained ledger identity. External revocation is best effort.
    await unlink_locked(db, vendor)
    await db.execute(delete(MCPGrant).where(MCPGrant.vendor_id == vendor.id))
    retired = f"closed_{uuid.uuid4().hex[:12]}"
    vendor.vendor_handle = retired
    vendor.business_name = "Closed account"
    vendor.email = f"{retired}@closed.invalid"
    vendor.phone = None
    vendor.physical_location = None
    vendor.business_description = None
    vendor.business_categories = []
    vendor.home_storefront_config = {}
    vendor.allow_direct_calls = False
    vendor.hide_exact_location = True
    # `!` is not a valid bcrypt hash prefix, so verify() can never return True.
    vendor.password_hash = "!closed"

    # The pages the account owned held its handle, so erasing the account is not
    # enough: a stranger re-registering the handle would still collide with a
    # page nobody can reach any more. Retire each page's handle and stop it being
    # listed. The row survives because testimonials, offers and event history
    # point at it — it just stops answering to a name.
    from app.models.business_page import BusinessPage
    for page in (await db.execute(
        select(BusinessPage).where(BusinessPage.owner_vendor_id == vendor.id)
    )).scalars():
        page.handle = f"closed_{uuid.uuid4().hex[:12]}"
        page.handle_changed_at = datetime.utcnow()
        settings = dict(page.settings or {})
        settings["discoverable"] = False
        page.settings = settings

    # Withdraw what would otherwise advertise a business that no longer exists.
    for item in (await db.execute(select(StockItem).where(StockItem.vendor_id == vendor.id))).scalars():
        item.quantity_available = 0
    for claim in (await db.execute(
        select(BusinessClaim).where(BusinessClaim.vendor_id == vendor.id)
    )).scalars():
        claim.status = ClaimStatus.WITHDRAWN

    await db.commit()
    return {
        "closed": True,
        "closed_at": datetime.utcnow().isoformat() + "Z",
        "erased": ["handle", "name", "email", "phone", "location", "description",
                   "categories", "password", "storefront", "claims"],
        "retained": ["trade and custody records", "audit history", "counterparty records"],
        "note": "Your records are kept so the other side of every trade keeps a "
                "valid history. Contact support to request full erasure review.",
    }
