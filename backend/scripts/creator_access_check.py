"""Read-only rollout check. Run under the actual API runtime DB identity.

Checks catalog privileges (including inherited and column grants) without
reading members, conversations or tokens. A PASS does not audit other schemas,
views, RPC functions or the PostgREST configuration; see the release runbook.
"""

import argparse
import asyncio
import sys
from pathlib import Path

from sqlalchemy import text

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.database import engine

TABLES = (
    'vendors vendor_profiles profile_handle_redirects outside_content_reports notifications chat_rooms '
    'chat_room_participants chat_messages event_vendor_requests event_vendor_quotes vendor_rate_cards '
    'rate_card_packages creator_profiles marketing_campaigns marketing_campaign_offers campaign_invitations '
    'creator_bookings creator_tiktok_states creator_tiktok_links creator_mcp_grants '
    'grabhub_offers grabhub_links grabhub_results'
).split()


async def inspect(conn):
    issues = []
    role = await conn.scalar(text('select current_user'))
    api = (
        await conn.execute(
            text('''select c.relname, c.relrowsecurity, row_security_active(c.oid),
        has_table_privilege(current_user,c.oid,'SELECT') and has_table_privilege(current_user,c.oid,'INSERT')
            and has_table_privilege(current_user,c.oid,'UPDATE') and has_table_privilege(current_user,c.oid,'DELETE') as backend_dml
        from pg_class c where c.relnamespace='public'::regnamespace and c.relname=any(:tables)'''),
            {'tables': TABLES},
        )
    ).all()
    missing = set(TABLES) - {r.relname for r in api}
    issues.extend(f'missing table: {t}' for t in sorted(missing))
    for table, rls, active, dml in api:
        if not rls:
            issues.append(f'{table}: RLS off')
        if not dml or active:
            issues.append(
                f'{table}: server role cannot be approved automatically; check privileges and exercise policies with two accounts'
            )
    rows = (
        await conn.execute(
            text('''select c.relname,r.rolname,r.rolbypassrls or r.rolsuper as bypass,
        has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or
        has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') as has_privilege
        from pg_class c cross join pg_roles r where c.relnamespace='public'::regnamespace and c.relname=any(:tables)
        and r.rolname in ('anon','authenticated')'''),
            {'tables': TABLES},
        )
    ).all()
    issues.extend(f'{r.relname}: unsafe direct role {r.rolname}' for r in rows if r.bypass or r.has_privilege)
    return role, sorted({r.rolname for r in rows}), issues


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        '--expect-role', help='Fail if this DSN is not using the expected API database login.'
    )
    parser.add_argument(
        '--require-data-roles',
        action='store_true',
        help='Require both Supabase Data API roles for hosted rehearsals.',
    )
    args = parser.parse_args()
    async with engine.connect() as conn:
        await conn.execute(text('set transaction read only'))
        role, direct, issues = await inspect(conn)
    if args.expect_role is not None and role != args.expect_role:
        issues.append('Not connected as the expected API database role')
    if args.require_data_roles and set(direct) != {'anon', 'authenticated'}:
        issues.append('Supabase rehearsal requires both anon and authenticated roles')
    print(
        f'Server role: {role}. Data API roles found: {", ".join(direct) or "none (not a Supabase role rehearsal)"}.'
    )
    for issue in issues:
        print('CHECK:', issue)
    print(
        'BLOCKED: review access before rollout.'
        if issues
        else 'PASS: checked base tables and runtime table privileges; still run API isolation tests.'
    )
    await engine.dispose()
    return int(bool(issues))


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
