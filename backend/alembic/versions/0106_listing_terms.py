"""Buyer-facing terms on a shelf line (P0 of docs/market-read-sharkninja.md).

SharkNinja's product pages carry the premium-benefits block (warranty,
returns, delivery). Ours carries only what the seller has put on file:
`warranty_days`, `returns_days` and `delivery_note` are seller-declared,
nullable, shown exactly as written. The network vouches for nothing here —
the tax-invoice offer comes from the invoicing registry instead.
"""

from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "0106_listing_terms"
down_revision: Union[str, None] = "0105_digest"


def upgrade() -> None:
    op.add_column("stock_items", sa.Column("warranty_days", sa.Integer(), nullable=True))
    op.add_column("stock_items", sa.Column("returns_days", sa.Integer(), nullable=True))
    op.add_column("stock_items", sa.Column("delivery_note", sa.String(200), nullable=True))


def downgrade() -> None:
    op.drop_column("stock_items", "delivery_note")
    op.drop_column("stock_items", "returns_days")
    op.drop_column("stock_items", "warranty_days")
