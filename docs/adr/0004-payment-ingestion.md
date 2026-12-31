# 0004 — Idempotent ingestion and reconciliation before any feature work

- **Status**: Accepted
- **Date**: 2026-12-29
- **Supersedes**: —
- **The number**: `edge-model.py` §2, §5 — the chama programme's entire annual
  gross margin is KES 7,440. One mis-reconciled contribution cycle destroys more
  trust than that margin is worth, and trust is the churn lever in §6.

## Context

Per ADR 0002 we never touch funds; we ingest confirmation events from a licensed
provider (M-Pesa C2B via Daraja, and whatever else follows) and reconcile them
against obligations. That makes this the highest-risk component in the system,
for reasons that are properties of the provider, not of our code:

- **Callbacks are retried.** A non-`200` or a timeout causes redelivery.
- **Callbacks can arrive out of order.** A later transaction's confirmation can
  precede an earlier one, particularly across retries.
- **Callbacks can arrive late** — hours, occasionally the next day.
- **The confirmation contains no obligation ID.** Routing depends on the paybill
  account reference, which is free-ish text supplied by the payer, or on the
  payer's MSISDN. Both are unreliable.
- **A payment can fail and then succeed.** A retried payment is not a duplicate
  payment, and a duplicate payment is not a retry.

If we get this wrong, a member is marked as owing money they already paid. In a
chama, that is not a bug report; it is a public accusation of dishonesty in front
of the group.

## Decision

1. **Persist raw first, interpret second.** Every callback body is stored verbatim
   (`payments.provider_events.payload jsonb`) *before* any validation or
   interpretation. Provider data is ephemeral in practice — if we do not store
   it, we cannot reconstruct what happened.
2. **Idempotency at the database.** `UNIQUE (provider, provider_transaction_id)`
   and `INSERT ... ON CONFLICT DO NOTHING`. Duplicate delivery is a no-op, and the
   table records that it happened.
3. **Acknowledge fast, process async.** Return `200` immediately, do the work in a
   worker. A slow handler is the direct cause of the retries we must then absorb.
4. **Reconciliation is a separate, replayable step.** Matching an event to an
   obligation is not performed inline with ingestion. It can be re-run against
   stored events after a matching bug is fixed.
5. **Explicit match outcomes, not a boolean.** `matched`, `ambiguous` (multiple
   candidate obligations), `unmatched` (no candidate), `overpaid`, `underpaid`,
   `duplicate`. Every non-`matched` outcome enters a visible exception queue with
   an owner. Silent auto-matching with a tolerance is forbidden.
6. **Never mutate the journal on an ambiguous match.** Money that cannot be
   confidently attributed goes to a suspense account inside the programme, not to
   a guessed member.
7. **Concurrency:** `pg_advisory_xact_lock` per programme for ledger appends.
   **Not** `pg_advisory_lock` — Supabase's pooler runs in transaction mode, where
   session-scoped locks do not survive across statements and will silently fail to
   protect anything.

## Consequences

### Good

- Duplicate deliveries are provably harmless, which lets us stop worrying about
  them and start worrying about the harder attribution problem.
- Storing raw payloads means a matching bug is a re-run, not a data loss event.
- The exception queue makes reconciliation quality measurable. We can set a real
  target (e.g. >97% auto-matched within 5 minutes) instead of hoping.
- Suspense accounting means an unclear payment never becomes a wrong accusation.

### Bad — the bill we are agreeing to pay

- **A visible exception queue is a support workload.** Under Option A's
  group-owned rail, we do not control the account reference format, so unmatched
  rates will be worse than they would be if we owned the rail. We are choosing a
  higher support cost in exchange for the margin in ADR 0002. Budget for it —
  the model's KES 40/group/month does not clearly cover this.
- Storing raw payloads is a data-protection obligation. M-Pesa confirmations
  contain names and phone numbers; retention must be defined, not indefinite.
- Async processing means a user can pay and see "pending" — a worse first-run
  experience than a synchronous system would give, and one that generates support
  contacts even when nothing is wrong.
- Two-stage (ingest, then match) doubles the number of places a bug can hide.

## Alternatives rejected

- **Validate and match inline in the webhook handler.** Rejected: couples
  availability to correctness, causes the retry storm we are trying to avoid, and
  makes a matching bug unreplayable.
- **Deduplicate in application memory / Redis.** Rejected: not durable across
  restart, and the unique index costs us nothing.
- **Fuzzy auto-match with a confidence threshold.** Rejected for money. A wrong
  auto-match is invisible until a human notices; the exception queue is auditable
  by construction.
- **Ask payers to type an exact reference.** Partially adopted (it improves
  match rates) but rejected as the *only* mechanism: if correctness depends on
  users typing correctly, correctness will be poor.

## Validation

Recorded-fixture tests, mandatory before any ingestion code merges
(`docs/testing-strategy.md` §3):

| Fixture | Expected |
|---|---|
| Same callback delivered twice | One journal effect; second recorded as duplicate |
| Out-of-order delivery, two payments | Both applied, correct attribution |
| Late callback (next day) | Applied to the correct open period or flagged locked |
| Failed then succeeded | One effect, not two |
| Amount ≠ obligation | `underpaid` / `overpaid`, suspense, exception raised |
| Reference matches two members | `ambiguous`; no journal entry |
| Garbage/unsigned payload | Rejected, stored raw, alert raised |

Plus a live KPI: `auto_matched / total` per programme, reviewed weekly.

## Revisit trigger

- Auto-match rate below 90% on any programme type — the reference convention is
  wrong and needs redesign before scaling that vertical.
- A provider adds a stable obligation identifier to confirmations, which would
  remove most of the ambiguity in this ADR.
- Exception volume exceeds the support capacity implied by the model's
  KES 40/group/month.
