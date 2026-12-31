-- ADR 0005 — one identity, per-programme profiles, RLS tenancy.
--
-- STATUS: reference DDL. Not applied to a live database. Shapes only.
--
-- Apply order: 0001_tenancy -> 0002_payments -> 0003_ledger

create extension if not exists pgcrypto;

create schema if not exists app;

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------
create table if not exists public.accounts (
    id            uuid primary key default gen_random_uuid(),
    auth_subject  uuid unique,                  -- Supabase auth.users.id
    phone_e164    text unique,
    created_at    timestamptz not null default now(),
    -- Deliberately NO national ID number here. See ADR 0005 §5.
    constraint accounts_has_principal
        check (auth_subject is not null or phone_e164 is not null)
);

-- ---------------------------------------------------------------------------
-- Programmes (the tenant boundary)
-- ---------------------------------------------------------------------------
create table if not exists public.programmes (
    id             uuid primary key default gen_random_uuid(),
    slug           text not null unique,
    name           text not null,
    kind           text not null,               -- chama | estate | buying_club | crew | ...
    visibility     text not null default 'private'
                   check (visibility in ('private','members','discoverable','public')),
    -- ADR 0002: required, not nullable, no default. Forces the decision.
    rail_owner     text not null
                   check (rail_owner in ('group_paybill','group_till','group_bank','none')),
    rail_reference text,                        -- paybill/till/account number
    created_at     timestamptz not null default now()
);

create table if not exists public.programme_members (
    programme_id uuid not null references public.programmes (id) on delete cascade,
    account_id   uuid not null references public.accounts (id) on delete cascade,
    role         text not null default 'member'
                 check (role in ('owner','admin','treasurer','member','viewer')),
    -- per-programme profile (ADR 0005 §2): joining must not require a legal name
    display_name text,
    joined_at    timestamptz not null default now(),
    left_at      timestamptz,
    primary key (programme_id, account_id)
);

create index if not exists programme_members_account
    on public.programme_members (account_id);

-- ---------------------------------------------------------------------------
-- Immutable membership check. SECURITY DEFINER so RLS policies can call it
-- without recursing into programme_members' own policy.
--
-- Body uses a locked search_path: a SECURITY DEFINER function without one is
-- a privilege-escalation vector.
-- ---------------------------------------------------------------------------
create or replace function app.is_programme_member(p_programme_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select exists (
        select 1
          from public.programme_members m
         where m.programme_id = p_programme_id
           and m.account_id   = auth.uid()
           and m.left_at is null
    );
$$;

create or replace function app.has_programme_role(
    p_programme_id uuid,
    p_roles text[]
) returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select exists (
        select 1
          from public.programme_members m
         where m.programme_id = p_programme_id
           and m.account_id   = auth.uid()
           and m.left_at is null
           and m.role = any (p_roles)
    );
$$;

-- ---------------------------------------------------------------------------
-- RLS. FORCE so the table owner does not silently bypass its own policy.
-- ---------------------------------------------------------------------------
alter table public.programmes        enable row level security;
alter table public.programmes        force  row level security;
alter table public.programme_members enable row level security;
alter table public.programme_members force  row level security;
alter table public.accounts          enable row level security;
alter table public.accounts          force  row level security;

drop policy if exists accounts_self on public.accounts;
create policy accounts_self on public.accounts
    for select using (auth_subject = auth.uid());

drop policy if exists programmes_read on public.programmes;
create policy programmes_read on public.programmes
    for select using (
        visibility in ('discoverable','public')
        or app.is_programme_member(id)
    );

drop policy if exists programmes_write on public.programmes;
create policy programmes_write on public.programmes
    for insert with check (auth.uid() is not null);

drop policy if exists programmes_update on public.programmes;
create policy programmes_update on public.programmes
    for update using (app.has_programme_role(id, array['owner','admin']));

-- A member sees the roster of programmes they belong to; a discoverable
-- programme exposes aggregate stats, not its membership list (ADR 0005 §3).
drop policy if exists programme_members_read on public.programme_members;
create policy programme_members_read on public.programme_members
    for select using (
        app.is_programme_member(programme_id)
        or account_id = auth.uid()
    );

drop policy if exists programme_members_write on public.programme_members;
create policy programme_members_write on public.programme_members
    for all using (app.has_programme_role(programme_id, array['owner','admin']))
    with check  (app.has_programme_role(programme_id, array['owner','admin']));

-- ---------------------------------------------------------------------------
-- Programme creation should also seed the ledger chart of accounts.
-- Wrapped so this file stays runnable before 0003_ledger exists.
-- ---------------------------------------------------------------------------
create or replace function app.on_programme_created()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if to_regprocedure('ledger.ensure_default_chart(uuid)') is not null then
        perform ledger.ensure_default_chart(new.id);
    end if;
    return new;
end;
$$;

drop trigger if exists programmes_seed_chart on public.programmes;
create trigger programmes_seed_chart
    after insert on public.programmes
    for each row execute function app.on_programme_created();
