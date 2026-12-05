"""Business pages become a showcase: place, tags, contacts and a status.

A page was a name, a niche, a description and a picture. A directory that is
meant to be looked at needs more than that, and an owner needs to be able to
finish a page in private before strangers see it.

    status        draft (owner only) · published (listed) · unpublished (link only)
    published_at  when it was first published
    tags          the owner's own words, for search
    whatsapp      a WhatsApp number, separate from the call number
    website       a link the page can show
    county, town, estate, latitude, longitude
                  where the business is, as parts and as a pin

`status` starts from the flag that already said whether a page could be
discovered, so a page that was switched off stays off and every other page
keeps the listing it had.

Revision ID: 0098_business_page_showcase
Revises: 0097_location_system
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0098_business_page_showcase"
down_revision: Union[str, None] = "0097_location_system"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PAGES = "business_pages"


def upgrade() -> None:
    op.add_column(PAGES, sa.Column("status", sa.String(16), server_default="published", nullable=False))
    op.add_column(PAGES, sa.Column("published_at", sa.DateTime(), nullable=True))
    op.add_column(PAGES, sa.Column("tags", postgresql.JSONB(astext_type=sa.Text()),
                                   server_default=sa.text("'[]'::jsonb"), nullable=False))
    op.add_column(PAGES, sa.Column("whatsapp", sa.String(30), nullable=True))
    op.add_column(PAGES, sa.Column("website", sa.String(300), nullable=True))
    op.add_column(PAGES, sa.Column("county", sa.String(100), nullable=True))
    op.add_column(PAGES, sa.Column("town", sa.String(100), nullable=True))
    op.add_column(PAGES, sa.Column("estate", sa.String(120), nullable=True))
    op.add_column(PAGES, sa.Column("latitude", sa.Float(), nullable=True))
    op.add_column(PAGES, sa.Column("longitude", sa.Float(), nullable=True))

    op.create_check_constraint(
        "ck_business_pages_status", PAGES, "status IN ('draft','published','unpublished')",
    )
    op.create_check_constraint(
        "ck_business_pages_point", PAGES, "(latitude IS NULL) = (longitude IS NULL)",
    )
    op.create_index("ix_business_pages_listing", PAGES, ["status", "category"], unique=False)
    op.create_index("ix_business_pages_point", PAGES, ["latitude", "longitude"], unique=False)

    # A page that was switched off in discovery is unpublished; everything else
    # is published, which is what the old flag meant for a listed page.
    op.execute(sa.text(
        "UPDATE business_pages SET status = 'unpublished' "
        "WHERE COALESCE((settings->>'discoverable')::boolean, true) = false"
    ))
    op.execute(sa.text(
        "UPDATE business_pages SET published_at = created_at WHERE status = 'published'"
    ))


def downgrade() -> None:
    op.drop_index("ix_business_pages_point", table_name=PAGES)
    op.drop_index("ix_business_pages_listing", table_name=PAGES)
    op.drop_constraint("ck_business_pages_point", PAGES, type_="check")
    op.drop_constraint("ck_business_pages_status", PAGES, type_="check")

    op.drop_column(PAGES, "longitude")
    op.drop_column(PAGES, "latitude")
    op.drop_column(PAGES, "estate")
    op.drop_column(PAGES, "town")
    op.drop_column(PAGES, "county")
    op.drop_column(PAGES, "website")
    op.drop_column(PAGES, "whatsapp")
    op.drop_column(PAGES, "tags")
    op.drop_column(PAGES, "published_at")
    op.drop_column(PAGES, "status")
