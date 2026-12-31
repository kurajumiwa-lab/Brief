# Architecture Decision Records

We record decisions that are expensive to reverse, in the order they were made.
Format: [MADR](https://adr.github.io/madr/) — lightweight variant.

## Why these exist

Three of the decisions below move the unit economics by more than any pricing
change we are likely to make. `docs/economics/edge-model.py` computes the
consequence of each one. **Every ADR carries a "The number" line naming the
model section that produces its evidence.** If a constant in the model changes
and an ADR's conclusion stops holding, the ADR is stale and must be revisited.

An ADR is not a plan. It is the decision plus what we traded away.

## Index

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-record-architecture-decisions.md) | Record decisions as ADRs | Accepted |
| [0002](0002-collection-model.md) | Group-owned collection rail; never take custody of funds | Accepted |
| [0003](0003-ledger-design.md) | Double-entry, append-only, hash-chained journal | Accepted |
| [0004](0004-payment-ingestion.md) | Idempotent ingestion and reconciliation before anything else | Accepted |
| [0005](0005-tenancy-identity-permissions.md) | One identity, per-programme profiles, RLS tenancy | Accepted |
| [0006](0006-offline-and-sync.md) | Client-generated IDs and an offline mutation queue | Accepted |
| [0007](0007-programme-execution-model.md) | Declarative rules engine; defer executable mini-apps | Accepted |
| [0008](0008-notification-channels.md) | Channel routing is a margin control, not a UX preference | Accepted |

## Conventions

- **Status**: Proposed / Accepted / Superseded by NNNN / Deprecated.
- ADRs are never deleted or rewritten to change a past decision. Supersede them.
- Numbers are in KES unless stated. Minor units (cents) in code.
- Any ADR whose "The number" line cites the model must be re-checked whenever
  a constant in `edge-model.py` marked `[ASSUME]` is validated against reality.

## Template

```markdown
# NNNN — Title

- **Status**: Proposed
- **Date**: YYYY-MM-DD
- **Supersedes**: —
- **The number**: `edge-model.py` §N — one sentence with the figure.

## Context
What forces are at play. What is irreversible.

## Decision
What we will do, in the active voice.

## Consequences
### Good
### Bad — the bill we are agreeing to pay

## Alternatives rejected
Each with the reason, not just the name.

## Validation
What we would observe to know this was right or wrong.

## Revisit trigger
The specific event that reopens this.
```
