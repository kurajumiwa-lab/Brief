"""What a client may send. Everything here is a rule a person can be told.

The composer is a guided flow, so most of these limits are generous on purpose:
a slide is a paragraph, not an article, and a deck is at most twelve slides —
long enough to explain an event, short enough that a phone can hold it.
"""

from __future__ import annotations

from typing import Literal
from urllib.parse import urlparse
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.editions.models import (
    COVER_TONES,
    MAX_SLIDES,
    MEDIA_KINDS,
    MIN_SLIDES,
    SECTIONS,
    SLIDE_KINDS,
)

LINK_RULE = "Links must be an https:// address or a page inside Wasta"
MEDIA_RULE = "Media must be an uploaded file or an https:// address"


def clean_link(value: str | None, *, rule: str = LINK_RULE) -> str:
    """An in-app path or an https URL — and nothing else.

    `javascript:` and `data:` are the two schemes that turn a link a stranger
    published into code running in a reader's browser, and a protocol-relative
    `//host` is an external link wearing a path's clothes. All three are
    refused here rather than in the renderer, so no client has to remember.
    """
    raw = (value or "").strip()
    if not raw:
        return ""
    if raw.startswith("/") and not raw.startswith("//"):
        return raw
    parsed = urlparse(raw)
    if parsed.scheme == "https" and parsed.netloc:
        return raw
    raise ValueError(rule)


def clean_media(value: str | None) -> str:
    raw = clean_link(value, rule=MEDIA_RULE)
    if raw and not raw.startswith("/static/"):
        parsed = urlparse(raw)
        if not parsed.netloc:
            raise ValueError(MEDIA_RULE)
    return raw


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class SlideIn(Body):
    kind: Literal[SLIDE_KINDS]
    heading: str = Field(default="", max_length=120)
    body: str = Field(default="", max_length=1200)
    bullets: list[str] = Field(default_factory=list, max_length=6)
    media_url: str | None = Field(default=None, max_length=500)
    media_kind: Literal[MEDIA_KINDS] | None = None
    cta_label: str = Field(default="", max_length=60)
    cta_url: str = Field(default="", max_length=500)
    # A speaker note: never shown to a reader, kept for the publisher.
    note: str = Field(default="", max_length=600)

    @field_validator("bullets")
    @classmethod
    def _short_bullets(cls, value: list[str]) -> list[str]:
        for line in value:
            if len(line) > 140:
                raise ValueError("Each line must be 140 characters or fewer")
        return [line for line in value if line]

    @field_validator("media_url")
    @classmethod
    def _media_is_a_url(cls, value: str | None) -> str:
        return clean_media(value)

    @field_validator("cta_url")
    @classmethod
    def _cta_is_a_url(cls, value: str) -> str:
        return clean_link(value)

    @model_validator(mode="after")
    def _media_pair(self):
        if self.media_url and not self.media_kind:
            raise ValueError("Say whether the file is an image, audio or video")
        if self.media_kind and not self.media_url:
            raise ValueError("Add the file for this slide")
        if self.kind == "media" and not self.media_url:
            raise ValueError("A media slide needs a file")
        return self

    def stored(self) -> dict:
        """The JSONB shape. Empty strings are dropped so a slide is what it says."""
        out = {"kind": self.kind}
        for key in ("heading", "body", "note", "cta_label", "cta_url"):
            value = getattr(self, key)
            if value:
                out[key] = value
        if self.bullets:
            out["bullets"] = self.bullets
        if self.media_url:
            out["media_url"] = self.media_url
            out["media_kind"] = self.media_kind
        return out

    def has_content(self) -> bool:
        return bool(self.heading or self.body or self.bullets or self.media_url)


class EditionIn(Body):
    """Create an edition. The template decides what it is attached to."""

    template: str = Field(min_length=2, max_length=40)
    subject_id: UUID | None = None
    title: str = Field(min_length=3, max_length=200)
    summary: str = Field(default="", max_length=400)
    cover_url: str | None = Field(default=None, max_length=500)
    cover_tone: Literal[COVER_TONES] = "forest"
    # The editorial desk this story joins, when it joins one. Choosing one is
    # how a story finds its readers under a publication identity.
    section: Literal[SECTIONS] | None = None
    destination_url: str | None = Field(default=None, max_length=500)
    slides: list[SlideIn] = Field(min_length=MIN_SLIDES, max_length=MAX_SLIDES)
    publish: bool = False

    @field_validator("cover_url")
    @classmethod
    def _cover_is_a_url(cls, value: str | None) -> str:
        return clean_media(value)

    @field_validator("destination_url")
    @classmethod
    def _destination_is_a_url(cls, value: str | None) -> str:
        return clean_link(value)

    @model_validator(mode="after")
    def _deck_shape(self):
        if self.slides[0].kind != "cover":
            raise ValueError("The first slide is the cover")
        return self


class EditionPatch(Body):
    """Edit. Only the fields that were sent are applied."""

    title: str | None = Field(default=None, min_length=3, max_length=200)
    summary: str | None = Field(default=None, max_length=400)
    cover_url: str | None = Field(default=None, max_length=500)
    cover_tone: Literal[COVER_TONES] | None = None
    section: Literal[SECTIONS] | None = None
    destination_url: str | None = Field(default=None, max_length=500)
    slides: list[SlideIn] | None = Field(default=None, min_length=MIN_SLIDES, max_length=MAX_SLIDES)

    @field_validator("cover_url")
    @classmethod
    def _cover_is_a_url(cls, value: str | None) -> str:
        return clean_media(value)

    @field_validator("destination_url")
    @classmethod
    def _destination_is_a_url(cls, value: str | None) -> str:
        return clean_link(value)

    @model_validator(mode="after")
    def _deck_shape(self):
        if self.slides is not None and self.slides[0].kind != "cover":
            raise ValueError("The first slide is the cover")
        return self


class SubjectIn(Body):
    """The subject picker in the composer: one kind, one id."""

    kind: Literal["event", "co_buy", "seller", "service", "group"]
    id: UUID


class AttachmentIn(Body):
    """A check that the person may attach an edition to a record."""

    template: str = Field(min_length=2, max_length=40)
    subject_id: UUID
