"""Assisted onboarding — the doorway module (docs/assisted-onboarding.md).

Public by design where a trader is concerned: submitting a business presence,
seeing a pending page, previewing a claim link and reporting a wrongful claim
must all work without an account — "a trader should not need digital expertise
to become digitally visible". Claiming itself needs the ordinary account,
because ownership must attach to someone. The verifier desk (disputes) is
gated the same way the standing passport gates its own.
"""

import uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.business_presence import BusinessPresence, PresenceDispute
from app.models.vendor import Vendor
from app.modules.onboarding import service

router = APIRouter()


from fastapi import Request  # noqa: E402


async def helper_vendor(request: Request, db: AsyncSession = Depends(get_db)) -> Optional[Vendor]:
    auth = request.headers.get("authorization", "")
    if not auth.lower().startswith("bearer "):
        return None
    from app.routes.auth import vendor_id_from_token
    vendor_id = vendor_id_from_token(auth.split(" ", 1)[1].strip())
    if vendor_id is None:
        return None
    vendor = await db.get(Vendor, vendor_id)
    if vendor is None or (vendor.vendor_handle or "").startswith("closed_"):
        return None
    return vendor


class PresenceSubmit(BaseModel):
    trading_name: str = Field(min_length=2, max_length=200)
    contact_name: str = Field(min_length=2, max_length=160)
    contact_phone: str = Field(min_length=7, max_length=30)
    area: Optional[str] = Field(default=None, max_length=240)
    category: Optional[str] = Field(default=None, max_length=100)
    description: Optional[str] = Field(default=None, max_length=2000)
    photo_url: Optional[str] = Field(default=None, max_length=500)
    consent: bool
    confirm_new: bool = False


class DisputeSubmit(BaseModel):
    reporter_name: str = Field(min_length=2, max_length=160)
    reporter_contact: str = Field(min_length=4, max_length=160)
    reason: str = Field(min_length=4, max_length=2000)


class DisputeResolve(BaseModel):
    accept: bool
    note: Optional[str] = Field(default=None, max_length=2000)


@router.post("/presences", status_code=201)
async def submit_presence(body: PresenceSubmit, helper: Optional[Vendor] = Depends(helper_vendor),
                          db: AsyncSession = Depends(get_db)):
    """Add a business — the minimal honest submission. Five facts, consent,
    and the duplicate check that CLAIMS instead of duplicating. No account
    needed; a signed-in helper is attributed by name and role."""
    if not body.consent:
        raise HTTPException(422, "Consent is required: the person named must have agreed to be listed and contacted.")
    trading_name = body.trading_name.strip()
    if len(trading_name) < 2:
        raise HTTPException(422, "The trading name is the one thing we cannot do without.")

    if not body.confirm_new:
        duplicates = await service.find_duplicates(
            db, trading_name=trading_name, area=body.area, contact_phone=body.contact_phone)
        if duplicates:
            # Not an error — a door. "Is this your business? Claim it instead."
            raise HTTPException(409, detail={
                "message": "This business may already be here. Claim the existing page instead of adding a duplicate — or confirm this is a different business.",
                "duplicates": duplicates,
            })

    presence, raw_token = await service.submit_presence(
        db, trading_name=trading_name, contact_name=body.contact_name,
        contact_phone=body.contact_phone, area=body.area, category=body.category,
        description=body.description, photo_url=body.photo_url, helper=helper)
    await db.commit()

    card = service.public_presence_card(presence)
    return {
        "presence": card,
        "share_url": f"/page/{presence.handle}",
        # Shown exactly once, to whoever submitted, to hand to the owner.
        "claim_token": raw_token,
        "claim_url": f"/claim/{raw_token}",
        "helper_role": presence.helper_role,
        "consent_text": service.CONSENT_SENTENCE,
    }


@router.post("/photo")
async def upload_presence_photo(file: UploadFile = File(...)):
    """One photograph of the shop or the goods — public, image-only, small.
    Part of the minimal submission, so it cannot require an account."""
    from app.services.images import UnsupportedImage, prepare_image
    from app.services.storage import StorageError, public_media_type, storage

    ceiling = 2 * 1024 * 1024
    data = await file.read()
    if not data:
        raise HTTPException(400, "Empty file")
    if len(data) > ceiling:
        raise HTTPException(413, "The photograph must be 2 MB or smaller")
    try:
        data, name, content_type = prepare_image(data, file.filename or "shop.jpg",
                                                 file.content_type or "image/jpeg", max_bytes=ceiling)
        if not (content_type or "").startswith("image/"):
            raise HTTPException(400, "A photograph, please — images only")
        name, content_type = public_media_type(name, content_type)
        url = await storage.upload_public(data, name, content_type)
    except UnsupportedImage as exc:
        raise HTTPException(400, str(exc))
    except HTTPException:
        raise HTTPException(400, "A photograph, please — images only")
    except StorageError as exc:
        raise HTTPException(503, str(exc))
    except Exception as exc:  # noqa: BLE001 — same honesty as the editions upload
        raise HTTPException(503, f"Storage unavailable: {type(exc).__name__}")
    return {"url": url}


@router.get("/presences/{handle}/journey")
async def presence_journey(handle: str, db: AsyncSession = Depends(get_db)):
    """The journey, visible and honest — timestamps, never contact details."""
    card = await service.presence_card_by_handle(db, handle)
    if card is None:
        raise HTTPException(404, "No business presence at this address")
    return {"handle": card["handle"], "journey": card["journey"],
            "disputed": card["disputed"], "claim_available": card["claim_available"]}


@router.get("/claim/{token}")
async def preview_claim(token: str, db: AsyncSession = Depends(get_db)):
    """What this claim link is about — so the trader sees their own shop's
    name before being asked for anything."""
    presence = (await db.execute(
        select(BusinessPresence).where(BusinessPresence.claim_token_hash == service.hash_token(token))
    )).scalar_one_or_none()
    if presence is None:
        raise HTTPException(404, "This claim link is not valid. Ask whoever added the business for a fresh one.")
    return {
        "presence": service.public_presence_card(presence),
        "claimable": presence.status == "submitted" and not presence.claim_paused,
        "reason": (None if presence.status == "submitted" and not presence.claim_paused
                   else ("Already claimed." if presence.status == "claimed"
                         else "Ownership is being reviewed — claiming is paused.")),
    }


from app.routes.auth import get_current_vendor  # noqa: E402


@router.post("/claim/{token}")
async def confirm_claim(token: str, claimer: Vendor = Depends(get_current_vendor),
                        db: AsyncSession = Depends(get_db)):
    """Claim the business — signed in with the ordinary account. The presence
    converges into a real business page: same handle, same URL, listed, and
    the trader's to grow. Something becomes possible immediately."""
    presence, error = await service.claim_presence(db, raw_token=token, claimer=claimer)
    if presence is None:
        raise HTTPException(409 if "already" in (error or "").lower() or "paused" in (error or "").lower() else 404, error)
    await db.commit()
    return {
        "claimed": True,
        "handle": presence.handle,
        "share_url": f"/page/{presence.handle}",
        "journey": service.journey_of(presence),
        "verification_basis": presence.verification_basis,
        # The three layers, as doors that already exist — nothing rebuilt.
        "next_steps": [
            {"key": "share", "label": "Share your page", "to": f"/page/{presence.handle}",
             "layer": "presence"},
            {"key": "shelf", "label": "Add what you sell", "to": "/stock-room",
             "layer": "participation"},
            {"key": "network", "label": "See what businesses near you are trading", "to": "/explore",
             "layer": "relationships"},
            {"key": "invite", "label": "Bring another business with you", "to": "/add-business",
             "layer": "relationships"},
        ],
        "note": "Your contact details stay private until you choose to show them. Nothing here costs anything, ever.",
    }


@router.post("/presences/{handle}/dispute", status_code=201)
async def dispute_presence(handle: str, body: DisputeSubmit, db: AsyncSession = Depends(get_db)):
    """"This is my business" — public, recorded, and honest on the page:
    an open dispute pauses claiming until a human at the verifier desk
    looks at it."""
    presence = (await db.execute(
        select(BusinessPresence).where(BusinessPresence.handle == handle)
    )).scalar_one_or_none()
    if presence is None or presence.status == "withdrawn":
        raise HTTPException(404, "No business presence at this address")
    await service.open_dispute(db, presence, reporter_name=body.reporter_name,
                               reporter_contact=body.reporter_contact, reason=body.reason)
    await db.commit()
    return {"recorded": True,
            "note": "Your report is recorded and the page now says ownership is under review. Nothing was deleted."}


@router.get("/assisted/mine")
async def assisted_mine(helper: Vendor = Depends(get_current_vendor), db: AsyncSession = Depends(get_db)):
    """The businesses this member has helped bring in — each with its real
    journey state. Onboarding as participation, measured, not gamified."""
    rows = (await db.execute(
        select(BusinessPresence).where(BusinessPresence.submitted_by_vendor_id == helper.id)
        .order_by(BusinessPresence.created_at.desc()).limit(100)
    )).scalars().all()
    return {
        "helper_role": await service.helper_role_for(db, helper),
        "businesses": [
            {"handle": p.handle, "name": p.trading_name, "area": p.area,
             "share_url": f"/page/{p.handle}", "status": p.status,
             "helper_role": p.helper_role, "journey": service.journey_of(p)}
            for p in rows
        ],
    }


def _require_verifier():
    """The same gate the standing passport uses: a role is a setting
    (VERIFIER_HANDLES), never a database grant a bug could hand out."""
    from app.config import settings

    async def dependency(vendor: Vendor = Depends(get_current_vendor)) -> Vendor:
        if not settings.is_verifier(vendor.vendor_handle):
            raise HTTPException(403, "Dispute resolution is not available to this account")
        return vendor

    return dependency


@router.get("/disputes/queue")
async def dispute_queue(verifier: Vendor = Depends(_require_verifier()),
                        db: AsyncSession = Depends(get_db)):
    """The verifier desk's open disputes — named humans, like the passport."""
    rows = (await db.execute(
        select(PresenceDispute).where(PresenceDispute.status == "open")
        .order_by(PresenceDispute.created_at.asc()).limit(100)
    )).scalars().all()
    out = []
    for dispute in rows:
        presence = await db.get(BusinessPresence, dispute.presence_id)
        out.append({
            "id": str(dispute.id), "handle": presence.handle if presence else None,
            "trading_name": presence.trading_name if presence else None,
            "reporter_name": dispute.reporter_name, "reason": dispute.reason,
            "created_at": dispute.created_at.isoformat() if dispute.created_at else None,
        })
    return {"disputes": out}


@router.post("/disputes/{dispute_id}/resolve")
async def resolve(dispute_id: uuid.UUID, body: DisputeResolve,
                  verifier: Vendor = Depends(_require_verifier()),
                  db: AsyncSession = Depends(get_db)):
    dispute = await db.get(PresenceDispute, dispute_id)
    if dispute is None:
        raise HTTPException(404, "No such dispute")
    if dispute.status != "open":
        raise HTTPException(409, "This dispute has already been resolved")
    await service.resolve_dispute(db, dispute, resolver_handle=verifier.vendor_handle,
                                  accept=body.accept, note=body.note)
    await db.commit()
    return {"resolved": True, "status": dispute.status,
            "note": "The record keeps this resolution forever — history is never rewritten."}
