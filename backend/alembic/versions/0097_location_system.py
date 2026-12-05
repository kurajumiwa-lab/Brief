"""Location system: where you are, where you are looking, and where a shop is.

Three changes, all about not confusing two things that used to be one.

`outside_discovery_prefs` held a single point, and "I am here" and "I want to
look around here" shared it. A device fix overwrote a chosen area, and choosing
an area lost the fix. They are now two sets of columns:

    geo_lat, geo_lng, label, source  →  selected_latitude, selected_longitude,
                                        selected_label, selected_source
    radius_km                        →  search_radius_km

plus `current_latitude`, `current_longitude`, `current_accuracy_m`,
`current_label` and `current_at` for the device fix. The device fix is written
only when the person asks the device, and never decides what they see.

`vendors` learns `county`, `town`, `estate` and `service_radius_km`, so where a
business is can be searched and displayed without a pin.

Revision ID: 0097_location_system
Revises: 0096_wasta_editions
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0097_location_system"
down_revision: Union[str, None] = "0096_wasta_editions"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PREFS = "outside_discovery_prefs"
# 0021's constraint names — renamed with the columns so the schema still says
# what it checks.
OLD_SOURCE_CK = "ck_outside_pref_source"
OLD_RADIUS_CK = "ck_outside_pref_radius"


def upgrade() -> None:
    # ── the saved point becomes the search location ───────────────────────────
    op.alter_column(PREFS, "geo_lat", new_column_name="selected_latitude")
    op.alter_column(PREFS, "geo_lng", new_column_name="selected_longitude")
    op.alter_column(PREFS, "label", new_column_name="selected_label")
    op.alter_column(PREFS, "source", new_column_name="selected_source")
    op.alter_column(PREFS, "radius_km", new_column_name="search_radius_km")

    # ── the device fix gets its own columns ──────────────────────────────────
    op.add_column(PREFS, sa.Column("current_latitude", sa.Float(), nullable=True))
    op.add_column(PREFS, sa.Column("current_longitude", sa.Float(), nullable=True))
    op.add_column(PREFS, sa.Column("current_accuracy_m", sa.Float(), nullable=True))
    op.add_column(PREFS, sa.Column("current_label", sa.String(200), nullable=True))
    op.add_column(PREFS, sa.Column("current_at", sa.DateTime(), nullable=True))

    op.drop_constraint(OLD_SOURCE_CK, PREFS, type_="check")
    op.create_check_constraint(
        "ck_outside_pref_selected_source",
        PREFS,
        "selected_source IN ('gps','manual','vendor_profile','market_zone','unset')",
    )
    op.create_check_constraint(
        "ck_outside_pref_accuracy", PREFS,
        "current_accuracy_m IS NULL OR current_accuracy_m >= 0",
    )

    # ── where a business is ──────────────────────────────────────────────────
    op.add_column("vendors", sa.Column("county", sa.String(100), nullable=True))
    op.add_column("vendors", sa.Column("town", sa.String(100), nullable=True))
    op.add_column("vendors", sa.Column("estate", sa.String(120), nullable=True))
    op.add_column("vendors", sa.Column("service_radius_km", sa.Float(), nullable=True))
    op.create_check_constraint(
        "ck_vendors_service_radius", "vendors",
        "service_radius_km IS NULL OR (service_radius_km >= 0.5 AND service_radius_km <= 200)",
    )


def downgrade() -> None:
    op.drop_constraint("ck_vendors_service_radius", "vendors", type_="check")
    op.drop_column("vendors", "service_radius_km")
    op.drop_column("vendors", "estate")
    op.drop_column("vendors", "town")
    op.drop_column("vendors", "county")

    op.drop_constraint("ck_outside_pref_accuracy", PREFS, type_="check")
    op.drop_constraint("ck_outside_pref_selected_source", PREFS, type_="check")
    op.drop_column(PREFS, "current_at")
    op.drop_column(PREFS, "current_label")
    op.drop_column(PREFS, "current_accuracy_m")
    op.drop_column(PREFS, "current_longitude")
    op.drop_column(PREFS, "current_latitude")

    # The device fix is not the search location and is dropped, not merged: a
    # downgrade must not quietly turn "where I am" into "where I look".
    op.alter_column(PREFS, "search_radius_km", new_column_name="radius_km")
    op.alter_column(PREFS, "selected_source", new_column_name="source")
    op.alter_column(PREFS, "selected_label", new_column_name="label")
    op.alter_column(PREFS, "selected_longitude", new_column_name="geo_lng")
    op.alter_column(PREFS, "selected_latitude", new_column_name="geo_lat")
    # The original constraint names `source`, so it can only be recreated once
    # the column is called that again. (The radius constraint follows its
    # column through the rename and needs nothing.)
    op.create_check_constraint(
        OLD_SOURCE_CK, PREFS,
        "source IN ('gps','manual','vendor_profile','market_zone','unset')",
    )
