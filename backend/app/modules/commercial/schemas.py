"""Request bodies for the commercial network.

A schema decides the SHAPE of what may be sent; the service decides what may
be done with it. Nothing here trusts a client to say which engine or country a
listing belongs to: `kind` implies the engine, and the country is the owner's
unless they say otherwise — in which case it still has to be one of the three
markets.
"""

from __future__ import annotations

from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, Field

from app.modules.commercial.models import (
    CHANNELS, PRICE_UNITS, REPORT_REASONS,
)


class ListingIn(BaseModel):
    kind: str = Field(min_length=2, max_length=24)
    title: str = Field(min_length=3, max_length=200)
    description: str = Field("", max_length=4000)
    category: Optional[str] = Field(None, max_length=80)
    country: Optional[str] = Field(None, max_length=40)
    currency: Optional[str] = Field(None, max_length=3)
    price_amount: Optional[float] = Field(None, ge=0)
    price_unit: str = Field("per_item", max_length=24)
    quantity_available: Optional[int] = Field(None, ge=0)
    quantity_unit: Optional[str] = Field(None, max_length=40)
    min_order_quantity: int = Field(1, ge=1, le=100_000)
    stock_item_id: Optional[UUID] = None
    town: Optional[str] = Field(None, max_length=100)
    county: Optional[str] = Field(None, max_length=100)
    estate: Optional[str] = Field(None, max_length=120)
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)
    contact_phone: Optional[str] = Field(None, max_length=30)
    photos: list[str] = Field(default_factory=list, max_length=8)
    audience: dict = Field(default_factory=dict)
    # Required. A listing that never ends is a listing nobody can trust, and a
    # missing date is refused here rather than explained later.
    expires_at: datetime
    publish: bool = False
    #: Publish even when this looks like something already listed.
    force: bool = False


class ListingPatch(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = Field(None, max_length=4000)
    category: Optional[str] = Field(None, max_length=80)
    price_amount: Optional[float] = Field(None, ge=0)
    price_currency: Optional[str] = Field(None, max_length=3)
    price_unit: Optional[str] = Field(None, max_length=24)
    quantity_available: Optional[int] = Field(None, ge=0)
    quantity_unit: Optional[str] = Field(None, max_length=40)
    min_order_quantity: Optional[int] = Field(None, ge=1, le=100_000)
    town: Optional[str] = Field(None, max_length=100)
    county: Optional[str] = Field(None, max_length=100)
    estate: Optional[str] = Field(None, max_length=120)
    latitude: Optional[float] = Field(None, ge=-90, le=90)
    longitude: Optional[float] = Field(None, ge=-180, le=180)
    contact_phone: Optional[str] = Field(None, max_length=30)
    photos: Optional[list[str]] = Field(None, max_length=8)
    audience: Optional[dict] = None
    expires_at: Optional[datetime] = None


class ShareIn(BaseModel):
    channel: str = Field("whatsapp", max_length=16)
    material_title: str = Field("", max_length=200)


class EnquiryIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    contact_phone: Optional[str] = Field(None, max_length=30)
    contact_email: Optional[str] = Field(None, max_length=255)
    #: Must be true when a contact detail is sent. A number given without
    #: consent is not stored, and the request is refused rather than stripped.
    contact_consent: bool = False
    quantity_requested: Optional[int] = Field(None, gt=0, le=1_000_000)
    #: The share link this enquiry came through, if any.
    code: Optional[str] = Field(None, max_length=16)


class EnquiryReplyIn(BaseModel):
    reply: str = Field(min_length=1, max_length=2000)


class ReportIn(BaseModel):
    reason: str = Field(max_length=16)
    detail: str = Field("", max_length=1000)


class ReportResolveIn(BaseModel):
    status: str = Field(max_length=16)
    note: str = Field("", max_length=1000)


class SponsorIn(BaseModel):
    days: int = Field(7, ge=1, le=90)


class LicenceIn(BaseModel):
    rate_card_reference: str = Field(min_length=4, max_length=16)
    duration_start: datetime
    duration_end: datetime
    fee_amount: Optional[float] = Field(None, ge=0)
    terms: str = Field("", max_length=2000)


class LicencePaymentIn(BaseModel):
    status: str = Field(max_length=16)
    note: str = Field("", max_length=500)


class LicenceResultsIn(BaseModel):
    results: dict = Field(default_factory=dict)


def known_channel(value: str) -> str:
    channel = (value or "").strip().lower()
    if channel not in CHANNELS:
        raise ValueError(f"channel must be one of {', '.join(CHANNELS)}")
    return channel


def known_price_unit(value: str) -> str:
    unit = (value or "").strip().lower()
    if unit not in PRICE_UNITS:
        raise ValueError(f"price_unit must be one of {', '.join(PRICE_UNITS)}")
    return unit


def known_report_reason(value: str) -> str:
    reason = (value or "").strip().lower()
    if reason not in REPORT_REASONS:
        raise ValueError(f"reason must be one of {', '.join(REPORT_REASONS)}")
    return reason
