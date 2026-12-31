# Testing strategy

This is not "we should have tests." It is the specific set of assertions that
protect the two things that are unrecoverable: **a wrong balance** and **a
cross-tenant leak**. Everything else is ordinary software.

Guiding rule: if a bug would require us to telephone a customer and explain that
their money records were wrong, it gets a test that is written *before* the
feature.

---

## 1. Ledger invariants (property-based)

Model the journal as an arbitrary sequence of operations and assert properties
that must hold for **all** sequences, not just the ones we thought of.

| Property | Assertion |
|---|---|
| Balance | For every entry, `sum(debit_minor) == sum(credit_minor)` |
| Conservation | Total debits across the journal `==` total credits |
| No orphan movement | Every balance change corresponds to at least one entry |
| Replay | Rebuilding from the journal reproduces `account_balances` exactly |
| Reversal | Posting a reversal returns the affected accounts to their prior balance |
| Single reversal | A second reversal of the same entry is rejected |
| Immutability | `UPDATE`/`DELETE` on journal tables raises, for every application role |
| Period close | An insert into a closed period raises |
| Tamper evidence | Mutating one row out-of-band breaks the hash chain and is detected |

Notes:
- Generate operations from a seeded RNG so failures are reproducible. Print the
  seed on failure.
- The "tamper evidence" test needs a maintenance-path write (`session_replication_role`
  or disabling the trigger as superuser) precisely because immutability should
  otherwise prevent it. If that write is not possible, the test proves the
  guarantee too strongly to be meaningful — record which it is.
- Run these on every commit. They are cheap and they catch the subclass of bug
  that is otherwise found by a customer.

## 2. Financial calculation golden files

Interest, penalties, dividends, and instalment schedules change over time, and
**historical calculations must not change when the rules do**.

- Each rule set is versioned (`rule_version` stored on the entry).
- A golden file per rule version, with hand-checked expected outputs.
- Adding a rule version adds a file; it never edits an existing one.
- A test asserts that recalculating history under today's rules produces the same
  result *as the version recorded on each entry* — this catches accidental
  retroactive application, which is a real and quiet bug.

Cases worth explicit coverage: rounding on split penalties, zero-balance loans,
partial payments, leap day, month-end, and the boundary where a period closes
mid-obligation.

## 3. Payment ingestion fixtures (recorded, not invented)

Every fixture is a recorded provider callback, scrubbed of real personal data.
These are the tests that matter most, because they encode provider behaviour we
do not control (ADR 0004).

| Fixture | Expected outcome |
|---|---|
| Same callback twice | One journal effect; second recorded as `duplicate` |
| Two payments, delivered out of order | Both applied, correctly attributed |
| Late callback (next day) | Applied to correct period, or flagged if closed |
| Failed then succeeded | One effect, not two |
| Amount > obligation | `overpaid`, suspense for the excess, exception raised |
| Amount < obligation | `underpaid`, partial application, balance remains |
| Reference matches two members | `ambiguous`; **no** journal entry |
| Reference matches nothing | `unmatched`; suspense; exception queue |
| Malformed / unsigned payload | Rejected and stored raw; alert raised |
| Concurrency: two appends same programme | Serialised by advisory lock; chain intact |

Also assert the *negative*: after a duplicate, the programme's balances are
byte-identical to before. "No extra effect" is the property, not "no crash".

## 4. Permission matrix as data

Express permissions as a table, not as scattered conditionals:

```
(role, table, operation) -> allow | deny
```

- Roles: `owner`, `admin`, `treasurer`, `member`, `viewer`, `non_member`.
- Assert **every** cell, including the denials. A test suite that only checks
  that members *can* read their own balance will not catch a member reading
  someone else's.
- Written as a fixture file so a product person can review the matrix without
  reading TypeScript.
- Plus a schema-level assertion: **no application table lacks RLS**, and every
  table with RLS is also `FORCE ROW LEVEL SECURITY`.
- Plus a static check that `service_role` appears in no request-path module
  (ADR 0005). This is the single highest-severity mistake available to us, and it
  is invisible in review.

## 5. Offline / sync harness

A fault-injecting proxy in front of the API:

- Start offline, queue N mutations, reconnect → all applied exactly once.
- Drop mid-flight → no duplicate, no loss.
- Clock skew between device and server.
- A financial mutation that conflicts → **rejected and surfaced**, never merged.
- p95 sync time for a 40-record queue on a low-end device (measured, not assumed).

## 6. Unit economics as a test

The model in `docs/economics/edge-model.py` is a build artifact, so it gets a
test:

- `docs/economics/edge-model.py --json` must emit valid JSON (already used by
  CI).
- Assert the crossover arithmetic: at `permanent_crossover()`, our fee covers the
  rail; at half that ticket, it does not.
- **Assert the default notification rule set stays under budget** for the modelled
  chama and estate (ADR 0008). This is the cheapest possible guard against a
  silent margin regression from someone adding a notification.
- Snapshot the headline figures; changing a constant must update the snapshot
  deliberately, which is the whole point of hard-coding them.

---

## What we deliberately do not test

- Provider uptime and behaviour we cannot control — we test our *response* to it.
- Exact UI copy. It changes; the states matter, the words do not.
- 100% line coverage as a target. It rewards testing getters. The invariants
  above are worth more than the remaining 30% of lines.

## Order of work

1. §1 and §3, before the first line of ledger or ingestion code merges.
2. §4, before the second programme type exists.
3. §2, before any interest or penalty feature ships.
4. §5, before the first vertical is called shippable.
5. §6, immediately — it is an hour's work and it protects the margin.
