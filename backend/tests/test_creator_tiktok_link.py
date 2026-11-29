"""Login Kit contract test. The Brief API/DB/crypto are real; TikTok HTTP is mocked."""

import asyncio
import uuid
from datetime import datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from cryptography.fernet import Fernet

from app.config import settings
from app.database import async_session
from app.modules.social_connections import tiktok
from app.modules.social_connections.models import TikTokLink, TikTokState
from app.modules.social_connections.router import COOKIE
from tests.test_creator_services import workspace
from tests.test_offerings import _register

BASE = '/api/social-connections/tiktok'
pytestmark = pytest.mark.asyncio


async def test_tiktok_state_refresh_rotation_scopes_and_disconnect(client, monkeypatch):
    vid, handle, auth = await _register(client, 'ttowner')
    _, _, other = await _register(client, 'ttother')
    vid = uuid.UUID(vid)
    monkeypatch.setattr(settings, 'TIKTOK_CLIENT_KEY', '')  # simulate incomplete setup regardless of host env
    assert (await client.get(BASE, headers=auth)).json()['enabled'] is False
    assert (await client.post(BASE + '/start', json={}, headers=auth)).status_code == 503
    for k, value in dict(
        TIKTOK_LINK_ENABLED=True,
        TIKTOK_CLIENT_KEY='local-client',
        TIKTOK_CLIENT_SECRET='local-secret',
        TIKTOK_REDIRECT_URI='https://brief.test' + tiktok.CALLBACK,
        TIKTOK_TOKEN_KEYS=Fernet.generate_key().decode(),
        TIKTOK_STATS_APPROVED=True,
    ).items():
        monkeypatch.setattr(settings, k, value)
    exchanged, refreshed, fields = [], [], []
    invalid = False

    def response(req):
        body = parse_qs(req.content.decode())
        if req.url.path == '/v2/oauth/token/':
            assert body['client_secret'] == ['local-secret']
            if body['grant_type'] == ['refresh_token']:
                refreshed.append(body['refresh_token'][0])
                if invalid:
                    return httpx.Response(400, json={'error': 'invalid_grant'})
                suffix = 'rotated'
            else:
                exchanged.append(body['code'][0])
                suffix = 'first'
                assert body['redirect_uri'] == [settings.TIKTOK_REDIRECT_URI]
            return httpx.Response(
                200,
                json={
                    'open_id': 'provider-account',
                    'scope': 'user.info.basic,user.info.stats',
                    'access_token': 'access-' + suffix,
                    'refresh_token': 'refresh-' + suffix,
                    'expires_in': 86400,
                    'refresh_expires_in': 120000,
                },
            )
        if req.url.path == '/v2/user/info/':
            fields.append(req.url.params['fields'].split(','))
            return httpx.Response(
                200,
                json={
                    'error': {'code': 'ok'},
                    'data': {
                        'user': {
                            'open_id': 'provider-account',
                            'display_name': 'Demo creator',
                            'follower_count': 708,
                            'email': 'never public',
                            'video_count': 12,
                        }
                    },
                },
            )
        assert req.url.path == '/v2/oauth/revoke/'
        return httpx.Response(200, json={})

    monkeypatch.setattr(tiktok, 'client', lambda: httpx.AsyncClient(transport=httpx.MockTransport(response)))

    async def start(headers, stats):
        r = await client.post(BASE + '/start', json={'stats': stats}, headers=headers)
        assert r.status_code == 200 and 'local-secret' not in r.text
        assert 'HttpOnly' in r.headers['set-cookie'] and 'Secure' in r.headers['set-cookie']
        q = parse_qs(urlsplit(r.json()['url']).query)
        assert ('user.info.stats' in q['scope'][0]) == stats
        return q['state'][0], r.cookies[COOKIE]

    async def callback(attempt, code='grant', err=None):
        state, browser = attempt
        r = await client.get(
            tiktok.CALLBACK,
            params={'state': state, **({'error': err} if err else {'code': code})},
            headers={'Cookie': COOKIE + '=' + browser},
            follow_redirects=False,
        )
        assert r.status_code == 303 and r.headers['cache-control'] == 'no-store'
        return r.headers['location'].split('=')[-1]

    a = await start(auth, True)
    assert await callback((a[0], 'x' * 43)) == 'invalid' and exchanged == []
    async with async_session() as db:
        row = await db.get(TikTokState, vid)
        row.expires_at = datetime.utcnow() - timedelta(minutes=1)
        await db.commit()
    assert await callback(a) == 'invalid'
    assert await callback(await start(auth, True), err='access_denied') == 'denied' and exchanged == []
    # Do not request or consume stats when the member chose basic, even if the provider returns extra fields/scopes.
    a = await start(auth, False)
    assert await callback(a) == 'linked' and await callback(a) == 'invalid'
    assert (await client.post(BASE + '/sync', headers=auth)).json()['insights'] == []
    assert fields[-1] == ['open_id', 'display_name']
    assert (await client.get(BASE, headers=auth)).json()['account']['stats_authorized'] is False
    await client.put(BASE + '/sharing', headers=auth, json={'share': True})
    assert (await client.get(BASE, headers=other)).json()['account'] is None
    assert (
        await callback(await start(other, True)) == 'failed'
    )  # same external identity cannot be linked twice
    assert await callback(await start(auth, True)) == 'linked'
    owner = (await client.get(BASE, headers=auth)).json()['account']
    assert owner['stats_authorized'] and not owner['shared']
    await client.put('/api/creators/workspace', headers=auth, json=workspace())
    public = '/api/event-desk/public/rate-cards/' + handle
    assert (await client.get(public)).json()['authorized_account'] is None
    async with async_session() as db:
        link = await db.get(TikTokLink, vid)
        assert (
            'access-first' not in link.sealed
            and 'refresh-first' not in link.sealed
            and tiktok.tokens(link)[1] == 'refresh-first'
        )
        link.expires_at = datetime.utcnow()
        await db.commit()
    synced = await asyncio.gather(*(client.post(BASE + '/sync', headers=auth) for _ in range(2)))
    assert [r.status_code for r in synced] == [200, 200] and refreshed == ['refresh-first']
    assert (await client.put(BASE + '/sharing', headers=auth, json={'share': True})).status_code == 200
    shown = (await client.get(public)).json()['authorized_account']
    assert {i['metric']: i['value'] for i in shown['insights']} == {
        'follower_count': 708,
        'video_count': 12,
    } and all(i['retrieved_at'] and i['source'] == 'TikTok Display API' for i in shown['insights'])
    assert not any(
        x in str(shown) for x in ('provider-account', 'access-rotated', 'refresh-rotated', 'never public')
    )
    assert 'stats_authorized' not in shown
    monkeypatch.setattr(settings, 'TIKTOK_STATS_APPROVED', False)
    assert not (await client.get(public)).json()['authorized_account']['insights']
    monkeypatch.setattr(settings, 'TIKTOK_STATS_APPROVED', True)
    async with async_session() as db:
        link = await db.get(TikTokLink, vid)
        assert tiktok.tokens(link) == ('access-rotated', 'refresh-rotated')
        link.expires_at = datetime.utcnow()
        await db.commit()
    invalid = True
    assert (await client.post(BASE + '/sync', headers=auth)).status_code == 409 and refreshed[
        -1
    ] == 'refresh-rotated'
    assert (await client.get(BASE, headers=auth)).json()['account']['status'] == 'reconnect_required'
    assert (await client.get(public)).json()['authorized_account'] is None
    assert await callback(await start(auth, False)) == 'linked'
    pending = await start(auth, False)
    assert (await client.delete(BASE, headers=auth)).json() == {
        'status': 'disconnected',
        'provider_revoked': True,
    }
    assert (
        await callback(pending) == 'invalid'
        and (await client.get(BASE, headers=auth)).json()['account'] is None
    )
    assert await callback(await start(auth, False)) == 'linked'
    pending = await start(auth, False)
    assert (
        await client.post('/api/vendors/me/close', headers=auth, json={'confirmation': handle})
    ).status_code == 200
    assert await callback(pending) == 'invalid'
    async with async_session() as db:
        assert await db.get(TikTokLink, vid) is None and await db.get(TikTokState, vid) is None
