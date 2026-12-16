"""What a client may send to the invoicing module.

Every rule here is one a person can be told out loud: a PIN is eleven
characters in KRA's shape, a non-VAT seller never charges VAT, tax amounts
are computed on the server and a client's claim to them is not consulted.
Mirrors the discipline of `modules/editions/schemas.py`: `extra="forbid"`,
whitespace stripped, readable errors.
"""

from __future__ import annotations

import re
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.invoicing.models import (
    MAX_LINES,
    RATE_CODES,
    RATE_PERCENT,
    RATES_BY_STATUS,
    VAT_STATUSES,
)

PIN_PATTERN = re.compile(r"^[AP][0-9]{9}[A-Z]$")
PIN_RULE = "A KRA PIN is 11 characters: A or P, nine digits, one letter — e.g. P051234567K"


def clean_pin(value: str | None) -> str:
    raw = (value or "").strip().upper()
    if not raw:
        return ""
    if not PIN_PATTERN.match(raw):
        raise ValueError(PIN_RULE)
    return raw


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class LineIn(Body):
    item_code: str = Field(default="", max_length=64)
    description: str = Field(min_length=2, max_length=300)
    quantity: Decimal = Field(default=Decimal("1"), gt=0, le=Decimal("999999"))
    unit: str = Field(default="units", max_length=24)
    unit_price_cents: int = Field(ge=0, le=10_000_000_000)
    rate_code: Literal[
        "standard_16", "special_8", "zero", "exempt", "out_of_scope"
    ] = "out_of_scope"

    @field_validator("quantity")
    @classmethod
    def _three_places(cls, value: Decimal) -> Decimal:
        return value.quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)


class InvoiceIn(Body):
    kind: Literal["sale", "credit", "debit"] = "sale"
    original_invoice_id: UUID | None = None
    buyer_name: str = Field(default="Customer", min_length=2, max_length=200)
    buyer_pin: str = Field(default="", max_length=11)
    buyer_contact: str = Field(default="", max_length=200)
    source_movement_id: UUID | None = None
    lines: list[LineIn] = Field(default_factory=list, max_length=MAX_LINES)

    @field_validator("buyer_pin")
    @classmethod
    def _buyer_pin(cls, value: str) -> str:
        return clean_pin(value)

    @model_validator(mode="after")
    def _shape(self):
        if self.kind == "sale" and self.original_invoice_id is not None:
            raise ValueError("A sale invoice does not reference another invoice")
        if self.kind != "sale" and self.original_invoice_id is None:
            raise ValueError("A credit or debit note must name the invoice it corrects")
        return self


class InvoicePatch(Body):
    """Edit a draft. Only the fields that were sent are applied."""

    buyer_name: str | None = Field(default=None, min_length=2, max_length=200)
    buyer_pin: str | None = Field(default=None, max_length=11)
    buyer_contact: str | None = Field(default=None, max_length=200)
    lines: list[LineIn] | None = Field(default=None, min_length=1, max_length=MAX_LINES)

    @field_validator("buyer_pin")
    @classmethod
    def _buyer_pin(cls, value: str | None) -> str | None:
        return None if value is None else clean_pin(value)


class CreditNoteIn(Body):
    """Lines refunded by the note. Empty = credit the whole invoice."""

    buyer_name: str | None = Field(default=None, min_length=2, max_length=200)
    lines: list[LineIn] | None = Field(default=None, max_length=MAX_LINES)
    reason: str = Field(default="", max_length=300)


class ProfileIn(Body):
    kra_pin: str = Field(min_length=11, max_length=11)
    registered_name: str = Field(min_length=2, max_length=200)
    address: str = Field(default="", max_length=300)
    phone: str = Field(default="", max_length=20)
    vat_status: Literal["vat_16", "non_vat", "out_of_scope"] = "non_vat"
    account_map: dict[str, str] = Field(default_factory=dict)

    @field_validator("kra_pin")
    @classmethod
    def _pin(cls, value: str) -> str:
        return clean_pin(value)


def compute_line(line: LineIn) -> tuple[int, int]:
    """Taxable and tax cents, half-up per line. The server's maths — the one
    place totals may come from."""
    taxable = (line.quantity * Decimal(line.unit_price_cents)).quantize(
        Decimal("1"), rounding=ROUND_HALF_UP
    )
    rate = RATE_PERCENT.get(line.rate_code, 0)
    tax = (taxable * Decimal(rate) / Decimal(100)).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return int(taxable), int(tax)


def compute_totals(lines: list[LineIn]) -> dict:
    rates: dict[str, dict[str, int]] = {}
    taxable_total = tax_total = 0
    for line in lines:
        taxable, tax = compute_line(line)
        bucket = rates.setdefault(line.rate_code, {"taxable_cents": 0, "tax_cents": 0})
        bucket["taxable_cents"] += taxable
        bucket["tax_cents"] += tax
        taxable_total += taxable
        tax_total += tax
    return {
        "rates": rates,
        "taxable_cents": taxable_total,
        "tax_cents": tax_total,
        "gross_cents": taxable_total + tax_total,
    }


def check_rate_matrix(vat_status: str, lines: list[LineIn]) -> None:
    """A seller may only issue the rate codes their status allows."""
    allowed = RATES_BY_STATUS.get(vat_status, ("out_of_scope",))
    for line in lines:
        if line.rate_code not in allowed:
            raise ValueError(
                f"With the {vat_status.replace('_', ' ')} status, a line cannot be "
                f"{line.rate_code.replace('_', ' ')}. Allowed: "
                f"{', '.join(code.replace('_', ' ') for code in allowed)}."
            )


__all__ = [
    "Body", "LineIn", "InvoiceIn", "InvoicePatch", "CreditNoteIn", "ProfileIn",
    "compute_line", "compute_totals", "check_rate_matrix", "clean_pin",
    "PIN_PATTERN", "RATE_CODES", "RATE_PERCENT", "RATES_BY_STATUS", "VAT_STATUSES",
]
