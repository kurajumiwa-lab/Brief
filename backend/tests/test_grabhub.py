"""Cross-sector, pay-per-outcome pilot. Real PG, no external payments or buyers' PII."""

import asyncio
import uuid
from datetime import timedelta

import pytest
from app.database import async_session
from app.models.vendor import Vendor
from app.modules.grabhub.models import GrabOffer, utc_now
from app.modules.outside.models import OutsideContentReport
from sqlalchemy import update

from tests.test_offerings import _register

pytestmark = pytest.mark.asyncio
ROOT = '/api/grabhub'
OFFERS = ROOT + '/offers'
TERMS = {
    'title': 'Wash and style',
    'area': 'Umoja, Nairobi',
    'instructions': 'Show the code at the salon counter before paying.',
    'goal': 'new_customer',
    'price_kes': 800,
    'reward_kes': 80,
    'places': 5,
    'days': 14,
}


async def publish(client, merchant, **overrides):
    r = await client.post(OFFERS, headers=merchant, json=TERMS | overrides)
    assert r.status_code == 201, r.text
    return OFFERS + '/' + r.json()['id']


async def share(client, oid, partner):
    r = await client.post(oid + '/link', headers=partner)
    assert r.status_code == 200, r.text
    return r.json()['code']


def book(code, order=101, customer=37, **overrides):
    return {
        'code': code,
        'order_no': order,
        'customer_no': customer,
        'paid_kes': 800,
        'checked_payment': True,
        'first_purchase': True,
    } | overrides


async def test_counter_flow_privacy_and_refunds(client):
    _, _, merchant = await _register(client, 'salon')
    _, handle, partner = await _register(client, 'beauty_creator')
    _, _, other = await _register(client, 'other_scout')
    oid = await publish(client, merchant, places=1)
    code = await share(client, oid, partner)
    assert await share(client, oid, partner) == code
    other_code = await share(client, oid, other)
    card = ROOT + '/public/' + code
    guest = await client.get(card)
    assert guest.status_code == 200 and guest.headers['cache-control'] == 'no-store'
    assert set(guest.json()) == {
        'title',
        'merchant',
        'area',
        'instructions',
        'goal',
        'price_kes',
        'reward_kes',
        'expires_at',
        'referrer',
        'code',
    }
    assert guest.json()['referrer'] == handle
    assert (await client.post(oid + '/link', headers=merchant)).status_code == 409
    assert (await client.post(oid + '/results', json=book(code))).status_code == 401
    assert (await client.post(oid + '/results', json=book(code), headers=partner)).status_code == 404
    assert (await client.get(oid + '/ledger', headers=other)).status_code == 404

    def ledger():
        return client.get(oid + '/ledger', headers=merchant)

    assert (await ledger()).json()['totals'] == {
        'paid_orders': 0,
        'new_customers': 0,
        'sales_kes': 0,
        'referral_cost_kes': 0,
    }
    for invalid in (
        {'checked_payment': False},
        {'first_purchase': False},
        {'paid_kes': 799},
        {'order_no': 0},
        {'customer_no': 254712345678},
        {'phone': 'not collected'},
        {'code': 'NOCODE1234'},
    ):
        r = await client.post(oid + '/results', headers=merchant, json=book(code) | invalid)
        assert r.status_code == 422, r.text
    r = await client.post(oid + '/results', json=book(code.lower()), headers=merchant)
    assert r.status_code == 201, r.text
    rid = r.json()['id']
    retried = await client.post(oid + '/results', json=book(code), headers=merchant)
    assert retried.status_code == 200 and retried.json()['id'] == rid
    data = (await ledger()).json()
    assert data['totals'] == {'paid_orders': 1, 'new_customers': 1, 'sales_kes': 800, 'referral_cost_kes': 80}
    assert data['offer']['status'] == 'full' and data['records'][0]['order_no'] == 101
    assert data['partners'] == [{'handle': handle, 'orders': 1, 'reward_kes': 80}]
    assert (await client.get(card)).status_code == 404
    mine = (await client.get(OFFERS + '?view=shared', headers=partner)).json()['items'][0]
    assert mine['link']['code'] == code and mine['totals'] == data['totals']
    assert 'customer_no' not in str(mine) and 'order_no' not in str(mine)
    theirs = (await client.get(OFFERS + '?view=shared', headers=other)).json()['items'][0]
    assert theirs['totals']['paid_orders'] == 0 and theirs['link']['code'] == other_code
    assert (
        await client.post(oid + '/results', headers=merchant, json=book(other_code, 102, 38))
    ).status_code == 409
    rev = oid + f'/results/{rid}/reverse'
    assert (await client.post(rev, headers=partner, json={'reason': 'refund'})).status_code == 404
    assert (await client.post(rev, headers=merchant, json={'reason': 'refund'})).json()['reversed']
    assert (await ledger()).json()['totals']['new_customers'] == 0
    assert (await client.post(oid + '/results', headers=merchant, json=book(code))).json()['reversed']
    # Reversals do not let a merchant spend beyond the published lifetime cap.
    assert (await client.get(card)).status_code == 404
    assert (await client.post(oid + '/results', headers=merchant, json=book(other_code))).status_code == 409
    assert (await client.post(oid + '/retire-link', headers=partner)).status_code == 200
    assert (await client.get(card)).status_code == 404
    assert (await client.post(oid + '/results', headers=merchant, json=book(code, 102))).status_code == 409
    assert (await client.post(oid + '/close', headers=other)).status_code == 404
    assert (await client.post(oid + '/close', headers=merchant)).status_code == 200
    assert (await client.get(ROOT + '/public/' + other_code)).status_code == 404
    assert (await ledger()).json()['records'][0]['reason'] == 'refund'


async def test_concurrent_attribution_across_offers_and_independent_merchants(client):
    _, _, m = await _register(client, 'repair')
    _, _, p = await _register(client, 'technician')
    _, _, m2 = await _register(client, 'retail')
    sale = await publish(client, m, goal='sale', title='Cable kit', places=2)
    acq1, acq2 = await publish(client, m), await publish(client, m)
    cs, c1, c2 = await share(client, sale, p), await share(client, acq1, p), await share(client, acq2, p)

    async def post(offer, code, order, customer):
        return await client.post(offer + '/results', headers=m, json=book(code, order, customer))

    assert (await post(sale, c1, 3, 7)).status_code == 422
    assert (await post(sale, cs, 3, 7)).status_code == 201
    assert (await post(acq1, c1, 4, 7)).status_code == 409  # not new, even on another offer
    assert (await post(acq2, c2, 3, 8)).status_code == 409  # one merchant ticket, one attribution
    race = await asyncio.gather(post(acq1, c1, 4, 8), post(acq2, c2, 5, 8))
    assert sorted(r.status_code for r in race) == [201, 409]
    race = await asyncio.gather(post(sale, cs, 6, 7), post(sale, cs, 7, 9))
    assert sorted(r.status_code for r in race) == [201, 409]  # last place; repeat sale allowed
    assert (await client.get(sale + '/ledger', headers=m)).json()['totals'] == {
        'paid_orders': 2,
        'new_customers': 0,
        'sales_kes': 1600,
        'referral_cost_kes': 160,
    }
    own = await publish(client, m2)
    c3 = await share(client, own, p)
    assert (await client.post(own + '/results', headers=m2, json=book(c3, 3, 7))).status_code == 201


async def test_only_paid_goals_visibility_expiry_and_blocks(client):
    mid, _, m = await _register(client, 'fabric')
    pid, _, p = await _register(client, 'tailor')
    _, _, stranger = await _register(client, 'guestshop')
    for change in (
        {'goal': 'views'},
        {'goal': 'lead'},
        {'reward_kes': 800},
        {'places': 101},
        {'days': 0},
        {'instructions': '   '},
    ):
        assert (await client.post(OFFERS, json=TERMS | change, headers=m)).status_code == 422
    oid = await publish(client, m, area='Kisumu test corridor')
    code = await share(client, oid, p)
    assert (await client.get(OFFERS + '?view=discover&area=kisumu%20test', headers=p)).json()['items'][0][
        'id'
    ] == oid.split('/')[-1]
    assert not (await client.get(OFFERS + '?view=mine', headers=p)).json()['items']
    assert (await client.get(OFFERS + '?view=mine')).status_code == 401
    async with async_session() as db:
        db.add(
            OutsideContentReport(
                reporter_vendor_id=uuid.UUID(pid),
                target_vendor_id=uuid.UUID(mid),
                content_kind='vendor',
                content_id=uuid.UUID(mid),
                reason='block',
                is_block=True,
            )
        )
        await db.commit()
    assert not (await client.get(OFFERS + '?view=discover&area=kisumu%20test', headers=p)).json()['items']
    assert (await client.get(ROOT + '/public/' + code)).status_code == 404
    assert (await client.post(oid + '/results', json=book(code), headers=m)).status_code == 422
    other = await share(client, oid, stranger)
    async with async_session() as db:
        await db.execute(
            update(Vendor).where(Vendor.id == uuid.UUID(mid)).values(public_page={'discoverable': False})
        )
        await db.commit()
    assert not (await client.get(OFFERS + '?view=discover&area=kisumu%20test', headers=stranger)).json()[
        'items'
    ]
    assert (await client.get(ROOT + '/public/' + other)).status_code == 200  # expressly shared terms only
    async with async_session() as db:
        await db.execute(
            update(GrabOffer)
            .where(GrabOffer.id == uuid.UUID(oid.split('/')[-1]))
            .values(expires_at=utc_now() - timedelta(minutes=1))
        )
        await db.commit()
    assert (await client.get(ROOT + '/public/' + other)).status_code == 404
    assert (await client.post(oid + '/results', json=book(other), headers=m)).status_code == 409


async def test_reconciliation_and_stopped_codes_do_not_manufacture_new_customers(client):
    _, _, merchant = await _register(client, 'phone_shop')
    _, _, scout = await _register(client, 'scout_ke')
    sale = await publish(client, merchant, goal='sale', places=5)
    first = await publish(client, merchant)
    sale_code, first_code = await share(client, sale, scout), await share(client, first, scout)
    for n, reason in ((1, 'refund'), (2, 'correction')):
        r = await client.post(
            sale + '/results', headers=merchant, json=book(sale_code, n, n, first_purchase=False)
        )
        assert r.status_code == 201
        row = r.json()['id']
        assert (
            await client.post(first + f'/results/{row}/reverse', headers=merchant, json={'reason': reason})
        ).status_code == 404
        assert (
            await client.post(sale + f'/results/{row}/reverse', headers=merchant, json={'reason': reason})
        ).status_code == 200
    # A real past purchase, even if refunded, still makes this a returning customer.
    assert (
        await client.post(first + '/results', headers=merchant, json=book(first_code, 3, 1))
    ).status_code == 409
    # An erroneous entry is not evidence of a previous customer.
    assert (
        await client.post(first + '/results', headers=merchant, json=book(first_code, 4, 2))
    ).status_code == 201
    assert (await client.post(first + '/retire-link', headers=scout)).status_code == 200
    assert (await client.get(ROOT + '/public/' + first_code)).status_code == 404
    assert (
        await client.post(first + '/results', headers=merchant, json=book(first_code, 5, 3))
    ).status_code == 422
    still = (await client.get(first + '/ledger', headers=merchant)).json()
    assert still['totals']['paid_orders'] == 1 and still['partners'][0]['reward_kes'] == 80


async def test_anonymous_walk_in_can_be_a_sale_but_not_a_new_customer(client):
    _, _, merchant = await _register(client, 'walkin_seller')
    _, _, scout = await _register(client, 'walkin_scout')
    for goal, expected in [('sale', 201), ('new_customer', 422)]:
        offer = await publish(client, merchant, goal=goal)
        code = await share(client, offer, scout)
        body = book(code, order=10 if goal == 'sale' else 11)
        del body['customer_no']
        r = await client.post(offer + '/results', headers=merchant, json=body)
        assert r.status_code == expected, r.text
        totals = (await client.get(offer + '/ledger', headers=merchant)).json()['totals']
        assert totals['new_customers'] == 0 and totals['paid_orders'] == int(goal == 'sale')
