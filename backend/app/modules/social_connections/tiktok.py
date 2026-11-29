"""TikTok Login Kit (Web) + Display API only; fixed provider endpoints, no posting.

An authorization grant proves account control, not performance. Stats are
whitelisted provider fields with their own retrieval time and sharing consent.
"""

import hashlib
import json
from datetime import datetime, timedelta

import httpx
from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from fastapi import HTTPException

from app.config import settings
from app.services.provider_config import https_endpoint

BASE = 'https://open.tiktokapis.com/v2'
BASIC, STATS = 'user.info.basic', 'user.info.stats'
CALLBACK = '/api/social-connections/tiktok/callback'
STATS_FIELDS = ('follower_count', 'likes_count', 'video_count')


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def cipher():
    try:
        return MultiFernet([Fernet(key.strip()) for key in settings.TIKTOK_TOKEN_KEYS.split(',')])
    except (TypeError, ValueError):
        raise HTTPException(503, 'Social connections are not configured') from None


def configured():
    uri = https_endpoint(settings.TIKTOK_REDIRECT_URI)
    if not (
        settings.TIKTOK_LINK_ENABLED
        and settings.TIKTOK_CLIENT_KEY.strip()
        and settings.TIKTOK_CLIENT_SECRET.strip()
        and uri
        and uri.path == CALLBACK
        and not settings.DEBUG
    ):
        return False
    try:
        cipher()
        return True
    except HTTPException:
        return False


def tokens(row):
    try:
        data = json.loads(cipher().decrypt(row.sealed.encode()))
        # Bind the ciphertext to its owner as well as the provider identity.
        if data['vendor'] != str(row.vendor_id) or data['subject'] != row.open_id:
            raise ValueError
        return data['access'], data['refresh']
    except (InvalidToken, ValueError, AttributeError, KeyError, TypeError):
        raise HTTPException(503, 'Connection unavailable; check the server keyring') from None


class ProviderError(Exception):
    def __init__(self, *, reconnect=False):
        self.reconnect = reconnect


def client():
    return httpx.AsyncClient(timeout=8, follow_redirects=False)


async def request(method, path, **kwargs):
    # Do not log error bodies, authorization codes, request data or credentials.
    try:
        async with client() as http:
            r = await http.request(method, BASE + path, **kwargs)
        if path == '/oauth/revoke/' and r.status_code in (200, 204) and not r.content:
            return {}
        data = r.json()
        if not isinstance(data, dict):
            raise ValueError
    except (ValueError, httpx.HTTPError):
        raise ProviderError() from None
    error = data.get('error')
    code = error.get('code') if isinstance(error, dict) else error
    if r.status_code != 200 or code not in (None, 'ok'):
        raise ProviderError(
            reconnect=r.status_code == 401
            or code in ('invalid_grant', 'access_token_invalid', 'scope_not_authorized')
        )
    return data


async def grant(**params):
    return await request(
        'POST',
        '/oauth/token/',
        data={
            **params,
            'client_key': settings.TIKTOK_CLIENT_KEY,
            'client_secret': settings.TIKTOK_CLIENT_SECRET,
        },
    )


def install(row, payload, allow_stats):
    subject = payload.get('open_id')
    if (
        not isinstance(subject, str)
        or not 1 <= len(subject) <= 160
        or row.open_id != subject
        or not all(
            isinstance(payload.get(k), str) and 0 < len(payload[k]) <= 8192
            for k in ('access_token', 'refresh_token', 'scope')
        )
        or not all(
            type(payload.get(k)) is int and 0 < payload[k] <= 86400 * 730
            for k in ('expires_in', 'refresh_expires_in')
        )
    ):
        raise ProviderError(reconnect=True)
    scopes = set(payload['scope'].split(','))
    if BASIC not in scopes:
        raise ProviderError(reconnect=True)
    row.scopes = [BASIC] + ([STATS] if allow_stats and STATS in scopes else [])
    now = datetime.utcnow()
    row.sealed = (
        cipher()
        .encrypt(
            json.dumps(
                {
                    'vendor': str(row.vendor_id),
                    'subject': subject,
                    'access': payload['access_token'],
                    'refresh': payload['refresh_token'],
                }
            ).encode()
        )
        .decode()
    )
    row.expires_at = now + timedelta(seconds=payload['expires_in'])
    row.refresh_until = now + timedelta(seconds=payload['refresh_expires_in'])
    if STATS not in row.scopes:
        row.metrics, row.fetched_at = {}, None


async def fetch_user(row):
    fields = ['open_id', 'display_name'] + (list(STATS_FIELDS) if STATS in row.scopes else [])
    payload = await request(
        'GET',
        '/user/info/',
        params={'fields': ','.join(fields)},
        headers={'Authorization': 'Bearer ' + tokens(row)[0]},
    )
    user = (payload.get('data') or {}).get('user') if isinstance(payload.get('data'), dict) else None
    if not isinstance(user, dict) or user.get('open_id') != row.open_id:
        raise ProviderError(reconnect=True)
    row.display_name = str(user.get('display_name') or '')[:160]
    row.metrics = {
        k: user[k] for k in STATS_FIELDS if k in fields and type(user.get(k)) is int and user[k] >= 0
    }
    row.fetched_at = datetime.utcnow()


def projection(row, *, public=False):
    if not row or (public and not row.share):
        return None
    active = bool(row.sealed and row.refresh_until > datetime.utcnow())
    if public and not active:
        return None
    return {
        'platform': 'TikTok',
        'status': 'connected' if active else 'reconnect_required',
        'display_name': row.display_name if active else '',
        'shared': row.share,
        **(
            {}
            if public
            else {'stats_authorized': bool(active and STATS in row.scopes and settings.TIKTOK_STATS_APPROVED)}
        ),
        'insights': [
            {
                'metric': k,
                'value': v,
                'source': 'TikTok Display API',
                'retrieved_at': row.fetched_at.isoformat() + 'Z',
            }
            for k, v in (row.metrics or {}).items()
            if active
            and row.fetched_at
            and STATS in row.scopes
            and settings.TIKTOK_STATS_APPROVED
            and k in STATS_FIELDS
        ],
    }
