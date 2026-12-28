"""Wasta Magazine input contracts.

The API never trusts a client-supplied review state or feature flag. Writers
choose a format, department, pathway and content; editors and administrators
are the only people who can move a submission through review or featuring.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.editions.models import (
    ARTICLE_DEPARTMENTS,
    COVER_TONES,
    MAGAZINE_DEPARTMENTS,
    MAGAZINE_FORMATS,
    PUBLICATION_PATHS,
    IMAGE_PERMISSIONS,
)
from app.modules.editions.schemas import Body, SlideIn, clean_media

FORMAT_DEPARTMENT = {
    "article": "stories",
    "satire": "satire",
    "comic": "comics",
    "cartoon": "cartoons",
    "opinion": "opinion",
    "photo_story": "photo_video",
    "video_story": "photo_video",
}


class MagazinePublicationIn(Body):
    format: Literal[MAGAZINE_FORMATS]
    department: Literal[MAGAZINE_DEPARTMENTS] | None = None
    title: str = Field(min_length=3, max_length=200)
    summary: str = Field(default="", max_length=400)
    body: str = Field(default="", max_length=20000)
    cover_url: str | None = Field(default=None, max_length=500)
    cover_tone: Literal[COVER_TONES] = "forest"
    tags: list[str] = Field(default_factory=list, max_length=12)
    attribution: str = Field(default="", max_length=240)
    image_permission: Literal[IMAGE_PERMISSIONS] = "not_applicable"
    rights_confirmed: bool = False
    slides: list[SlideIn] = Field(default_factory=list, max_length=100)
    publication_path: Literal[PUBLICATION_PATHS] = "community"
    publish: bool = False
    scheduled_for: datetime | None = None
    comic_series_id: UUID | None = None
    episode_number: int | None = Field(default=None, gt=0)

    @field_validator("cover_url")
    @classmethod
    def _cover_is_a_url(cls, value: str | None) -> str | None:
        return clean_media(value) or None

    @field_validator("tags")
    @classmethod
    def _tags_are_short(cls, value: list[str]) -> list[str]:
        cleaned = []
        for tag in value:
            tag = tag.strip().lower()
            if not tag:
                continue
            if len(tag) > 40:
                raise ValueError("Each tag must be 40 characters or fewer")
            if tag not in cleaned:
                cleaned.append(tag)
        return cleaned

    @model_validator(mode="after")
    def _shape(self):
        if self.format == "article":
            # Stories can choose a real editorial desk. Omitting one retains
            # the original Stories Desk default; existing rows are never
            # reclassified by a migration or by this validator.
            if self.department is None:
                self.department = "stories"
            elif self.department not in ARTICLE_DEPARTMENTS:
                raise ValueError("Choose an article department that exists")
        else:
            expected = FORMAT_DEPARTMENT[self.format]
            if self.department is not None and self.department != expected:
                raise ValueError(f"The {self.format} format belongs in the {expected} department")
            self.department = expected
        if self.comic_series_id is not None and self.format != "comic":
            raise ValueError("Only a comic can belong to a comic series")
        if self.episode_number is not None and self.format != "comic":
            raise ValueError("Only a comic can have an episode number")
        if self.rights_confirmed and self.image_permission == "permission_pending":
            raise ValueError("Permission cannot be confirmed while it is still pending")
        if not self.slides:
            slides = [SlideIn(kind="cover", heading=self.title)]
            if self.body.strip():
                # SlideIn intentionally keeps each scene phone-sized. Long
                # articles are divided into ordered scenes rather than being
                # rejected or silently truncated.
                text = self.body.strip()
                for start in range(0, len(text), 1200):
                    slides.append(SlideIn(kind="story", heading="", body=text[start:start + 1200]))
            if self.format in {"comic", "cartoon", "photo_story"} and self.cover_url:
                slides.append(SlideIn(kind="media", media_url=self.cover_url, media_kind="image"))
            self.slides = slides
        if self.slides and self.slides[0].kind != "cover":
            raise ValueError("The first slide must be the cover")
        if self.format in {"comic", "cartoon", "photo_story", "video_story"} and not any(slide.media_url for slide in self.slides):
            label = "panel" if self.format == "comic" else "artwork or media"
            raise ValueError(f"A {self.format.replace('_', ' ')} needs at least one uploaded {label}")
        if self.format == "video_story" and not any(slide.media_kind == "video" for slide in self.slides):
            raise ValueError("A video story needs at least one video file")
        return self


class MagazinePublicationPatch(Body):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    summary: str | None = Field(default=None, max_length=400)
    department: Literal[MAGAZINE_DEPARTMENTS] | None = None
    cover_url: str | None = Field(default=None, max_length=500)
    cover_tone: Literal[COVER_TONES] | None = None
    tags: list[str] | None = Field(default=None, max_length=12)
    attribution: str | None = Field(default=None, max_length=240)
    image_permission: Literal[IMAGE_PERMISSIONS] | None = None
    rights_confirmed: bool | None = None
    slides: list[SlideIn] | None = Field(default=None, min_length=1, max_length=100)
    scheduled_for: datetime | None = None
    publication_path: Literal[PUBLICATION_PATHS] | None = None

    @field_validator("cover_url")
    @classmethod
    def _cover_is_a_url(cls, value: str | None) -> str | None:
        return clean_media(value) or None

    @field_validator("tags")
    @classmethod
    def _tags_are_short(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return [tag.strip().lower() for tag in value if tag.strip()][:12]

    @model_validator(mode="after")
    def _deck_shape(self):
        if self.slides is not None and self.slides[0].kind != "cover":
            raise ValueError("The first slide must be the cover")
        return self


class ComicSeriesIn(Body):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=4000)
    cover_url: str | None = Field(default=None, max_length=500)
    publish: bool = False

    @field_validator("cover_url")
    @classmethod
    def _cover_is_a_url(cls, value: str | None) -> str | None:
        return clean_media(value) or None


class CreatorProfileIn(Body):
    display_name: str | None = Field(default=None, max_length=120)
    biography: str | None = Field(default=None, max_length=4000)
    avatar_url: str | None = Field(default=None, max_length=500)
    contributor_category: str = Field(default="writer", max_length=40)
    is_listed: bool = False

    @field_validator("avatar_url")
    @classmethod
    def _avatar_is_a_url(cls, value: str | None) -> str | None:
        return clean_media(value) or None


class ReviewIn(Body):
    decision: Literal["in_review", "approved", "rejected"]
    note: str = Field(default="", max_length=4000)
    publish: bool = False


class FeatureIn(Body):
    featured: bool = True


class CommentIn(Body):
    body: str = Field(min_length=1, max_length=2000)


class RoleGrantIn(Body):
    vendor_handle: str = Field(min_length=2, max_length=100)
    role: Literal[
        "contributor", "verified_creator", "editor", "editorial_admin", "platform_admin"
    ]


class ReportIn(Body):
    reason: Literal[
        "copyright", "plagiarism", "defamation", "harassment", "hate_speech",
        "impersonation", "image_permission", "other",
    ]
    details: str = Field(default="", max_length=4000)


class ReportResolveIn(Body):
    decision: Literal["resolved", "dismissed"]
    note: str = Field(default="", max_length=4000)


class SeriesReorderIn(Body):
    episode_ids: list[UUID] = Field(min_length=1, max_length=500)

    @field_validator("episode_ids")
    @classmethod
    def _unique_episodes(cls, value: list[UUID]) -> list[UUID]:
        if len(set(value)) != len(value):
            raise ValueError("Each episode can appear only once")
        return value


class ComicSeriesPatch(Body):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    cover_url: str | None = Field(default=None, max_length=500)
    status: Literal["draft", "published", "removed"] | None = None

    @field_validator("cover_url")
    @classmethod
    def _cover_is_a_url(cls, value: str | None) -> str | None:
        return clean_media(value) or None
