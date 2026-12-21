"""Bundles and diaspora gifting (P2 + P3 of docs/market-read-sharkninja.md).

`is_bundle` / `bundle_contents` — the merchandising unit SharkNinja sells with
("Bundle up… online only"): two or three goods, one price, one parcel. For the
upcountry lift it is also how one traveller carries several wishes at once.

`diaspora_gift` — their KE line ("Gift Your Loved Ones in Kenya, pay with your
USD card") on our rails: the seller declares they deliver gifts within Kenya
for buyers abroad, who pay them directly. Null means "not declared"; the
network vouches for nothing here.
"""

from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "0108_bundles_and_gifting"
down_revision: Union[str, None] = "0107_payment_methods"


def upgrade() -> None:
    op.add_column("stock_items", sa.Column("is_bundle", sa.Boolean(), nullable=True))
    op.add_column("stock_items", sa.Column("bundle_contents", sa.String(200), nullable=True))
    op.add_column("stock_items", sa.Column("diaspora_gift", sa.Boolean(), nullable=True))


def downgrade() -> None:
    op.drop_column("stock_items", "diaspora_gift")
    op.drop_column("stock_items", "bundle_contents")
    op.drop_column("stock_items", "is_bundle")
