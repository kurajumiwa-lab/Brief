"""Owner-managed storefronts, separate from the account that operates them."""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, Float, ForeignKey, Index, Integer, Numeric, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database import Base


class BusinessPage(Base):
    __tablename__ = "business_pages"
    __table_args__ = (
        Index("ix_business_pages_owner", "owner_vendor_id", "created_at"),
        Index("uq_business_pages_primary_owner", "owner_vendor_id", unique=True, postgresql_where=text("is_primary")),
        UniqueConstraint("handle", name="uq_business_pages_handle"),
        CheckConstraint("char_length(name) BETWEEN 1 AND 200", name="ck_business_pages_name"),
        CheckConstraint("status IN ('draft','published','unpublished')", name="ck_business_pages_status"),
        CheckConstraint("(latitude IS NULL) = (longitude IS NULL)", name="ck_business_pages_point"),
        # The directory reads published pages by category; the map and the
        # "near you" filter read them by point. No PostGIS: a composite btree
        # is what the rest of the product uses too.
        Index("ix_business_pages_listing", "status", "category"),
        Index("ix_business_pages_point", "latitude", "longitude"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    owner_vendor_id = Column(UUID(as_uuid=True), ForeignKey("vendors.id", ondelete="CASCADE"), nullable=False)
    handle = Column(String(100), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    category = Column(String(100), nullable=True)
    categories = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    description = Column(Text, nullable=True)
    tagline = Column(String(140), nullable=True)
    location = Column(String(240), nullable=True)
    phone = Column(String(30), nullable=True)
    show_whatsapp = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    logo_url = Column(String(500), nullable=True)
    cover_url = Column(String(500), nullable=True)
    gallery_items = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    hours = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    settings = Column(JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb"))
    # Where a page is, as parts a person can search and a pin they chose. The
    # free-text `location` stays the line the page shows; these say which
    # county, town and estate that line is in.
    county = Column(String(100), nullable=True)
    town = Column(String(100), nullable=True)
    estate = Column(String(120), nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    # The owner's words, for search. Twelve at most; each is short.
    tags = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    # Contacts beyond the call number. `show_whatsapp` still decides whether
    # any number is published on the page.
    whatsapp = Column(String(30), nullable=True)
    website = Column(String(300), nullable=True)
    # draft (owner only) · published (listed) · unpublished (link only).
    status = Column(String(16), nullable=False, default="published", server_default=text("'published'"))
    published_at = Column(DateTime, nullable=True)
    is_primary = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    legacy_data = Column(Boolean, nullable=False, default=False, server_default=text("false"))
    handle_changed_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow, server_default=text("now()"))

    owner = relationship("Vendor", back_populates="business_pages")
    offerings = relationship("BusinessPageOffering", back_populates="business_page", cascade="all, delete-orphan", passive_deletes=True)


class BusinessPageOffering(Base):
    """A page-owned public product, service, rental or event offer."""
    __tablename__ = "business_page_offerings"
    __table_args__ = (
        CheckConstraint("kind IN ('product', 'service', 'rental', 'event')", name="ck_business_page_offerings_kind"),
        CheckConstraint("price_mode IN ('fixed', 'negotiable', 'ask_me')", name="ck_business_page_offerings_price_mode"),
        CheckConstraint("price_kes IS NULL OR price_kes >= 0", name="ck_business_page_offerings_price"),
        Index("ix_business_page_offerings_page_available", "business_page_id", "is_available", "created_at"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    business_page_id = Column(UUID(as_uuid=True), ForeignKey("business_pages.id", ondelete="CASCADE"), nullable=False)
    kind = Column(String(16), nullable=False)
    name = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    category = Column(String(100), nullable=True)
    price_kes = Column(Numeric(12, 2), nullable=True)
    price_mode = Column(String(12), nullable=False, default="fixed", server_default="fixed")
    price_unit = Column(String(50), nullable=True)
    quantity_available = Column(Integer, nullable=True)
    is_available = Column(Boolean, nullable=False, default=True, server_default=text("true"))
    images = Column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    created_at = Column(DateTime, nullable=False, default=datetime.utcnow, server_default=text("now()"))
    updated_at = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow, server_default=text("now()"))
    business_page = relationship("BusinessPage", back_populates="offerings")
