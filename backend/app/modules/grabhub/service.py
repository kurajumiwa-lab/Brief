"""Attribution for a merchant's own counter book, not independent proof of payment."""

import secrets
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import and_, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import aliased

from app.models.vendor import Vendor, VendorRole
from app.modules.grabhub.models import GrabLink as Link
from app.modules.grabhub.models import GrabOffer as Offer
from app.modules.grabhub.models import GrabResult as Result
from app.modules.grabhub.models import utc_now
from app.modules.outside.models import OutsideContentReport as Block
from app.services.discovery_visibility import discoverable
from app.services.member_blocks import blocked_ids


def trading(person):
    return and_(
        person.current_role != VendorRole.DORMANT,
        person.fraud_suspended_at.is_(None),
        ~person.vendor_handle.startswith('closed_', autoescape=True),
    )


def require_trading(person):
    if person.current_role == VendorRole.DORMANT or person.fraud_suspended_at:
        raise HTTPException(403, 'An active trading account is required')


def result_count(condition, *, net=False):
    stmt = select(func.count(Result.id)).where(condition)
    if net:
        stmt = stmt.where(Result.reversed_at.is_(None))
    return stmt.correlate_except(Result).scalar_subquery()


def room_left():
    # Lifetime cap: reversing an order cannot enlarge the promised reward budget.
    return result_count(Result.offer_id == Offer.id) < Offer.places


def listed_now():
    return and_(Offer.closed_at.is_(None), Offer.expires_at > utc_now(), room_left())


def paired():
    """A personal share link stops working if its issuer and merchant block each other."""
    return (
        ~select(Block.id)
        .where(
            Block.is_block.is_(True),
            or_(
                and_(
                    Block.reporter_vendor_id == Offer.merchant_id, Block.target_vendor_id == Link.partner_id
                ),
                and_(
                    Block.target_vendor_id == Offer.merchant_id, Block.reporter_vendor_id == Link.partner_id
                ),
            ),
        )
        .correlate_except(Block)
        .exists()
    )


def terms(o, name):
    # Allowlist shared terms. No automatic profile location/contact, shop-book
    # numbers, performance totals or private creator data on a walk-in card.
    return {
        'merchant': name,
        'title': o.title,
        'area': o.area,
        'instructions': o.instructions,
        'goal': o.goal,
        'price_kes': o.price_kes,
        'reward_kes': o.reward_kes,
        'expires_at': o.expires_at.isoformat() + 'Z',
    }


def totals(o, count):
    return {
        'paid_orders': count,
        'new_customers': count if o.goal == 'new_customer' else 0,
        'sales_kes': count * o.price_kes,
        'referral_cost_kes': count * o.reward_kes,
    }


def status(o, count):
    if o.closed_at:
        return 'closed'
    if o.expires_at <= utc_now():
        return 'expired'
    return 'full' if count >= o.places else 'open'


def link_out(link):
    return {'code': link.code, 'path': '/grabhub/r/' + link.code, 'retired': link.retired_at is not None}


async def offers(db, actor, view, area, offset, limit):
    n = result_count(Result.offer_id == Offer.id)
    stmt = select(Offer, Vendor.business_name, n).join(Vendor, Vendor.id == Offer.merchant_id)
    if view == 'mine':
        stmt = stmt.where(Offer.merchant_id == actor.id).add_columns(
            result_count(Result.offer_id == Offer.id, net=True)
        )
    elif view == 'shared':
        stmt = (
            stmt.join(Link, Link.offer_id == Offer.id)
            .where(Link.partner_id == actor.id)
            .add_columns(Link, result_count(Result.code == Link.code, net=True), trading(Vendor) & paired())
        )
    else:
        require_trading(actor)
        stmt = stmt.where(
            listed_now(),
            discoverable(Vendor),
            trading(Vendor),
            Offer.merchant_id != actor.id,
            Offer.merchant_id.not_in(blocked_ids(actor.id)),
            ~select(Link.code)
            .where(Link.offer_id == Offer.id, Link.partner_id == actor.id, Link.retired_at.is_not(None))
            .exists(),
        )
    if area:
        stmt = stmt.where(Offer.area.icontains(area.strip(), autoescape=True))
    rows = (
        await db.execute(stmt.order_by(Offer.created_at.desc(), Offer.id).offset(offset).limit(limit + 1))
    ).all()
    items = []
    for o, name, count, *extra in rows[:limit]:
        item = dict(terms(o, name), id=str(o.id), status=status(o, count), places=o.places)
        if view == 'mine':
            item['totals'] = totals(o, extra[0])
        if view == 'shared':
            link, personal, pair_allowed = extra
            item.update(link=link_out(link), totals=totals(o, personal))
            if (
                link.retired_at
                or not pair_allowed
                or actor.fraud_suspended_at
                or actor.current_role == VendorRole.DORMANT
            ):
                item['status'] = 'inactive'
        items.append(item)
    return {'items': items, 'next_offset': offset + limit if len(rows) > limit else None}


async def publish(db, actor, body):
    require_trading(actor)
    offer = Offer(
        merchant_id=actor.id,
        **body.model_dump(exclude={'days'}),
        expires_at=utc_now() + timedelta(days=body.days),
    )
    db.add(offer)
    await db.commit()
    return {'id': str(offer.id)}


async def owned(db, actor, oid, *, lock=False):
    stmt = select(Offer).where(Offer.id == oid, Offer.merchant_id == actor.id)
    if lock:
        stmt = stmt.with_for_update()
    offer = await db.scalar(stmt)
    if not offer:
        raise HTTPException(404, 'Offer not found')
    return offer


async def issue_link(db, actor, oid):
    require_trading(actor)
    offer = await db.scalar(
        select(Offer)
        .join(Vendor, Vendor.id == Offer.merchant_id)
        .where(
            Offer.id == oid,
            trading(Vendor),
            discoverable(Vendor),
            Offer.merchant_id.not_in(blocked_ids(actor.id)),
        )
        .with_for_update(of=Offer)
    )
    if not offer:
        raise HTTPException(404, 'Offer not available')
    if offer.merchant_id == actor.id:
        raise HTTPException(409, 'You cannot earn a reward on your own offer')
    await require_open(db, offer)
    link = await db.scalar(select(Link).where(Link.offer_id == oid, Link.partner_id == actor.id))
    if link:
        if link.retired_at:
            raise HTTPException(409, 'You stopped sharing this offer')
        return link_out(link)
    for _ in range(4):
        code = ''.join(secrets.choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(10))
        saved = await db.scalar(
            insert(Link)
            .values(code=code, offer_id=oid, partner_id=actor.id)
            .on_conflict_do_nothing(index_elements=[Link.code])
            .returning(Link)
        )
        if saved:
            await db.commit()
            return link_out(saved)
    raise HTTPException(503, 'Could not issue a code. Please retry.')


async def public_card(db, code):
    partner = aliased(Vendor)
    row = (
        await db.execute(
            select(Offer, Vendor.business_name, partner.vendor_handle, Link.code)
            .select_from(Link)
            .join(Offer, Offer.id == Link.offer_id)
            .join(Vendor, Vendor.id == Offer.merchant_id)
            .join(partner, partner.id == Link.partner_id)
            .where(
                Link.code == code.upper(),
                Link.retired_at.is_(None),
                listed_now(),
                trading(Vendor),
                trading(partner),
                paired(),
            )
        )
    ).first()
    if not row:
        raise HTTPException(404, 'This referral offer is not available')
    offer, name, handle, code = row
    return dict(terms(offer, name), referrer=handle, code=code)


async def retire(db, actor, oid):
    # Same offer lock as recording, so checkout and stopping a code have an order.
    link = await db.scalar(
        select(Link)
        .join(Offer, Offer.id == Link.offer_id)
        .where(Link.offer_id == oid, Link.partner_id == actor.id)
        .with_for_update(of=Offer)
    )
    if not link:
        raise HTTPException(404, 'Share code not found')
    link.retired_at = link.retired_at or utc_now()
    await db.commit()
    return link_out(link)


async def require_open(db, offer):
    count = await db.scalar(select(result_count(Result.offer_id == offer.id)))
    state = status(offer, count)
    if state != 'open':
        raise HTTPException(409, f'This offer is {state}; no new results can be recorded')


def ticket(row):
    return {
        'id': str(row.id),
        'order_no': row.order_no,
        'code': row.code,
        'recorded_at': row.created_at.isoformat() + 'Z',
        'reversed': row.reversed_at is not None,
        'reason': row.reason,
    }


async def ledger(db, actor, oid, offset, limit):
    offer = await owned(db, actor, oid)
    records = (
        await db.execute(
            select(Result, Vendor.vendor_handle)
            .join(Link, Link.code == Result.code)
            .join(Vendor, Vendor.id == Link.partner_id)
            .where(Result.offer_id == oid)
            .order_by(Result.created_at.desc(), Result.id)
            .offset(offset)
            .limit(limit + 1)
        )
    ).all()
    # At most `places` partners have a currently counted result. No order or
    # customer numbers go to a referrer, even for a sale they introduced.
    counts = (
        await db.execute(
            select(
                Vendor.vendor_handle,
                func.count(Result.id),
                func.count(Result.id).filter(Result.reversed_at.is_(None)),
            )
            .select_from(Result)
            .join(Link, Link.code == Result.code)
            .join(Vendor, Vendor.id == Link.partner_id)
            .where(Result.offer_id == oid)
            .group_by(Vendor.id, Vendor.vendor_handle)
            .order_by(Vendor.vendor_handle)
        )
    ).all()
    n = sum(net for _, _, net in counts)
    used = sum(gross for _, gross, _ in counts)
    return {
        'offer': dict(
            terms(offer, actor.business_name),
            id=str(oid),
            places=offer.places,
            used=used,
            status=status(offer, used),
        ),
        'totals': totals(offer, n),
        'partners': [
            {'handle': h, 'orders': c, 'reward_kes': c * offer.reward_kes} for h, _, c in counts if c
        ],
        'records': [dict(ticket(r), referrer=h) for r, h in records[:limit]],
        'next_offset': offset + limit if len(records) > limit else None,
    }


async def book_lock(db, actor):
    # Serialize across ALL of this merchant's offers (not just the last slot of
    # one offer). Two parallel offers must not both acquire the same customer.
    await db.execute(select(Vendor.id).where(Vendor.id == actor.id).with_for_update())


async def record(db, actor, oid, body):
    require_trading(actor)
    await book_lock(db, actor)
    offer = await owned(db, actor, oid, lock=True)
    if not body.checked_payment or body.paid_kes != offer.price_kes:
        raise HTTPException(422, 'Check the full listed price against your own completed payment record')
    if offer.goal == 'new_customer' and body.customer_no is None:
        raise HTTPException(422, 'A first-customer result needs a stable customer number from your shop book')
    if offer.goal == 'new_customer' and not body.first_purchase:
        raise HTTPException(422, 'Check that this is the first paid purchase in your shop records')
    prior = await db.scalar(
        select(Result).where(Result.merchant_id == actor.id, Result.order_no == body.order_no)
    )
    if prior:
        if prior.offer_id == oid and prior.customer_no == body.customer_no and prior.code == body.code:
            # Network retry: acknowledge the same ticket, never resurrect it.
            return ticket(prior), False
        raise HTTPException(409, 'This shop order number was already used')
    await require_open(db, offer)
    link = await db.scalar(
        select(Link)
        .join(Vendor, Vendor.id == Link.partner_id)
        .where(
            Link.code == body.code,
            Link.offer_id == oid,
            Link.retired_at.is_(None),
            trading(Vendor),
            Vendor.id.not_in(blocked_ids(actor.id)),
            Vendor.id != actor.id,
        )
    )
    if not link:
        raise HTTPException(422, 'Use a current referral code for this offer')
    if offer.goal == 'new_customer' and await db.scalar(
        select(Result.id)
        .where(
            Result.merchant_id == actor.id,
            Result.customer_no == body.customer_no,
            or_(Result.reversed_at.is_(None), Result.reason == 'refund'),
        )
        .limit(1)
    ):
        raise HTTPException(409, 'This customer number already has a purchase history at your business')
    result = Result(
        offer_id=oid,
        merchant_id=actor.id,
        code=link.code,
        order_no=body.order_no,
        customer_no=body.customer_no,
    )
    db.add(result)
    await db.commit()
    return ticket(result), True


async def reverse(db, actor, oid, rid, reason):
    await book_lock(db, actor)
    await owned(db, actor, oid, lock=True)
    result = await db.scalar(
        select(Result).where(Result.id == rid, Result.offer_id == oid, Result.merchant_id == actor.id)
    )
    if not result:
        raise HTTPException(404, 'Result not found')
    if result.reversed_at and result.reason != reason:
        raise HTTPException(409, 'This ticket was already reversed for a different reason')
    if not result.reversed_at:
        result.reversed_at = utc_now()
        result.reason = reason
        await db.commit()
    return ticket(result)
