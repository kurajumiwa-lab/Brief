"""Contract of the single-container Railway release, separate from API-only hosts."""

import asyncio
import json
import os
import shlex
import subprocess
import sys
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import event

from app import main, schema
from app.config import settings
from app.database import engine

ROOT = Path(__file__).resolve().parents[2]
DEPLOY = json.loads((ROOT / 'railway.json').read_text())['deploy']


def test_web_never_runs_ddl_and_standalone_keeps_wait_migrate_serve(tmp_path):
    """Execute the configured shell command, including stale hosted environment flags."""
    trace = tmp_path / 'trace'
    for name, action in {
        'python': 'echo "wait $*"',
        'alembic': 'echo "alembic $*"; exit "${MIGRATION_RC:-0}"',
        'uvicorn': 'echo "serve $RUN_MIGRATIONS_ON_BOOT $AUTO_CREATE_TABLES $*"',
    }.items():
        cmd = tmp_path / name
        cmd.write_text('#!/bin/sh\nexec >> "$TRACE"\n' + action + '\n')
        cmd.chmod(0o755)

    def run(command, **env):
        trace.write_text('')
        result = subprocess.run(shlex.split(command), cwd=ROOT / 'backend', timeout=10, env={
            **os.environ, 'PATH': f"{tmp_path}:{os.environ['PATH']}", 'PORT': '8123',
            'TRACE': str(trace), 'RUN_MIGRATIONS': 'true', 'RUN_MIGRATIONS_ON_BOOT': 'true',
            'AUTO_CREATE_TABLES': 'true', **env,
        })
        return result.returncode, trace.read_text().splitlines()

    assert not DEPLOY.get("preDeployCommand")  # it would share the web service's credentials
    serve = 'serve false false app.main:app --host 0.0.0.0 --port 8123 --proxy-headers --forwarded-allow-ips=*'
    assert run(DEPLOY['startCommand']) == (0, [serve])
    assert run('sh ./entrypoint.sh') == (0, ['wait -m app.wait_for_db', 'alembic upgrade head', serve])
    assert run('sh ./entrypoint.sh', MIGRATION_RC='7') == (7, ['wait -m app.wait_for_db', 'alembic upgrade head'])


def test_only_the_bundle_referenced_by_the_html_counts(tmp_path):
    assert not main._has_web_bundle(str(tmp_path))
    (tmp_path / "index.html").write_text('<script type="module" crossorigin src="/assets/index-fresh.js"></script>')
    assets = tmp_path / "assets"
    assets.mkdir()
    (assets / "index-stale.js").write_text("/* old */")
    assert not main._has_web_bundle(str(tmp_path))
    (assets / "index-fresh.js").write_text("/* release entry module */")
    assert main._has_web_bundle(str(tmp_path))


def test_programmatic_alembic_does_not_silence_the_server_logs():
    # alembic.ini is right for the CLI, but its default fileConfig disables
    # existing uvicorn and application loggers. Don't modify pytest's handlers.
    subprocess.run([sys.executable, "-c", """
import logging
from alembic import command
from app.schema import _config
logger = logging.getLogger('uvicorn.access')
handler = logging.NullHandler()
logger.addHandler(handler)
command.current(_config())
assert not logger.disabled and handler in logger.handlers
"""], cwd=ROOT / "backend", check=True, timeout=20)


@pytest.mark.asyncio
async def test_release_gate_needs_bundle_reachable_db_exact_stamp_and_columns(client, monkeypatch):
    path = DEPLOY['healthcheckPath']
    state = {'reachable': True, 'at_head': True, 'missing_tables': [], 'drifted': {}}
    report = AsyncMock(return_value=state)
    monkeypatch.setattr(schema, 'report', report)
    monkeypatch.setattr(main, '_serves_spa', False)
    response = await client.get(path)
    assert response.status_code == 503 and response.json()['reason'] == 'web_bundle_missing'
    assert response.headers['Cache-Control'] == 'no-store'
    report.assert_not_awaited()
    monkeypatch.setattr(main, '_serves_spa', True)
    for change, code in [({}, 200), ({'at_head': False}, 503), ({'reachable': False}, 503),
                         ({'missing_tables': ['creator_profiles']}, 503),
                         ({'drifted': {'grabhub_offers': ['title']}}, 503)]:
        report.return_value = {**state, **change}
        response = await client.get(path)
        assert response.status_code == code and response.headers['cache-control'] == 'no-store'
    report.side_effect = RuntimeError('private diagnostic')
    response = await client.get(path)
    assert response.status_code == 503 and 'private diagnostic' not in response.text
    # Nor should a successful SELECT 1 alone make the diagnostic endpoint green.
    response = await client.get('/api/health')
    assert response.status_code == 503 and response.json()['database'] and not response.json()['schema']


@pytest.mark.asyncio
async def test_table_check_is_a_single_catalog_query(client, monkeypatch):
    monkeypatch.setattr(schema, 'CRITICAL_TABLES', ('vendors', 'grabhub_offers', 'not_a_feature_table'))
    calls = []
    async with engine.connect() as conn:
        def count(_conn, _cursor, statement, *_args):
            calls.append(statement)
        event.listen(conn.sync_connection, 'before_cursor_execute', count)
        try:
            assert await schema._missing_tables(conn) == ['not_a_feature_table']
            assert len(calls) == 1
        finally:
            event.remove(conn.sync_connection, 'before_cursor_execute', count)


@pytest.mark.asyncio
async def test_optional_chat_peer_that_accepts_tcp_without_a_reply_does_not_hold_boot(monkeypatch):
    disconnected = asyncio.Event()

    async def warming(reader, writer):
        try:
            await reader.read()  # accept but don't complete the Redis handshake
        finally:
            writer.close()
            await writer.wait_closed()
            disconnected.set()

    async with await asyncio.start_server(warming, '127.0.0.1', 0) as server:
        monkeypatch.setattr(settings, 'REDIS_URL', f'redis://127.0.0.1:{server.sockets[0].getsockname()[1]}/0')
        manager = main.chat.ConnectionManager()
        await asyncio.wait_for(manager.configure(), timeout=4)
        assert manager._redis is None and manager._listener is None
        await asyncio.wait_for(disconnected.wait(), timeout=1)
