# 0006 — Client-generated IDs and an offline mutation queue

- **Status**: Accepted
- **Date**: 2026-12-29
- **Supersedes**: —
- **The number**: `edge-model.py` §6 — the product's value is that the record is
  the system of record. A record that cannot be written where the meeting happens
  is not a system of record, and the §6 churn improvement does not materialise.

## Context

The decisive usage moment is a treasurer recording 30–40 contributions in a room
with poor connectivity, on a low-end Android device. Also: a procurement officer
at a supplier's yard sizing an order; a work-crew supervisor marking attendance on
a construction site; a funeral committee collecting pledges in a tent.

If the write path assumes a live server — server-generated IDs, server-side
validation, a round trip per mutation — then offline support cannot be retrofitted
later. It is not a sync feature; it is a property of the data model and the ID
strategy.

There is also a specific hazard: **the ledger cannot be conflict-merged.** Two
offline appends that both succeed locally cannot both be applied without deciding
which is real. Automatic merging is correct for notes and wrong for money.

## Decision

1. **Client-generated UUIDv7 primary keys** for user-created rows. Time-ordered for
   index locality, generated offline, no coordination.
2. **A local mutation queue** (IndexedDB) with per-mutation idempotency keys,
   replayed in order on reconnect.
3. **Server-authoritative for financial effects.** The client may *propose* a
   ledger entry; only the server commits it. A queued financial mutation that
   conflicts is **rejected and surfaced**, never merged.
4. **Optimistic UI with an explicit, honest state.** Every record shows
   `pending` / `committed` / `rejected`. A member must never believe a
   contribution is recorded when it is only queued.
5. **Offline read cache scoped to the device's memberships**, encrypted at rest
   where the platform allows, and evicted on logout.
6. **Conflict policy by class:** money → reject-and-surface; attendance and
   minutes → last-write-wins with a visible revision marker; notes → merge.

## Consequences

### Good

- The product works at the moment of value, which is the whole thesis.
- Client IDs remove the awkward "create offline, get an ID later" problem
  entirely.
- Reject-and-surface on money is honest and defensible in a dispute: we can show
  exactly what we refused and why.
- A device that queues offline writes and syncs later still produces a correct
  journal, because idempotency keys make replay safe.

### Bad — the bill we are agreeing to pay

- **Every mutation path has two failure modes** (local and remote) instead of one,
  and every screen must render a state machine. This is real, ongoing complexity
  tax on all future features.
- Testing offline behaviour well is genuinely hard and usually skipped. We will
  need a harness that can simulate latency, drops and clock skew, or this ADR will
  describe an intention rather than a capability.
- UUIDv7 primary keys are wider than integers; index and storage costs rise.
- Reject-and-surface creates support contacts that a merge would have silently
  absorbed. We are choosing visible friction over invisible corruption.
- Low-end Android devices may struggle with an IndexedDB queue plus a read cache.
  Needs measurement on real hardware, not a laptop.

## Alternatives rejected

- **Online-only with a graceful error page.** Rejected: the failure occurs exactly
  where the product is supposed to work, so it reads as "this app doesn't work in
  our meetings."
- **CRDTs everywhere.** Rejected: automatic convergence is precisely wrong for
  money. Also a heavy dependency for the dominant single-writer case (one
  treasurer).
- **Server-generated IDs with a local placeholder.** Rejected: forces a mapping
  layer that leaks into every foreign key and makes replay ambiguous.
- **Native apps first for offline support.** Rejected for sequencing: a PWA with a
  queue covers the case sooner; native is a distribution decision, not a
  prerequisite for correctness.

## Validation

- A harness that runs the queue against a fault-injecting proxy: offline start,
  mid-flight drop, duplicate replay, clock skew, and a rejected financial mutation.
- Field test: a real chama meeting with connectivity disabled, end to end, before
  the vertical is considered shippable.
- Measure p95 sync time on a low-end device for a 40-record queue.

## Revisit trigger

- Device measurement shows the queue is not viable on target hardware → native
  client, or a much smaller queue granularity.
- Multi-writer offline becomes common (several admins in the same room) → the
  reject-and-surface rate becomes a product problem and needs a locking model.
