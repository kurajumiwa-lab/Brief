"""Core grant boundary plus optional independent official-SDK OAuth/HTTP drill."""

import asyncio
import hashlib
import json
import os
from datetime import datetime, timedelta, timezone
from ipaddress import ip_address
from pathlib import Path
import secrets
import socket
import uuid
from urllib.parse import parse_qs, urlsplit

import pytest
import uvicorn

from app.config import settings
from app.database import async_session
from app.main import app
from app.modules.chatgpt.models import MCPGrant
from app.models.vendor import Vendor, VendorRole
from tests.test_creator_services import workspace, brief
from tests.test_offerings import _register

pytestmark = pytest.mark.asyncio
SCOPE = 'creator_market.read'


@pytest.fixture
def configured(monkeypatch):
    vals = dict(
        MCP_ENABLED=True,
        MCP_ORIGIN='https://mcp.test',
        MCP_REDIRECT_URI='https://client.test/return',
        MCP_CLIENT_ID='qa-client',
        MCP_BRIDGE_SECRET=secrets.token_urlsafe(40),
    )
    for k, val in vals.items():
        monkeypatch.setattr(settings, k, val)
    return vals


async def test_consent_membership_and_service_boundary(client, configured):
    vid, handle, auth = await _register(client, 'mcpowner')
    _, _, other = await _register(client, 'mcpother')
    data = {
        'allow': True,
        'client_id': settings.MCP_CLIENT_ID,
        'redirect_uri': settings.MCP_REDIRECT_URI,
        'resource': settings.MCP_ORIGIN + '/mcp',
        'scope': SCOPE,
        'code_challenge_method': 'S256',
        'code_challenge': 'x' * 43,
        'state': 'state',
    }
    consent = '/api/chatgpt/consent'
    assert (await client.post(consent, json=data)).status_code == 401
    for field, value in [
        ('redirect_uri', 'https://elsewhere.test'),
        ('resource', 'https://elsewhere.test'),
        ('scope', 'write'),
    ]:
        assert (await client.post(consent, json={**data, field: value}, headers=auth)).status_code in (
            400,
            422,
        )
    deny = (await client.post(consent, json={**data, 'allow': False}, headers=auth)).json()['redirect']
    assert 'error=access_denied' in deny and 'code=' not in deny
    url = (await client.post(consent, json=data, headers=auth)).json()['redirect']
    code = parse_qs(urlsplit(url).query)['code'][0]

    def h(s):
        return hashlib.sha256(s.encode()).hexdigest()

    lookup = {'kind': 'code', 'digest': h(code)}
    b = '/api/chatgpt/bridge/'
    assert (await client.post(b + 'lookup', json=lookup, headers=auth)).status_code == 401
    service = {'Authorization': 'Bearer ' + settings.MCP_BRIDGE_SECRET}
    ex = {**lookup, 'next_access': h(secrets.token_urlsafe(32)), 'next_refresh': h(secrets.token_urlsafe(32))}

    async def set_expiry(field, when):
        async with async_session() as db:
            grant = await db.get(MCPGrant, uuid.UUID(vid))
            setattr(grant, field, when)
            await db.commit()

    past = datetime.utcnow() - timedelta(seconds=1)
    await set_expiry('code_expires', past)
    assert (await client.post(b + 'exchange', headers=service, json=ex)).status_code == 401
    await set_expiry('code_expires', datetime.utcnow() + timedelta(minutes=3))
    results = await asyncio.gather(*(client.post(b + 'exchange', headers=service, json=ex) for _ in range(2)))
    assert sorted(r.status_code for r in results) == [200, 401]
    read = {'kind': 'access', 'digest': ex['next_access'], 'tool': 'get_profile'}
    assert (await client.post(b + 'read', headers=service, json=read)).json()['id'] == vid
    assert (
        await client.post(b + 'read', headers=service, json={**read, 'vendor_id': vid})
    ).status_code == 422
    assert (await client.post(b + 'read', headers=service, json={**read, 'tool': 'book'})).status_code == 422
    await set_expiry('access_expires', past)
    assert (await client.post(b + 'read', headers=service, json=read)).status_code == 401
    refresh = {'kind': 'refresh', 'digest': ex['next_refresh']}
    assert (await client.post(b + 'lookup', headers=service, json=refresh)).status_code == 200
    await set_expiry('grant_expires', past)
    assert (await client.post(b + 'lookup', headers=service, json=refresh)).status_code == 401
    await set_expiry('grant_expires', datetime.utcnow() + timedelta(days=30))
    await set_expiry('access_expires', datetime.utcnow() + timedelta(minutes=15))
    await client.delete('/api/chatgpt/connection', headers=other)
    assert (await client.post(b + 'read', headers=service, json=read)).status_code == 200
    async with async_session() as db:
        member = await db.get(Vendor, uuid.UUID(vid))
        member.current_role = VendorRole.DORMANT
        await db.commit()
    assert (await client.post(b + 'read', headers=service, json=read)).status_code == 401
    assert (
        await client.post(
            b + 'lookup', headers=service, json={'kind': 'refresh', 'digest': ex['next_refresh']}
        )
    ).status_code == 401

    assert (
        await client.post('/api/vendors/me/close', headers=auth, json={'confirmation': handle})
    ).status_code == 200
    async with async_session() as db:
        assert await db.get(MCPGrant, uuid.UUID(vid)) is None
    assert (await client.post(b + 'lookup', headers=service, json=refresh)).status_code == 401


def loopback_tls(tmp_path):
    # One ephemeral trust anchor for the two loopback HTTPS listeners. No OS
    # trust-store changes, global verification bypass or checked-in private key.
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, 'Local creator QA')])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=1))
        .not_valid_after(now + timedelta(hours=1))
        .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ip_address('127.0.0.1'))]), critical=False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .sign(key, hashes.SHA256())
    )
    crt, pem = tmp_path / 'local.crt', tmp_path / 'local.key'
    crt.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    pem.touch(mode=0o600)
    pem.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
        )
    )
    return str(crt), str(pem)


@pytest.mark.skipif(
    not os.getenv('BRIEF_MCP_PYTHON'), reason='Set BRIEF_MCP_PYTHON to the isolated MCP SDK Python'
)
async def test_sdk_oauth_and_tools_in_separate_process(client, configured, monkeypatch, tmp_path):
    vid, _, auth = await _register(client, 'sdkbrand')
    cid, handle, creator = await _register(client, 'sdkcreator')
    await client.put('/api/creators/workspace', headers=creator, json=workspace())
    campaign = (await client.post('/api/campaigns', headers=auth, json=brief())).json()['id']
    cert, key = loopback_tls(tmp_path)
    exe = os.path.abspath(os.environ['BRIEF_MCP_PYTHON'])
    directory = Path(__file__).resolve().parents[2] / 'mcp_service'
    # The child processes receive only test-specific config. In particular the
    # resource server gets NO end-user sessions, DATABASE_URL or app signing key.
    env = {'PATH': os.defpath, 'SSL_CERT_FILE': cert, 'NO_PROXY': '127.0.0.1', 'PYTHONUNBUFFERED': '1'}
    with socket.socket() as api_socket, socket.socket() as mcp_socket:
        for sock in (api_socket, mcp_socket):
            sock.bind(('127.0.0.1', 0))
            sock.listen()
        core_origin = f'https://127.0.0.1:{api_socket.getsockname()[1]}'
        mcp_origin = f'https://127.0.0.1:{mcp_socket.getsockname()[1]}'
        monkeypatch.setattr(settings, 'MCP_ORIGIN', mcp_origin)
        srv = uvicorn.Server(
            uvicorn.Config(
                app, lifespan='off', access_log=False, log_config=None, ssl_certfile=cert, ssl_keyfile=key
            )
        )
        srv.install_signal_handlers = lambda: None
        task = asyncio.create_task(srv.serve(sockets=[api_socket]))
        client_config = dict(
            origin=mcp_origin,
            app_origin=core_origin,
            client_id=settings.MCP_CLIENT_ID,
            client_secret=secrets.token_urlsafe(36),
            redirect_uri=settings.MCP_REDIRECT_URI,
        )
        server_env = {'MCP_' + k.upper(): v for k, v in client_config.items()}
        sidecar = actor = None
        try:
            sidecar = await asyncio.create_subprocess_exec(
                exe,
                '-m',
                'uvicorn',
                'server:create_app',
                '--factory',
                '--fd',
                str(mcp_socket.fileno()),
                '--ssl-certfile',
                cert,
                '--ssl-keyfile',
                key,
                '--no-access-log',
                cwd=directory,
                env={**env, **server_env, 'MCP_BRIDGE_SECRET': settings.MCP_BRIDGE_SECRET},
                pass_fds=(mcp_socket.fileno(),),
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT,
            )

            # Socket is reserved already. Wait for app and TLS startup, not a
            # guessed sleep. No credential-bearing logs from either service.
            async def ready():
                while line := await sidecar.stdout.readline():
                    if b'Uvicorn running on' in line:
                        return
                pytest.fail('MCP test service exited during startup')

            await asyncio.wait_for(ready(), timeout=30)
            actor = await asyncio.create_subprocess_exec(
                exe,
                'protocol_drill.py',
                cwd=directory,
                env=env,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT,
            )
            msg = dict(
                client=client_config,
                brand_id=vid,
                auth=auth,
                creator_id=cid,
                creator=creator,
                handle=handle,
                campaign=campaign,
            )
            out, _ = await asyncio.wait_for(actor.communicate(json.dumps(msg).encode()), timeout=60)
            assert actor.returncode == 0, out.decode()[-3000:]
        finally:
            for proc in (actor, sidecar):
                if proc is not None and proc.returncode is None:
                    proc.terminate()
                    try:
                        await asyncio.wait_for(proc.communicate(), timeout=5)
                    except asyncio.TimeoutError:
                        proc.kill()
                        await proc.communicate()
            srv.should_exit = True
            await task
