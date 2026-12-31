# 0002 — Group-owned collection rail; never take custody of funds

- **Status**: Accepted
- **Date**: 2026-12-29
- **Supersedes**: —
- **The number**: `edge-model.py` §1, §2 — below ~KES 11,400 per transaction the
  flat M-Pesa rail fee exceeds a 0.5% platform fee. On the small-ticket recurring
  programmes, platform custody of the rail moves payback from 4.0 to 20.8 months
  (chama) and 0.8 to 15.1 months (estate).

## Context

Two collection architectures are available, and they are different businesses.

**Option A — group-owned rail.** Each programme registers its own paybill or
till. Members pay into the *group's* account. We ingest the confirmation and
reconcile it against an obligation. Funds never touch us.

**Option B — platform-aggregated rail.** Members pay one platform paybill. We
are the merchant of record, we hold the balance notionally, and we attribute
each payment to a programme and member.

Option B is smoother to onboard and is what most founders reach for, because a
chama registering its own paybill is friction.

The decisive fact is the shape of the tariff. Lipa na M-Pesa Paybill charges a
**flat** fee, banded, capped at KES 108 (`PAYBILL_BANDS` in the model). Our
revenue is a **percentage** of throughput. These scale in opposite directions:

- Revenue grows with **ticket size**.
- Rail cost grows with **transaction count**.

A chama contribution is KES 2,000. Our 0.5% is KES 10. The rail fee is KES 20.
**Under Option B we pay twice what we earn on every member payment.** The estate
case is worse in aggregate: 1,440 transactions per year, so KES 36,000 of rail
against KES 43,200 of total revenue — a 5% gross margin.

This is not a pricing problem. There is no fee we can charge to move KES 3,500
when our cost floor is KES 25 and the competitor for that rail is Safaricom's
published tariff.

Under Option A the same transactions cost us nothing: the group's paybill is on
Business Bouquet, so the *payer* bears the flat fee, and our 0.5% is uncontested
margin.

## Decision

**We never accept custody of programme funds.** We are a reconciliation and
rules engine. Each programme registers its own collection instrument; the payer
bears the rail fee. We record obligations, ingest confirmations, and reconcile.

Therefore, explicitly:

1. No platform-wide paybill or till for receiving member contributions.
2. No pooled balance, no stored value, no platform wallet.
3. No disbursement of programme funds by us.
4. "Who owns this rail?" is a required field on every programme at creation.

## Consequences

### Good

- Small-ticket recurring programmes are viable: chama GM 83%, payback 4.0 months;
  estate GM 88%, payback 0.8 months.
- We are plausibly outside payment-service licensing and funds-custody rules,
  because we never hold or transmit value. **This must be confirmed by Kenyan
  counsel, not assumed from this document.**
- No pass-through VAT question: our taxable turnover is our fee, not the flow.
  Under Option B, 7,600 chamas would push ~KES 4.56B/yr through our name against
  KES 68M of fee revenue — a **67:1 pass-through ratio** against a KES 5M VAT
  registration threshold.
- Reconciliation is easier because each notification is unambiguously the
  group's money, not an entry in our float.
- No settlement risk, no float-risk treasury function, no AML obligation on
  pooled funds.

### Bad — the bill we are agreeing to pay

- **Onboarding friction is now our core funnel problem.** A chama must have, or
  create, a paybill before the product does anything useful. Expect drop-off
  here and staff for it.
- Some groups cannot or will not register one. We need a documented fallback
  (a group-owned bank account, or a partner-provided collection account in the
  group's name) rather than a quiet reintroduction of Option B.
- We lose the "just tap and it works" demo. Sales cycles lengthen.
- Multi-group buyers (someone in five programmes) make five separate payments to
  five instruments. Worse UX; we must make that legible rather than hide it.
- We are structurally unable to offer instant in-app payouts, instant refunds, or
  any feature that requires us to hold a balance.

## Alternatives rejected

- **Option B, platform-aggregated.** Rejected: negative-to-5% gross margin on the
  exact programmes this business is built on, plus custody exposure and a 67:1
  pass-through ratio against the VAT threshold.
- **Option B with a mark-up to cover the rail.** Rejected: on a KES 2,000
  contribution we would need to charge >1% just to break even against the flat
  fee, and every additional basis point makes us more expensive than the
  spreadsheet the group is already using.
- **Hybrid: platform rail for small tickets, group rail for large.** Rejected:
  the hybrid is Option B with extra steps. It reimports custody, and the
  decision would be made per-programme by whoever is selling, which is exactly
  how the guardrail gets lost.
- **Expect the payment provider to subsidise.** Rejected as a plan: it is a
  negotiation with a counterparty, not an architecture. If it later materialises
  at a scale that changes the model, supersede this ADR with the tariff in hand.

## Validation

- Track, per programme, `rail_owner` and the fee the payer actually paid on their
  first three payments. If payers are absorbing unacceptable fees, we hear it in
  support, and we find out cheaply.
- Measure activation drop-off at the paybill step. If it exceeds ~40%, the
  friction is the binding constraint and Option A's cost needs re-examining with
  real numbers rather than this model.

## Revisit trigger

Any of:

1. A licensed provider offers per-group virtual collection accounts with
   settlement direct to the group and **no platform custody** — that is Option A
   with Option B's onboarding, and it dominates both.
2. Regulatory clarity arrives that makes aggregation cheap and lawful, *and* the
   programme mix shifts to large tickets where the flat fee is a rounding error.
3. A pilot shows activation drop-off above 40% at the paybill step.
