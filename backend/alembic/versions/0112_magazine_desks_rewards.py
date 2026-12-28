"""Add magazine editorial desks and connect accepted reviews to points.

Revision ID: 0112_magazine_desks_rewards
Revises: 0111_wasta_magazine
Create Date: 2026-12-28

The migration is additive for readers: existing department values and every
Edition row stay untouched. It also makes the existing StorySubmission reward
record able to represent a complete magazine contribution and to identify one
reward row per magazine edition. The digest API's 40–4000 character contract is
unchanged; only the database's shared reward-row constraint is relaxed.

Downgrade is deliberately conservative. If new desk rows or magazine-linked
reward rows exist, it refuses rather than deleting or misclassifying them.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0112_magazine_desks_rewards"
down_revision: Union[str, None] = "0111_wasta_magazine"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OLD_DEPARTMENTS = "('stories','satire','comics','cartoons','opinion','photo_video')"
NEW_DEPARTMENTS = (
    "('stories','business','culture','african_voices','technology','lifestyle',"
    "'satire','comics','cartoons','opinion','photo_video')"
)
NEW_DESKS = "('business','culture','african_voices','technology','lifestyle')"


def upgrade() -> None:
    op.drop_constraint("ck_editions_department", "editions", type_="check")
    op.create_check_constraint(
        "ck_editions_department",
        "editions",
        f"department IS NULL OR department IN {NEW_DEPARTMENTS}",
    )

    # Digest writes still validate 40–4000 characters in the service layer.
    # Magazine submissions can be shorter or longer because their canonical
    # content remains on the Edition row.
    op.drop_constraint("ck_story_submission_body", "story_submissions", type_="check")
    op.create_check_constraint(
        "ck_story_submission_body",
        "story_submissions",
        "length(btrim(body)) > 0",
    )
    op.create_unique_constraint(
        "uq_story_submission_published_edition",
        "story_submissions",
        ["published_edition_id"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    new_desk_rows = bind.execute(sa.text(
        f"SELECT count(*) FROM editions WHERE department IN {NEW_DESKS}"
    )).scalar()
    if new_desk_rows:
        raise RuntimeError(
            "Cannot downgrade 0112 while new magazine desk rows exist; "
            "preserve those rows before rolling back"
        )
    linked_rewards = bind.execute(sa.text(
        "SELECT count(*) FROM story_submissions WHERE published_edition_id IS NOT NULL"
    )).scalar()
    if linked_rewards:
        raise RuntimeError(
            "Cannot downgrade 0112 while magazine-linked reward rows exist; "
            "preserve the points ledger before rolling back"
        )
    incompatible_bodies = bind.execute(sa.text(
        "SELECT count(*) FROM story_submissions "
        "WHERE length(btrim(body)) < 40 OR length(body) > 4000"
    )).scalar()
    if incompatible_bodies:
        raise RuntimeError(
            "Cannot restore the digest body constraint while rows fall outside "
            "its original 40–4000 character range"
        )

    op.drop_constraint(
        "uq_story_submission_published_edition", "story_submissions", type_="unique"
    )
    op.drop_constraint("ck_story_submission_body", "story_submissions", type_="check")
    op.create_check_constraint(
        "ck_story_submission_body",
        "story_submissions",
        "length(body) BETWEEN 40 AND 4000",
    )
    op.drop_constraint("ck_editions_department", "editions", type_="check")
    op.create_check_constraint(
        "ck_editions_department",
        "editions",
        f"department IS NULL OR department IN {OLD_DEPARTMENTS}",
    )
