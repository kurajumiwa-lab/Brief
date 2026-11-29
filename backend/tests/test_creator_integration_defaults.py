"""Availability is default-on, not an implicit account grant or stats approval."""

import pytest
from app.config import Settings
from app.modules.chatgpt import router as chatgpt
from app.modules.social_connections import router as social_routes
from app.modules.social_connections import tiktok
from cryptography.fernet import Fernet

from tests.test_offerings import _register


def test_default_availability_and_independent_operator_stops(monkeypatch):
    for name in ('TIKTOK_LINK_ENABLED', 'MCP_ENABLED', 'TIKTOK_STATS_APPROVED'):
        monkeypatch.delenv(name, raising=False)
    # No .env, hosted credentials or provider calls. Exercise the same readiness
    # predicates that the API uses to decide whether it can offer linking.
    opts = {
        'ENVIRONMENT': 'development',
        'DEBUG': False,
        'TIKTOK_CLIENT_KEY': 'local-client',
        'TIKTOK_CLIENT_SECRET': 'local-secret',
        'TIKTOK_TOKEN_KEYS': Fernet.generate_key().decode(),
        'TIKTOK_REDIRECT_URI': 'https://app.test' + tiktok.CALLBACK,
        'MCP_CLIENT_ID': 'local-client',
        'MCP_BRIDGE_SECRET': 't' * 32,
        'MCP_ORIGIN': 'https://mcp.test',
        'MCP_REDIRECT_URI': 'https://client.test/return',
    }

    def load(**override):
        cfg = Settings(_env_file=None, **(opts | override))
        monkeypatch.setattr(tiktok, 'settings', cfg)
        monkeypatch.setattr(chatgpt, 'settings', cfg)
        return tiktok.configured(), chatgpt.enabled(), cfg.TIKTOK_STATS_APPROVED

    assert load() == (True, True, False)
    assert load(TIKTOK_TOKEN_KEYS='', MCP_BRIDGE_SECRET='') == (False, False, False)
    assert load(TIKTOK_REDIRECT_URI='https://[invalid') == (False, True, False)
    assert load(MCP_ORIGIN='https://bad.test:not-a-port') == (True, False, False)
    assert load(TIKTOK_REDIRECT_URI='http://app.test' + tiktok.CALLBACK, MCP_REDIRECT_URI='') == (
        False,
        False,
        False,
    )
    assert load(DEBUG=True) == (False, False, False)
    monkeypatch.setenv('TIKTOK_LINK_ENABLED', 'false')
    assert load() == (False, True, False)
    monkeypatch.delenv('TIKTOK_LINK_ENABLED')
    monkeypatch.setenv('MCP_ENABLED', 'false')
    assert load() == (True, False, False)


@pytest.mark.asyncio
async def test_default_on_status_is_available_not_authorized(client, monkeypatch):
    for name in ('TIKTOK_LINK_ENABLED', 'MCP_ENABLED', 'TIKTOK_STATS_APPROVED'):
        monkeypatch.delenv(name, raising=False)
    cfg = Settings(
        _env_file=None,
        ENVIRONMENT='development',
        DEBUG=False,
        MCP_CLIENT_ID='local-client',
        MCP_BRIDGE_SECRET='t' * 32,
        MCP_ORIGIN='https://mcp.test',
        MCP_REDIRECT_URI='https://client.test/return',
        TIKTOK_CLIENT_KEY='local-client',
        TIKTOK_CLIENT_SECRET='local-secret',
        TIKTOK_TOKEN_KEYS=Fernet.generate_key().decode(),
        TIKTOK_REDIRECT_URI='https://app.test' + tiktok.CALLBACK,
    )
    monkeypatch.setattr(tiktok, 'settings', cfg)
    monkeypatch.setattr(social_routes, 'settings', cfg)
    monkeypatch.setattr(chatgpt, 'settings', cfg)
    _, _, actor = await _register(client, 'default_creator')
    assert (await client.get('/api/chatgpt/connection', headers=actor)).json() == {
        'enabled': True,
        'connected': False,
        'scope': None,
    }
    base = '/api/social-connections/tiktok'
    assert (await client.get(base, headers=actor)).json() == {
        'enabled': True,
        'stats_enabled': False,
        'account': None,
    }
    assert (await client.post(base + '/start', headers=actor, json={'stats': True})).status_code == 422
    assert (await client.post(base + '/start', headers=actor, json={})).status_code == 200
    assert (await client.get(base, headers=actor)).json()[
        'account'
    ] is None  # initiating consent is not a grant
