"""The Networking Kitchen joins the desks: `editions.section` gains one value.

The desk list grows the way the product said it would — named publications
grow from the launch sections as editors arrive. The Networking Kitchen is
the first: a recurring editorial theme where culinary talent meets
opportunity, not another event platform selling access. Its first story is
\"Networking Is Not About Paying to Enter. It's About Growing Together.\"

One constraint, replaced. The column is untouched. Downgrade restores the
four launch desks; any edition filed under The Networking Kitchen keeps its
words and loses only its desk label.

Revision ID: 0102_networking_kitchen_section
Revises: 0101_editions_sections
Create Date: 2026-12-16
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0102_networking_kitchen_section"
down_revision: Union[str, None] = "0101_editions_sections"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OLD_CHECK = (
    "section IS NULL OR section IN ('enterprise','ideas','experiences','neighbourhoods')"
)
NEW_CHECK = (
    "section IS NULL OR section IN "
    "('enterprise','ideas','experiences','neighbourhoods','networking-kitchen')"
)


def upgrade() -> None:
    op.drop_constraint("ck_editions_section", "editions", type_="check")
    op.create_check_constraint("ck_editions_section", "editions", NEW_CHECK)


def downgrade() -> None:
    op.drop_constraint("ck_editions_section", "editions", type_="check")
    op.create_check_constraint("ck_editions_section", "editions", OLD_CHECK)
