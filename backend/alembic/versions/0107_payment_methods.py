"""How the seller takes payment, declared at the shelf line (P1 of
docs/market-read-sharkninja.md).

Codes, not free text: the chip a buyer sees is exactly one of the promises the
seller ticked. Money always moves directly between the two of them — the
platform never holds it — so `pay_in_3` is a seller-declared plan, not
platform credit. Null means "not on file".
"""

from typing import Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0107_payment_methods"
down_revision: Union[str, None] = "0106_listing_terms"


def upgrade() -> None:
    op.add_column("stock_items", sa.Column("payment_methods", JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("stock_items", "payment_methods")
