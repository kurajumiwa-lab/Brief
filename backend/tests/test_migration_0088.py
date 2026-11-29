"""Rehearse the actual production baseline, with an old card and accepted offer."""

import uuid

import psycopg2
import pytest
from psycopg2 import sql
from scripts.creator_access_check import TABLES
from tests import conftest

from scripts.migration_drill import seed
from tests.test_migration_0040 import _alembic
from tests.test_migration_drill import scratch_database  # noqa: F401


def test_creator_upgrade_preserves_legacy_records_and_privacy(scratch_database):
    def migrate(*args):
        result = _alembic(scratch_database, *args)
        assert result.returncode == 0, result.stderr

    migrate('upgrade', '0087_marketing_campaigns')
    conn = psycopg2.connect(scratch_database)
    conn.autocommit = True
    brand, creator, cid, card = [str(uuid.uuid4()) for _ in range(4)]
    try:
        for vid in (brand, creator):
            assert seed(conn, 'vendors', {'id': f"'{vid}'"}) is None
        with conn.cursor() as cur:
            # Emulate Supabase defaults ONLY in the throwaway test cluster.
            # Never create/alter cluster roles on a caller-supplied test server.
            direct = []
            for role in ('anon', 'authenticated'):
                cur.execute('select exists(select from pg_roles where rolname=%s)', (role,))
                if not cur.fetchone()[0]:
                    if conftest._server is None:
                        continue
                    cur.execute(sql.SQL('create role {} nologin').format(sql.Identifier(role)))
                direct.append(role)
                cur.execute(
                    sql.SQL('grant all on all tables in schema public to {}').format(sql.Identifier(role))
                )
                cur.execute(
                    sql.SQL('alter default privileges in schema public grant all on tables to {}').format(
                        sql.Identifier(role)
                    )
                )
            cur.execute(
                'INSERT INTO vendor_rate_cards (id,vendor_id,is_public) VALUES (%s,%s,false)', (card, creator)
            )
            cur.execute(
                "INSERT INTO rate_card_packages (rate_card_id,name,price_kes) VALUES (%s,'Reel',4200)",
                (card,),
            )
            cur.execute(
                """INSERT INTO marketing_campaigns (id,owner_id,title,brief,location,budget_kes,status,created_at)
                VALUES (%s,%s,'Original','A video','Nairobi',5000,'awarded',now())""",
                (cid, brand),
            )
            cur.execute(
                """INSERT INTO marketing_campaign_offers (id,campaign_id,vendor_id,message,price_kes,status,created_at)
                VALUES (gen_random_uuid(),%s,%s,'Old terms',4200,'accepted',now())""",
                (cid, creator),
            )
        migrate('upgrade', '0088_creator_services')
        with conn.cursor() as cur:
            cur.execute('SELECT status,price_kes,booking_consent,version FROM marketing_campaign_offers')
            assert cur.fetchone() == ('accepted', 4200, False, 1)
            cur.execute(
                'SELECT (SELECT count(*) FROM creator_bookings), (SELECT count(*) FROM creator_profiles)'
            )
            assert cur.fetchone() == (0, 0)
            cur.execute(
                'SELECT c.is_public,p.add_ons,p.price_kes FROM vendor_rate_cards c JOIN rate_card_packages p ON p.rate_card_id=c.id'
            )
            assert cur.fetchone() == (False, [], 4200)
            tables = [
                'creator_profiles',
                'vendor_rate_cards',
                'rate_card_packages',
                'marketing_campaigns',
                'marketing_campaign_offers',
                'campaign_invitations',
                'creator_bookings',
            ]
            cur.execute(
                "SELECT relname,relrowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY(%s)",
                (tables,),
            )
            assert dict(cur.fetchall()) == dict.fromkeys(tables, True)
        migrate('upgrade', 'head')
        with conn.cursor() as cur:
            cur.execute(
                "SELECT relname,relrowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY(%s)",
                (TABLES,),
            )
            assert dict(cur.fetchall()) == dict.fromkeys(TABLES, True)
            for role in direct:
                cur.execute(
                    """SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY(%s)
                    AND (has_table_privilege(%s,oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') OR
                    has_any_column_privilege(%s,oid,'SELECT,INSERT,UPDATE,REFERENCES'))""",
                    (TABLES, role, role),
                )
                assert not cur.fetchall()
                if conftest._server is not None:
                    cur.execute(sql.SQL('SET ROLE {}').format(sql.Identifier(role)))
                    try:
                        with pytest.raises(psycopg2.errors.InsufficientPrivilege):
                            cur.execute('SELECT id FROM vendor_rate_cards LIMIT 0')
                    finally:
                        cur.execute('RESET ROLE')
            cur.execute(
                'SELECT (SELECT count(*) FROM creator_tiktok_links), (SELECT count(*) FROM creator_mcp_grants)'
            )
            assert cur.fetchone() == (0, 0)
        migrate('downgrade', '0087_marketing_campaigns')
        migrate('upgrade', 'head')
    finally:
        conn.close()
