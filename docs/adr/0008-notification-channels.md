# 0008 — Channel routing is a margin control, not a UX preference

- **Status**: Accepted
- **Date**: 2026-12-29
- **Supersedes**: —
- **The number**: `edge-model.py` §2 — at KES 0.80/SMS and 4 notifications per
  member per month, SMS costs KES 960/yr on a chama with KES 9,000/yr of revenue:
  **10.7% of gross revenue**, and the same 10.7% on an estate programme.

## Context

Notifications look like a small feature. In this product they are a line item
comparable to the payment rail, because the cost driver is member count × message
count, not transaction value.

Concretely, in the model:

| Programme | Members | SMS cost/yr | Revenue/yr | Share |
|---|---|---|---|---|
| Chama | 25 | KES 960 | KES 9,000 | 10.7% |
| Estate | 120 | KES 4,608 | KES 43,200 | 10.7% |

A 10% tax on gross margin from a feature nobody budgets for is exactly how margins
disappear. And unlike the rail decision in ADR 0002, this one is invisible — there
is no invoice line to notice.

Simultaneously, notifications are a distribution asset. The brief's own premise is
that people will not leave WhatsApp. The cheapest path into their attention is the
app they already use, not SMS and not an install.

## Decision

1. **Channel tiers by event class:**
   - `push` / in-app — routine. Near-zero marginal cost. The default.
   - `whatsapp` — reminders, confirmations, joins. Cheap and native to users.
   - `sms` — **only** money-moment events: payment received, obligation due,
     approval required, account locked. Rationed explicitly, not incidentally.
2. **A per-programme notification budget**, enforced in code. Exceeding it
   downgrades channel rather than silently spending.
3. **A preference model per person per programme** (not global), respecting the
   profile scoping in ADR 0005.
4. **All notification sends are queued and de-duplicated.** The same obligation
   must not remind three times because three code paths fired.
5. **Cost attribution:** every send records channel, cost and triggering rule, so
   cost per programme and per rule is queryable. A rule that is expensive and
   ineffective must be visible.
6. **SMS as a channel is a product surface, not a fallback** — it must be able to
   carry a join action and a confirmation reply, or it will not serve the users
   most likely to be on it.

## Consequences

### Good

- Protects roughly 10% of gross margin on the exact programmes the business is
  built on, without touching price.
- WhatsApp-first is also the distribution strategy: the invitation goes where the
  group's conversation already is.
- Per-rule cost attribution lets us kill noisy rules — which is a retention win as
  well as a cost win, since notification fatigue is a churn cause.
- Deduplication removes a common and embarrassing failure (three reminders for one
  obligation) cheaply.

### Bad — the bill we are agreeing to pay

- **Rationing SMS will lose some users.** A member with a feature phone who gets no
  SMS genuinely may not receive the notice, and that person may be the reason the
  chama exists. The budget must have a documented exception path, or it will
  silently exclude the poorest members — a product-value failure, not a cost win.
- WhatsApp Business API has its own costs, template approval process, and rate
  limits; it is not free and not unconditional.
- Push requires an install, and the brief's premise is that people will not
  install. Push-only for routine events assumes a behaviour we have not proven.
- Maintaining three channel implementations doubles the surface of every
  notification feature.

## Alternatives rejected

- **SMS for everything (simplest to build).** Rejected: ~10.7% of gross revenue,
  scaling with headcount rather than value.
- **Push-only.** Rejected: requires the install we cannot assume, and fails
  precisely for the members who matter most.
- **Email.** Rejected as primary: low reach for this audience in this context.
- **Buy a notification platform and ignore unit cost.** Rejected: it moves the
  cost off the roadmap and into the P&L, which is how it gets missed.
- **Charge members for SMS.** Rejected for v1: it monetises the wrong actor and
  penalises the member rather than the programme that set the volume.

## Validation

- Instrument cost per programme and per rule from day one; assert in a test that
  the default rule set stays under budget for the modelled chama and estate.
- Track channel mix against member device capability. If SMS is required by more
  than ~20% of active members for money-moment events, the budget assumption is
  wrong and the unit economics need revising.

## Revisit trigger

- WhatsApp Business API pricing or policy changes materially.
- A pilot shows >20% of members cannot receive push or WhatsApp reliably.
- SMS cost per message moves by more than 30% in either direction — the model
  constant `SMS_COST` must be updated and this ADR re-checked.
