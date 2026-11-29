from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints,
    model_validator,
)

BookNumber = Annotated[int, Field(strict=True, ge=1, le=9_999_999)]
Kes = Annotated[int, Field(strict=True, ge=1, le=1_000_000)]
Code = Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, min_length=10, max_length=10)]


class Body(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class OfferIn(Body):
    goal: Literal['sale', 'new_customer']
    title: str = Field(min_length=3, max_length=120)
    area: str = Field(min_length=2, max_length=100)
    instructions: str = Field(min_length=8, max_length=600)
    price_kes: Kes
    reward_kes: Kes
    places: int = Field(strict=True, ge=1, le=100)
    days: int = Field(strict=True, ge=1, le=30)

    @model_validator(mode='after')
    def reward_below_price(self):
        if self.reward_kes >= self.price_kes:
            raise ValueError('Set a referral reward below the selling price')
        return self


class ReportIn(Body):
    code: Code
    order_no: BookNumber
    customer_no: BookNumber | None = None
    paid_kes: Kes
    checked_payment: StrictBool
    first_purchase: StrictBool = False


class ReversalIn(Body):
    reason: Literal['refund', 'correction']
