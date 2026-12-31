-- ADR 0003 — double-entry, append-only, hash-chained journal.
--
-- STATUS: reference DDL. Not applied to a live database and not run against
-- a Postgres instance in this repo's history. Treat as the agreed shape,
-- not a verified migration. See docs/adr/0003-ledger-design.md.
--
-- Conventions:
--   * amounts are bigint MINOR UNITS (cents) with an explicit currency
--   * signed convention is DEBIT-POSITIVE: balance = sum(debit) - sum(credit)
--   * nothing here is ever updated or deleted

create extension if not exists pgcrypto;

create schema if not exists ledger;

-- ---------------------------------------------------------------------------
-- Accounts
-- ---------------------------------------------------------------------------
create table if not exists ledger.accounts (
    id              uuid primary key default gen_random_uuid(),
    programme_id    uuid        not null,
    code            text        not null,   -- 'member_receivable', 'group_cash', ...
    display_name    text        not null,
    currency        char(3)     not null default 'KES',
    created_at      timestamptz not null default now(),
    unique (programme_id, code, currency)
);

-- ---------------------------------------------------------------------------
-- Journal entries: the immutable spine
-- ---------------------------------------------------------------------------
create table if not exists ledger.journal_entries (
    id                uuid        primary key default gen_random_uuid(),
    programme_id      uuid        not null,
    seq               bigint      generated always as identity,
    occurred_at       timestamptz not null,          -- when it happened
    recorded_at       timestamptz not null default now(),
    period            date        not null,          -- accounting period
    description       text        not null,
    reverses_entry_id uuid        references ledger.journal_entries (id),
    source_event_id   uuid,                          -- payments.provider_events.id
    created_by        uuid,
    prev_digest       bytea,
    entry_digest      bytea,
    unique (programme_id, seq)
);

create index if not exists journal_entries_programme_period
    on ledger.journal_entries (programme_id, period);

-- A single reversal may only be posted against an entry that is not itself
-- a reversal, and only once. Enforced as data, not convention.
create unique index if not exists journal_entries_one_reversal
    on ledger.journal_entries (reverses_entry_id)
    where reverses_entry_id is not null;

create table if not exists ledger.journal_lines (
    entry_id     uuid     not null references ledger.journal_entries (id),
    line_no      smallint not null,
    account_id   uuid     not null references ledger.accounts (id),
    debit_minor  bigint   not null default 0 check (debit_minor  >= 0),
    credit_minor bigint   not null default 0 check (credit_minor >= 0),
    memo         text,
    primary key (entry_id, line_no),
    -- exactly one side per line
    check ((debit_minor = 0) <> (credit_minor = 0))
);

create index if not exists journal_lines_account
    on ledger.journal_lines (account_id);

-- ---------------------------------------------------------------------------
-- Invariant 1: every entry balances. Deferred, so lines may be inserted in
-- any order within the transaction and the assertion runs at COMMIT.
-- ---------------------------------------------------------------------------
create or replace function ledger.assert_entry_balanced()
returns trigger
language plpgsql
as $$
declare
    total_debit  bigint;
    total_credit bigint;
    line_count   int;
begin
    select coalesce(sum(debit_minor), 0),
           coalesce(sum(credit_minor), 0),
           count(*)
      into total_debit, total_credit, line_count
      from ledger.journal_lines
     where entry_id = new.entry_id;

    if line_count < 2 then
        raise exception 'ledger: entry % has % line(s); at least 2 required',
            new.entry_id, line_count;
    end if;

    if total_debit <> total_credit then
        raise exception 'ledger: entry % unbalanced (debit % vs credit %)',
            new.entry_id, total_debit, total_credit;
    end if;

    return null;
end;
$$;

drop trigger if exists journal_lines_balanced on ledger.journal_lines;

create constraint trigger journal_lines_balanced
    after insert on ledger.journal_lines
    deferrable initially deferred
    for each row
    execute function ledger.assert_entry_balanced();

-- ---------------------------------------------------------------------------
-- Invariant 2: immutability enforced by the database, not the application
-- ---------------------------------------------------------------------------
create or replace function ledger.deny_mutation()
returns trigger
language plpgsql
as $$
begin
    raise exception
        'ledger: % is append-only; post a reversing entry instead', tg_table_name;
end;
$$;

drop trigger if exists journal_entries_immutable on ledger.journal_entries;
create trigger journal_entries_immutable
    before update or delete on ledger.journal_entries
    for each row execute function ledger.deny_mutation();

drop trigger if exists journal_lines_immutable on ledger.journal_lines;
create trigger journal_lines_immutable
    before update or delete on ledger.journal_lines
    for each row execute function ledger.deny_mutation();

-- Belt and braces: even if a trigger is dropped by a future migration, the
-- application roles still cannot mutate.
revoke update, delete on ledger.journal_entries from public;
revoke update, delete on ledger.journal_lines   from public;
-- Supabase roles. Adjust if the roles are named differently.
do $$
begin
    execute 'revoke update, delete on ledger.journal_entries from authenticated, anon, service_role';
    execute 'revoke update, delete on ledger.journal_lines   from authenticated, anon, service_role';
exception when undefined_object then
    raise notice 'Supabase roles not present; skipped revoke';
end $$;

-- ---------------------------------------------------------------------------
-- Hash chain
--
-- NOTE: this serialises appends per programme by construction (each entry
-- reads the previous digest). Callers MUST take a per-programme lock first:
--     select pg_advisory_xact_lock(hashtextextended(programme_id::text, 0));
-- Use the _xact_ variant. Supabase's pooler is in transaction mode, where
-- session-scoped pg_advisory_lock does not survive across statements.
-- ---------------------------------------------------------------------------
create or replace function ledger.chain_entry()
returns trigger
language plpgsql
as $$
declare
    prev bytea;
begin
    select e.entry_digest
      into prev
      from ledger.journal_entries e
     where e.programme_id = new.programme_id
     order by e.seq desc
     limit 1;

    new.prev_digest := prev;
    new.entry_digest := digest(
        coalesce(prev, '\x'::bytea)
        || convert_to(
               new.id::text
            || new.programme_id::text
            || new.occurred_at::text
            || new.period::text
            || new.description
            || coalesce(new.reverses_entry_id::text, ''),
            'UTF8'),
        'sha256');

    return new;
end;
$$;

drop trigger if exists journal_entries_chain on ledger.journal_entries;
create trigger journal_entries_chain
    before insert on ledger.journal_entries
    for each row execute function ledger.chain_entry();

-- ---------------------------------------------------------------------------
-- Period close: a separate table, because entries cannot be updated
-- ---------------------------------------------------------------------------
create table if not exists ledger.period_closes (
    programme_id uuid        not null,
    period       date        not null,
    closed_at    timestamptz not null default now(),
    closed_by    uuid        not null,
    reopened_at  timestamptz,
    reopen_reason text,
    primary key (programme_id, period)
);

create or replace function ledger.reject_post_into_closed_period()
returns trigger
language plpgsql
as $$
begin
    if exists (
        select 1 from ledger.period_closes pc
         where pc.programme_id = new.programme_id
           and pc.period       = new.period
           and pc.reopened_at is null
    ) then
        raise exception 'ledger: period % is closed for programme %',
            new.period, new.programme_id;
    end if;
    return new;
end;
$$;

drop trigger if exists journal_entries_period_guard on ledger.journal_entries;
create trigger journal_entries_period_guard
    before insert on ledger.journal_entries
    for each row execute function ledger.reject_post_into_closed_period();

-- ---------------------------------------------------------------------------
-- Balances are DERIVED. Never store them.
-- ---------------------------------------------------------------------------
create or replace view ledger.account_balances as
select a.id                                            as account_id,
       a.programme_id,
       a.code,
       a.currency,
       coalesce(sum(l.debit_minor - l.credit_minor), 0) as balance_minor
  from ledger.accounts a
  left join ledger.journal_lines l on l.account_id = a.id
 group by a.id, a.programme_id, a.code, a.currency;

-- ---------------------------------------------------------------------------
-- Suspense: money we cannot confidently attribute (see ADR 0004) goes here,
-- never to a guessed member. Every programme gets one at creation time --
-- this is a function rather than a bulk insert because public.programmes is
-- created in 0001, before this file.
-- ---------------------------------------------------------------------------
create or replace function ledger.ensure_suspense_account(p_programme_id uuid)
returns uuid
language sql
as $$
    insert into ledger.accounts (programme_id, code, display_name)
    values (p_programme_id, 'suspense', 'Unattributed receipts')
    on conflict (programme_id, code, currency) do update
        set display_name = excluded.display_name
    returning id;
$$;

-- Standard chart of accounts, created alongside the programme.
create or replace function ledger.ensure_default_chart(p_programme_id uuid)
returns void
language sql
as $$
    insert into ledger.accounts (programme_id, code, display_name) values
        (p_programme_id, 'suspense',          'Unattributed receipts'),
        (p_programme_id, 'group_cash',        'Group cash at provider'),
        (p_programme_id, 'member_receivable', 'Contributions receivable'),
        (p_programme_id, 'contribution_income', 'Contributions received'),
        (p_programme_id, 'penalty_income',    'Penalties'),
        (p_programme_id, 'expense_payable',   'Expenses payable'),
        (p_programme_id, 'loan_principal',    'Loans outstanding'),
        (p_programme_id, 'dividend_payable',  'Dividends payable')
    on conflict (programme_id, code, currency) do nothing;
$$;

comment on schema ledger is
    'Append-only double-entry journal. See docs/adr/0003-ledger-design.md.';
