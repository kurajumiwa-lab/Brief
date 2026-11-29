"""One revocable read-only ChatGPT grant per member. Only digests at rest."""

from sqlalchemy import Column, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import UUID
from app.database import Base


class MCPGrant(Base):
    __tablename__ = 'creator_mcp_grants'
    vendor_id = Column(UUID(as_uuid=True), ForeignKey('vendors.id', ondelete='CASCADE'), primary_key=True)
    client_id = Column(String(160), nullable=False)
    resource = Column(String(500), nullable=False)
    redirect_uri = Column(String(500), nullable=False)
    scope = Column(String(80), nullable=False)
    challenge = Column(String(43), nullable=False)
    code_hash = Column(String(64), unique=True)
    access_hash = Column(String(64), unique=True)
    refresh_hash = Column(String(64), unique=True)
    code_expires = Column(DateTime, nullable=False)
    access_expires = Column(DateTime)
    grant_expires = Column(DateTime, nullable=False)
