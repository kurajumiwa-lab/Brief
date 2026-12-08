"""Soko — the commercial network's tables.

Three engines, one listing:

    clearance  stock that has to move — `stock_clearance`, `supplier_offer`
    advert     a business offering or asking — `offer`, `wanted`, `tender`,
               `partnership`, `event`
    artist     a rate card an advertiser can licence — `rate_card`

They share a lifecycle (draft → active ⇄ paused → sold_out / withdrawn /
expired), a reference a person can read out (`WST-XXXXXX`), a place, a price
and a currency, so they share one table. What differs is where the price comes
from and what may be done with it, and that is enforced here and in the
service — never left to the client.

Money never moves through these tables. A price is a statement. A licence
records that two people agreed on one, and `payment_status` says whether the
artist says they were paid: evidence, not a balance, and nothing here settles
anything.

Six tables:

    commercial_listings               the listing
    commercial_listing_distributions  one share of it, with a tracked link
    commercial_listing_enquiries      a member asking about it
    commercial_listing_events         append-only history
    commercial_listing_reports        a member flagging it
    campaign_licences                 an artist's rate card licensed for an advert
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean, CheckConstraint, Column, DateTime, Float, ForeignKey, Index, Integer, Numeric,
    String, Text, UniqueConstraint, text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base

#: The three engines, in the order they were meant to launch.
ENGINES = ("clearance", "advert", "artist")

#: Which kinds belong to which engine. A kind never crosses engines.
KINDS = {
    "clearance": ("stock_clearance", "supplier_offer"),
    "advert": ("offer", "wanted", "tender", "partnership", "event"),
    "artist": ("rate_card",),
}
ALL_KINDS = tuple(kind for kinds in KINDS.values() for kind in kinds)

STATUSES = ("draft", "active", "paused", "sold_out", "withdrawn", "expired")

#: The network's three markets. A price is never converted between them.
MARKET_COUNTRIES = ("KE", "UG", "TZ")
MARKET_COUNTRY_NAMES = {"KE": "Kenya", "UG": "Uganda", "TZ": "Tanzania"}
COUNTRY_CURRENCY = {"KE": "KES", "UG": "UGX", "TZ": "TZS"}
CURRENCIES = ("KES", "UGX", "TZS")

#: Where a price came from: the person said it, it was read off their stock
#: record, or operations checked it.
PRICE_BASES = ("submitted", "stock_record", "verified")

PRICE_UNITS = (
    "per_item", "per_kg", "per_litre", "per_box", "per_bale", "per_sack", "per_day",
    "per_hour", "per_person", "per_event", "per_package", "per_month", "custom",
)

CHANNELS = ("whatsapp", "instagram", "tiktok", "facebook", "web", "sms", "other")
DISTRIBUTION_STATUSES = ("active", "unavailable", "withdrawn")

ENQUIRY_STATUSES = ("open", "answered", "converted", "closed")

REPORT_REASONS = ("misleading", "duplicate", "prohibited", "expired", "other")
REPORT_STATUSES = ("open", "upheld", "dismissed")

LICENCE_STATUSES = (
    "proposed", "active", "declined", "withdrawal_requested", "withdrawn", "expired",
)
PAYMENT_STATUSES = ("pending", "paid", "disputed")

#: Clearance is stock that has to move. Thirty days is long enough to sell a
#: lot and short enough that a forgotten listing is not still "available".
CLEARANCE_MAX_DAYS = 30

#: No digits or letters that are confused when read out or typed.
REFERENCE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"


def engine_of(kind: str) -> str:
    """The engine a kind belongs to, or a ValueError for a kind that does not exist."""
    for engine, kinds in KINDS.items():
        if kind in kinds:
            return engine
    raise ValueError(f"unknown commercial kind: {kind!r}")


def normalise_market_country(value: str | None) -> str | None:
    """`"Kenya"`, `"ke"`, `"KE"` → `"KE"`. `None` for anything that is not one
    of the three markets, so the caller decides whether that is a default or
    a refusal."""
    raw = (value or "").strip()
    if not raw:
        return None
    code = raw.upper()
    if code in MARKET_COUNTRIES:
        return code
    for market, name in MARKET_COUNTRY_NAMES.items():
        if raw.lower() == name.lower():
            return market
    return None


def _in(column: str, values) -> str:
    return f"{column} IN (" + ", ".join(f"'{v}'" for v in values) + ")"


def _engine_kind_sql() -> str:
    return " OR ".join(
        f"(engine = '{engine}' AND kind IN ({', '.join(repr(k) for k in kinds)}))"
        for engine, kinds in KINDS.items()
    )


def _uuid_fk(table: str, column: str, target: str, ondelete: str, nullable: bool = False):
    return Column(
        UUID(as_uuid=True),
        ForeignKey(target, ondelete=ondelete, name=f"{table}_{column}_fkey"),
        nullable=nullable,
    )


class CommercialListing(Base):
    """One listing, in any of the three engines."""

    __tablename__ = "commercial_listings"
    __table_args__ = (
        UniqueConstraint("reference", name="uq_commercial_listings_reference"),
        CheckConstraint(_in("engine", ENGINES), name="ck_commercial_listings_engine"),
        CheckConstraint(_in("kind", ALL_KINDS), name="ck_commercial_listings_kind"),
        CheckConstraint(_in("status", STATUSES), name="ck_commercial_listings_status"),
        CheckConstraint(_in("country", MARKET_COUNTRIES), name="ck_commercial_listings_country"),
        CheckConstraint(_in("currency", CURRENCIES), name="ck_commercial_listings_currency"),
        CheckConstraint(_in("price_basis", PRICE_BASES), name="ck_commercial_listings_price_basis"),
        CheckConstraint(_in("price_unit", PRICE_UNITS), name="ck_commercial_listings_price_unit"),
        CheckConstraint(_engine_kind_sql(), name="ck_commercial_listings_engine_kind"),
        CheckConstraint("price_amount IS NULL OR price_amount >= 0", name="ck_commercial_listings_price"),
        CheckConstraint("quantity_available IS NULL OR quantity_available >= 0",
                        name="ck_commercial_listings_quantity"),
        CheckConstraint("min_order_quantity >= 1", name="ck_commercial_listings_moq"),
        # A listing that never ends is a listing nobody can trust. Every
        # engine carries a date; clearance's is capped in the service.
        CheckConstraint("expires_at IS NOT NULL", name="ck_commercial_listings_expires"),
        CheckConstraint("(latitude IS NULL) = (longitude IS NULL)", name="ck_commercial_listings_point"),
        Index("ix_commercial_listings_browse", "status", "engine", "country", "created_at"),
        Index("ix_commercial_listings_owner", "owner_vendor_id", "status"),
        Index("ix_commercial_listings_point", "latitude", "longitude"),
        Index("ix_commercial_listings_expires", "status", "expires_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reference = Column(String(16), nullable=False)
    owner_vendor_id = _uuid_fk("commercial_listings", "owner_vendor_id", "vendors.id", "CASCADE")

    engine = Column(String(16), nullable=False)
    kind = Column(String(24), nullable=False)
    status = Column(String(16), nullable=False, default="draft", server_default="draft")

    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=False, default="", server_default="")
    category = Column(String(80), nullable=True)

    country = Column(String(2), nullable=False, default="KE", server_default="KE")
    currency = Column(String(3), nullable=False, default="KES", server_default="KES")

    price_amount = Column(Numeric(14, 2), nullable=True)
    price_unit = Column(String(24), nullable=False, default="per_item", server_default="per_item")
    price_basis = Column(String(16), nullable=False, default="submitted", server_default="submitted")
    quantity_available = Column(Integer, nullable=True)
    quantity_unit = Column(String(40), nullable=True)
    min_order_quantity = Column(Integer, nullable=False, default=1, server_default="1")

    # Where a price and a quantity came from. Both are SET NULL: deleting a
    # stock row must not delete the listing that was created from it.
    stock_item_id = _uuid_fk("commercial_listings", "stock_item_id", "stock_items.id", "SET NULL", nullable=True)
    rate_card_id = _uuid_fk("commercial_listings", "rate_card_id", "vendor_rate_cards.id", "SET NULL", nullable=True)

    town = Column(String(100), nullable=True)
    county = Column(String(100), nullable=True)
    estate = Column(String(120), nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)

    contact_phone = Column(String(30), nullable=True)
    photos = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    #: What an advert or a rate card reaches — the owner's own words, never a
    #: number this platform invented.
    audience = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))

    sponsored = Column(Boolean, nullable=False, default=False, server_default="false")
    sponsored_until = Column(DateTime, nullable=True)
    price_verified_at = Column(DateTime, nullable=True)
    price_verified_by = _uuid_fk("commercial_listings", "price_verified_by", "vendors.id", "SET NULL", nullable=True)

    published_at = Column(DateTime, nullable=True)
    expires_at = Column(DateTime, nullable=False)
    withdrawn_at = Column(DateTime, nullable=True)
    sold_out_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow,
                        server_default=text("now()"))


class CommercialDistribution(Base):
    """One share of a listing: a channel, a tracked link, and whether it still works."""

    __tablename__ = "commercial_listing_distributions"
    __table_args__ = (
        UniqueConstraint("code", name="uq_commercial_distributions_code"),
        CheckConstraint(_in("channel", CHANNELS), name="ck_commercial_distributions_channel"),
        CheckConstraint(_in("status", DISTRIBUTION_STATUSES), name="ck_commercial_distributions_status"),
        CheckConstraint("tracked_visits >= 0", name="ck_commercial_distributions_visits"),
        Index("ix_commercial_distributions_listing", "listing_id", "status"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    listing_id = _uuid_fk("commercial_listing_distributions", "listing_id", "commercial_listings.id", "CASCADE")
    code = Column(String(16), nullable=False)
    channel = Column(String(16), nullable=False)
    status = Column(String(16), nullable=False, default="active", server_default="active")
    created_by_vendor_id = _uuid_fk(
        "commercial_listing_distributions", "created_by_vendor_id", "vendors.id", "SET NULL", nullable=True,
    )
    #: What was posted, in the poster's words — the caption title, not the listing title.
    material_title = Column(String(200), nullable=False, default="", server_default="")
    #: Where a tap lands inside the app. Always a path this platform serves.
    destination_path = Column(String(200), nullable=False)
    tracked_visits = Column(Integer, nullable=False, default=0, server_default="0")
    last_visited_at = Column(DateTime, nullable=True)
    withdrawn_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow,
                        server_default=text("now()"))


class CommercialEnquiry(Base):
    """A member asking about a listing. Contact details are given on consent or not at all."""

    __tablename__ = "commercial_listing_enquiries"
    __table_args__ = (
        CheckConstraint(_in("status", ENQUIRY_STATUSES), name="ck_commercial_enquiries_status"),
        # A contact detail without a consent timestamp is not storable.
        CheckConstraint(
            "(contact_phone IS NULL AND contact_email IS NULL) OR contact_consent_at IS NOT NULL",
            name="ck_commercial_enquiries_consent",
        ),
        CheckConstraint("quantity_requested IS NULL OR quantity_requested > 0",
                        name="ck_commercial_enquiries_quantity"),
        Index("ix_commercial_enquiries_listing", "listing_id", "status", "created_at"),
        Index("ix_commercial_enquiries_member", "member_vendor_id", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    listing_id = _uuid_fk("commercial_listing_enquiries", "listing_id", "commercial_listings.id", "CASCADE")
    member_vendor_id = _uuid_fk("commercial_listing_enquiries", "member_vendor_id", "vendors.id", "CASCADE")
    #: The share this enquiry came through, if any. A plain string: a share can
    #: be withdrawn, and the enquiry must survive that.
    distribution_code = Column(String(16), nullable=True)
    message = Column(Text, nullable=False)
    contact_phone = Column(String(30), nullable=True)
    contact_email = Column(String(255), nullable=True)
    contact_consent_at = Column(DateTime, nullable=True)
    quantity_requested = Column(Integer, nullable=True)
    status = Column(String(16), nullable=False, default="open", server_default="open")
    owner_reply = Column(Text, nullable=True)
    answered_at = Column(DateTime, nullable=True)
    converted_at = Column(DateTime, nullable=True)
    closed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow,
                        server_default=text("now()"))


class CommercialEvent(Base):
    """Append-only history of a listing. Written by the service, never edited."""

    __tablename__ = "commercial_listing_events"
    __table_args__ = (
        Index("ix_commercial_events_listing", "listing_id", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    listing_id = _uuid_fk("commercial_listing_events", "listing_id", "commercial_listings.id", "CASCADE")
    actor_vendor_id = _uuid_fk(
        "commercial_listing_events", "actor_vendor_id", "vendors.id", "SET NULL", nullable=True,
    )
    event_type = Column(String(40), nullable=False)
    payload = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))


class CommercialReport(Base):
    """A member flagging a listing. One per member per listing."""

    __tablename__ = "commercial_listing_reports"
    __table_args__ = (
        UniqueConstraint("listing_id", "reporter_vendor_id", name="uq_commercial_reports_one_per_member"),
        CheckConstraint(_in("reason", REPORT_REASONS), name="ck_commercial_reports_reason"),
        CheckConstraint(_in("status", REPORT_STATUSES), name="ck_commercial_reports_status"),
        Index("ix_commercial_reports_open", "status", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    listing_id = _uuid_fk("commercial_listing_reports", "listing_id", "commercial_listings.id", "CASCADE")
    reporter_vendor_id = _uuid_fk("commercial_listing_reports", "reporter_vendor_id", "vendors.id", "CASCADE")
    reason = Column(String(16), nullable=False)
    detail = Column(Text, nullable=False, default="", server_default="")
    status = Column(String(16), nullable=False, default="open", server_default="open")
    resolved_by_vendor_id = _uuid_fk(
        "commercial_listing_reports", "resolved_by_vendor_id", "vendors.id", "SET NULL", nullable=True,
    )
    resolved_at = Column(DateTime, nullable=True)
    resolution_note = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))


class CampaignLicence(Base):
    """An artist's rate card, licensed for one advert.

    The artist proposes; only the advertiser accepts or declines. An unaccepted
    proposal is the artist's to withdraw at once. A licence in force ends only
    when one side asks and the other confirms — a campaign already running is
    not something one person can switch off.
    """

    __tablename__ = "campaign_licences"
    __table_args__ = (
        UniqueConstraint("listing_id", "rate_card_listing_id", name="uq_campaign_licences_pair"),
        CheckConstraint(_in("status", LICENCE_STATUSES), name="ck_campaign_licences_status"),
        CheckConstraint(_in("payment_status", PAYMENT_STATUSES), name="ck_campaign_licences_payment"),
        CheckConstraint(_in("currency", CURRENCIES), name="ck_campaign_licences_currency"),
        CheckConstraint("duration_end > duration_start", name="ck_campaign_licences_duration"),
        CheckConstraint("fee_amount IS NULL OR fee_amount >= 0", name="ck_campaign_licences_fee"),
        Index("ix_campaign_licences_listing", "listing_id", "status"),
        Index("ix_campaign_licences_artist", "artist_vendor_id", "status"),
        Index("ix_campaign_licences_advertiser", "advertiser_vendor_id", "status"),
        Index("ix_campaign_licences_end", "status", "duration_end"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    #: The advert being licensed.
    listing_id = _uuid_fk("campaign_licences", "listing_id", "commercial_listings.id", "CASCADE")
    #: The artist's rate-card listing.
    rate_card_listing_id = _uuid_fk(
        "campaign_licences", "rate_card_listing_id", "commercial_listings.id", "CASCADE",
    )
    artist_vendor_id = _uuid_fk("campaign_licences", "artist_vendor_id", "vendors.id", "CASCADE")
    advertiser_vendor_id = _uuid_fk("campaign_licences", "advertiser_vendor_id", "vendors.id", "CASCADE")

    status = Column(String(24), nullable=False, default="proposed", server_default="proposed")
    payment_status = Column(String(16), nullable=False, default="pending", server_default="pending")
    duration_start = Column(DateTime, nullable=False)
    duration_end = Column(DateTime, nullable=False)
    fee_amount = Column(Numeric(14, 2), nullable=True)
    currency = Column(String(3), nullable=False, default="KES", server_default="KES")
    terms = Column(Text, nullable=False, default="", server_default="")

    withdrawal_requested_by = _uuid_fk(
        "campaign_licences", "withdrawal_requested_by", "vendors.id", "SET NULL", nullable=True,
    )
    withdrawal_requested_at = Column(DateTime, nullable=True)
    withdrawal_confirmed_at = Column(DateTime, nullable=True)
    accepted_at = Column(DateTime, nullable=True)
    declined_at = Column(DateTime, nullable=True)
    paid_at = Column(DateTime, nullable=True)
    disputed_at = Column(DateTime, nullable=True)
    #: What the advertiser says the licence produced. Their words, their numbers.
    results = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))
    results_recorded_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow,
                        server_default=text("now()"))


__all__ = [
    "ALL_KINDS", "CHANNELS", "CLEARANCE_MAX_DAYS", "COUNTRY_CURRENCY", "CURRENCIES",
    "DISTRIBUTION_STATUSES", "ENGINES", "ENQUIRY_STATUSES", "KINDS", "LICENCE_STATUSES",
    "MARKET_COUNTRIES", "MARKET_COUNTRY_NAMES", "PAYMENT_STATUSES", "PRICE_BASES", "PRICE_UNITS",
    "REFERENCE_ALPHABET", "REPORT_REASONS", "REPORT_STATUSES", "STATUSES",
    "CampaignLicence", "CommercialDistribution", "CommercialEnquiry", "CommercialEvent",
    "CommercialListing", "CommercialReport", "engine_of", "normalise_market_country",
]
