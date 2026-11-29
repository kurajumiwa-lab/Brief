"""Kenyan merchant outcome pilot. Existing referrals are not evidence of paid sales."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = '0091_grabhub_pilot'
down_revision = '0090_creator_api_privacy'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'grabhub_offers',
        sa.Column('id', UUID(), primary_key=True),
        sa.Column('merchant_id', UUID(), sa.ForeignKey('vendors.id', ondelete='CASCADE'), nullable=False),
        sa.Column('title', sa.String(120), nullable=False),
        sa.Column('area', sa.String(100), nullable=False),
        sa.Column('instructions', sa.String(600), nullable=False),
        sa.Column('goal', sa.String(16), nullable=False),
        sa.Column('price_kes', sa.Integer, nullable=False),
        sa.Column('reward_kes', sa.Integer, nullable=False),
        sa.Column('places', sa.Integer, nullable=False),
        sa.Column('created_at', sa.DateTime, nullable=False),
        sa.Column('expires_at', sa.DateTime, nullable=False),
        sa.Column('closed_at', sa.DateTime),
        sa.CheckConstraint("goal IN ('sale','new_customer')", name='ck_grab_goal'),
        sa.CheckConstraint('reward_kes > 0 AND reward_kes < price_kes', name='ck_grab_prices'),
        sa.CheckConstraint('places BETWEEN 1 AND 100', name='ck_grab_places'),
        sa.UniqueConstraint('id', 'merchant_id', name='uq_grab_offer_merchant'),
    )
    op.create_index('ix_grab_merchant_created', 'grabhub_offers', ['merchant_id', 'created_at'])
    op.create_table(
        'grabhub_links',
        sa.Column('code', sa.String(10), primary_key=True),
        sa.Column('offer_id', UUID(), sa.ForeignKey('grabhub_offers.id', ondelete='CASCADE'), nullable=False),
        sa.Column('partner_id', UUID(), sa.ForeignKey('vendors.id', ondelete='CASCADE'), nullable=False),
        sa.Column('retired_at', sa.DateTime),
        sa.UniqueConstraint('offer_id', 'partner_id', name='uq_grab_offer_partner'),
        sa.UniqueConstraint('code', 'offer_id', name='uq_grab_link_offer'),
    )
    op.create_index('ix_grabhub_links_partner_id', 'grabhub_links', ['partner_id'])
    op.create_table(
        'grabhub_results',
        sa.Column('id', UUID(), primary_key=True),
        sa.Column('merchant_id', UUID(), nullable=False),
        sa.Column('offer_id', UUID(), nullable=False),
        sa.Column('code', sa.String(10), nullable=False),
        sa.Column('order_no', sa.Integer, nullable=False),
        sa.Column('customer_no', sa.Integer),
        sa.Column('created_at', sa.DateTime, nullable=False),
        sa.Column('reversed_at', sa.DateTime),
        sa.Column('reason', sa.String(12)),
        sa.UniqueConstraint('merchant_id', 'order_no', name='uq_grab_merchant_ticket'),
        sa.ForeignKeyConstraint(
            ['offer_id', 'merchant_id'],
            ['grabhub_offers.id', 'grabhub_offers.merchant_id'],
            ondelete='CASCADE',
        ),
        sa.ForeignKeyConstraint(
            ['code', 'offer_id'], ['grabhub_links.code', 'grabhub_links.offer_id'], ondelete='CASCADE'
        ),
        sa.CheckConstraint(
            'order_no BETWEEN 1 AND 9999999 AND (customer_no IS NULL OR customer_no BETWEEN 1 AND 9999999)',
            name='ck_grab_book_numbers',
        ),
        sa.CheckConstraint(
            "(reversed_at IS NULL AND reason IS NULL) OR (reversed_at IS NOT NULL AND reason IS NOT NULL AND reason IN ('refund','correction'))",
            name='ck_grab_reversal',
        ),
    )
    op.create_index('ix_grab_customer', 'grabhub_results', ['merchant_id', 'customer_no'])
    op.create_index('ix_grab_offer_result', 'grabhub_results', ['offer_id', 'reversed_at'])
    op.create_index('ix_grab_link_result', 'grabhub_results', ['code', 'reversed_at'])
    for table in ('grabhub_offers', 'grabhub_links', 'grabhub_results'):
        op.execute(f'ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY')
        op.execute(f'REVOKE ALL ON public.{table} FROM PUBLIC')
        for role in ('anon', 'authenticated'):
            op.execute(
                f"DO $$ BEGIN IF EXISTS (SELECT FROM pg_roles WHERE rolname='{role}') THEN REVOKE ALL ON public.{table} FROM {role}; END IF; END $$"
            )


def downgrade():
    op.execute(
        "DO $$ BEGIN IF EXISTS(SELECT FROM grabhub_offers) THEN RAISE EXCEPTION 'Preserve pilot offers and reported sales; do not drop a populated GrabHub ledger'; END IF; END $$"
    )
    for table in ('grabhub_results', 'grabhub_links', 'grabhub_offers'):
        op.drop_table(table)
