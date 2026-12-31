# Architecture decisions, economic model and design artifacts

These documents were drafted for the collective-economy product brief and are
**decision and reference artifacts for this application**, not applied code or
migrations. They belong alongside the existing notes in `docs/briefs/` and
`docs/strategy/`.

| Path (from repo root) | What it is |
|---|---|
| [ADR index](../adr/README.md) | Eight architecture decision records (MADR format), each with a "The number" line linking it to the economic model |
| [Unit economics model](../economics/README.md) | `docs/economics/edge-model.py` — dependency-free, hard-coded, runnable contribution-margin model (`--json` supported) |
| [Testing strategy](../testing-strategy.md) | The assertions protecting a wrong balance and a cross-tenant leak |
| [Reference SQL](../../db/schema/) | `0001_tenancy.sql`, `0002_payments.sql`, `0003_ledger.sql` — **reference DDL only, never executed** |
| [Wasta News design](../design/wasta-news.md) | Home news block and four secondary screens, with [clickable prototype](../design/wasta-news/index.html) |
| [Discovery dashboard design](../design/wasta-discovery.md) | Lower-homepage discovery dashboard, with [clickable prototype](../design/wasta-discovery/index.html) |

## How this maps onto the live application

Brief already implements several of these ideas; do not re-derive them from the
ADRs alone. Read the code first:

- **No custody.** `backend/app/models/payments.py` and `backend/app/models/chamas.py`
  implement the PSP-abstraction model (licensed PSP holds float in segregated
  sub-accounts, Brief holds the ledger of record). `README.md` states that Brief
  never holds client funds. ADR 0002's group-owned paybill conclusion is a
  *cost-side* argument for that stance, not a description of the current PSP
  integration.
- **Append-only money entries and advisory locks.**
  `CustodyLedgerEntry` in `backend/app/models/payments.py`, plus
  `pg_advisory_xact_lock` in `backend/app/modules/orders/repeat.py` and
  `backend/app/modules/trust/service.py`. The hash-chained, double-entry journal
  in ADR 0003 / `db/schema/0003_ledger.sql` is a proposed future shape, **not**
  the current schema.
- **Tenancy.** Brief enforces tenancy in application queries keyed on `vendor_id`
  and in middleware; the `FORCE ROW LEVEL SECURITY` design in ADR 0005 /
  `db/schema/0001_tenancy.sql` is reference DDL, not applied RLS.
- **Notifications.** `backend/app/models/notification.py` and
  `frontend/src/config/constants.js` are the source of truth for notification
  types and routes. ADR 0008's SMS budget is a margin control to consider when
  adding channels.

Run `python3 docs/economics/edge-model.py` (or `--json`) to see the numbers.

**Caveats:** the SQL in `db/schema/` has never been applied to Postgres; the
model computes contribution margin per group, not a full P&L; the prototypes are
390×844 only, with placeholder image slots and no accessibility audit.
