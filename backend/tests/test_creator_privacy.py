"""Privacy policy on the API, the locally served SPA and the separate Vercel SPA."""

import json
import logging
from pathlib import Path

import pytest

from app.config import settings
from app.middleware.creator_privacy import CALLBACK, CONSENT, OAuthAccessLogFilter


@pytest.mark.asyncio
async def test_private_handoffs(client, monkeypatch):
    # Applies even when the vendor gate answers before the router, or the
    # deployment is missing provider configuration. Never use a live provider.
    monkeypatch.setattr(settings, 'TIKTOK_CLIENT_KEY', '')
    rejected = await client.post('/api/chatgpt/consent', json={})
    assert rejected.status_code == 401 and rejected.headers['cache-control'] == 'no-store'
    callback = await client.get(CALLBACK)
    assert callback.status_code == 503 and callback.headers['referrer-policy'] == 'no-referrer'
    consent = await client.get(CONSENT)
    headers = {
        'Content-Security-Policy': "frame-ancestors 'none'",
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store',
    }
    assert all(consent.headers[key] == value for key, value in headers.items())
    # Vercel's history rewrite serves /connections/chatgpt from a different
    # service, bypassing the API middleware. This verifies config, not the CDN.
    vercel = json.loads((Path(__file__).resolve().parents[2] / 'vercel.json').read_text())
    rule = next(r for r in vercel['headers'] if r['source'] == CONSENT)
    assert {h['key']: h['value'] for h in rule['headers']} == headers


def test_uvicorn_omits_only_sensitive_handoffs():
    def allowed(target):
        record = logging.LogRecord(
            'uvicorn.access',
            logging.INFO,
            '',
            0,
            '%s - "%s %s HTTP/%s" %d',
            ('peer', 'GET', target, '1.1', 200),
            None,
        )
        return OAuthAccessLogFilter().filter(record)

    assert allowed('/api/health') and allowed('/creators')
    for path in (CONSENT, CALLBACK, CALLBACK + '/'):
        assert not allowed(path + '?state=test-value')
