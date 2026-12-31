# 0001 — Record architecture decisions as ADRs

- **Status**: Accepted
- **Date**: 2026-12-29
- **The number**: none. This ADR is process, not economics.

## Context

The repository began as a single 6-byte `README.md`. There is no code, no
schema, and no prior decision record. The product brief describes 22 programmes,
five launch verticals and three levels of programme engine — an enormous surface
area, most of which will be built by people who were not in the room when the
founding assumptions were made.

Three decisions in this series (collection model, ledger design, programme
execution) are expensive to reverse and each moves unit economics materially.
If those decisions live only in chat history or a founder's head, they will be
silently re-litigated by every new engineer, and the re-litigation will be
decided by whoever is most confident rather than by evidence.

## Decision

We record every expensive-to-reverse decision as an ADR in `docs/adr/`, numbered
sequentially, immutable once accepted, superseded rather than edited.

Each ADR that touches economics carries a "The number" line naming the section
of `docs/economics/edge-model.py` that produces its evidence.

## Consequences

### Good

- New contributors inherit the reasoning, not just the conclusion.
- Modelling becomes falsifiable: change a constant, re-run, see if the decision
  survives. This is the main defence against confident-but-wrong strategy.
- Disagreement becomes cheap to resolve — argue with a constant, not a person.

### Bad — the bill we are agreeing to pay

- Writing ADRs is real work that produces no features.
- Immutability means we accumulate superseded documents. This is the point, but
  it does make the directory grow.
- ADRs can become a ritual that is written and never read. Mitigated only by
  enforcing the "The number" discipline: an ADR with no evidence attached is
  a preference, and should be labelled as one.

## Alternatives rejected

- **A single `DECISIONS.md`.** Becomes a merge-conflict magnet and loses the
  immutability property, because people edit history in place.
- **Wiki / Notion.** Drifts from the code, no review, no blame, no link to a
  commit. Records that outlive the code must live with the code.
- **Rely on commit messages.** Unreadable as a set and impossible to index.

## Validation

Within one month: a new contributor can answer "why don't we ever hold funds?"
from the repo alone, without asking anyone.

## Revisit trigger

If ADRs are being written but no decision has been reversed or refined by one,
the practice is theatre and should be dropped or reduced.
