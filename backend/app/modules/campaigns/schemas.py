from datetime import date, datetime
from typing import Annotated
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from app.modules.creators.schemas import Platform, Tags

Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
Long = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
Amount = Annotated[int, Field(strict=True, gt=0, le=100_000_000)]


def today():
    return datetime.now(ZoneInfo('Africa/Nairobi')).date()


class Payload(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class CampaignRequirements(Payload):
    objective: Short
    product: Short
    audience: Short
    deliverables: Long
    niches: Tags = []
    platforms: list[Platform] = Field(default_factory=list, max_length=6)


class BriefIn(Payload):
    title: Short
    brief: Long
    location: Short
    budget_kes: Amount
    # Old published briefs remain valid. New clients supply a structured brief.
    requirements: CampaignRequirements | None = None
    deadline: date | None = None

    @field_validator('deadline')
    @classmethod
    def current_deadline(cls, value):
        if value and value < today():
            raise ValueError('Deadline has passed')
        return value

    @model_validator(mode='after')
    def structured_deadline(self):
        if self.requirements and not self.deadline:
            raise ValueError('A structured brief needs a delivery deadline')
        return self


class OfferIn(Payload):
    message: Long
    price_kes: Amount
    attach_rate_card: bool = False
    booking_consent: bool = False  # Older clients promised selection only.


class VersionIn(Payload):
    version: int = Field(strict=True, gt=0)


class FeedbackIn(VersionIn):
    note: Long


class RevisedOfferIn(OfferIn, VersionIn):
    pass


class InviteIn(Payload):
    handle: Short
