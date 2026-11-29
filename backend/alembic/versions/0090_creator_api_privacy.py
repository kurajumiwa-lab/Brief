"""Close legacy direct Data API paths used by creator identity, chat and quotes.

The browser uses the member API; it is *not* the authenticated database role.
Review other consumers and prove access as the running server role before rollout.
No business rows or existing member API projections are changed.
"""

from alembic import op

revision = '0090_creator_api_privacy'
down_revision = '0089_creator_connections'
branch_labels = None
depends_on = None

TABLES = (
    'vendors',
    'vendor_profiles',
    'profile_handle_redirects',
    'outside_content_reports',
    'notifications',
    'chat_rooms',
    'chat_room_participants',
    'chat_messages',
    'event_vendor_quotes',
    'event_vendor_requests',
)


def upgrade():
    for table in TABLES:
        op.execute(f'ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY')
    tables = ', '.join('public.' + t for t in TABLES)
    op.execute(f'REVOKE ALL PRIVILEGES ON TABLE {tables} FROM PUBLIC')
    for role in ('anon', 'authenticated'):
        op.execute(
            f"DO $$ BEGIN IF EXISTS (SELECT FROM pg_roles WHERE rolname='{role}') THEN "
            f"REVOKE ALL PRIVILEGES ON TABLE {tables} FROM {role}; END IF; END $$"
        )


def downgrade():
    # The old application can still use its trusted backend role. Never
    # silently restore a grant that exposed password hashes or private chats.
    pass
