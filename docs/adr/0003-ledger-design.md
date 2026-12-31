# 0003 — Double-entry, append-only, hash-chained journal

- **Status**: Accepted
- **Date**: 2026-12-29
- **Supersedes**: —
- **The number**: `edge-model.py` §6 — moving monthly churn from 2.5% to 1.0%
  takes chama LTV from KES 24,800 to 62,000 (2.5×) and LTV/CAC from 9.9 to 24.8.
  The ledger is the mechanism that makes that churn improvement legitimate.

## Context

A chama programme records membership, shares, contributions, loans, repayments,
interest, penalties, dividends, expenses and minutes. A buying club records
orders, deposits, balances and delivery. Both are accounting systems whether or
not we call them that.

The default implementation — a `balance` column per member, updated in
application code — fails in three specific ways:

1. **Drift.** Any bug, concurrent write or retry leaves the stored balance
   disagreeing with history, and there is no way to recompute the truth.
2. **Non-auditability.** "The treasurer edited March" is unanswerable. UPDATE
   destroys the previous value; there is nothing to show in a dispute.
3. **No correction semantics.** When a payment is recorded twice, there is no
   way to represent "this was wrong and here is the fix" — only a silent edit
   that changes history.

These are not hypothetical. Chama disputes in Kenya are commonly resolved by
reference to the record, and often in front of elders or a court. A record we
cannot prove is worse than no record, because it creates false confidence.

The commercial argument is the churn table in §6: a group that regards our
records as its system of record does not churn. That is worth 2.5× LTV. But the
lock-in is only defensible if the records are actually trustworthy — otherwise a
competitor with a better ledger takes the group on day one.

## Decision

The journal is **double-entry, append-only, and hash-chained**.

- Every movement is a `journal_entries` row plus ≥2 `journal_lines` rows whose
  debits equal credits.
- Amounts are `bigint` **minor units** with an explicit currency. Never float,
  never `numeric` without a currency, never a string.
- Balances are **derived** (`SELECT sum(...)`), never stored.
- Corrections are **reversing entries**, never `UPDATE` or `DELETE`.
- Immutability is enforced **in the database**, not in application code: triggers
  raise on mutation, and `UPDATE`/`DELETE` are `REVOKE`d from application roles.
- Each entry carries `prev_digest` and `digest` (sha256 over the entry payload
  plus the previous digest), giving a tamper-evident chain we can export and
  verify with a statement.
- A period-close concept: entries after a close are `locked`, and any attempt to
  post into a closed period fails unless a separately-audited reopen is recorded.

Reference DDL: [`db/schema/0003_ledger.sql`](../../db/schema/0003_ledger.sql).
It has not been applied to a live database — it is the shape we agree on.

## Consequences

### Good

- Balances cannot drift, because they are never stored.
- Every balance is explainable by replay, which is exactly what an auditor or a
  village elder needs.
- The hash chain makes "the platform altered our records" a claim we can refute
  with a digest, and a claim a malicious operator cannot hide.
- Reversing entries give corrections an audit trail — a duplicated contribution
  is fixed by posting a contra entry, and both remain visible.
- Real exportable statements (the thing that drives the §6 churn improvement).

### Bad — the bill we are agreeing to pay

- **Every feature is harder.** Balances that would be a single column read become
  aggregate queries. Correctness costs latency; plan for materialised snapshots
  rather than abandoning derived balances.
- Queries get slower as programmes age. Mitigate with periodic balance snapshots
  that are themselves verified against the journal, never trusted blindly.
- Double-entry is *unfamiliar* to most engineers on this team and to some users.
  "Why can't I just edit the amount?" is a support conversation we will have
  repeatedly. The answer must be "you can correct it, here is how."
- Reversing entries mean naive reports double-count if they filter only by date
  and not by reversal linkage.
- Hash chaining adds a write dependency: appends serialise per programme. That is
  a throughput ceiling and a deadlock risk under concurrency (see ADR 0004).
- Getting immutability right in Supabase specifically requires care, because the
  `service_role` key bypasses RLS but **not** triggers and not `REVOKE` — good —
  provided we do not grant `service_role` write access via a `SECURITY DEFINER`
  helper instead.

## Alternatives rejected

- **Stored balance column with an audit log alongside.** Rejected: two sources of
  truth, the one users read is the mutable one, and they will disagree.
- **Event sourcing with no double-entry.** Rejected: an event log records *what
  happened* but not *whether the books balance*. Double-entry is the invariant
  that catches bugs; events alone do not.
- **Single-entry with a reconciliation cron.** Rejected: it detects drift after
  the fact and cannot attribute it. Users learn to distrust the numbers, which
  destroys the §6 churn thesis.
- **Bitemporal / MVCC-style corrections.** Rejected for v1 as over-engineering;
  reversing entries cover the real cases. Revisit only when a customer needs
  as-of-date restatement.

## Validation

Property tests in `docs/testing-strategy.md` §1. Specifically, these must hold
for any random operation sequence:

1. `sum(debits) == sum(credits)` for every entry.
2. No account balance changes without a corresponding entry.
3. Replaying the journal yields the same balances as the snapshot.
4. A mutated row breaks the hash chain (test that this is detected).

## Revisit trigger

- Sustained append latency above ~150 ms p95 on a 25-member programme, meaning
  serialisation per programme is now a UX problem.
- A customer requires as-of-date restatement (bitemporal becomes justified).
- Supabase (or any future store) cannot enforce immutability at the engine level
  — in which case the guarantee weakens and this ADR must be revised honestly
  rather than left describing a property we no longer have.
