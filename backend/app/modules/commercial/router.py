"""HTTP surface for the commercial network.

Two audiences share one prefix, and the split is by route rather than by
trust:

  · **Anyone may read** the open list, an active listing and a shared link.
    Those routes take an OPTIONAL viewer, so a signed-in member sees their own
    drafts and their own point, and a stranger sees an area and never a door.
  · **Everything that writes** depends on `get_current_vendor` itself. Being
    under a public prefix in the gate is not a substitute for that.

    GET  /api/commercial/listings                     the open list
    GET  /api/commercial/listings/{ref}               one listing
    GET  /api/commercial/s/{code}                     a shared link's landing
    GET  /api/commercial/t/{code}                     a tracked link
    POST /api/commercial/listings                     create (draft, or publish)
    PATCH /api/commercial/listings/{ref}              edit
    POST /api/commercial/listings/{ref}/publish|pause|withdraw|sold-out
    POST /api/commercial/listings/{ref}/share         make a tracked link
    POST /api/commercial/shares/{code}/withdraw       take one back
    POST /api/commercial/listings/{ref}/enquiries     ask about it
    POST /api/commercial/enquiries/{id}/respond|convert|close
    POST /api/commercial/listings/{ref}/report        flag it
    POST /api/commercial/listings/{ref}/licences      offer a rate card for it
    POST /api/commercial/licences/{id}/accept|decline|withdraw-proposal
    POST /api/commercial/licences/{id}/request-withdrawal|confirm-withdrawal
    POST /api/commercial/licences/{id}/payment|results
    GET  /api/commercial/listings/mine · /enquiries/mine · /licences/mine
    GET  /api/commercial/licences/{id}
    GET  /api/commercial/listings/{ref}/export · /export      CSV
    GET  /api/commercial/intelligence                 what the market says
    GET  /api/commercial/reports                      operations
    POST /api/commercial/reports/{id}/resolve
    POST /api/commercial/listings/{ref}/sponsor · /verify-price
"""

from __future__ import annotations

import functools
from typing import Annotated, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.vendor import Vendor
from app.modules.commercial import intelligence as intel
from app.modules.commercial.models import CampaignLicence
from app.modules.commercial import licences as lic
from app.modules.commercial import service
from app.modules.commercial.schemas import (
    EnquiryIn, EnquiryReplyIn, LicenceIn, LicencePaymentIn, LicenceResultsIn, ListingIn,
    ListingPatch, ReportIn, ReportResolveIn, ShareIn, SponsorIn,
)
from app.platform.security import oauth2_scheme_optional, vendor_id_from_token
from app.routes.auth import get_current_vendor

router = APIRouter()

Db = Annotated[AsyncSession, Depends(get_db)]
Member = Annotated[Vendor, Depends(get_current_vendor)]


def _route(fn):
    """Turn a rule's refusal into the status it asked for, and nothing else."""
    @functools.wraps(fn)
    async def wrapper(*args, **kwargs):
        try:
            return await fn(*args, **kwargs)
        except service.CommercialError as exc:
            raise HTTPException(exc.status, exc.message) from None
    return wrapper


async def viewer(
    token: Annotated[Optional[str], Depends(oauth2_scheme_optional)],
    db: Db,
) -> Optional[Vendor]:
    """The signed-in member if there is one, and never an error if there is not.

    A public read must not become a 401 because a stale token was attached: an
    unreadable token is simply nobody.
    """
    if not token:
        return None
    vendor_id = vendor_id_from_token(token)
    if vendor_id is None:
        return None
    vendor = await db.get(Vendor, vendor_id)
    if vendor is None or (vendor.vendor_handle or "").startswith("closed_"):
        return None
    return vendor


Viewer = Annotated[Optional[Vendor], Depends(viewer)]


def _base_url(request: Request) -> str:
    scheme = request.headers.get("x-forwarded-proto") or request.url.scheme
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{scheme}://{host}"


def _csv(payload: dict) -> Response:
    return Response(
        content=payload["csv"],
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{payload["filename"]}"'},
    )


# ── public reads ──────────────────────────────────────────────────────────────


@router.get("/listings")
@_route
async def list_listings(
    db: Db,
    viewer: Viewer,
    engine: Optional[str] = None,
    kind: Optional[str] = None,
    country: Optional[str] = None,
    q: Optional[str] = Query(None, max_length=120),
    category: Optional[str] = Query(None, max_length=80),
    currency: Optional[str] = None,
    max_price: Optional[float] = Query(None, ge=0),
    lat: Optional[float] = Query(None, ge=-90, le=90),
    lng: Optional[float] = Query(None, ge=-180, le=180),
    radius_km: Optional[float] = Query(None, gt=0, le=500),
    owner: Optional[str] = Query(None, max_length=100),
    limit: int = Query(24, ge=1, le=100),
    offset: int = Query(0, ge=0, le=100_000),
):
    if (lat is None) != (lng is None):
        raise HTTPException(422, "lat and lng come together")
    await service.expire_due(db)
    return await service.browse(
        db, viewer, engine=engine, kind=kind, country=country, q=q, category=category,
        currency=currency, max_price=max_price, lat=lat, lng=lng, radius_km=radius_km,
        owner=owner, limit=limit, offset=offset,
    )


@router.get("/listings/mine")
@_route
async def my_listings(member: Member, db: Db):
    await service.expire_due(db)
    return await service.my_listings(db, member)


@router.get("/listings/{id_or_reference}")
@_route
async def listing_detail(id_or_reference: str, db: Db, viewer: Viewer):
    await service.expire_due(db)
    listing = await service.require_listing(db, id_or_reference)
    out = await service.detail(db, listing, viewer)
    if viewer is not None and viewer.id == listing.owner_vendor_id:
        # The owner's own agreements, with the role they act in. A proposal is
        # not in `active_licences` — it is exactly what the owner has to act on.
        rows = (await db.execute(
            select(CampaignLicence)
            .where(or_(CampaignLicence.listing_id == listing.id,
                       CampaignLicence.rate_card_listing_id == listing.id))
            .order_by(CampaignLicence.created_at.desc())
        )).scalars().all()
        out["licences"] = [await lic.licence_out(db, row, viewer) for row in rows]
    return out


@router.get("/s/{code}")
@_route
async def open_share(code: str, db: Db):
    return await service.open_share(db, code)


@router.get("/t/{code}")
@_route
async def track_share(code: str, db: Db):
    return await service.track_share(db, code)


# ── the owner's desk ──────────────────────────────────────────────────────────


@router.post("/listings", status_code=201)
@_route
async def create_listing(data: ListingIn, member: Member, db: Db):
    listing = await service.create_listing(db, member, data)
    return {"listing": await service.detail(db, listing, member)}


@router.patch("/listings/{id_or_reference}")
@_route
async def update_listing(id_or_reference: str, data: ListingPatch, member: Member, db: Db):
    listing = await service.require_listing(db, id_or_reference)
    listing = await service.update_listing(db, member, listing, data)
    return {"listing": await service.detail(db, listing, member)}


@router.post("/listings/{id_or_reference}/publish")
@_route
async def publish_listing(id_or_reference: str, member: Member, db: Db):
    listing = await service.require_listing(db, id_or_reference)
    listing = await service.publish(db, member, listing)
    return {"listing": await service.detail(db, listing, member)}


@router.post("/listings/{id_or_reference}/pause")
@_route
async def pause_listing(id_or_reference: str, member: Member, db: Db):
    listing = await service.require_listing(db, id_or_reference)
    listing = await service.pause(db, member, listing)
    return {"listing": await service.detail(db, listing, member)}


@router.post("/listings/{id_or_reference}/withdraw")
@_route
async def withdraw_listing(id_or_reference: str, member: Member, db: Db):
    listing = await service.require_listing(db, id_or_reference)
    listing = await service.withdraw(db, member, listing)
    return {"listing": await service.detail(db, listing, member)}


@router.post("/listings/{id_or_reference}/sold-out")
@_route
async def sell_out_listing(id_or_reference: str, member: Member, db: Db):
    listing = await service.require_listing(db, id_or_reference)
    listing = await service.mark_sold_out(db, member, listing)
    return {"listing": await service.detail(db, listing, member)}


@router.post("/listings/{id_or_reference}/share", status_code=201)
@_route
async def share_listing(id_or_reference: str, data: ShareIn, request: Request,
                        member: Member, db: Db):
    await service.expire_due(db)
    listing = await service.require_listing(db, id_or_reference)
    return await service.create_share(db, member, listing, data.channel, data.material_title,
                                      _base_url(request))


@router.post("/shares/{code}/withdraw")
@_route
async def withdraw_share(code: str, member: Member, db: Db):
    return await service.withdraw_share(db, member, code)


# ── enquiries ─────────────────────────────────────────────────────────────────


@router.post("/listings/{id_or_reference}/enquiries", status_code=201)
@_route
async def enquire(id_or_reference: str, data: EnquiryIn, member: Member, db: Db):
    await service.expire_due(db)
    listing = await service.require_listing(db, id_or_reference)
    enquiry = await service.enquire(db, member, listing, data)
    return {"enquiry": await service.enquiry_out(db, enquiry, member)}


@router.get("/enquiries/mine")
@_route
async def my_enquiries(member: Member, db: Db):
    await service.expire_due(db)
    return await service.my_enquiries(db, member)


@router.post("/enquiries/{enquiry_id}/respond")
@_route
async def respond(enquiry_id: UUID, data: EnquiryReplyIn, member: Member, db: Db):
    enquiry = await service.respond_to_enquiry(db, member, enquiry_id, data.reply)
    return {"enquiry": await service.enquiry_out(db, enquiry, member)}


@router.post("/enquiries/{enquiry_id}/convert")
@_route
async def convert(enquiry_id: UUID, member: Member, db: Db):
    enquiry = await service.convert_enquiry(db, member, enquiry_id)
    return {"enquiry": await service.enquiry_out(db, enquiry, member)}


@router.post("/enquiries/{enquiry_id}/close")
@_route
async def close(enquiry_id: UUID, member: Member, db: Db):
    enquiry = await service.close_enquiry(db, member, enquiry_id)
    return {"enquiry": await service.enquiry_out(db, enquiry, member)}


# ── reports ───────────────────────────────────────────────────────────────────


@router.post("/listings/{id_or_reference}/report", status_code=201)
@_route
async def report(id_or_reference: str, data: ReportIn, member: Member, db: Db):
    listing = await service.require_listing(db, id_or_reference)
    report_row = await service.report_listing(db, member, listing, data)
    return {"report": service.report_out(report_row)}


@router.get("/reports")
@_route
async def open_reports(member: Member, db: Db):
    return await service.open_reports(db, member)


@router.post("/reports/{report_id}/resolve")
@_route
async def resolve_report(report_id: UUID, data: ReportResolveIn, member: Member, db: Db):
    return await service.resolve_report(db, member, report_id, data)


# ── licences ──────────────────────────────────────────────────────────────────


@router.post("/listings/{id_or_reference}/licences", status_code=201)
@_route
async def propose_licence(id_or_reference: str, data: LicenceIn, member: Member, db: Db):
    await service.expire_due(db)
    advert = await service.require_listing(db, id_or_reference)
    licence = await lic.propose(db, member, advert, data)
    return {"licence": await lic.licence_out(db, licence, member)}


@router.get("/licences/mine")
@_route
async def my_licences(member: Member, db: Db):
    await service.expire_due(db)
    return await lic.my_licences(db, member)


@router.get("/licences/{licence_id}")
@_route
async def licence_detail(licence_id: UUID, member: Member, db: Db):
    await service.expire_due(db)
    return {"licence": await lic.licence_detail(db, member, licence_id)}


@router.post("/licences/{licence_id}/accept")
@_route
async def accept_licence(licence_id: UUID, member: Member, db: Db):
    licence = await lic.accept(db, member, licence_id)
    return {"licence": await lic.licence_out(db, licence, member)}


@router.post("/licences/{licence_id}/decline")
@_route
async def decline_licence(licence_id: UUID, member: Member, db: Db):
    licence = await lic.decline(db, member, licence_id)
    return {"licence": await lic.licence_out(db, licence, member)}


@router.post("/licences/{licence_id}/withdraw-proposal")
@_route
async def withdraw_proposal(licence_id: UUID, member: Member, db: Db):
    licence = await lic.withdraw_proposal(db, member, licence_id)
    return {"licence": await lic.licence_out(db, licence, member)}


@router.post("/licences/{licence_id}/request-withdrawal")
@_route
async def request_withdrawal(licence_id: UUID, member: Member, db: Db):
    licence = await lic.request_withdrawal(db, member, licence_id)
    return {"licence": await lic.licence_out(db, licence, member)}


@router.post("/licences/{licence_id}/confirm-withdrawal")
@_route
async def confirm_withdrawal(licence_id: UUID, member: Member, db: Db):
    licence = await lic.confirm_withdrawal(db, member, licence_id)
    return {"licence": await lic.licence_out(db, licence, member)}


@router.post("/licences/{licence_id}/payment")
@_route
async def record_payment(licence_id: UUID, data: LicencePaymentIn, member: Member, db: Db):
    licence = await lic.record_payment(db, member, licence_id, data.status, data.note)
    return {"licence": await lic.licence_out(db, licence, member)}


@router.post("/licences/{licence_id}/results")
@_route
async def record_results(licence_id: UUID, data: LicenceResultsIn, member: Member, db: Db):
    licence = await lic.record_results(db, member, licence_id, data.results)
    return {"licence": await lic.licence_out(db, licence, member)}


# ── exports, intelligence, operations ─────────────────────────────────────────


@router.get("/listings/{id_or_reference}/export")
@_route
async def export_listing(id_or_reference: str, member: Member, db: Db):
    listing = await service.require_listing(db, id_or_reference)
    return _csv(await service.export_listing(db, member, listing))


@router.get("/export")
@_route
async def export_everything(member: Member, db: Db):
    return _csv(await service.export_all(db, member))


@router.get("/intelligence")
@_route
async def market_intelligence(
    member: Member, db: Db,
    region: Optional[str] = Query(None, max_length=100),
    category: Optional[str] = Query(None, max_length=80),
    country: Optional[str] = None,
    window_days: int = Query(7, ge=1, le=90),
):
    await service.expire_due(db)
    return await intel.intelligence(db, member, region=region, category=category,
                                    country=country, window_days=window_days)


@router.post("/listings/{id_or_reference}/sponsor")
@_route
async def sponsor_listing(id_or_reference: str, data: SponsorIn, member: Member, db: Db):
    listing = await service.require_listing(db, id_or_reference)
    listing = await service.sponsor(db, member, listing, data.days)
    return {"listing": await service.detail(db, listing, member)}


@router.post("/listings/{id_or_reference}/verify-price")
@_route
async def verify_listing_price(id_or_reference: str, member: Member, db: Db):
    listing = await service.require_listing(db, id_or_reference)
    listing = await service.verify_price(db, member, listing)
    return {"listing": await service.detail(db, listing, member)}
