"""The editorial desk an edition belongs to: `editions.section`.

One column, additive. The subject kind says what record an edition is
attached to; the section says which desk of the African Stories Network it
publishes under — The Enterprise Journal, The African Essay, The Human Story,
The Local Ledger. It is optional on purpose: an edition about a co-buy need
not join a desk, and every edition written before this one simply has none.

The values are constrained (`enterprise`, `ideas`, `experiences`,
`neighbourhoods`) because a section is a product surface, not free text: the
destination page filters by it and the composer offers it as a closed list.

Rollback drops the column — the desks are a routing label, not anybody's
words, so a downgrade loses nothing that was written.

Revision ID: 0101_editions_sections
Revises: 0100_shop_status_and_reviews
Create Date: 2026-12-11
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0101_editions_sections"
down_revision: Union[str, None] = "0100_shop_status_and_reviews"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SECTION_CHECK = (
    "section IS NULL OR section IN ('enterprise','ideas','experiences','neighbourhoods')"
)


def upgrade() -> None:
    op.add_column("editions", sa.Column("section", sa.String(24), nullable=True))
    op.create_check_constraint("ck_editions_section", "editions", SECTION_CHECK)
    op.create_index("ix_editions_section", "editions", ["section"])


def downgrade() -> None:
    op.drop_index("ix_editions_section", table_name="editions")
    op.drop_constraint("ck_editions_section", "editions", type_="check")
    op.drop_column("editions", "section")
