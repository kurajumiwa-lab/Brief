-- ADR 0004 — idempotent ingestion and reconciliation.
--
-- STATUS: reference DDL. Not applied to a live database. Shapes only.
--
-- Apply order: 0001_tenancy -> 0002_payments -> 0003_ledger
--
-- Principle: persist raw first, interpret second. Duplicate delivery is a
-- no-op. Ambiguity goes to suspense, never to a guessed member.

create schema if not exists payments;

-- ---------------------------------------------------------------------------
-- Obligations: what a member is expected to pay, and when.
-- ---------------------------------------------------------------------------
create table if not exists payments.obligations (
    id            uuid primary key default gen_random_uuid(),
    programme_id  uuid not null references public.programmes (id) on delete cascade,
    account_id    uuid not null references public.accounts (id),
    kind          text not null,              -- contribution | fee | pledge | order
    amount_minor  bigint not null check (amount_minor > 0),
    currency      char(3) not null default 'KES',
    due_on        date not null,
    -- Human-quotable reference shown to the payer, e.g. "CHM-7F3K-08"
    payment_ref   text not null,
    created_at    timestamptz not null default now(),
    unique (programme_id, payment_ref)
);

create index if not exists obligations_open
    on payments.obligations (programme_id, due_on)
    where true;

-- ---------------------------------------------------------------------------
-- Raw provider events. Stored verbatim BEFORE any interpretation.
-- ---------------------------------------------------------------------------
create table if not exists payments.provider_events (
    id                    uuid primary key default gen_random_uuid(),
    provider              text not null,        -- 'mpesa_c2b', 'mpesa_stk', ...
    provider_transaction_id text not null,      -- the provider's own ID
    programme_id          uuid references public.programmes (id),
    payer_msisdn          text,
    amount_minor          bigint,
    currency              char(3) default 'KES',
    account_reference     text,                 -- what the payer typed
    transacted_at         timestamptz,
    received_at           timestamptz not null default now(),
    payload               jsonb not null,       -- the whole body, unedited
    processed_at          timestamptz,
    -- ONE row per provider transaction. This is the idempotency guarantee.
    unique (provider, provider_transaction_id)
);

create index if not exists provider_events_unprocessed
    on payments.provider_events (received_at)
    where processed_at is null;

create index if not exists provider_events_msisdn
    on payments.provider_events (payer_msisdn);

-- ---------------------------------------------------------------------------
-- Match outcomes. Explicit states, never a boolean.
-- ---------------------------------------------------------------------------
create table if not exists payments.matches (
    id            uuid primary key default gen_random_uuid(),
    event_id      uuid not null references payments.provider_events (id),
    obligation_id uuid references payments.obligations (id),
    status        text not null check (status in (
                      'matched','ambiguous','unmatched',
                      'overpaid','underpaid','duplicate','manual')),
    amount_applied_minor bigint not null default 0,
    journal_entry_id     uuid,                  -- -> ledger.journal_entries.id
    matched_by           uuid,
    matched_at           timestamptz not null default now(),
    note                 text,
    -- one event may only be applied once as 'matched'
    unique (event_id, status)
);

create index if not exists matches_exceptions
    on payments.matches (status, matched_at)
    where status in ('ambiguous','unmatched','overpaid','underpaid');

-- ---------------------------------------------------------------------------
-- Idempotent ingest. Returns the event id and whether it was new.
--
-- Callers MUST call this, never INSERT directly, so the ON CONFLICT path is
-- the only way a duplicate can be absorbed.
-- ---------------------------------------------------------------------------
create or replace function payments.ingest(
    p_provider               text,
    p_provider_transaction_id text,
    p_payload                jsonb,
    p_payer_msisdn           text    default null,
    p_amount_minor           bigint  default null,
    p_account_reference      text    default null,
    p_transacted_at          timestamptz default null
) returns table (event_id uuid, was_new boolean)
language plpgsql
as $$
declare
    v_id  uuid;
    v_new boolean;
begin
    insert into payments.provider_events (
        provider, provider_transaction_id, payload, payer_msisdn,
        amount_minor, account_reference, transacted_at
    ) values (
        p_provider, p_provider_transaction_id, p_payload, p_payer_msisdn,
        p_amount_minor, p_account_reference, p_transacted_at
    )
    on conflict (provider, provider_transaction_id) do nothing
    returning id into v_id;

    v_new := v_id is not null;

    if not v_new then
        select e.id into v_id
          from payments.provider_events e
         where e.provider = p_provider
           and e.provider_transaction_id = p_provider_transaction_id;

        -- Record the redelivery; do not apply any financial effect.
        insert into payments.matches (event_id, status, note)
        values (v_id, 'duplicate', 'redelivery ignored')
        on conflict (event_id, status) do nothing;
    end if;

    return query select v_id, v_new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Advisory lock helper for ledger appends (ADR 0004 §7).
--
-- Use the _xact_ variant: Supabase's pooler runs in transaction mode, where
-- session-scoped pg_advisory_lock() does not survive across statements and
-- would silently fail to serialise anything.
-- ---------------------------------------------------------------------------
create or replace function app.lock_programme(p_programme_id uuid)
returns void
language sql
as $$
    select pg_advisory_xact_lock(hashtextextended(p_programme_id::text, 0));
$$;

-- ---------------------------------------------------------------------------
-- The operator's queue. Every non-matched outcome must have an owner.
-- ---------------------------------------------------------------------------
create or replace view payments.exception_queue as
select m.id              as match_id,
       m.status,
       e.provider,
       e.provider_transaction_id,
       e.programme_id,
       e.payer_msisdn,
       e.amount_minor,
       e.account_reference,
       e.received_at,
       m.note
  from payments.matches m
  join payments.provider_events e on e.id = m.event_id
 where m.status in ('ambiguous','unmatched','overpaid','underpaid')
 order by e.received_at;

-- Auto-match KPI: target > 0.97 on a mature programme (ADR 0004 Validation).
create or replace view payments.auto_match_rate as
select e.programme_id,
       count(*) filter (where m.status = 'matched')::numeric
         / nullif(count(*), 0) as matched_ratio,
       count(*) as events
  from payments.provider_events e
  left join payments.matches m on m.event_id = e.id
 where e.received_at > now() - interval '7 days'
 group by e.programme_id;
