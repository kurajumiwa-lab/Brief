"""Record when an account joined, so a listing can say "on Wasta since".

The design review asks a product card to show trust signals a buyer can check.
Four of the five it names already exist as records (a confirmed claim, a verified
standing, a confirmed contact route, completed trades). "Member since" needs one
column that has never existed on `vendors`, and deriving it from a first listing
would be wrong: a person can join, look around for a month, and only then
publish.

`server_default=now()` backfills existing rows at migration time — every account
that already exists is *at least* that old, so the date shown is never later
than the truth. It is deliberately not the first trade date, the first listing
date, or an estimate.

Revision ID: 0093_vendor_created_at
Revises: 0092_business_pages
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0093_vendor_created_at"
down_revision: Union[str, None] = "0092_business_pages"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "vendors",
        sa.Column("created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_vendors_created_at", "vendors", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_vendors_created_at", table_name="vendors")
    op.drop_column("vendors", "created_at")
