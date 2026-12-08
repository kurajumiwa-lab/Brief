"""Soko — an artist's rate card, licensed for an advert.

Who may do what, in one place, because a licence is an agreement between two
people and neither of them should be able to rewrite the other's side of it:

    propose              the artist, on an advert that is not theirs
    accept / decline     the advertiser only
    withdraw-proposal    the artist, while it is still only a proposal
    request-withdrawal   either party, once the licence is in force
    confirm-withdrawal   the OTHER party — one person cannot end a running campaign
    mark paid            the artist only
    mark disputed        either party
    record results       the advertiser only

A fee is stated in the currency of the artist's rate card and is never
converted. `payment_status` records what the artist says happened; nothing
here moves money.
"""

from __future__ import annotations

from typing import Optional
from uuid import UUID

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notification import NotificationType
from app.models.vendor import Vendor
from app.modules.commercial.models import CampaignLicence, CommercialListing
from app.modules.commercial.service import (
    CommercialError, _iso, _money, _naive_utc, _now, get_listing, notify, record_event,
)


def _role(licence: CampaignLicence, member: Vendor) -> Optional[str]:
    if licence.artist_vendor_id == member.id:
        return "artist"
    if licence.advertiser_vendor_id == member.id:
        return "advertiser"
    return None


def _require_role(licence: CampaignLicence, member: Vendor, wanted: str, action: str) -> str:
    role = _role(licence, member)
    if role is None:
        raise CommercialError("That licence is not yours.", 403)
    if role != wanted:
        raise CommercialError(f"Only the {wanted} can {action}.", 403)
    return role


async def _get(db: AsyncSession, licence_id: UUID) -> CampaignLicence:
    licence = await db.get(CampaignLicence, licence_id)
    if licence is None:
        raise CommercialError("That licence does not exist.", 404)
    return licence


def _listing_brief(listing: Optional[CommercialListing]) -> Optional[dict]:
    if listing is None:
        return None
    return {"id": str(listing.id), "reference": listing.reference, "title": listing.title,
            "status": listing.status, "kind": listing.kind}


async def licence_out(db: AsyncSession, licence: CampaignLicence, viewer: Optional[Vendor] = None) -> dict:
    rows = (await db.execute(
        select(CommercialListing).where(CommercialListing.id.in_(
            [licence.listing_id, licence.rate_card_listing_id]))
    )).scalars().all()
    listings = {row.id: row for row in rows}
    people = {row.id: row for row in (await db.execute(
        select(Vendor.id, Vendor.business_name, Vendor.vendor_handle).where(
            Vendor.id.in_([licence.artist_vendor_id, licence.advertiser_vendor_id]))
    )).all()}
    return {
        "id": str(licence.id),
        "status": licence.status,
        "payment_status": licence.payment_status,
        "duration_start": _iso(licence.duration_start),
        "duration_end": _iso(licence.duration_end),
        "fee_amount": _money(licence.fee_amount),
        "currency": licence.currency,
        "terms": licence.terms,
        "listing": _listing_brief(listings.get(licence.listing_id)),
        "rate_card_listing": _listing_brief(listings.get(licence.rate_card_listing_id)),
        "artist": {"id": str(licence.artist_vendor_id), "name": people[licence.artist_vendor_id].business_name,
                   "handle": people[licence.artist_vendor_id].vendor_handle},
        "advertiser": {"id": str(licence.advertiser_vendor_id),
                       "name": people[licence.advertiser_vendor_id].business_name,
                       "handle": people[licence.advertiser_vendor_id].vendor_handle},
        "withdrawal_requested_by": str(licence.withdrawal_requested_by) if licence.withdrawal_requested_by else None,
        "withdrawal_requested_at": _iso(licence.withdrawal_requested_at),
        "withdrawal_confirmed_at": _iso(licence.withdrawal_confirmed_at),
        "accepted_at": _iso(licence.accepted_at),
        "declined_at": _iso(licence.declined_at),
        "paid_at": _iso(licence.paid_at),
        "disputed_at": _iso(licence.disputed_at),
        "results": dict(licence.results or {}),
        "results_recorded_at": _iso(licence.results_recorded_at),
        "created_at": _iso(licence.created_at),
        "updated_at": _iso(licence.updated_at),
        "viewer_role": _role(licence, viewer) if viewer is not None else None,
    }


async def propose(db: AsyncSession, artist: Vendor, advert: CommercialListing, data) -> CampaignLicence:
    if advert.engine != "advert":
        raise CommercialError("A licence is for an advert. This listing is not one.", 422)
    if advert.status != "active":
        raise CommercialError("Only an active advert can be licensed.", 409)
    if advert.owner_vendor_id == artist.id:
        raise CommercialError("You cannot license your own advert.", 422)

    rate_card = await get_listing(db, data.rate_card_reference)
    if rate_card is None or rate_card.kind != "rate_card":
        raise CommercialError("That rate card does not exist.", 404)
    if rate_card.owner_vendor_id != artist.id:
        raise CommercialError("Only the artist who owns a rate card can offer it.", 403)
    if rate_card.status != "active":
        raise CommercialError("Your rate-card listing is not active, so it cannot be offered.", 409)

    start = _naive_utc(data.duration_start)
    end = _naive_utc(data.duration_end)
    now = _now()
    if end <= start:
        raise CommercialError("The end of the licence must be after its start.", 422)
    if end <= now:
        raise CommercialError("That period has already ended.", 422)

    existing = (await db.execute(
        select(CampaignLicence.id).where(CampaignLicence.listing_id == advert.id,
                                         CampaignLicence.rate_card_listing_id == rate_card.id)
    )).scalars().first()
    if existing is not None:
        raise CommercialError("You have already proposed this rate card for that advert.", 409)

    fee = data.fee_amount if data.fee_amount is not None else rate_card.price_amount
    licence = CampaignLicence(
        listing_id=advert.id,
        rate_card_listing_id=rate_card.id,
        artist_vendor_id=artist.id,
        advertiser_vendor_id=advert.owner_vendor_id,
        status="proposed",
        payment_status="pending",
        duration_start=start,
        duration_end=end,
        fee_amount=fee,
        # The artist's price, in the artist's currency. Never converted.
        currency=rate_card.currency,
        terms=(data.terms or "").strip(),
    )
    db.add(licence)
    await db.flush()
    record_event(db, advert.id, artist.id, "licence_proposed",
                 {"licence_id": str(licence.id), "rate_card_reference": rate_card.reference})
    record_event(db, rate_card.id, artist.id, "licence_proposed",
                 {"licence_id": str(licence.id), "advert_reference": advert.reference})
    notify(db, recipient_id=advert.owner_vendor_id, sender_id=artist.id,
           kind=NotificationType.LICENCE_UPDATE,
           title=f"{artist.business_name} offered a rate card for {advert.reference}",
           body=f"{rate_card.title} — {rate_card.currency} {float(fee):,.0f}" if fee is not None else rate_card.title,
           data={"licence_id": str(licence.id), "listing_reference": advert.reference,
                 "to": f"/l/{advert.reference}"})
    await db.commit()
    await db.refresh(licence)
    return licence


async def accept(db: AsyncSession, member: Vendor, licence_id: UUID) -> CampaignLicence:
    licence = await _get(db, licence_id)
    _require_role(licence, member, "advertiser", "accept a licence")
    if licence.status != "proposed":
        raise CommercialError("Only a proposed licence can be accepted.", 409)
    now = _now()
    licence.status = "active"
    licence.accepted_at = now
    licence.updated_at = now
    record_event(db, licence.listing_id, member.id, "licence_accepted", {"licence_id": str(licence.id)})
    record_event(db, licence.rate_card_listing_id, member.id, "licence_accepted",
                 {"licence_id": str(licence.id)})
    notify(db, recipient_id=licence.artist_vendor_id, sender_id=member.id,
           kind=NotificationType.LICENCE_UPDATE,
           title="Your rate card was accepted",
           body="The licence is in force for the dates you proposed.",
           data={"licence_id": str(licence.id), "to": "/soko/licences"})
    await db.commit()
    await db.refresh(licence)
    return licence


async def decline(db: AsyncSession, member: Vendor, licence_id: UUID) -> CampaignLicence:
    licence = await _get(db, licence_id)
    _require_role(licence, member, "advertiser", "decline a licence")
    if licence.status != "proposed":
        raise CommercialError("Only a proposed licence can be declined.", 409)
    now = _now()
    licence.status = "declined"
    licence.declined_at = now
    licence.updated_at = now
    record_event(db, licence.listing_id, member.id, "licence_declined", {"licence_id": str(licence.id)})
    notify(db, recipient_id=licence.artist_vendor_id, sender_id=member.id,
           kind=NotificationType.LICENCE_UPDATE,
           title="Your rate card was declined",
           body="The advertiser passed on this proposal.",
           data={"licence_id": str(licence.id), "to": "/soko/licences"})
    await db.commit()
    await db.refresh(licence)
    return licence


async def withdraw_proposal(db: AsyncSession, member: Vendor, licence_id: UUID) -> CampaignLicence:
    licence = await _get(db, licence_id)
    _require_role(licence, member, "artist", "withdraw a proposal")
    if licence.status != "proposed":
        raise CommercialError(
            "This is no longer a proposal. A licence in force ends by request and confirmation.", 409,
        )
    now = _now()
    licence.status = "withdrawn"
    licence.withdrawal_confirmed_at = now
    licence.updated_at = now
    record_event(db, licence.listing_id, member.id, "licence_proposal_withdrawn",
                 {"licence_id": str(licence.id)})
    notify(db, recipient_id=licence.advertiser_vendor_id, sender_id=member.id,
           kind=NotificationType.LICENCE_UPDATE,
           title="A rate-card proposal was withdrawn",
           body="The artist took the offer back before you accepted it.",
           data={"licence_id": str(licence.id), "to": "/soko/licences"})
    await db.commit()
    await db.refresh(licence)
    return licence


async def request_withdrawal(db: AsyncSession, member: Vendor, licence_id: UUID) -> CampaignLicence:
    licence = await _get(db, licence_id)
    role = _role(licence, member)
    if role is None:
        raise CommercialError("That licence is not yours.", 403)
    if licence.status != "active":
        raise CommercialError("Only a licence in force can be withdrawn from.", 409)
    now = _now()
    licence.status = "withdrawal_requested"
    licence.withdrawal_requested_by = member.id
    licence.withdrawal_requested_at = now
    licence.updated_at = now
    record_event(db, licence.listing_id, member.id, "licence_withdrawal_requested",
                 {"licence_id": str(licence.id), "by": role})
    other = licence.advertiser_vendor_id if role == "artist" else licence.artist_vendor_id
    notify(db, recipient_id=other, sender_id=member.id, kind=NotificationType.LICENCE_UPDATE,
           title="A licence withdrawal needs your confirmation",
           body=f"The {role} asked to end this licence. It stays in force until you confirm.",
           data={"licence_id": str(licence.id), "to": "/soko/licences"})
    await db.commit()
    await db.refresh(licence)
    return licence


async def confirm_withdrawal(db: AsyncSession, member: Vendor, licence_id: UUID) -> CampaignLicence:
    licence = await _get(db, licence_id)
    if _role(licence, member) is None:
        raise CommercialError("That licence is not yours.", 403)
    if licence.status != "withdrawal_requested":
        raise CommercialError("There is no withdrawal to confirm.", 409)
    if licence.withdrawal_requested_by == member.id:
        raise CommercialError("You asked for this withdrawal. The other party has to confirm it.", 409)
    now = _now()
    licence.status = "withdrawn"
    licence.withdrawal_confirmed_at = now
    licence.updated_at = now
    record_event(db, licence.listing_id, member.id, "licence_withdrawn", {"licence_id": str(licence.id)})
    record_event(db, licence.rate_card_listing_id, member.id, "licence_withdrawn",
                 {"licence_id": str(licence.id)})
    notify(db, recipient_id=licence.withdrawal_requested_by, sender_id=member.id,
           kind=NotificationType.LICENCE_UPDATE,
           title="The licence withdrawal was confirmed",
           body="The licence has ended.",
           data={"licence_id": str(licence.id), "to": "/soko/licences"})
    await db.commit()
    await db.refresh(licence)
    return licence


async def record_payment(db: AsyncSession, member: Vendor, licence_id: UUID, status: str,
                         note: str = "") -> CampaignLicence:
    licence = await _get(db, licence_id)
    role = _role(licence, member)
    if role is None:
        raise CommercialError("That licence is not yours.", 403)
    status = (status or "").strip().lower()
    if status not in ("paid", "disputed"):
        raise CommercialError("status must be paid or disputed", 422)
    if status == "paid" and role != "artist":
        raise CommercialError("Only the artist can say they were paid.", 403)
    if licence.accepted_at is None:
        raise CommercialError("A licence that was never accepted has no payment to record.", 409)
    now = _now()
    licence.payment_status = status
    if status == "paid":
        licence.paid_at = now
    else:
        licence.disputed_at = now
    licence.updated_at = now
    record_event(db, licence.listing_id, member.id, f"payment_{status}",
                 {"licence_id": str(licence.id), "note": (note or "").strip()[:500]})
    other = licence.advertiser_vendor_id if role == "artist" else licence.artist_vendor_id
    notify(db, recipient_id=other, sender_id=member.id, kind=NotificationType.LICENCE_UPDATE,
           title=f"Payment marked {status}",
           body=(note or "").strip()[:160] or f"The {role} marked this licence's payment {status}.",
           data={"licence_id": str(licence.id), "to": "/soko/licences"})
    await db.commit()
    await db.refresh(licence)
    return licence


async def record_results(db: AsyncSession, member: Vendor, licence_id: UUID, results: dict) -> CampaignLicence:
    licence = await _get(db, licence_id)
    _require_role(licence, member, "advertiser", "record what a campaign produced")
    if licence.accepted_at is None:
        raise CommercialError("A licence that was never accepted produced nothing to record.", 409)
    now = _now()
    licence.results = dict(results or {})
    licence.results_recorded_at = now
    licence.updated_at = now
    record_event(db, licence.listing_id, member.id, "results_recorded", {"licence_id": str(licence.id)})
    notify(db, recipient_id=licence.artist_vendor_id, sender_id=member.id,
           kind=NotificationType.LICENCE_UPDATE,
           title="The advertiser recorded your campaign's results",
           body="Open the licence to read what they said it produced.",
           data={"licence_id": str(licence.id), "to": "/soko/licences"})
    await db.commit()
    await db.refresh(licence)
    return licence


async def my_licences(db: AsyncSession, member: Vendor) -> dict:
    rows = (await db.execute(
        select(CampaignLicence).where(
            or_(CampaignLicence.artist_vendor_id == member.id,
                CampaignLicence.advertiser_vendor_id == member.id))
        .order_by(CampaignLicence.created_at.desc()).limit(200)
    )).scalars().all()
    return {"items": [await licence_out(db, licence, member) for licence in rows]}


async def licence_detail(db: AsyncSession, member: Vendor, licence_id: UUID) -> dict:
    licence = await _get(db, licence_id)
    if _role(licence, member) is None:
        raise CommercialError("That licence is not yours.", 403)
    return await licence_out(db, licence, member)


__all__ = [
    "accept", "confirm_withdrawal", "decline", "licence_detail", "licence_out", "my_licences",
    "propose", "record_payment", "record_results", "request_withdrawal", "withdraw_proposal",
]
