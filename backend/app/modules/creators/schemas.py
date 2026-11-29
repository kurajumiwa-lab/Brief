from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.modules.event_desk.schemas import PackagesIn, RateCardIn

Tag = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=1, max_length=40)]
Tags = Annotated[list[Tag], Field(max_length=12)]
Platform = Literal['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'other']


class CreatorProfileIn(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)
    city: str = Field(default='', max_length=100)
    niches: Tags = []
    platforms: list[Platform] = Field(default_factory=list, max_length=6)
    languages: Tags = []
    audience_description: str = Field(default='', max_length=300)
    booking_terms: str = Field(default='', max_length=1500)
    is_listed: bool = False
    available: bool = True

    @field_validator('niches', 'platforms', 'languages')
    @classmethod
    def distinct(cls, tags):
        return list(dict.fromkeys(tags))


class WorkspaceIn(PackagesIn):
    # Require an explicit package collection (including [] to remove all).
    card: RateCardIn
    profile: CreatorProfileIn

    @model_validator(mode='after')
    def publishable(self):
        if 'packages' not in self.model_fields_set:
            raise ValueError('Send the complete package list')
        if any(not claim.reported_on for claim in self.card.reach_claims):
            raise ValueError('Each audience figure needs a reporting date')
        if self.card.is_public and self.profile.is_listed:
            if (
                not self.profile.city
                or not self.profile.niches
                or not any(p.is_active for p in self.packages)
            ):
                raise ValueError('Listing in discovery needs a city, a niche and an active package')
        return self
