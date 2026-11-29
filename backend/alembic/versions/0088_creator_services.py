"""Opt-in creator discovery, campaign invitations, negotiated offers and bookings.

No legacy vendor is opted in; historical offer selections are not bookings.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = '0088_creator_services'
down_revision = '0087_marketing_campaigns'
branch_labels = None
depends_on = None


def fk(name, target, **kw):
    return sa.Column(name, UUID(), sa.ForeignKey(target, ondelete='CASCADE'), nullable=False, **kw)


def offer_status(states):
    op.drop_constraint('ck_campaign_offer_status', 'marketing_campaign_offers', type_='check')
    op.create_check_constraint(
        'ck_campaign_offer_status', 'marketing_campaign_offers', f'status IN ({states})'
    )


def units(values):
    op.drop_constraint('ck_rate_card_packages_unit', 'rate_card_packages', type_='check')
    op.create_check_constraint(
        'ck_rate_card_packages_unit', 'rate_card_packages', f'price_unit IN ({values})'
    )


OLD_UNITS = "'per_event','per_day','per_person','per_hour','per_item','custom'"
OLD_STATES = "'submitted','withdrawn','accepted'"


def upgrade():
    op.create_table(
        'creator_profiles',
        fk('vendor_id', 'vendors.id', primary_key=True),
        sa.Column('city', sa.String(100), nullable=False),
        sa.Column('niches', JSONB, nullable=False),
        sa.Column('platforms', JSONB, nullable=False),
        sa.Column('languages', JSONB, nullable=False),
        sa.Column('audience_description', sa.String(300), nullable=False),
        sa.Column('booking_terms', sa.Text, nullable=False),
        sa.Column('is_listed', sa.Boolean, nullable=False, server_default='false'),
        sa.Column('available', sa.Boolean, nullable=False, server_default='true'),
    )
    op.add_column('rate_card_packages', sa.Column('add_ons', JSONB, nullable=False, server_default='[]'))
    op.alter_column('rate_card_packages', 'price_kes', server_default=None)
    units(OLD_UNITS + ",'per_package'")
    op.add_column(
        'marketing_campaigns', sa.Column('requirements', JSONB, nullable=False, server_default='{}')
    )
    op.add_column('marketing_campaigns', sa.Column('deadline', sa.Date))
    offers = 'marketing_campaign_offers'
    op.add_column(
        offers,
        sa.Column('attached_card_id', UUID, sa.ForeignKey('vendor_rate_cards.id', ondelete='SET NULL')),
    )
    op.add_column(offers, sa.Column('booking_consent', sa.Boolean, nullable=False, server_default='false'))
    op.add_column(offers, sa.Column('revision_note', sa.Text, nullable=False, server_default=''))
    op.add_column(offers, sa.Column('version', sa.Integer, nullable=False, server_default='1'))
    offer_status(OLD_STATES + ",'needs_revision','rejected'")
    op.create_table(
        'campaign_invitations',
        sa.Column('id', UUID, primary_key=True),
        fk('campaign_id', 'marketing_campaigns.id'),
        fk('creator_id', 'vendors.id'),
        sa.Column('created_at', sa.DateTime, nullable=False),
        sa.UniqueConstraint('campaign_id', 'creator_id', name='uq_campaign_invitee'),
    )
    op.create_index('ix_campaign_invitations_creator_id', 'campaign_invitations', ['creator_id'])
    op.create_table(
        'creator_bookings',
        sa.Column('id', UUID, primary_key=True),
        fk('campaign_id', 'marketing_campaigns.id', unique=True),
        fk('offer_id', offers + '.id', unique=True),
        sa.Column('price_kes', sa.Integer, nullable=False),
        sa.Column('scope', sa.Text, nullable=False),
        sa.Column('deliverables', sa.Text, nullable=False),
        sa.Column('deadline', sa.Date),
        sa.Column('created_at', sa.DateTime, nullable=False),
        sa.CheckConstraint('price_kes > 0', name='ck_creator_booking_price'),
    )
    # The trusted Brief API enforces ownership. Supabase Data API callers must
    # not bypass it (including via table privileges not covered by row policies).
    tables = 'vendor_rate_cards rate_card_packages creator_profiles marketing_campaigns marketing_campaign_offers campaign_invitations creator_bookings'.split()
    for table in tables:
        op.execute(f'ALTER TABLE {table} ENABLE ROW LEVEL SECURITY')
    names = ', '.join(tables)
    op.execute(f'REVOKE ALL ON TABLE {names} FROM PUBLIC')
    for role in ('anon', 'authenticated'):
        op.execute(
            f"DO $$ BEGIN IF EXISTS (SELECT FROM pg_roles WHERE rolname='{role}') THEN "
            f"REVOKE ALL ON TABLE {names} FROM {role}; END IF; END $$"
        )


def downgrade():
    # Roll back the application first. Never discard actual agreements/profiles
    # or silently reinterpret creator terms to get an old build running.
    op.execute("""DO $$ BEGIN IF EXISTS (SELECT FROM creator_profiles) OR EXISTS (SELECT FROM creator_bookings)
        OR EXISTS (SELECT FROM campaign_invitations) OR EXISTS (SELECT FROM marketing_campaign_offers WHERE
        booking_consent OR attached_card_id IS NOT NULL OR revision_note <> '' OR status IN ('needs_revision','rejected'))
        OR EXISTS (SELECT FROM rate_card_packages WHERE price_unit='per_package' OR add_ons <> '[]'::jsonb)
        OR EXISTS (SELECT FROM marketing_campaigns WHERE deadline IS NOT NULL OR requirements <> '{}'::jsonb)
        THEN RAISE EXCEPTION 'Creator services in use; keep the schema and roll back the application instead';
        END IF; END $$""")
    op.drop_table('creator_bookings')
    op.drop_table('campaign_invitations')
    offer_status(OLD_STATES)
    for col in ('version', 'revision_note', 'booking_consent', 'attached_card_id'):
        op.drop_column('marketing_campaign_offers', col)
    op.drop_column('marketing_campaigns', 'deadline')
    op.drop_column('marketing_campaigns', 'requirements')
    units(OLD_UNITS)
    op.alter_column('rate_card_packages', 'price_kes', server_default='0')
    op.drop_column('rate_card_packages', 'add_ons')
    op.drop_table('creator_profiles')
    # Downgrading must not reopen private rate cards via the Data API.
