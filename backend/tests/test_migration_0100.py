"""Migration 0100 (shop statuses that carry an offer, and a member's review of a shop).

Three things are checked, and all three are the kind that only break in
production:

  · the migration and the ORM describe the same schema — the same named CHECK
    constraints, unique constraints, foreign keys and indexes. Every other
    test boots from the ORM, so drift would otherwise go unnoticed until
    `alembic upgrade head` is the only thing that runs;
  · the backfill is right: the views a status already has become its counter,
    and a shop that already has published branch reviews starts with a rating;
  · a rollback parks the reviews people wrote instead of destroying them, and
    rolling forward again works on a database that is not empty.
"""

import uuid

import psycopg2
import pytest
from sqlalchemy import CheckConstraint, ForeignKeyConstraint, UniqueConstraint, text

from scripts.migration_drill import seed
from tests.test_migration_0040 import _alembic, _sync_engine
from tests.test_migration_drill import scratch_database  # noqa: F401  (fixture)

TABLES = ("business_statuses", "status_touches", "shop_reviews")
NEW_COLUMNS = (
    ("vendors", "rating_avg"),
    ("vendors", "rating_count"),
    ("business_statuses", "purpose"),
    ("business_statuses", "price_amount"),
    ("business_statuses", "price_currency"),
    ("business_statuses", "was_amount"),
    ("business_statuses", "discount_percent"),
    ("business_statuses", "stock_item_id"),
    ("business_statuses", "listing_id"),
    ("business_statuses", "pinned_at"),
    ("business_statuses", "out_of_stock_at"),
    ("business_statuses", "view_count"),
    ("business_statuses", "tap_count"),
)
PARENT = "0099_commercial_network"


def _migrate(url: str, *args: str) -> None:
    result = _alembic(url, *args)
    assert result.returncode == 0, result.stdout + result.stderr


def _names(engine, kind: str) -> dict[str, set[str]]:
    """{table: {constraint or index name}} for one kind of thing.

    Indexes that exist only to back a constraint are not listed: they are
    that constraint, which is compared on its own.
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


def _vendor(conn, vendor_id: str, handle: str) -> None:
    # `seed` fills every required column the way the drill does, so this test
    # does not have to know what a vendor row needs.
    error = seed(conn, "vendors", {"id": f"'{vendor_id}'", "business_name": f"'Shop {handle}'",
                                   "vendor_handle": f"'{handle}'", "email": f"'{handle}@example.com'"})
    assert error is None, error


def _status(conn, status_id: str, vendor_id: str) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO business_statuses (id, vendor_id, kind, body, created_at, expires_at) "
            "VALUES (%s, %s, 'text', 'Fresh stock', now(), now() + interval '1 day')",
            (status_id, vendor_id))


def test_0100_creates_the_named_rules_the_models_declare(scratch_database):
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
    finally:
        engine.dispose()


def test_0100_enforces_in_the_database_what_the_service_enforces_in_python(scratch_database):
    """A rule the database keeps cannot be lost by a caller that forgets it."""
    _migrate(scratch_database, "upgrade", "head")
    shop, reviewer, status = [str(uuid.uuid4()) for _ in range(3)]
    conn = psycopg2.connect(scratch_database)
    conn.autocommit = True
    try:
        _vendor(conn, shop, "db-shop")
        _vendor(conn, reviewer, "db-reviewer")
        _status(conn, status, shop)
        with conn.cursor() as cur:
            cur.execute("INSERT INTO stock_items (id, vendor_id, name, quantity_in_stock, "
                        "quantity_reserved, quantity_available, unit_of_measure, min_order_quantity, "
                        "source, visible_to_network, created_at, updated_at) "
                        "VALUES (%s, %s, 'Beans', 10, 0, 10, 'kg', 1, 'MANUAL_ENTRY', true, now(), now())",
                        (str(uuid.uuid4()), shop))

            def refused(sql: str, params: tuple, constraint: str) -> None:
                try:
                    cur.execute(sql, params)
                except psycopg2.Error as exc:
                    assert constraint in str(exc), (constraint, exc)
                else:
                    raise AssertionError(f"{constraint} did not refuse the row")

            # A status is about one product.
            refused("UPDATE business_statuses SET stock_item_id = %s, listing_id = %s WHERE id = %s",
                    (str(uuid.uuid4()), str(uuid.uuid4()), status), "ck_business_status_one_product")
            # A reach belongs to a member or to a device, never both and never neither.
            refused("INSERT INTO status_touches (id, status_id, kind) VALUES (%s, %s, 'tap')",
                    (str(uuid.uuid4()), status), "ck_status_touch_one_identity")
            refused("INSERT INTO status_touches (id, status_id, kind, viewer_id, device_key_hash) "
                    "VALUES (%s, %s, 'tap', %s, %s)",
                    (str(uuid.uuid4()), status, reviewer, "a" * 64), "ck_status_touch_one_identity")
            # One person, once, per kind.
            cur.execute("INSERT INTO status_touches (id, status_id, kind, viewer_id) VALUES (%s, %s, 'tap', %s)",
                        (str(uuid.uuid4()), status, reviewer))
            refused("INSERT INTO status_touches (id, status_id, kind, viewer_id) VALUES (%s, %s, 'tap', %s)",
                    (str(uuid.uuid4()), status, reviewer), "uq_status_touch_viewer")
            # The same person may view and tap: those are two different things.
            cur.execute("INSERT INTO status_touches (id, status_id, kind, viewer_id) VALUES (%s, %s, 'view', %s)",
                        (str(uuid.uuid4()), status, reviewer))

            # A review: not of yourself, one to five stars, once per member.
            refused("INSERT INTO shop_reviews (id, shop_vendor_id, reviewer_vendor_id, rating) "
                    "VALUES (%s, %s, %s, 5)", (str(uuid.uuid4()), shop, shop), "ck_shop_review_not_self")
            refused("INSERT INTO shop_reviews (id, shop_vendor_id, reviewer_vendor_id, rating) "
                    "VALUES (%s, %s, %s, 6)", (str(uuid.uuid4()), shop, reviewer), "ck_shop_review_rating")
            cur.execute("INSERT INTO shop_reviews (id, shop_vendor_id, reviewer_vendor_id, rating) "
                        "VALUES (%s, %s, %s, 5)", (str(uuid.uuid4()), shop, reviewer))
            refused("INSERT INTO shop_reviews (id, shop_vendor_id, reviewer_vendor_id, rating) "
                    "VALUES (%s, %s, %s, 4)", (str(uuid.uuid4()), shop, reviewer), "uq_shop_review_pair")
    finally:
        conn.close()


def test_0100_backfills_what_already_exists(scratch_database):
    """A shop does not start from zero because the feature arrived late."""
    _migrate(scratch_database, "upgrade", PARENT)
    shop, other, third, status, branch, pending = [str(uuid.uuid4()) for _ in range(6)]
    conn = psycopg2.connect(scratch_database)
    conn.autocommit = True
    try:
        _vendor(conn, shop, "old-shop")
        _vendor(conn, other, "old-viewer")
        _vendor(conn, third, "old-viewer-two")
        _status(conn, status, shop)
        with conn.cursor() as cur:
            for viewer in (other, third):
                cur.execute("INSERT INTO status_views (id, status_id, viewer_id) VALUES (%s, %s, %s)",
                            (str(uuid.uuid4()), status, viewer))
            for branch_id, state in ((branch, "active"), (pending, "pending")):
                cur.execute(
                    "INSERT INTO business_branches (id, vendor_id, country_code, branch_name, address_text, "
                    "status, verification_level, created_at, updated_at) "
                    "VALUES (%s, %s, 'KE', %s, 'Main road', %s, 0, now(), now())",
                    (branch_id, shop, f"Branch {branch_id[:6]}", state))
            for branch_id, reviewer, rating, state, current in (
                (branch, other, 4, "published", True),    # counts
                (branch, third, 1, "removed", True),      # taken down: does not count
                (branch, other, 2, "published", False),   # an old version: does not count
                (pending, third, 5, "published", True),   # a branch that is not public yet: does not count
            ):
                cur.execute(
                    "INSERT INTO business_reviews (id, branch_id, reviewer_vendor_id, rating, evidence_tier, "
                    "evidence_weight, status, version, is_current, created_at) "
                    "VALUES (%s, %s, %s, %s, 'unverified', 0.25, %s, 1, %s, now())",
                    (str(uuid.uuid4()), branch_id, reviewer, rating, state, current))

        _migrate(scratch_database, "upgrade", "head")
        with conn.cursor() as cur:
            cur.execute("SELECT purpose, view_count, tap_count, pinned_at, out_of_stock_at "
                        "FROM business_statuses WHERE id = %s", (status,))
            assert cur.fetchone() == ("note", 2, 0, None, None)
            cur.execute("SELECT rating_count, rating_avg FROM vendors WHERE id = %s", (shop,))
            assert cur.fetchone() == (1, 4)
            cur.execute("SELECT rating_count, rating_avg FROM vendors WHERE id = %s", (other,))
            assert cur.fetchone() == (0, None)
    finally:
        conn.close()


def test_0100_rolls_back_by_parking_the_reviews_and_rolls_forward_again(scratch_database):
    _migrate(scratch_database, "upgrade", "head")
    shop, reviewer, status = [str(uuid.uuid4()) for _ in range(3)]
    conn = psycopg2.connect(scratch_database)
    conn.autocommit = True
    try:
        _vendor(conn, shop, "keep-shop")
        _vendor(conn, reviewer, "keep-reviewer")
        _status(conn, status, shop)
        with conn.cursor() as cur:
            cur.execute("INSERT INTO shop_reviews (id, shop_vendor_id, reviewer_vendor_id, rating, comment) "
                        "VALUES (%s, %s, %s, 5, 'A review that must survive')",
                        (str(uuid.uuid4()), shop, reviewer))
            cur.execute("INSERT INTO status_touches (id, status_id, kind, device_key_hash) "
                        "VALUES (%s, %s, 'view', %s)", (str(uuid.uuid4()), status, "b" * 64))

        _migrate(scratch_database, "downgrade", PARENT)
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' "
                        "AND table_name = ANY(%s)", (["status_touches", "shop_reviews"],))
            assert cur.fetchone()[0] == 0, "the new tables must leave the public schema"
            # Parked, not destroyed: the words are still readable where they were put.
            cur.execute("SELECT comment FROM _0100.shop_reviews")
            assert cur.fetchall() == [("A review that must survive",)]
            for table, column in NEW_COLUMNS:
                cur.execute("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' "
                            "AND table_name = %s AND column_name = %s", (table, column))
                assert cur.fetchone() is None, (table, column)
            # What 0036 made is still there, under the name it had.
            cur.execute("SELECT 1 FROM pg_indexes WHERE schemaname = 'public' "
                        "AND indexname = 'ix_business_statuses_vendor'")
            assert cur.fetchone() is not None

        # A second rollback is a no-op rather than an error: nothing is left to do.
        _migrate(scratch_database, "downgrade", PARENT)
        _migrate(scratch_database, "upgrade", "head")
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' "
                        "AND table_name = ANY(%s)", (["status_touches", "shop_reviews"],))
            assert cur.fetchone()[0] == 2
            cur.execute("SELECT count(*) FROM public.shop_reviews")
            assert cur.fetchone() == (0,)
            cur.execute("SELECT count(*) FROM _0100.shop_reviews")
            assert cur.fetchone() == (1,)
            # The status is still a status, with its views.
            cur.execute("SELECT count(*) FROM status_views WHERE status_id = %s", (status,))
            assert cur.fetchone() == (0,)
            for table, column in NEW_COLUMNS:
                cur.execute("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' "
                            "AND table_name = %s AND column_name = %s", (table, column))
                assert cur.fetchone() is not None, (table, column)
    finally:
        conn.close()


def test_0100_leaves_an_empty_database_with_nothing_parked(scratch_database):
    _migrate(scratch_database, "upgrade", "head")
    _migrate(scratch_database, "downgrade", PARENT)
    conn = psycopg2.connect(scratch_database)
    conn.autocommit = True
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema = '_0100'")
            assert cur.fetchone() == (0,)
    finally:
        conn.close()
    _migrate(scratch_database, "upgrade", "head")
