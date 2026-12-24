"""Assisted onboarding — bring the business in; don't make it do all the work.

THE JOURNEY (2026-12-24, docs/assisted-onboarding.md):

    Discover → Submit → Claim → Verify → Publish → Participate → Trade → Refer

Every step already has a shipped home in this product; this module is the
doorway that connects them and the record that makes the journey visible,
understandable and measurable. What it deliberately is NOT:

  · not a second directory — a presence converges into the existing
    business_pages record at claim, same handle, same URL, forever;
  · not a competing registration — the claimer uses the ordinary account;
  · not a data harvest — contact details are stored only to deliver the
    claim, are never published, and cannot be stored without consent;
  · not a paywall — every step here is free, permanently.

The first experience leaves a trader with something tangible: a business
presence they can share (the pending page), a shelf they can populate (the
real page their claim creates), and a network they can begin using (runs,
expo, the collective — linked, not rebuilt).
"""

import hashlib
import re
import secrets
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.business_page import BusinessPage
from app.models.business_presence import BusinessPresence, PresenceDispute
from app.models.vendor import Vendor


CONSENT_VERSION = "2026-12-presence-v1"

CONSENT_SENTENCE = (
    "The person named above has agreed to be listed on Wasta and to be "
    "contacted about this business page. Their contact details are never "
    "shown publicly."
)

#: What the claim link proves, in the words the API will always use.
VERIFICATION_BASIS = "claim_link"


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def new_claim_token() -> tuple[str, str]:
    """(raw, hash) — the raw token exists in exactly one response, once."""
    raw = secrets.token_urlsafe(24)
    return raw, hash_token(raw)


def slugify(trading_name: str, area: str | None) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", (trading_name or "").lower()).strip("-")
    base = re.sub(r"-+", "-", base)[:60].strip("-") or "business"
    if area:
        tail = re.sub(r"[^a-z0-9]+", "-", area.split(",")[-1].lower()).strip("-")[:24].strip("-")
        if tail and tail not in base:
            base = f"{base}-{tail}"
    return base[:100]


async def handle_taken(db: AsyncSession, handle: str) -> bool:
    page = (await db.execute(select(BusinessPage.id).where(BusinessPage.handle == handle))).first()
    if page:
        return True
    presence = (await db.execute(select(BusinessPresence.id).where(BusinessPresence.handle == handle))).first()
    return bool(presence)


async def reserve_handle(db: AsyncSession, trading_name: str, area: str | None) -> str:
    base = slugify(trading_name, area)
    candidate = base
    n = 1
    while await handle_taken(db, candidate):
        n += 1
        candidate = f"{base}-{n}"[:110]
    return candidate


def _norm(value: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (value or "").lower()).strip()


def _norm_phone(value: str | None) -> str:
    digits = re.sub(r"\D", "", value or "")
    return digits[-9:] if len(digits) >= 9 else digits


async def find_duplicates(db: AsyncSession, *, trading_name: str, area: str | None,
                          contact_phone: str | None) -> list[dict]:
    """Honest duplicate detection, in the Google sense: before a second
    record is born, show the ones that may already be this business — so the
    trader claims instead of duplicating. Never auto-merges: a suggestion,
    and the person decides."""
    name_n = _norm(trading_name)
    phone_n = _norm_phone(contact_phone)
    out: list[dict] = []

    pages = (await db.execute(
        select(BusinessPage).where(BusinessPage.status != "draft").limit(400)
    )).scalars().all()
    for page in pages:
        same_name = _norm(page.name) == name_n and name_n
        same_phone = phone_n and _norm_phone(page.phone) == phone_n
        if same_name or same_phone:
            out.append({
                "kind": "page", "handle": page.handle, "name": page.name,
                "area": page.location, "url": f"/page/{page.handle}",
                "hint": "A business page with this name already exists.",
            })

    presences = (await db.execute(
        select(BusinessPresence).where(BusinessPresence.status != "withdrawn").limit(400)
    )).scalars().all()
    for presence in presences:
        same_name = _norm(presence.trading_name) == name_n and name_n
        same_phone = phone_n and _norm_phone(presence.contact_phone) == phone_n
        if same_name or same_phone:
            out.append({
                "kind": "presence", "handle": presence.handle, "name": presence.trading_name,
                "area": presence.area, "url": f"/page/{presence.handle}",
                "hint": "This business has already been submitted — it may be waiting for you to claim it.",
            })
    return out[:5]


async def helper_role_for(db: AsyncSession, vendor: Optional[Vendor]) -> str:
    """Resolved from real records, never self-declared: patron (the patrons
    table), organiser (has organised an event or a collective), field_rep (a
    member whose membership the platform has verified), member. No account →
    self. The word 'authorised' here always names an observable fact."""
    if vendor is None:
        return "self"
    from app.models.collective import CollectiveSourcingRequest
    from app.models.events import Event
    from app.models.vendor_list import Patron
    from app.modules.membership.models import MemberProfile

    patron = (await db.execute(select(Patron.id).where(Patron.vendor_id == vendor.id))).first()
    if patron:
        return "patron"
    organised = (await db.execute(select(Event.id).where(Event.organizer_id == vendor.id).limit(1))).first() \
        or (await db.execute(select(CollectiveSourcingRequest.id).where(
            CollectiveSourcingRequest.organizer_vendor_id == vendor.id).limit(1))).first()
    if organised:
        return "organiser"
    member = (await db.execute(select(MemberProfile).where(MemberProfile.vendor_id == vendor.id))).scalar_one_or_none()
    if member is not None and member.verification_status == "verified":
        return "field_rep"
    return "member"


def journey_of(presence: BusinessPresence) -> dict:
    """The journey, as the facts it actually is. Timestamps, not adjectives."""
    steps = [
        {"key": "submitted", "label": "Presence created", "at": presence.submitted_at.isoformat() if presence.submitted_at else None},
        {"key": "claimed", "label": "Claimed by its owner", "at": presence.claimed_at.isoformat() if presence.claimed_at else None},
        {"key": "verified", "label": "Ownership verified", "at": presence.verified_at.isoformat() if presence.verified_at else None,
         "basis": presence.verification_basis},
        {"key": "published", "label": "Page listed", "at": presence.published_at.isoformat() if presence.published_at else None},
    ]
    return {"steps": steps, "status": presence.status, "claim_paused": bool(presence.claim_paused)}


def public_presence_card(presence: BusinessPresence, *, open_dispute: bool = False) -> dict:
    """What a stranger may see of a pending presence. NEVER the contact
    name, the phone, or any claim material — private by construction."""
    return {
        "pending": presence.status == "submitted",
        "handle": presence.handle,
        "name": presence.trading_name,
        "category": presence.category,
        "area": presence.area,
        "description": presence.description,
        "cover_url": presence.photo_url,
        "status": presence.status,
        "disputed": open_dispute or bool(presence.claim_paused),
        "claim_available": presence.status == "submitted" and not presence.claim_paused,
        "journey": journey_of(presence),
        # The same key names the real page card uses, so one renderer can
        # draw both without learning a second vocabulary.
        "phone": None, "whatsapp": None, "location": presence.area,
        "tagline": None, "hours": [], "gallery": [], "logo_url": None,
        "offerings": [], "badges": [],
    }


async def presence_card_by_handle(db: AsyncSession, handle: str) -> Optional[dict]:
    """The fallback the public /page/{handle} read uses when no real page
    exists yet — one URL, stable through the whole journey."""
    presence = (await db.execute(
        select(BusinessPresence).where(BusinessPresence.handle == handle)
    )).scalar_one_or_none()
    if presence is None or presence.status == "withdrawn":
        return None
    open_dispute = (await db.execute(
        select(PresenceDispute.id).where(
            PresenceDispute.presence_id == presence.id,
            PresenceDispute.status == "open",
        ).limit(1)
    )).first() is not None
    return public_presence_card(presence, open_dispute=open_dispute)


async def submit_presence(db: AsyncSession, *, trading_name: str, contact_name: str,
                          contact_phone: str, area: str | None, category: str | None,
                          description: str | None, photo_url: str | None,
                          helper: Optional[Vendor]) -> tuple[BusinessPresence, str]:
    raw_token, token_hash = new_claim_token()
    handle = await reserve_handle(db, trading_name, area)
    now = datetime.utcnow()
    presence = BusinessPresence(
        handle=handle,
        trading_name=trading_name.strip(),
        category=(category or "").strip() or None,
        area=(area or "").strip() or None,
        description=(description or "").strip() or None,
        photo_url=(photo_url or "").strip() or None,
        contact_name=contact_name.strip(),
        contact_phone=contact_phone.strip(),
        consent_at=now,
        consent_version=CONSENT_VERSION,
        status="submitted",
        submitted_by_vendor_id=helper.id if helper else None,
        helper_role=await helper_role_for(db, helper),
        claim_token_hash=token_hash,
        submitted_at=now,
    )
    db.add(presence)
    await db.flush()
    return presence, raw_token


async def claim_presence(db: AsyncSession, *, raw_token: str, claimer: Vendor) -> tuple[Optional[BusinessPresence], Optional[str]]:
    """The claim — the moment the staging record converges into the real
    product. Returns (presence, error). On success a REAL business page is
    born under the claimer's account with the SAME handle the pending link
    already uses: nothing disconnected, nothing renamed."""
    token_hash = hash_token(raw_token)
    presence = (await db.execute(
        select(BusinessPresence).where(BusinessPresence.claim_token_hash == token_hash)
    )).scalar_one_or_none()
    if presence is None:
        return None, "This claim link is not valid. Ask whoever added the business to send you a fresh one."
    if presence.status == "claimed":
        return None, "This business has already been claimed. If that was not you, use the report link on its page."
    if presence.status == "withdrawn":
        return None, "This presence was withdrawn. You can add the business again, free, from the Add a business page."
    if presence.claim_paused:
        return None, "Ownership of this business is being reviewed, so claiming is paused. The review will not take forever, and the page says so honestly."

    now = datetime.utcnow()
    # The real page, in the existing system — owner-managed, listed, same URL.
    page = BusinessPage(
        owner_vendor_id=claimer.id,
        handle=presence.handle,
        name=presence.trading_name,
        category=presence.category,
        categories=[presence.category] if presence.category else [],
        description=presence.description,
        location=presence.area,
        # The contact the submitter gave us was for delivering the claim, not
        # for publication. The owner adds public contact details themselves,
        # when they are ready — tomorrow's work is never done today.
        phone=None,
        settings={"preset": "service", "discoverable": True,
                  "claimed_from": "assisted_presence",
                  "sections": {"offers": True, "hours": True, "credentials": True}},
        is_primary=False,
        status="published",
        published_at=now,
    )
    if presence.photo_url:
        page.cover_url = presence.photo_url
    db.add(page)
    await db.flush()

    presence.status = "claimed"
    presence.claimed_by_vendor_id = claimer.id
    presence.claimed_at = now
    # The link was handed to the person who controls the business — its
    # possession IS the ownership check, and the record says exactly that.
    presence.verified_at = now
    presence.verification_basis = VERIFICATION_BASIS
    presence.published_at = now
    presence.page_id = page.id
    await db.flush()
    return presence, None


async def open_dispute(db: AsyncSession, presence: BusinessPresence, *,
                       reporter_name: str, reporter_contact: str, reason: str) -> PresenceDispute:
    dispute = PresenceDispute(
        presence_id=presence.id,
        reporter_name=reporter_name.strip(),
        reporter_contact=reporter_contact.strip(),
        reason=reason.strip(),
    )
    db.add(dispute)
    if presence.disputed_at is None:
        presence.disputed_at = datetime.utcnow()
    presence.claim_paused = True
    await db.flush()
    return dispute


async def resolve_dispute(db: AsyncSession, dispute: PresenceDispute, *, resolver_handle: str,
                          accept: bool, note: str | None) -> PresenceDispute:
    dispute.status = "resolved" if accept else "rejected"
    dispute.resolution_note = (note or "").strip() or None
    dispute.resolved_by = resolver_handle
    dispute.resolved_at = datetime.utcnow()
    presence = await db.get(BusinessPresence, dispute.presence_id)
    if presence is not None:
        remaining = (await db.execute(
            select(PresenceDispute.id).where(
                PresenceDispute.presence_id == presence.id,
                PresenceDispute.status == "open",
            ).limit(1)
        )).first()
        presence.claim_paused = remaining is not None
    await db.flush()
    return dispute
