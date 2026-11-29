"""Optional read-only provider connections. No existing account is connected."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID

revision = '0089_creator_connections'
down_revision = '0088_creator_services'
branch_labels = None
depends_on = None


def vendor_key():
    return sa.Column('vendor_id', UUID(), sa.ForeignKey('vendors.id', ondelete='CASCADE'), primary_key=True)


def upgrade():
    op.create_table(
        'creator_tiktok_states',
        vendor_key(),
        sa.Column('digest', sa.String(64), nullable=False, unique=True),
        sa.Column('browser_digest', sa.String(64), nullable=False),
        sa.Column('expires_at', sa.DateTime, nullable=False),
        sa.Column('requested_stats', sa.Boolean, nullable=False),
    )
    op.create_table(
        'creator_tiktok_links',
        vendor_key(),
        sa.Column('open_id', sa.String(160), nullable=False, unique=True),
        sa.Column('sealed', sa.Text),
        sa.Column('expires_at', sa.DateTime, nullable=False),
        sa.Column('refresh_until', sa.DateTime, nullable=False),
        sa.Column('scopes', JSONB, nullable=False),
        sa.Column('metrics', JSONB, nullable=False),
        sa.Column('fetched_at', sa.DateTime),
        sa.Column('display_name', sa.String(160), nullable=False),
        sa.Column('share', sa.Boolean, nullable=False),
    )
    op.create_table(
        'creator_mcp_grants',
        vendor_key(),
        sa.Column('client_id', sa.String(160), nullable=False),
        sa.Column('resource', sa.String(500), nullable=False),
        sa.Column('redirect_uri', sa.String(500), nullable=False),
        sa.Column('scope', sa.String(80), nullable=False),
        sa.Column('challenge', sa.String(43), nullable=False),
        *(
            sa.Column(name, sa.String(64), unique=True)
            for name in ('code_hash', 'access_hash', 'refresh_hash')
        ),
        sa.Column('code_expires', sa.DateTime, nullable=False),
        sa.Column('access_expires', sa.DateTime),
        sa.Column('grant_expires', sa.DateTime, nullable=False),
    )
    for table in ('creator_tiktok_states', 'creator_tiktok_links', 'creator_mcp_grants'):
        op.execute(f'ALTER TABLE {table} ENABLE ROW LEVEL SECURITY')
        op.execute(f'REVOKE ALL ON TABLE {table} FROM PUBLIC')
        for role in ('anon', 'authenticated'):
            op.execute(
                f"DO $$ BEGIN IF EXISTS (SELECT FROM pg_roles WHERE rolname='{role}') THEN "
                f"REVOKE ALL ON TABLE {table} FROM {role}; END IF; END $$"
            )


def downgrade():
    op.execute(
        "DO $$ BEGIN IF EXISTS(SELECT FROM creator_tiktok_links) OR EXISTS(SELECT FROM creator_mcp_grants) THEN RAISE EXCEPTION "
        "'Disconnect provider accounts before removing their records'; END IF; END $$"
    )
    op.drop_table('creator_mcp_grants')
    op.drop_table('creator_tiktok_links')
    op.drop_table('creator_tiktok_states')
