"""Driven by backend/tests/test_chatgpt_connection.py in an isolated SDK env.
This is a local MCP client, NOT the hosted ChatGPT product. No external calls.
"""

import asyncio
import base64
import hashlib
import json
import secrets
import sys
from urllib.parse import parse_qsl, urlsplit

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from types import SimpleNamespace

SCOPE = 'creator_market.read'


async def main(f):
    cfg = SimpleNamespace(**f['client'])
    assert all(
        urlsplit(u).scheme == 'https' and urlsplit(u).hostname == '127.0.0.1'
        for u in (cfg.origin, cfg.app_origin)
    )
    cfg.resource = cfg.origin + '/mcp'
    # This is an external client: no service bridge, signing key, DB or
    # in-memory MCP application. Both HTTPS peers use the test CA in SSL_CERT_FILE.
    async with (
        httpx.AsyncClient(base_url=cfg.app_origin) as core,
        httpx.AsyncClient(base_url=cfg.origin) as mcp,
    ):
        unauthed = await mcp.post('/mcp', json={})
        assert unauthed.status_code == 401 and 'resource_metadata' in unauthed.headers['www-authenticate']
        assert (await mcp.get('/.well-known/oauth-protected-resource/mcp')).json()['resource'] == cfg.resource
        assert (
            SCOPE in unauthed.headers['www-authenticate'] and unauthed.headers['cache-control'] == 'no-store'
        )
        discovery = (await mcp.get('/.well-known/oauth-authorization-server')).json()
        assert discovery['code_challenge_methods_supported'] == ['S256']
        common = {'client_id': cfg.client_id, 'redirect_uri': cfg.redirect_uri, 'resource': cfg.resource}
        confidential = {
            'client_id': cfg.client_id,
            'client_secret': cfg.client_secret,
            'resource': cfg.resource,
        }

        async def grant(headers):
            verifier = secrets.token_urlsafe(48)
            challenge = (
                base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
            )
            params = {
                **common,
                'scope': SCOPE,
                'state': secrets.token_urlsafe(20),
                'response_type': 'code',
                'code_challenge': challenge,
                'code_challenge_method': 'S256',
            }
            assert (
                await mcp.get('/authorize', params={**params, 'redirect_uri': 'https://elsewhere.test'})
            ).status_code == 400
            handoff = (await mcp.get('/authorize', params=params)).headers['location']
            assert handoff.startswith(cfg.app_origin + '/connections/chatgpt?')
            approved = await core.post(
                '/api/chatgpt/consent',
                headers=headers,
                json={**dict(parse_qsl(urlsplit(handoff).query)), 'allow': True},
            )
            assert approved.status_code == 200
            redirect = approved.json()['redirect']
            returned = dict(parse_qsl(urlsplit(redirect).query))
            assert redirect.startswith(cfg.redirect_uri + '?') and returned['state'] == params['state']
            form = {
                **confidential,
                'grant_type': 'authorization_code',
                'code_verifier': verifier,
                'redirect_uri': cfg.redirect_uri,
                'code': returned['code'],
            }
            for k, v in [
                ('code_verifier', 'w' * 50),
                ('resource', 'https://wrong.test/mcp'),
                ('client_secret', 'wrong'),
            ]:
                assert (await mcp.post('/token', data={**form, k: v})).status_code in (400, 401)
            t = await mcp.post('/token', data=form)
            assert t.status_code == 200 and t.headers['cache-control'] == 'no-store'
            assert (await mcp.post('/token', data=form)).status_code == 400
            return t.json()

        async def tools(access, uid, expect_match):
            async with httpx.AsyncClient(headers={'Authorization': 'Bearer ' + access}) as http:
                async with (
                    streamable_http_client(cfg.resource, http_client=http) as (rx, tx, _),
                    ClientSession(rx, tx) as session,
                ):
                    await session.initialize()
                    desc = {t.name: t for t in (await session.list_tools()).tools}
                    assert set(desc) == {'get_profile', 'find_creators', 'browse_campaigns'} and all(
                        t.annotations.readOnlyHint for t in desc.values()
                    )
                    assert all(
                        t.meta['securitySchemes'] == [{'type': 'oauth2', 'scopes': [SCOPE]}]
                        for t in desc.values()
                    )
                    assert desc['get_profile'].meta['openai/profile'] is True
                    assert desc['get_profile'].outputSchema['required'] == ['id']
                    me = await session.call_tool('get_profile', {})
                    assert not me.isError and me.structuredContent['id'] == uid
                    creators = await session.call_tool(
                        'find_creators', {'city': 'Nairobi', 'niche': 'food', 'max_kes': 10000}
                    )
                    assert (
                        not creators.isError
                        and any(c['handle'] == f['handle'] for c in creators.structuredContent['items'])
                        == expect_match
                    )
                    briefs = await session.call_tool('browse_campaigns', {})
                    assert not briefs.isError and any(
                        c['id'] == f['campaign'] for c in briefs.structuredContent['items']
                    )

        brand = await grant(f['auth'])
        creator = await grant(f['creator'])
        await tools(brand['access_token'], f['brand_id'], True)
        await tools(creator['access_token'], f['creator_id'], False)
        refresh = {**confidential, 'grant_type': 'refresh_token', 'refresh_token': brand['refresh_token']}
        assert (await mcp.post('/token', data={**refresh, 'scope': 'campaigns.write'})).status_code == 400
        rotated = (await mcp.post('/token', data=refresh)).json()
        assert rotated['refresh_token'] != brand['refresh_token']
        assert (await mcp.post('/token', data=refresh)).status_code == 400

        async def denied(raw):
            return (
                await mcp.post('/mcp', headers={'Authorization': 'Bearer ' + raw}, json={})
            ).status_code == 401

        assert await denied(brand['access_token'])
        await tools(rotated['access_token'], f['brand_id'], True)
        # MCP and member sessions are not interchangeable in either direction.
        assert await denied(f['auth']['Authorization'][7:])
        assert (
            await core.get('/api/creators', headers={'Authorization': 'Bearer ' + rotated['access_token']})
        ).status_code == 401
        await core.delete('/api/chatgpt/connection', headers=f['auth'])
        assert await denied(rotated['access_token'])
        await tools(creator['access_token'], f['creator_id'], False)
        assert (
            await mcp.post(
                '/revoke',
                data={**confidential, 'token': creator['refresh_token'], 'token_type_hint': 'refresh_token'},
            )
        ).status_code == 200
        assert await denied(creator['access_token'])
    print(
        'PASS: SDK authorization, consent, PKCE, token rotation, three read-only tools, two identities, revocation.'
    )


if __name__ == '__main__':
    asyncio.run(main(json.load(sys.stdin)))
