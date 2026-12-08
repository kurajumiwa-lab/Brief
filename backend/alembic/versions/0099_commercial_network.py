"""Soko — the commercial network: clearance, adverts and artist rate cards.

Three engines share one listing table, six tables in all:

    commercial_listings               the listing
    commercial_listing_distributions  one share of it, with a tracked link
    commercial_listing_enquiries      a member asking about it
    commercial_listing_events         append-only history
    commercial_listing_reports        a member flagging it
    campaign_licences                 an artist's rate card licensed for an advert

Three columns arrive with it:

    vendors.country                the market the account trades in (KE, UG, TZ)
    rate_card_packages.price_currency   a rate card in Kampala is not in KES
    rate_card_packages.service_type     what a package is for

and Tanzania joins the countries MarketTrust and the referral network accept,
because a network that sells in three countries cannot refuse one of them at
the door.

A rollback does not destroy the ledger. Foreign keys are dropped, then a table
that holds rows is parked in a `_0099` schema and an empty one is dropped; a
column whose values are not all the default is parked the same way, in place.
Rolling forward again therefore works — the parked copies keep their own
index and constraint names, because those are per schema — and nothing anybody
published is lost. The parked copies are deliberately not cleaned up: a
rollback that has been run is an operator's decision to look at.

Revision ID: 0099_commercial_network
Revises: 0098_business_page_showcase
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0099_commercial_network"
down_revision: Union[str, None] = "0098_business_page_showcase"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = (
    "commercial_listings",
    "commercial_listing_distributions",
    "commercial_listing_enquiries",
    "commercial_listing_events",
    "commercial_listing_reports",
    "campaign_licences",
)

#: (table, column, referenced table, on delete, nullable). The constraint is
#: named `{table}_{column}_fkey` so a rollback can find every one of them
#: without guessing what the database called them.
FOREIGN_KEYS = (
    ("commercial_listings", "owner_vendor_id", "vendors", "CASCADE", False),
    ("commercial_listings", "stock_item_id", "stock_items", "SET NULL", True),
    ("commercial_listings", "rate_card_id", "vendor_rate_cards", "SET NULL", True),
    ("commercial_listings", "price_verified_by", "vendors", "SET NULL", True),
    ("commercial_listing_distributions", "listing_id", "commercial_listings", "CASCADE", False),
    ("commercial_listing_distributions", "created_by_vendor_id", "vendors", "SET NULL", True),
    ("commercial_listing_enquiries", "listing_id", "commercial_listings", "CASCADE", False),
    ("commercial_listing_enquiries", "member_vendor_id", "vendors", "CASCADE", False),
    ("commercial_listing_events", "listing_id", "commercial_listings", "CASCADE", False),
    ("commercial_listing_events", "actor_vendor_id", "vendors", "SET NULL", True),
    ("commercial_listing_reports", "listing_id", "commercial_listings", "CASCADE", False),
    ("commercial_listing_reports", "reporter_vendor_id", "vendors", "CASCADE", False),
    ("commercial_listing_reports", "resolved_by_vendor_id", "vendors", "SET NULL", True),
    ("campaign_licences", "listing_id", "commercial_listings", "CASCADE", False),
    ("campaign_licences", "rate_card_listing_id", "commercial_listings", "CASCADE", False),
    ("campaign_licences", "artist_vendor_id", "vendors", "CASCADE", False),
    ("campaign_licences", "advertiser_vendor_id", "vendors", "CASCADE", False),
    ("campaign_licences", "withdrawal_requested_by", "vendors", "SET NULL", True),
)

CHECKS = {
    "commercial_listings": (
        ("ck_commercial_listings_engine", "engine IN ('clearance','advert','artist')"),
        ("ck_commercial_listings_kind",
         "kind IN ('stock_clearance','supplier_offer','offer','wanted','tender','partnership','event','rate_card')"),
        ("ck_commercial_listings_status",
         "status IN ('draft','active','paused','sold_out','withdrawn','expired')"),
        ("ck_commercial_listings_country", "country IN ('KE','UG','TZ')"),
        ("ck_commercial_listings_currency", "currency IN ('KES','UGX','TZS')"),
        ("ck_commercial_listings_price_basis", "price_basis IN ('submitted','stock_record','verified')"),
        ("ck_commercial_listings_price_unit",
         "price_unit IN ('per_item','per_kg','per_litre','per_box','per_bale','per_sack','per_day','per_hour',"
         "'per_person','per_event','per_package','per_month','custom')"),
        ("ck_commercial_listings_engine_kind",
         "(engine = 'clearance' AND kind IN ('stock_clearance','supplier_offer')) OR "
         "(engine = 'advert' AND kind IN ('offer','wanted','tender','partnership','event')) OR "
         "(engine = 'artist' AND kind = 'rate_card')"),
        ("ck_commercial_listings_price", "price_amount IS NULL OR price_amount >= 0"),
        ("ck_commercial_listings_quantity", "quantity_available IS NULL OR quantity_available >= 0"),
        ("ck_commercial_listings_moq", "min_order_quantity >= 1"),
        ("ck_commercial_listings_expires", "expires_at IS NOT NULL"),
        ("ck_commercial_listings_point", "(latitude IS NULL) = (longitude IS NULL)"),
    ),
    "commercial_listing_distributions": (
        ("ck_commercial_distributions_channel",
         "channel IN ('whatsapp','instagram','tiktok','facebook','web','sms','other')"),
        ("ck_commercial_distributions_status", "status IN ('active','unavailable','withdrawn')"),
        ("ck_commercial_distributions_visits", "tracked_visits >= 0"),
    ),
    "commercial_listing_enquiries": (
        ("ck_commercial_enquiries_status", "status IN ('open','answered','converted','closed')"),
        ("ck_commercial_enquiries_consent",
         "(contact_phone IS NULL AND contact_email IS NULL) OR contact_consent_at IS NOT NULL"),
        ("ck_commercial_enquiries_quantity", "quantity_requested IS NULL OR quantity_requested > 0"),
    ),
    "commercial_listing_reports": (
        ("ck_commercial_reports_reason",
         "reason IN ('misleading','duplicate','prohibited','expired','other')"),
        ("ck_commercial_reports_status", "status IN ('open','upheld','dismissed')"),
    ),
    "campaign_licences": (
        ("ck_campaign_licences_status",
         "status IN ('proposed','active','declined','withdrawal_requested','withdrawn','expired')"),
        ("ck_campaign_licences_payment", "payment_status IN ('pending','paid','disputed')"),
        ("ck_campaign_licences_currency", "currency IN ('KES','UGX','TZS')"),
        ("ck_campaign_licences_duration", "duration_end > duration_start"),
        ("ck_campaign_licences_fee", "fee_amount IS NULL OR fee_amount >= 0"),
    ),
}

UNIQUE = (
    ("uq_commercial_listings_reference", "commercial_listings", ["reference"]),
    ("uq_commercial_distributions_code", "commercial_listing_distributions", ["code"]),
    ("uq_commercial_reports_one_per_member", "commercial_listing_reports",
     ["listing_id", "reporter_vendor_id"]),
    ("uq_campaign_licences_pair", "campaign_licences", ["listing_id", "rate_card_listing_id"]),
)

INDEXES = (
    ("ix_commercial_listings_browse", "commercial_listings", ["status", "engine", "country", "created_at"]),
    ("ix_commercial_listings_owner", "commercial_listings", ["owner_vendor_id", "status"]),
    ("ix_commercial_listings_point", "commercial_listings", ["latitude", "longitude"]),
    ("ix_commercial_listings_expires", "commercial_listings", ["status", "expires_at"]),
    ("ix_commercial_distributions_listing", "commercial_listing_distributions", ["listing_id", "status"]),
    ("ix_commercial_enquiries_listing", "commercial_listing_enquiries", ["listing_id", "status", "created_at"]),
    ("ix_commercial_enquiries_member", "commercial_listing_enquiries", ["member_vendor_id", "created_at"]),
    ("ix_commercial_events_listing", "commercial_listing_events", ["listing_id", "created_at"]),
    ("ix_commercial_reports_open", "commercial_listing_reports", ["status", "created_at"]),
    ("ix_campaign_licences_listing", "campaign_licences", ["listing_id", "status"]),
    ("ix_campaign_licences_artist", "campaign_licences", ["artist_vendor_id", "status"]),
    ("ix_campaign_licences_advertiser", "campaign_licences", ["advertiser_vendor_id", "status"]),
    ("ix_campaign_licences_end", "campaign_licences", ["status", "duration_end"]),
)

UUID = postgresql.UUID(as_uuid=True)
JSONB = postgresql.JSONB(astext_type=sa.Text())
NOW = sa.text("now()")


def _uuid_fk(table: str, column: str, nullable: bool) -> sa.Column:
    return sa.Column(column, UUID, nullable=nullable)


def upgrade() -> None:
    # ── the account's market ──
    op.add_column("vendors", sa.Column("country", sa.String(2), server_default="KE", nullable=False))
    op.create_check_constraint("ck_vendors_country", "vendors", "country IN ('KE','UG','TZ')")

    # ── a rate card is priced in the currency of its country ──
    op.add_column("rate_card_packages",
                  sa.Column("price_currency", sa.String(3), server_default="KES", nullable=False))
    op.add_column("rate_card_packages",
                  sa.Column("service_type", sa.String(40), server_default="other", nullable=False))
    op.create_check_constraint("ck_rate_card_packages_currency", "rate_card_packages",
                               "price_currency IN ('KES','UGX','TZS')")

    # ── Tanzania joins the countries the rest of the network accepts ──
    for table, name in (("business_branches", "ck_business_branch_country"),
                        ("points_ledger", "ck_points_ledger_country"),
                        ("referral_campaigns", "ck_referral_campaigns_country")):
        op.drop_constraint(name, table, type_="check")
    op.create_check_constraint("ck_business_branch_country", "business_branches",
                               "country_code IN ('KE','ET','UG','TZ')")
    op.create_check_constraint("ck_points_ledger_country", "points_ledger",
                               "country_code IN ('KE','ET','UG','TZ')")
    op.create_check_constraint("ck_referral_campaigns_country", "referral_campaigns",
                               "country_code IN ('KE','UG','ET','TZ')")

    # ── two notifications the commercial network sends ──
    for value in ("LISTING_ENQUIRY", "LICENCE_UPDATE"):
        op.execute(f"ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS '{value}'")

    # ── commercial_listings ──
    op.create_table(
        "commercial_listings",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("reference", sa.String(16), nullable=False),
        _uuid_fk("commercial_listings", "owner_vendor_id", False),
        sa.Column("engine", sa.String(16), nullable=False),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.Column("status", sa.String(16), server_default="draft", nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("category", sa.String(80), nullable=True),
        sa.Column("country", sa.String(2), server_default="KE", nullable=False),
        sa.Column("currency", sa.String(3), server_default="KES", nullable=False),
        sa.Column("price_amount", sa.Numeric(14, 2), nullable=True),
        sa.Column("price_unit", sa.String(24), server_default="per_item", nullable=False),
        sa.Column("price_basis", sa.String(16), server_default="submitted", nullable=False),
        sa.Column("quantity_available", sa.Integer(), nullable=True),
        sa.Column("quantity_unit", sa.String(40), nullable=True),
        sa.Column("min_order_quantity", sa.Integer(), server_default="1", nullable=False),
        _uuid_fk("commercial_listings", "stock_item_id", True),
        _uuid_fk("commercial_listings", "rate_card_id", True),
        sa.Column("town", sa.String(100), nullable=True),
        sa.Column("county", sa.String(100), nullable=True),
        sa.Column("estate", sa.String(120), nullable=True),
        sa.Column("latitude", sa.Float(), nullable=True),
        sa.Column("longitude", sa.Float(), nullable=True),
        sa.Column("contact_phone", sa.String(30), nullable=True),
        sa.Column("photos", JSONB, server_default=sa.text("'[]'::jsonb"), nullable=False),
        sa.Column("audience", JSONB, server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("sponsored", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("sponsored_until", sa.DateTime(), nullable=True),
        sa.Column("price_verified_at", sa.DateTime(), nullable=True),
        _uuid_fk("commercial_listings", "price_verified_by", True),
        sa.Column("published_at", sa.DateTime(), nullable=True),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("withdrawn_at", sa.DateTime(), nullable=True),
        sa.Column("sold_out_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=NOW, nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=NOW, nullable=False),
    )

    # ── commercial_listing_distributions ──
    op.create_table(
        "commercial_listing_distributions",
        sa.Column("id", UUID, primary_key=True),
        _uuid_fk("commercial_listing_distributions", "listing_id", False),
        sa.Column("code", sa.String(16), nullable=False),
        sa.Column("channel", sa.String(16), nullable=False),
        sa.Column("status", sa.String(16), server_default="active", nullable=False),
        _uuid_fk("commercial_listing_distributions", "created_by_vendor_id", True),
        sa.Column("material_title", sa.String(200), server_default="", nullable=False),
        sa.Column("destination_path", sa.String(200), nullable=False),
        sa.Column("tracked_visits", sa.Integer(), server_default="0", nullable=False),
        sa.Column("last_visited_at", sa.DateTime(), nullable=True),
        sa.Column("withdrawn_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=NOW, nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=NOW, nullable=False),
    )

    # ── commercial_listing_enquiries ──
    op.create_table(
        "commercial_listing_enquiries",
        sa.Column("id", UUID, primary_key=True),
        _uuid_fk("commercial_listing_enquiries", "listing_id", False),
        _uuid_fk("commercial_listing_enquiries", "member_vendor_id", False),
        sa.Column("distribution_code", sa.String(16), nullable=True),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("contact_phone", sa.String(30), nullable=True),
        sa.Column("contact_email", sa.String(255), nullable=True),
        sa.Column("contact_consent_at", sa.DateTime(), nullable=True),
        sa.Column("quantity_requested", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(16), server_default="open", nullable=False),
        sa.Column("owner_reply", sa.Text(), nullable=True),
        sa.Column("answered_at", sa.DateTime(), nullable=True),
        sa.Column("converted_at", sa.DateTime(), nullable=True),
        sa.Column("closed_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=NOW, nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=NOW, nullable=False),
    )

    # ── commercial_listing_events ──
    op.create_table(
        "commercial_listing_events",
        sa.Column("id", UUID, primary_key=True),
        _uuid_fk("commercial_listing_events", "listing_id", False),
        _uuid_fk("commercial_listing_events", "actor_vendor_id", True),
        sa.Column("event_type", sa.String(40), nullable=False),
        sa.Column("payload", JSONB, server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("created_at", sa.DateTime(), server_default=NOW, nullable=False),
    )

    # ── commercial_listing_reports ──
    op.create_table(
        "commercial_listing_reports",
        sa.Column("id", UUID, primary_key=True),
        _uuid_fk("commercial_listing_reports", "listing_id", False),
        _uuid_fk("commercial_listing_reports", "reporter_vendor_id", False),
        sa.Column("reason", sa.String(16), nullable=False),
        sa.Column("detail", sa.Text(), server_default="", nullable=False),
        sa.Column("status", sa.String(16), server_default="open", nullable=False),
        _uuid_fk("commercial_listing_reports", "resolved_by_vendor_id", True),
        sa.Column("resolved_at", sa.DateTime(), nullable=True),
        sa.Column("resolution_note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=NOW, nullable=False),
    )

    # ── campaign_licences ──
    op.create_table(
        "campaign_licences",
        sa.Column("id", UUID, primary_key=True),
        _uuid_fk("campaign_licences", "listing_id", False),
        _uuid_fk("campaign_licences", "rate_card_listing_id", False),
        _uuid_fk("campaign_licences", "artist_vendor_id", False),
        _uuid_fk("campaign_licences", "advertiser_vendor_id", False),
        sa.Column("status", sa.String(24), server_default="proposed", nullable=False),
        sa.Column("payment_status", sa.String(16), server_default="pending", nullable=False),
        sa.Column("duration_start", sa.DateTime(), nullable=False),
        sa.Column("duration_end", sa.DateTime(), nullable=False),
        sa.Column("fee_amount", sa.Numeric(14, 2), nullable=True),
        sa.Column("currency", sa.String(3), server_default="KES", nullable=False),
        sa.Column("terms", sa.Text(), server_default="", nullable=False),
        _uuid_fk("campaign_licences", "withdrawal_requested_by", True),
        sa.Column("withdrawal_requested_at", sa.DateTime(), nullable=True),
        sa.Column("withdrawal_confirmed_at", sa.DateTime(), nullable=True),
        sa.Column("accepted_at", sa.DateTime(), nullable=True),
        sa.Column("declined_at", sa.DateTime(), nullable=True),
        sa.Column("paid_at", sa.DateTime(), nullable=True),
        sa.Column("disputed_at", sa.DateTime(), nullable=True),
        sa.Column("results", JSONB, server_default=sa.text("'{}'::jsonb"), nullable=False),
        sa.Column("results_recorded_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), server_default=NOW, nullable=False),
        sa.Column("updated_at", sa.DateTime(), server_default=NOW, nullable=False),
    )

    # ── foreign keys, named so a rollback can find them ──
    for table, column, target, ondelete, _nullable in FOREIGN_KEYS:
        op.create_foreign_key(f"{table}_{column}_fkey", table, target, [column], ["id"], ondelete=ondelete)

    for table, checks in CHECKS.items():
        for name, sql in checks:
            op.create_check_constraint(name, table, sql)
    for name, table, columns in UNIQUE:
        op.create_unique_constraint(name, table, columns)
    for name, table, columns in INDEXES:
        op.create_index(name, table, columns, unique=False)

    # The same posture the other ledgers have: only the application, which
    # owns these tables, reads or writes them. There is no anon key and no
    # direct-from-browser access to settle for.
    for table in TABLES:
        op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"REVOKE ALL ON public.{table} FROM PUBLIC")
        for role in ("anon", "authenticated"):
            op.execute(
                f"DO $$ BEGIN IF EXISTS (SELECT FROM pg_roles WHERE rolname='{role}') THEN "
                f"REVOKE ALL ON public.{table} FROM {role}; END IF; END $$"
            )


def _drop_foreign_keys() -> None:
    for table, column, _target, _ondelete, _nullable in FOREIGN_KEYS:
        op.execute(f"ALTER TABLE public.{table} DROP CONSTRAINT IF EXISTS {table}_{column}_fkey")


def _park_or_drop_table(table: str) -> None:
    """Move a table that holds rows into the `_0099` schema; drop an empty one.

    A schema rather than a renamed table: indexes and constraints keep their
    names inside it, so rolling forward again creates `commercial_listings`
    and its `uq_commercial_listings_reference` index without colliding with
    the parked copy. Renaming the table would leave those names behind in
    `public`, and the next `upgrade` would fail on "relation already exists".
    """
    op.execute(f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM public.{table} LIMIT 1) THEN
                EXECUTE 'CREATE SCHEMA IF NOT EXISTS _0099';
                EXECUTE 'ALTER TABLE public.{table} SET SCHEMA _0099';
            ELSE
                EXECUTE 'DROP TABLE public.{table}';
            END IF;
        END $$;
    """)


def _park_or_drop_column(table: str, column: str, default: str) -> None:
    op.execute(f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM public.{table} WHERE {column} IS DISTINCT FROM '{default}' LIMIT 1) THEN
                EXECUTE 'ALTER TABLE public.{table} RENAME COLUMN {column} TO {column}_0099';
            ELSE
                EXECUTE 'ALTER TABLE public.{table} DROP COLUMN {column}';
            END IF;
        END $$;
    """)


def downgrade() -> None:
    # Foreign keys first. A parked table that kept its constraints would keep
    # their names too, and rolling forward again would collide with them.
    _drop_foreign_keys()
    for table in reversed(TABLES):
        _park_or_drop_table(table)

    # The old country lists, restored without validating what is already in
    # them: a branch in Tanzania stays a branch, it is simply no longer
    # accepted, and saying so is the deploy's problem rather than a rollback's.
    for table, name in (("business_branches", "ck_business_branch_country"),
                        ("points_ledger", "ck_points_ledger_country"),
                        ("referral_campaigns", "ck_referral_campaigns_country")):
        op.drop_constraint(name, table, type_="check")
    op.execute("ALTER TABLE business_branches ADD CONSTRAINT ck_business_branch_country "
               "CHECK (country_code IN ('KE','ET','UG')) NOT VALID")
    op.execute("ALTER TABLE points_ledger ADD CONSTRAINT ck_points_ledger_country "
               "CHECK (country_code IN ('KE','ET','UG')) NOT VALID")
    op.execute("ALTER TABLE referral_campaigns ADD CONSTRAINT ck_referral_campaigns_country "
               "CHECK (country_code IN ('KE','UG','ET')) NOT VALID")

    op.drop_constraint("ck_rate_card_packages_currency", "rate_card_packages", type_="check")
    _park_or_drop_column("rate_card_packages", "service_type", "other")
    _park_or_drop_column("rate_card_packages", "price_currency", "KES")

    op.drop_constraint("ck_vendors_country", "vendors", type_="check")
    _park_or_drop_column("vendors", "country", "KE")
    # The notificationtype members added above stay on the type: PostgreSQL
    # cannot take an enum value back, and a value nobody writes is harmless.
