"""Empty pilot, private by default; no auto-stamp or destructive populated downgrade."""

import uuid

import psycopg2
from app import schema
from app.config import settings
from scripts.migration_drill import seed

from tests.test_migration_0040 import _alembic
from tests.test_migration_drill import _scratch_database


def test_pilot_migration_stops_on_partial_schema_and_preserves_published_terms(monkeypatch):
    scratch_database = _scratch_database("brief_grabhub_")
    prev = '0090_creator_api_privacy'
    assert _alembic(scratch_database, 'upgrade', prev).returncode == 0
    monkeypatch.setattr(settings, 'DATABASE_URL_SYNC', scratch_database)
    conn = psycopg2.connect(scratch_database)
    conn.autocommit = True
    try:
        with conn.cursor() as c:
            c.execute('CREATE TABLE grabhub_offers (id uuid primary key)')
            state = schema._upgrade_sync()
            assert state['error'] and state['stamped_revisions'] == []
            c.execute('SELECT version_num FROM alembic_version')
            assert c.fetchone() == (prev,)
            c.execute('DROP TABLE grabhub_offers')
        assert _alembic(scratch_database, 'upgrade', 'head').returncode == 0
        mid, partner, oid = (str(uuid.uuid4()) for _ in range(3))
        for vid in (mid, partner):
            assert seed(conn, 'vendors', {'id': f"'{vid}'"}) is None
        with conn.cursor() as c:
            c.execute('''SELECT (SELECT count(*) FROM grabhub_offers),
                (SELECT count(*) FROM grabhub_links), (SELECT count(*) FROM grabhub_results)''')
            assert c.fetchone() == (0, 0, 0)
            c.execute(
                """INSERT INTO grabhub_offers (id,merchant_id,title,area,instructions,goal,price_kes,reward_kes,places,created_at,expires_at)
                VALUES (%s,%s,'Goods','Kisumu CBD','Show at counter','sale',600,60,10,now(),now()+interval '14 days')""",
                (oid, mid),
            )
            c.execute(
                "INSERT INTO grabhub_links (code,offer_id,partner_id) VALUES ('ABCDEFGH23',%s,%s)",
                (oid, partner),
            )
            # Exercise the actual migration, not create_all: walk-ins need no customer identifier.
            c.execute(
                """INSERT INTO grabhub_results (id,merchant_id,offer_id,code,order_no,created_at)
                VALUES (gen_random_uuid(),%s,%s,'ABCDEFGH23',902,now())""",
                (mid, oid),
            )
        down = _alembic(scratch_database, 'downgrade', prev)
        assert down.returncode != 0 and 'Preserve pilot offers' in down.stderr
        with conn.cursor() as c:
            c.execute('SELECT price_kes,reward_kes FROM grabhub_offers WHERE id=%s', (oid,))
            assert c.fetchone() == (600, 60)
            c.execute('SELECT order_no,customer_no FROM grabhub_results WHERE offer_id=%s', (oid,))
            assert c.fetchone() == (902, None)
    finally:
        conn.close()
