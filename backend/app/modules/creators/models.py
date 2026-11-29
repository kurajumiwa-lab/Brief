"""Opt-in discovery information. Identity, portfolio, services and pricing stay
on the existing vendor/profile and rate card; there is no second creator login.
"""

from sqlalchemy import Boolean, Column, ForeignKey, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base


class CreatorProfile(Base):
    __tablename__ = 'creator_profiles'

    vendor_id = Column(UUID(as_uuid=True), ForeignKey('vendors.id', ondelete='CASCADE'), primary_key=True)
    city = Column(String(100), nullable=False)
    niches = Column(JSONB, nullable=False)
    platforms = Column(JSONB, nullable=False)
    languages = Column(JSONB, nullable=False)
    audience_description = Column(String(300), nullable=False)
    booking_terms = Column(Text, nullable=False)
    is_listed = Column(Boolean, nullable=False, server_default=text('false'))
    available = Column(Boolean, nullable=False, server_default=text('true'))
