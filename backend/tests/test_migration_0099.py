"""Migration 0099 (Soko, the commercial network).

Two things are checked, and both are the kind that only break in production:

  · the migration and the ORM describe the same schema — same named CHECK
    constraints, unique constraints, foreign keys and indexes. Every other
    test in the suite boots from the ORM, so drift between the two would
    otherwise go unnoticed until `alembic upgrade head` is the only thing
    that runs.
  · a rollback parks what was published instead of destroying it, and rolling
    forward again works on a database that is not empty.
"""

import uuid

import psycopg2
import pytest
from sqlalchemy import CheckConstraint, ForeignKeyConstraint, UniqueConstraint, text

from scripts.migration_drill import seed
from tests.test_migration_0040 import _alembic, _sync_engine
from tests.test_migration_drill import scratch_database  # noqa: F401  (fixture)

TABLES = (
    "commercial_listings",
    "commercial_listing_distributions",
    "commercial_listing_enquiries",
    "commercial_listing_events",
    "commercial_listing_reports",
    "campaign_licences",
)
NEW_COLUMNS = (
    ("vendors", "country"),
    ("rate_card_packages", "price_currency"),
    ("rate_card_packages", "service_type"),
)
PARENT = "0098_business_page_showcase"


def _migrate(url: str, *args: str) -> None:
    result = _alembic(url, *args)
    assert result.returncode == 0, result.stdout + result.stderr


def _names(engine, kind: str) -> dict[str, set[str]]:
    """{table: {constraint or index name}} for one kind of thing.

    Indexes that exist only to back a constraint (a primary key, a unique
    constraint) are not listed: they are that constraint, which is compared
    on its own.
    """
    out: dict[str, set[str]] = {}
    with engine.connect() as conn:
        if kind == "index":
            rows = conn.execute(text(
                "SELECT t.relname, i.relname FROM pg_index ix "
                "JOIN pg_class i ON i.oid = ix.indexrelid "
                "JOIN pg_class t ON t.oid = ix.indrelid "
                "JOIN pg_namespace n ON n.oid = t.relnamespace "
                "WHERE n.nspname = 'public' AND t.relname = ANY(:tables) "
                "AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = ix.indexrelid)"),
                {"tables": list(TABLES)})
        else:
            rows = conn.execute(text(
                "SELECT t.relname, c.conname FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid "
                "JOIN pg_namespace n ON n.oid = t.relnamespace "
                "WHERE n.nspname = 'public' AND t.relname = ANY(:tables) AND c.contype = :kind"),
                {"tables": list(TABLES), "kind": kind})
        for table, name in rows:
            out.setdefault(table, set()).add(name)
    return out


def _orm_names() -> dict[str, dict[str, set[str]]]:
    from app.database import Base
    import app.models  # noqa: F401  — registers every table on the metadata

    out = {}
    for table in TABLES:
        meta = Base.metadata.tables[table]
        out[table] = {
            "c": {c.name for c in meta.constraints if isinstance(c, CheckConstraint)},
            "u": {c.name for c in meta.constraints if isinstance(c, UniqueConstraint)},
            "f": {c.name for c in meta.constraints if isinstance(c, ForeignKeyConstraint)},
            "index": {i.name for i in meta.indexes},
        }
    return out


def test_0099_creates_the_named_rules_the_models_declare(scratch_database):
    _migrate(scratch_database, "upgrade", "head")
    engine = _sync_engine(scratch_database)
    try:
        orm = _orm_names()
        for kind in ("c", "u", "f", "index"):
            actual = _names(engine, kind)
            for table in TABLES:
                assert actual.get(table, set()) == orm[table][kind], (table, kind)

        with engine.connect() as conn:
            for table, column in NEW_COLUMNS:
                exists = conn.execute(text(
                    "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' "
                    "AND table_name = :table AND column_name = :column"),
                    {"table": table, "column": column}).first()
                assert exists, (table, column)

            # The same posture the other ledgers have: row security on, and
            # nothing granted to PUBLIC.
            granted = conn.execute(text(
                "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                "WHERE n.nspname = 'public' AND c.relname = ANY(:tables) AND "
                "(c.relrowsecurity = false OR "
                "has_table_privilege('public', c.oid, 'SELECT,INSERT,UPDATE,DELETE'))"),
                {"tables": list(TABLES)}).all()
            assert granted == []
    finally:
        engine.dispose()

    # The account's market is one of three, and the table says so.
    conn = psycopg2.connect(scratch_database)
    conn.autocommit = True
    try:
        for country in ("KE", "UG", "TZ"):
            assert seed(conn, "vendors", {"country": f"'{country}'"}) is None, country
        refused = seed(conn, "vendors", {"country": "'RW'"})
        assert refused is not None and "ck_vendors_country" in refused, refused
    finally:
        conn.close()


def test_0099_rolls_back_by_parking_what_was_published_and_rolls_forward_again(scratch_database):
    _migrate(scratch_database, "upgrade", "head")
    vendor, listing, licence, advert, card = [str(uuid.uuid4()) for _ in range(5)]
    conn = psycopg2.connect(scratch_database)
    conn.autocommit = True
    try:
        error = seed(conn, "vendors", {"id": f"'{vendor}'"})
        assert error is None, error
        with conn.cursor() as cur:
            for row_id, reference, kind in ((listing, "WST-KEEPME", "offer"),
                                            (advert, "WST-ADVERT", "offer"),
                                            (card, "WST-RATES1", "rate_card")):
                cur.execute(
                    "INSERT INTO commercial_listings (id, reference, owner_vendor_id, engine, kind, "
                    "status, title, country, currency, expires_at) VALUES "
                    "(%s, %s, %s, %s, %s, 'active', 'A listing that must survive', 'KE', 'KES', "
                    "now() + interval '7 days')",
                    (row_id, reference, vendor, "artist" if kind == "rate_card" else "advert", kind),
                )
            cur.execute(
                "INSERT INTO campaign_licences (id, listing_id, rate_card_listing_id, artist_vendor_id, "
                "advertiser_vendor_id, duration_start, duration_end, fee_amount, currency) VALUES "
                "(%s, %s, %s, %s, %s, now(), now() + interval '7 days', 32000, 'KES')",
                (licence, advert, card, vendor, vendor),
            )

        _migrate(scratch_database, "downgrade", PARENT)
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' "
                        "AND table_name = ANY(%s)", (list(TABLES),))
            assert cur.fetchone()[0] == 0, "the six tables must leave the public schema"
            # Parked, not destroyed: the row is still readable where it was put.
            cur.execute("SELECT reference, title FROM _0099.commercial_listings ORDER BY reference")
            assert cur.fetchall() == [
                ("WST-ADVERT", "A listing that must survive"),
                ("WST-KEEPME", "A listing that must survive"),
                ("WST-RATES1", "A listing that must survive"),
            ]
            cur.execute("SELECT fee_amount FROM _0099.campaign_licences")
            assert cur.fetchone() == (32000,)
            for table, column in NEW_COLUMNS:
                cur.execute("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' "
                            "AND table_name = %s AND column_name = %s", (table, column))
                assert cur.fetchone() is None, (table, column)
            # The old country lists are back, and are not validated against a
            # branch that may be in Tanzania.
            cur.execute("SELECT convalidated FROM pg_constraint WHERE conname = 'ck_business_branch_country'")
            assert cur.fetchone() == (False,)

        # A second rollback is a no-op rather than an error: nothing is left to do.
        _migrate(scratch_database, "downgrade", PARENT)
        _migrate(scratch_database, "upgrade", "head")
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' "
                        "AND table_name = ANY(%s)", (list(TABLES),))
            assert cur.fetchone()[0] == len(TABLES)
            cur.execute("SELECT count(*) FROM commercial_listings")
            assert cur.fetchone() == (0,)
            cur.execute("SELECT count(*) FROM _0099.commercial_listings")
            assert cur.fetchone() == (3,)
            for table, column in NEW_COLUMNS:
                cur.execute("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' "
                            "AND table_name = %s AND column_name = %s", (table, column))
                assert cur.fetchone() is not None, (table, column)
    finally:
        conn.close()


def test_0099_leaves_an_empty_database_with_nothing_parked(scratch_database):
    _migrate(scratch_database, "upgrade", "head")
    _migrate(scratch_database, "downgrade", PARENT)
    conn = psycopg2.connect(scratch_database)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema = '_0099'")
            assert cur.fetchone() == (0,)
    finally:
        conn.close()
    _migrate(scratch_database, "upgrade", "head")
