# 0005 — One identity, per-programme profiles, RLS tenancy

- **Status**: Accepted
- **Date**: 2026-12-29
- **Supersedes**: —
- **The number**: `edge-model.py` §6 — a single cross-programme disclosure is the
  kind of event that resets churn to the bottom of the table rather than the top.

## Context

The brief is right that one person should have one identity across programmes:
the same person may be a chama treasurer, a member of a buying club, a parent in
a school programme, and a newspaper publisher. Separate logins per programme
would be a usability failure.

But "one identity" has been read as "one profile", and those are not the same.
Participation in a village savings group, a family land-inheritance programme or
a school-fees programme is sensitive personal data under Kenya's Data Protection
Act 2019. If every programme can see the same name, phone number and history,
then joining a public buying club functionally deanonymises the person's chama
membership — and the brief simultaneously asks for programmes to be *discoverable*
without exposing private financial information. Those two requirements cannot both
hold under a shared profile.

There is also a specific temptation to resist: storing national ID numbers. Full
name plus ID number is a strong identifier, is not necessary for most programme
functions, and turns any breach into an identity-theft event. The group
administrator can attest identity; we should record the attestation, not the
document.

## Decision

**One account. Per-programme profile. Least disclosure by default.**

1. `accounts` — the durable identity (auth subject, phone, one row per human).
2. `programme_profiles` — per (account, programme): display name, role, and an
   optional pseudonymous handling. Joining a buying club must not require
   revealing a legal name.
3. **Visibility scopes** per programme: `private` (invite only), `members`,
   `discoverable` (aggregate stats public, membership list not), `public`.
   "Discoverable" is a first-class state, not "public with fields hidden".
4. **No cross-programme aggregation by default.** Any feature that joins a
   person's activity across programmes is opt-in per person, revocable, and
   writes an audit record when it is used.
5. **No national ID numbers in the core schema.** Identity attestation is recorded
   as: who attested, when, which attribute, to what confidence. If a payment
   partner or a regulator later requires actual KYC documents, that goes in an
   isolated, separately-permissioned store with its own retention rule.
6. **Tenancy via Postgres RLS**, keyed on membership, with
   `ALTER TABLE ... FORCE ROW LEVEL SECURITY` so table owners do not bypass it.
7. **`service_role` is treated as a root credential.** It bypasses RLS. No
   user-facing request path may use it. Anything that does is reviewed as a
   security change.

Reference DDL: [`db/schema/0001_tenancy.sql`](../../db/schema/0001_tenancy.sql).

## Consequences

### Good

- Discoverability and confidentiality can coexist: a buying club is findable; its
  members' chama participation is invisible.
- Least disclosure reduces the blast radius of a breach to something survivable.
- Opt-in aggregation is a *feature* we can sell and defend, rather than a default
  we must apologise for.
- RLS puts the boundary in the database, where a missing `WHERE` clause cannot
  defeat it.

### Bad — the bill we are agreeing to pay

- **RLS complexity is permanent.** Every new table needs a policy and a test; a
  forgotten policy is a silent data leak that passes code review.
- Per-programme profiles mean "find my friend" and "invite by phone number"
  become harder features. We are trading virality for safety, deliberately.
- Not storing ID numbers will eventually cost us a partner integration or a
  procurement question. We should be able to answer it in writing rather than
  cave on first contact.
- `service_role` misuse is easy and invisible. Requires a lint rule or a review
  checklist, not good intentions.
- Support staff debugging a customer issue cannot "just look" — access needs
  break-glass with logging, which slows support and will be unpopular internally.

## Alternatives rejected

- **One shared profile across all programmes.** Rejected: makes chama membership
  visible to anyone who can see a public buying club. Direct privacy harm.
- **Separate accounts per programme (the brief's stated anti-pattern).**
  Rejected: the usability cost is real and the brief is right about it.
- **Application-layer tenancy (`WHERE programme_id = ?`).** Rejected: one missing
  predicate is a full cross-tenant leak, and it is the single most common bug in
  multi-tenant systems.
- **Schema-per-programme.** Rejected for now: strong isolation, but migration and
  connection-pool cost grows with tenants. Revisit above roughly a few hundred
  high-value institutional tenants.
- **Store ID numbers "just in case".** Rejected: unused sensitive data is pure
  liability.

## Validation

- Table-driven permission tests: for every (role × table × operation), assert
  allow/deny. These are data, not code, so the matrix is reviewable
  (`docs/testing-strategy.md` §4).
- A nightly assertion that no table in an application schema lacks RLS.
- A test that `service_role` is not referenced in any request-path module.

## Revisit trigger

- A payment or insurance partner requires document-level KYC → build the isolated
  store, keep it out of the core schema.
- Institution-tier customers require schema-level isolation for procurement
  reasons → move those tenants to dedicated schemas.
- Kenya's ODPC guidance on group financial data changes materially.
