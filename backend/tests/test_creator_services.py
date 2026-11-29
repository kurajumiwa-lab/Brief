"""Two real Brief sessions share one service card and agree a campaign booking.
No provider or payment service is called by this release.
"""

import asyncio
import uuid
from copy import deepcopy
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.database import async_session
from app.models.vendor import Vendor, VendorProfile, VendorRole
from app.modules.campaigns.models import CreatorBooking
from app.modules.campaigns.schemas import today
from app.modules.outside.models import OutsideContentReport
from tests.test_offerings import _register

pytestmark = pytest.mark.asyncio


def workspace():
    return {
        'card': {
            'headline': 'Food films for restaurants',
            'summary': 'Recipe development and short video.',
            'event_categories': ['creator_marketing'],
            'is_public': True,
            'reach_claims': [
                {
                    'platform': 'Instagram',
                    'metric': 'followers',
                    'value': '12500',
                    'reported_on': today().isoformat(),
                },
                {
                    'platform': 'Instagram',
                    'metric': 'engagement %',
                    'value': '2.5',
                    'reported_on': today().isoformat(),
                },
            ],
            'proof_links': [{'label': 'Reel', 'url': 'https://example.org/reel'}],
        },
        'profile': {
            'city': 'Nairobi',
            'niches': [' Food '],
            'platforms': ['instagram'],
            'languages': ['Kiswahili'],
            'is_listed': True,
            'audience_description': 'Local home cooks',
            'booking_terms': 'Five days. Organic use only.',
        },
        'packages': [
            {
                'name': 'Recipe reel',
                'price_unit': 'per_package',
                'price_kes': 8000,
                'inclusions': ['Filming', 'Editing'],
                'add_ons': [{'name': 'Second cut', 'price_kes': 2000}],
            },
            {'name': 'Unlisted package', 'price_kes': 500, 'is_active': False},
        ],
    }


def brief():
    return {
        'title': 'New menu',
        'brief': 'Reach diners near our restaurant',
        'budget_kes': 12000,
        'location': 'Nairobi',
        'deadline': (today() + timedelta(days=21)).isoformat(),
        'requirements': {
            'objective': 'Introduce our menu',
            'product': 'Dinner menu',
            'audience': 'Local diners',
            'niches': ['food'],
            'platforms': ['instagram'],
            'deliverables': 'Two edited reels',
        },
    }


async def test_discover_invite_negotiate_book(client):
    _, _, brand = await _register(client, 'brand')
    _, handle, creator = await _register(client, 'food')
    _, _, other = await _register(client, 'uninvited')
    body = workspace()
    res = await client.put('/api/creators/workspace', json=body, headers=creator)
    assert res.status_code == 200, res.text
    assert res.json()['creator_profile']['niches'] == ['food']
    card = (await client.get(f'/api/event-desk/public/rate-cards/{handle}')).json()
    assert [p['name'] for p in card['packages']] == ['Recipe reel']
    assert card['packages'][0]['add_ons'] == body['packages'][0]['add_ons']
    assert card['accepts_invitations'] and not card['profile_confirmed']
    assert card['social_connection'] == 'not_shared'
    assert (
        card['reach_claims'][0]['source'] == 'self_reported'
        and card['reach_claims'][0]['reported_on'] == today().isoformat()
    )
    assert 'email' not in card['vendor'] and 'phone' not in card['vendor']
    filters = {
        'city': 'NAIROBI',
        'niche': 'Food',
        'language': 'Kiswahili',
        'platform': 'instagram',
        'max_price': 8000,
        'min_price': 7900,
        'min_followers': 12000,
        'min_engagement': 2.4,
        'audience': 'cooks',
    }

    async def matches(**overrides):
        r = await client.get('/api/creators', params={**filters, **overrides}, headers=brand)
        assert r.status_code == 200, r.text
        return [i for i in r.json()['items'] if i['handle'] == handle]

    assert (await matches())[0]['from_kes'] == 8000
    assert not await matches(min_price=0, max_price=500)
    assert not await matches(min_followers=20000)
    assert not await matches(platform='tiktok')

    created = await client.post('/api/campaigns', headers=brand, json=brief())
    assert created.status_code == 201, created.text
    base = '/api/campaigns/' + created.json()['id']
    # A less relevant creator who reports a larger audience ranks below a
    # smaller creator whose services fit the brief. No global follower rank.
    other_card = workspace()
    other_card['profile'].update(niches=['sports'], city='Kisumu', platforms=['youtube'])
    other_card['card']['reach_claims'][0]['value'] = '900000'
    outsider = (await client.put('/api/creators/workspace', headers=other, json=other_card)).json()[
        'rate_card'
    ]['vendor']['handle']
    fit = {'campaign_id': created.json()['id']}
    ordered = [
        r['handle'] for r in (await client.get('/api/creators', params=fit, headers=brand)).json()['items']
    ]
    assert ordered.index(handle) < ordered.index(outsider)
    assert (await client.get('/api/creators', params=fit, headers=other)).status_code == 404

    async def alerts(headers):
        feed = await client.get('/api/outside/activity', headers=headers)
        assert feed.status_code == 200 and feed.headers['cache-control'] == 'no-store'
        return [
            n
            for group in feed.json()['groups']
            for n in group['items']
            if n['data'].get('brand_campaign_id') == created.json()['id']
        ]

    invite = base + '/invitations'
    assert (await client.post(invite, headers=other, json={'handle': handle})).status_code == 404
    assert (await client.post(invite, headers=brand, json={'handle': handle})).status_code == 201
    assert (await client.post(invite, headers=brand, json={'handle': handle})).status_code == 409
    assert (await client.get('/api/campaigns/my-invitations', headers=creator)).json()['items'][0][
        'id'
    ] == created.json()['id']
    assert (await client.get(base, headers=other)).json()['invited_handles'] == []
    (invitation,) = await alerts(creator)
    assert (
        invitation['title'] == 'Invitation to collaborate'
        and not await alerts(brand)
        and not await alerts(other)
    )
    mark_read = '/api/notifications/' + invitation['id'] + '/read'
    assert (await client.post(mark_read, headers=other)).status_code == 404
    assert (await client.post(mark_read, headers=creator)).status_code == 200
    quote = {
        'message': 'Two restaurant reels, organic use',
        'price_kes': 9500,
        'attach_rate_card': True,
        'booking_consent': True,
    }
    proposed = await client.post(base + '/offers', json=quote, headers=creator)
    assert proposed.status_code == 201, proposed.text
    oid = proposed.json()['id']
    offer = f'{base}/offers/{oid}'
    assert proposed.json()['rate_card_url'] == '/rate-card/' + handle
    assert (await client.get(base, headers=other)).json()['offers'] == []
    q2 = await client.post(base + '/offers', json={**quote, 'attach_rate_card': False}, headers=other)
    assert q2.status_code == 201
    assert (await client.post(offer + '/reject', headers=other)).status_code == 404
    assert (await client.post(offer + '/book', headers=creator, json={'version': 1})).status_code == 404
    assert (
        await client.post(
            offer + '/request-revision', headers=brand, json={'note': 'Include captions', 'version': 1}
        )
    ).status_code == 200
    assert (await client.post(offer + '/book', headers=brand, json={'version': 1})).status_code == 409
    revised = {**quote, 'version': 2, 'message': 'Two restaurant reels, captioned', 'price_kes': 10400}
    assert (await client.put(offer, json=revised, headers=other)).status_code == 404
    assert (await client.put(offer, json=revised, headers=creator)).json()['status'] == 'submitted'
    assert (await client.post(offer + '/book', json={'version': 1}, headers=brand)).status_code == 409
    # Two tabs: exactly one confirmation, price and scope from the same locked offer.
    booked = await asyncio.gather(
        *(client.post(offer + '/book', headers=brand, json={'version': 3}) for _ in range(2))
    )
    assert sorted(r.status_code for r in booked) == [201, 409]
    record = (await client.get(base, headers=creator)).json()['booking']
    assert record['price_kes'] == 10400 and record['scope'] == revised['message']
    assert record['deliverables'] == 'Two edited reels' and record['deadline'] == brief()['deadline']
    assert (await client.get(base, headers=brand)).json()['booking'] == record
    creator_alerts, brand_alerts = await alerts(creator), await alerts(brand)
    assert {n['title'] for n in creator_alerts} == {
        'Invitation to collaborate',
        'Revision requested',
        'Campaign booking confirmed',
    }
    assert sorted(n['title'] for n in brand_alerts) == [
        'New campaign proposal',
        'New campaign proposal',
        'Revised campaign proposal',
    ]
    assert all(
        n['data'] == {'brand_campaign_id': created.json()['id']} and n['body'] == created.json()['title']
        for n in creator_alerts + brand_alerts
    )
    assert not await alerts(other)  # a competing applicant receives no winner or private quote details
    losing = (await client.get(base, headers=other)).json()
    assert losing['booking'] is None and [o['status'] for o in losing['offers']] == ['rejected']
    async with async_session() as db:
        assert (
            len(
                (
                    await db.scalars(select(CreatorBooking).where(CreatorBooking.offer_id == uuid.UUID(oid)))
                ).all()
            )
            == 1
        )


async def test_atomic_publication_and_boundary(client):
    _, handle, creator = await _register(client, 'publish')
    _, other_handle, other = await _register(client, 'separate')
    w = '/api/creators/workspace'
    a = workspace()
    assert (await client.put(w, json=a)).status_code == 401
    for field, bad in [
        ('price_kes', ''),
        ('price_kes', False),
        ('price_kes', 1.5),
        ('add_ons', [{'name': 'Extra', 'price_kes': ''}]),
    ]:
        invalid = deepcopy(a)
        invalid['packages'][0][field] = bad
        assert (await client.put(w, headers=creator, json=invalid)).status_code == 422
    for key, value in [
        ('source', 'verified'),
        ('reported_on', None),
        ('reported_on', (today() + timedelta(days=2)).isoformat()),
    ]:
        invalid = deepcopy(a)
        invalid['card']['reach_claims'][0][key] = value
        assert (await client.put(w, headers=creator, json=invalid)).status_code == 422
    a['card']['is_public'] = False
    saved = (await client.put(w, headers=creator, json=a)).json()
    a['packages'][0]['id'] = saved['rate_card']['packages'][0]['id']
    b = (await client.put(w, headers=other, json=workspace())).json()
    bad = deepcopy(a)
    bad['card']['is_public'] = True
    bad['packages'][0]['id'] = b['rate_card']['packages'][0]['id']
    assert (await client.put(w, headers=creator, json=bad)).status_code == 404
    public = '/api/event-desk/public/rate-cards/' + handle
    assert (await client.get(public)).status_code == 404  # package failure rolled back publication
    a['card']['is_public'] = True
    a['packages'][0]['price_kes'] = 0
    assert (await client.put(w, headers=creator, json=a)).status_code == 200
    assert (await client.get(public)).json()['packages'][0]['price_kes'] == 0
    a['profile']['available'] = False
    assert (await client.put(w, headers=creator, json=a)).status_code == 200
    cid = (await client.post('/api/campaigns', headers=other, json=brief())).json()['id']
    assert (
        await client.post(f'/api/campaigns/{cid}/invitations', headers=other, json={'handle': handle})
    ).status_code == 404
    assert not (await client.get(public)).json()['accepts_invitations']
    assert (await client.get('/api/event-desk/public/rate-cards/' + other_handle)).json()['packages'][0][
        'price_kes'
    ] == 8000


async def test_opt_in_visibility_blocks_and_legacy_offers(client):
    bid, _, brand = await _register(client, 'brandvisibility')
    vid, handle, creator = await _register(client, 'visibility')
    a = workspace()
    a['profile']['is_listed'] = False
    await client.put('/api/creators/workspace', headers=creator, json=a)

    async def listed():
        return any(
            i['handle'] == handle for i in (await client.get('/api/creators', headers=brand)).json()['items']
        )

    assert not await listed()
    a['profile']['is_listed'] = True
    await client.put('/api/creators/workspace', headers=creator, json=a)
    async with async_session() as db:
        v = await db.get(Vendor, uuid.UUID(vid))
        v.public_page = {'discoverable': False}
        await db.commit()
    assert not await listed()
    async with async_session() as db:
        v = await db.get(Vendor, uuid.UUID(vid))
        v.public_page = {}
        v.current_role = VendorRole.DORMANT
        await db.commit()
    assert not await listed()
    async with async_session() as db:
        v = await db.get(Vendor, uuid.UUID(vid))
        v.current_role = VendorRole.BOTH
        await db.commit()
    assert await listed()
    cid = (await client.post('/api/campaigns', headers=brand, json=brief())).json()['id']
    base = '/api/campaigns/' + cid
    offer = (
        await client.post(
            base + '/offers', headers=creator, json={'message': 'Legacy quote', 'price_kes': 100}
        )
    ).json()
    assert (
        await client.post(base + f"/offers/{offer['id']}/book", headers=brand, json={'version': 1})
    ).status_code == 409
    async with async_session() as db:
        db.add(
            OutsideContentReport(
                reporter_vendor_id=uuid.UUID(vid),
                target_vendor_id=uuid.UUID(bid),
                content_kind='vendor',
                content_id=uuid.UUID(bid),
                reason='block',
                is_block=True,
            )
        )
        await db.commit()
    assert not await listed()
    assert (
        await client.post(base + '/invitations', headers=brand, json={'handle': handle})
    ).status_code == 404
    assert (await client.get('/api/creators')).status_code == 401


async def test_portfolio_privacy_and_campaign_contact_after_block(client):
    cid, handle, creator = await _register(client, 'portfolio')
    bid, _, brand = await _register(client, 'gallerybrand')
    async with async_session() as db:
        v = await db.get(Vendor, uuid.UUID(cid))
        v.hide_exact_location = True
        v.physical_location = 'Private exact address'
        profile = await db.scalar(select(VendorProfile).where(VendorProfile.vendor_id == v.id))
        if profile is None:
            profile = VendorProfile(vendor_id=v.id)
            db.add(profile)
        profile.gallery_items = [
            {'image_url': '/static/uploads/shared.jpg', 'caption': 'Published work', 'tag': 'work'}
        ]
        await db.commit()
    a = workspace()
    await client.put('/api/creators/workspace', headers=creator, json=a)
    share = await client.get('/api/event-desk/public/rate-cards/' + handle)
    assert (
        share.json()['portfolio_photos'][0]['caption'] == 'Published work'
        and 'Private exact address' not in share.text
    )
    assert 'Private exact address' not in (await client.get('/api/profiles/' + handle)).text
    room = (await client.post('/api/chat/direct/' + cid, headers=brand)).json()['room_id']
    async with async_session() as db:
        db.add(
            OutsideContentReport(
                reporter_vendor_id=uuid.UUID(cid),
                target_vendor_id=uuid.UUID(bid),
                content_kind='vendor',
                content_id=uuid.UUID(bid),
                reason='stop direct contact',
                is_block=True,
            )
        )
        await db.commit()
    assert (await client.post('/api/chat/direct/' + cid, headers=brand)).status_code == 404
    assert (
        await client.post('/api/chat/' + room + '/message', headers=brand, json={'content': 'Not delivered'})
    ).status_code == 403
    assert (
        await client.post(
            '/api/chat/' + room + '/voice',
            headers=brand,
            files={'file': ('note.webm', b'test', 'audio/webm')},
            data={'duration_seconds': '1'},
        )
    ).status_code == 403
    assert (await client.get('/api/chat/' + room + '/messages', headers=creator)).status_code == 200
