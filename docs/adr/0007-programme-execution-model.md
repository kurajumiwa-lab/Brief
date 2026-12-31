# 0007 — Declarative rules engine now; executable mini-apps deferred

- **Status**: Accepted
- **Date**: 2026-12-29
- **Supersedes**: —
- **The number**: `edge-model.py` §4 — the blended ARR per group is KES 14,130.
  A 6–9 month sandbox at two engineers (~KES 4.8M–7.2M fully loaded) costs more
  than the **entire annual revenue of 340–510 groups**, for zero revenue, before
  it has a single developer using it.

## Context

The brief proposes three levels of programme sophistication: template,
workflow, and mini-app (executable code with its own interface and logic).

Level 3, stated plainly, is: build a multi-tenant serverless runtime with a
capability model, resource quotas, egress control, per-tenant data isolation,
versioned migrations, and a published-app trust story — for financial data, where
"the app corrupted the books" is not a recoverable bug.

The brief also asks — correctly — that executable programmes not have unrestricted
access to wallets or user data. But that requirement is the expensive part, not a
footnote. A sandbox that is meant to hold for *financial* tenants needs:

- a runtime that is genuinely a security boundary (JS isolates and WASM are not a
  comfortable one for this data class);
- **egress control**, because outbound HTTP is the exfiltration channel and the
  thing most sandbox designs get wrong;
- per-tenant quotas and fair scheduling;
- a migration and versioning story for published apps;
- a story for what happens when a published app corrupts a programme's ledger;
- a review/approval workflow, which becomes a moderation cost centre.

Simultaneously, the realistic long tail does not need executable code. Contribution
reminders, penalty computation, quorum checks, two-stage approval on a purchase
order, instalment schedules, late-fee escalation — these are triggers, conditions
and actions over the building blocks the brief already lists.

## Decision

**Build the building blocks and a declarative rules engine. Defer Level 3
indefinitely.**

1. Building blocks as first-class, independently-permissioned capabilities:
   membership register, ledger, schedules, tasks, documents, voting, orders,
   supplier directory, reports, notifications, approvals.
2. **Rules = triggers × conditions × actions**, declarative and versioned:
   ```
   ON contribution.due
   WHEN days_overdue >= 7 AND member.balance > 0
   THEN notify(treasurer, "escalate") AND apply_penalty(rate=0.02, basis="outstanding")
   REQUIRES approval(role="chair")
   ```
3. Rules are data, evaluated by one engine, with a dry-run mode that shows what a
   rule *would* have done against historical data before it is enabled.
4. **A programme is a manifest**: which blocks, which rules, which roles, which
   visibility scope. The 22 programmes in the brief become manifests, not forks.
5. No third-party executable code in v1. First-party code is not sandboxed and
   does not pretend to be.

## Consequences

### Good

- Covers the realistic long tail without executing untrusted code, at a fraction
  of the cost and risk.
- Rules as data are testable, diffable, auditable and reversible — properties that
  executable mini-apps do not have.
- Dry-run against history is a genuine differentiator: a treasurer can see what a
  new penalty rule would have cost last year before adopting it.
- Manifests make the 22-programme roadmap tractable. Most are configuration.
- Preserves the option: a rules engine is a strict prerequisite for a safe
  mini-app platform, so this is not a detour.

### Bad — the bill we are agreeing to pay

- **We will eventually hit rules that are not expressible.** Customers will ask
  for something Turing-complete. The answer is a first-party block, and that is a
  slow product response with a queue.
- A rules engine with dry-run and versioning is not trivial either — call it 4–6
  weeks for a first honest version, and it will accumulate special cases.
- We give up the narrative of a developer marketplace, which is attractive to
  investors and impossible to sustain without users. If the platform is sold on
  that story, deferring it is a positioning cost we must be explicit about.
- Manifests risk becoming a config language that is worse than code — the classic
  fate. Guard by refusing DSL features that exist only to please one customer.

## Alternatives rejected

- **Build Level 3 now.** Rejected: 6–9 engineering months at zero revenue, on the
  hardest security surface in the product, before the ledger itself is proven.
- **Skip building blocks; write 22 bespoke programmes.** Rejected: 22 codebases
  and 22 ledgers. The brief is right that this fails.
- **Allow arbitrary code but "just be careful" with permissions.** Rejected: a
  permission model without a sandbox is a suggestion.
- **Use a third-party workflow product (Temporal, Inngest, etc.) as the engine.**
  Partially viable for execution, but rejected as the *product* layer: our rules
  must be user-editable by non-engineers and dry-runnable against programme
  history, which generic orchestrators do not provide.

## Validation

- Success metric: what fraction of the 22 programmes ship as manifest + rules with
  no bespoke code. Target >70%. If it lands below 40%, this ADR is wrong.
- Track rule-expressibility requests. The third distinct customer request that
  cannot be expressed is the signal to revisit.

## Revisit trigger

- A funded developer ecosystem exists *and* rules expressibility has plateaued for
  two consecutive quarters.
- Or: an institution-tier customer pays enough to justify a first-party code
  extension mechanism, which is a simpler thing than a public sandbox.
