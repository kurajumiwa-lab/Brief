"""Read-only social account connections. No publishing credentials or self-reports here."""

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from app.database import Base


class TikTokState(Base):
    __tablename__ = 'creator_tiktok_states'
    vendor_id = Column(UUID(as_uuid=True), ForeignKey('vendors.id', ondelete='CASCADE'), primary_key=True)
    digest = Column(String(64), nullable=False, unique=True)
    browser_digest = Column(String(64), nullable=False)
    expires_at = Column(DateTime, nullable=False)
    requested_stats = Column(Boolean, nullable=False)


class TikTokLink(Base):
    __tablename__ = 'creator_tiktok_links'
    vendor_id = Column(UUID(as_uuid=True), ForeignKey('vendors.id', ondelete='CASCADE'), primary_key=True)
    open_id = Column(String(160), nullable=False, unique=True)
    # Only the service can decrypt (access token + refresh token). A separate keyring
    # supports rotation without replacing the app's JWT signing key or user sessions.
    sealed = Column(Text)
    expires_at = Column(DateTime, nullable=False)
    refresh_until = Column(DateTime, nullable=False)
    scopes = Column(JSONB, nullable=False)
    metrics = Column(JSONB, nullable=False)
    fetched_at = Column(DateTime)
    display_name = Column(String(160), nullable=False, default='')
    share = Column(Boolean, nullable=False, default=False)
