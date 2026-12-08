import uuid
from datetime import datetime
from enum import Enum as PyEnum

from sqlalchemy import (
    Boolean, CheckConstraint, Column, DateTime, Enum, Float, ForeignKey, Index, Integer, Numeric, String, Table, Text,
    text as sa_text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database import Base


class VendorRole(str, PyEnum):
    """Every user is a vendor. This tracks their CURRENT mode."""
    SOURCING = "sourcing"       # Currently looking to buy/source
    SELLING = "selling"         # Currently selling/distributing
    BOTH = "both"               # Doing both simultaneously
    DORMANT = "dormant"         # Inactive but still in network


# Vendor-to-vendor relationship (parasitism connections)
vendor_connections = Table(
    'vendor_connections',
    Base.metadata,
    Column('vendor_a_id', UUID(as_uuid=True), ForeignKey('vendors.id'), primary_key=True),
    Column('vendor_b_id', UUID(as_uuid=True), ForeignKey('vendors.id'), primary_key=True),
    Column('connection_type', String(50), default='mutual'),  # mutual, supplier, buyer
    Column('created_at', DateTime, default=datetime.utcnow),
    Column('parasitism_score', Float, default=0.0),  # How much they benefit each other
)


ACCOUNT_KINDS = ("person", "household", "artisan", "institution", "business")


class Vendor(Base):
    """
    Principal account row across people, households, artisans, institutions,
    and businesses. Kept on `vendors` so all existing foreign keys and tokens
    continue working without breaking changes.
    """
    __tablename__ = "vendors"
    __table_args__ = (
        CheckConstraint(
            "account_kind IN ('person','household','artisan','institution','business')",
            name="ck_vendors_account_kind",
        ),
        # The market the account trades in. It decides the currency of anything
        # it prices, and a price is never converted between the three.
        CheckConstraint("country IN ('KE','UG','TZ')", name="ck_vendors_country"),
        CheckConstraint(
            "service_radius_km IS NULL OR (service_radius_km >= 0.5 AND service_radius_km <= 200)",
            name="ck_vendors_service_radius",
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # Identity
    business_name = Column(String(200), nullable=False)
    account_kind = Column(String(24), nullable=False, default="business", server_default="business", index=True)
    hide_exact_location = Column(Boolean, nullable=False, default=True, server_default="true")
    home_storefront_config = Column(JSONB, nullable=False, default=dict, server_default=sa_text("'{}'::jsonb"))
    # Public Page settings (tagline, About text, which sections show). Edited by the owner only.
    public_page = Column(JSONB, nullable=False, default=dict, server_default=sa_text("'{}'::jsonb"))
    # Social seller signals (migration 0068). Each entry is
    # {"platform", "handle", "profile_url", "bio_verified", "checked_at"}.
    # `bio_verified` records that a fetch saw /p/<handle> in the public bio on a
    # date. It is a signal, never standing credit and never a KRA/bank check.
    social_links = Column(JSONB, nullable=False, default=list, server_default=sa_text("'[]'::jsonb"))
    handle_changed_at = Column(DateTime, nullable=True)
    vendor_handle = Column(String(100), unique=True, nullable=False, index=True)  # @handle
    email = Column(String(255), unique=True, nullable=False, index=True)
    phone = Column(String(20))
    allow_direct_calls = Column(Boolean, nullable=False, default=False, server_default="false")
    phone_verified_at = Column(DateTime, nullable=True)  # Set only by a real verification flow/provider.
    fraud_suspended_at = Column(DateTime, nullable=True)  # Eligibility block after reviewed fraud finding.
    password_hash = Column(String(255), nullable=False)

    # Vendor Nature
    current_role = Column(Enum(VendorRole), default=VendorRole.BOTH, nullable=False)
    business_categories = Column(JSONB, default=list)  # ["electronics", "textiles"]
    business_description = Column(Text)
    physical_location = Column(String(500))
    # WHERE THE BUSINESS IS, in the parts a customer searches by. The free-text
    # line above stays the display name of the place; these are what the
    # location search matches and what a card can say without a pin.
    county = Column(String(100))
    town = Column(String(100))
    estate = Column(String(120))
    country = Column(String(2), nullable=False, default="KE", server_default="KE")
    # WHAT CUSTOMERS SAY, kept as two numbers so a listing can be ordered by
    # them without an aggregate join. `rating_avg` is the mean of every
    # published review of this shop (member reviews and till-code customer
    # reviews); NULL means nobody has reviewed it, which is not a zero.
    rating_avg = Column(Numeric(3, 2), nullable=True)
    rating_count = Column(Integer, nullable=False, default=0, server_default="0")
    # How far they serve, from their own pin. Shown on their cards; it never
    # widens the radius a customer chose.
    service_radius_km = Column(Float)
    market_zone_id = Column(UUID(as_uuid=True), ForeignKey("market_zones.id", ondelete="SET NULL"), nullable=True, index=True)
    market_zone_changed_at = Column(DateTime, nullable=True)
    geo_lat = Column(Float)
    geo_lng = Column(Float)
    # Phase 8: opt-in. A vendor's door is listed to nearby people only when they choose it.
    front_door_visible = Column(Boolean, nullable=False, default=False, server_default="false")

    # Finance preference (v2.6 halal-trade brief): 'halal_sharia' vendors are
    # gated out of interest-bearing products (Riba).
    finance_mode = Column(String(20), nullable=False, default="conventional", server_default="conventional")

    # Plan & server-side entitlements (v2.12): starter | readiness | network | institution.
    # Upgrading a plan grants seats, watch capacity and verification SLA priority —
    # it NEVER sets is_verified or approves compliance claims.
    plan_tier = Column(String(24), nullable=False, default="starter", server_default="starter")
    plan_seats_limit = Column(Integer, nullable=False, default=1, server_default="1")
    plan_watches_limit = Column(Integer, nullable=False, default=10, server_default="10")
    plan_updated_at = Column(DateTime, nullable=True)

    # WHEN THE ACCOUNT JOINED.
    #
    # A listing card wants to say "On Wasta since Feb 2024" — one of the few
    # trust facts a marketplace can show without inventing one. The column
    # belongs here rather than being derived from a first listing, because a
    # person can join, look around for a month and then publish.
    created_at = Column(
        DateTime,
        nullable=False,
        default=datetime.utcnow,
        server_default=sa_text("now()"),
        index=True,
    )

    # Network Stats
    network_score = Column(Float, default=0.0, nullable=False)  # How active/valuable in network
    total_stock_moved = Column(Integer, default=0, nullable=False)
    total_sourced = Column(Integer, default=0, nullable=False)
    total_supplied = Column(Integer, default=0, nullable=False)
    # SRM-lite (v2.1 §3.4): how reliably this vendor fulfils what it confirms.
    movements_completed = Column(Integer, default=0, nullable=False, server_default="0")
    movements_cancelled = Column(Integer, default=0, nullable=False, server_default="0")
    # Receipt-backed trades confirmed by both sides. Kept separate from stock
    # movements because that counter is recomputed from `stock_movements`; a
    # shop receipt is a different kind of proof, not a movement to rewrite.
    confirmed_trade_proofs = Column(Integer, default=0, nullable=False, server_default="0")
    # Completed second-hand pass handovers. Counted for both parties only when
    # the swap is atomic and both sides have confirmed.
    resale_trades = Column(Integer, default=0, nullable=False, server_default="0")
    parasitism_index = Column(Float, default=0.0, nullable=False)  # Mutual benefit score

    # POS Integration
    has_pos_connected = Column(Boolean, default=False, nullable=False)
    pos_system_type = Column(String(50))  # square, shopify, custom

    # Status
    is_verified = Column(Boolean, default=False, nullable=False)
    is_patron = Column(Boolean, default=False, nullable=False)  # Can create vendor lists
    joined_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    last_active = Column(DateTime, default=datetime.utcnow, nullable=False)

    # Relationships
    profile = relationship("VendorProfile", back_populates="vendor", uselist=False)
    business_pages = relationship(
        "BusinessPage", back_populates="owner", cascade="all, delete-orphan", passive_deletes=True,
        order_by="BusinessPage.created_at",
    )
    stock_items = relationship("StockItem", back_populates="vendor", foreign_keys="StockItem.vendor_id")
    pos_connections = relationship("POSConnection", back_populates="vendor")
    created_events = relationship("Event", back_populates="organizer")
    tool_listings = relationship("ToolListing", back_populates="vendor")

    # Vendor connections (parasitism network). Rows are written directly through
    # `vendor_connections` (see routes/vendors.py) so the extra columns are kept.
    connections = relationship(
        "Vendor",
        secondary=vendor_connections,
        primaryjoin=id == vendor_connections.c.vendor_a_id,
        secondaryjoin=id == vendor_connections.c.vendor_b_id,
        backref="connected_by",
        viewonly=True,
    )


class ProfileHandleRedirect(Base):
    __tablename__ = "profile_handle_redirects"
    old_handle = Column(String(100), primary_key=True)
    vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False)
    business_page_id = Column(UUID(as_uuid=True), ForeignKey("business_pages.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=sa_text("now()"))
    __table_args__ = (Index("idx_profile_handle_redirects_vendor", "vendor_id"), Index("ix_profile_handle_redirects_page", "business_page_id"))


class VendorProfile(Base):
    __tablename__ = "vendor_profiles"
    __table_args__ = (
        CheckConstraint("onboarding_state IN ('pending', 'done', 'skipped')",
                        name="ck_vendor_profiles_onboarding_state"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    vendor_id = Column(UUID(as_uuid=True), ForeignKey('vendors.id'), unique=True, nullable=False)

    # Onboarding (migration 0042): what the person does, and whether they finished or skipped.
    activities = Column(JSONB, nullable=False, default=list, server_default=sa_text("'[]'::jsonb"))
    onboarding_state = Column(String(12), nullable=False, default="pending", server_default="pending")

    # What they typically deal in
    primary_goods = Column(JSONB, default=list)  # What they usually stock
    sourcing_interests = Column(JSONB, default=list)  # What they look to buy
    supply_capacity = Column(JSONB, default=dict)  # Volume capabilities

    # Business details
    business_registration = Column(String(100))
    tax_id = Column(String(100))
    warehouse_address = Column(Text)
    operating_hours = Column(JSONB)

    # Network preferences
    preferred_regions = Column(JSONB, default=list)
    min_order_value = Column(Float, default=0)
    accepts_bulk = Column(Boolean, default=True)
    offers_credit = Column(Boolean, default=False)

    # Display
    logo_url = Column(String(500))
    banner_url = Column(String(500))
    portfolio_images = Column(JSONB, default=list)
    # Selected work (v2.16): the case-study capability that used to live on a
    # separate creative-portfolio page. A list of small, public records —
    # {title, summary, outcome, discipline, year, image_url} — carried by the
    # shop front, because that is where a buyer already looks before hiring.
    work_items = Column(JSONB, default=list)
    # The gallery board (v2.18): the photographs a page is read by before its
    # words. A list of {image_url, caption, tag} — the tag comes from a fixed
    # vocabulary (see `services/gallery_showcase.py`) so the chips filter.
    gallery_items = Column(JSONB, nullable=False, default=list, server_default=sa_text("'[]'::jsonb"))

    vendor = relationship("Vendor", back_populates="profile")
