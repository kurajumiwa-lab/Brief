"""SDK grant storage adapter. The Brief API owns all grant/identity decisions.

The MCP process has no DB credential, Brief JWT secret or TikTok key. Its
bridge credential is service-only, never accepted as an end-user identity.
"""

import hashlib
import re
import secrets
from urllib.parse import urlencode

import httpx
from mcp.server.auth.provider import AccessToken, AuthorizationCode, AuthorizeError, RefreshToken, TokenError
from mcp.shared.auth import OAuthClientInformationFull, OAuthToken

SCOPE = 'creator_market.read'


class BridgeUnavailable(Exception):
    pass


class Bridge:
    def __init__(self, app_origin, secret):
        self.endpoint = app_origin + '/api/chatgpt/bridge/'
        self.secret = secret

    async def post(self, path, data):
        try:
            async with httpx.AsyncClient(timeout=8, follow_redirects=False) as client:
                r = await client.post(
                    self.endpoint + path, json=data, headers={'Authorization': 'Bearer ' + self.secret}
                )
            if r.status_code in (401, 403, 404):
                return None
            r.raise_for_status()
            return r.json()
        except (httpx.HTTPError, ValueError):
            raise BridgeUnavailable('Account service unavailable') from None


def key(kind, raw):
    return {'kind': kind, 'digest': hashlib.sha256(raw.encode()).hexdigest()}


class Provider:
    def __init__(self, config, bridge):
        self.config, self.bridge = config, bridge
        self.client = OAuthClientInformationFull(
            client_id=config.client_id,
            client_secret=config.client_secret,
            token_endpoint_auth_method='client_secret_post',
            grant_types=['authorization_code', 'refresh_token'],
            response_types=['code'],
            redirect_uris=[config.redirect_uri],
            scope=SCOPE,
        )

    async def get_client(self, client_id):
        return self.client if client_id == self.config.client_id else None

    async def authorize(self, client, params):
        if (
            params.resource != self.config.resource
            or params.scopes != [SCOPE]
            or not params.state
            or len(params.state) > 512
            or not params.redirect_uri_provided_explicitly
            or str(params.redirect_uri) != self.config.redirect_uri
            or not re.fullmatch('[A-Za-z0-9_-]{43}', params.code_challenge)
        ):
            raise AuthorizeError(
                'invalid_request', 'Invalid resource, scope, state, redirect or PKCE request'
            )
        return (
            self.config.app_origin
            + '/connections/chatgpt?'
            + urlencode(
                {
                    'client_id': client.client_id,
                    'redirect_uri': self.config.redirect_uri,
                    'resource': self.config.resource,
                    'scope': SCOPE,
                    'state': params.state,
                    'code_challenge': params.code_challenge,
                    'code_challenge_method': 'S256',
                }
            )
        )

    async def _lookup(self, kind, raw):
        if not re.fullmatch(r'[A-Za-z0-9_-]{43}', raw):
            return None
        data = await self.bridge.post('lookup', key(kind, raw))
        if data and (
            data.get('resource') != self.config.resource
            or data.get('client_id') != self.config.client_id
            or data.get('scopes') != [SCOPE]
            or not data.get('subject')
        ):
            return None
        return data

    async def load_authorization_code(self, client, authorization_code):
        data = await self._lookup('code', authorization_code)
        return AuthorizationCode(code=authorization_code, **data) if data else None

    async def load_refresh_token(self, client, refresh_token):
        data = await self._lookup('refresh', refresh_token)
        return RefreshToken(token=refresh_token, **data) if data else None

    async def verify_token(self, token):
        data = await self._lookup('access', token)
        return AccessToken(token=token, **data) if data else None

    load_access_token = verify_token  # SDK revocation handler

    async def _exchange(self, kind, raw):
        access, refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        data = await self.bridge.post(
            'exchange',
            {
                **key(kind, raw),
                'next_access': key('access', access)['digest'],
                'next_refresh': key('refresh', refresh)['digest'],
            },
        )
        if not data:
            raise TokenError('invalid_grant', 'Grant expired, revoked or already consumed')
        return OAuthToken(
            access_token=access,
            refresh_token=refresh,
            expires_in=data['expires_in'],
            token_type='Bearer',
            scope=SCOPE,
        )

    async def exchange_authorization_code(self, client, authorization_code):
        return await self._exchange('code', authorization_code.code)

    async def exchange_refresh_token(self, client, refresh_token, scopes):
        if scopes != [SCOPE]:
            raise TokenError('invalid_scope', 'Read-only scope required')
        return await self._exchange('refresh', refresh_token.token)

    async def revoke_token(self, token):
        await self.bridge.post(
            'revoke', key('refresh' if isinstance(token, RefreshToken) else 'access', token.token)
        )
