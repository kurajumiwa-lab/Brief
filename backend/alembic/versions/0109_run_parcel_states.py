"""Parcel states on runs: picked / in transit (docs/market-read-sharkninja.md, roadmap 3).

The run order ladder walked requested → confirmed → purchased → allocated →
ready → collected/delivered, but the carrying leg was missing — exactly the
part where a traveller is actually carrying the goods. This migration adds
the two carrying states to the status constraint and the timestamps that
make each step a record: picked_at, in_transit_at.

Existing rows are untouched: every old status value keeps working, and the new
states are only ever entered by an explicit advance.
"""

from typing import Union

import sqlalchemy as sa
from alembic import op

revision: str = "0109_run_parcel_states"
down_revision: Union[str, None] = "0108_bundles_and_gifting"

OLD_STATES = "'requested','confirmed','purchased','allocated','ready','collected','delivered','cancelled','refused'"
NEW_STATES = "'requested','confirmed','purchased','allocated','picked','in_transit','ready','collected','delivered','cancelled','refused'"


def upgrade() -> None:
    op.drop_constraint("ck_run_order_status", "run_orders", type_="check")
    op.create_check_constraint("ck_run_order_status", "run_orders", f"status IN ({NEW_STATES})")
    op.add_column("run_orders", sa.Column("picked_at", sa.DateTime(), nullable=True))
    op.add_column("run_orders", sa.Column("in_transit_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    # Carrying states must leave before the old constraint can hold.
    op.execute("UPDATE run_orders SET status = 'allocated' WHERE status IN ('picked', 'in_transit')")
    op.drop_constraint("ck_run_order_status", "run_orders", type_="check")
    op.create_check_constraint("ck_run_order_status", "run_orders", f"status IN ({OLD_STATES})")
    op.drop_column("run_orders", "in_transit_at")
    op.drop_column("run_orders", "picked_at")
