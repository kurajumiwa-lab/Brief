# Assisted onboarding — the doorway into the three layers

*2026-12-24. The person's directive: "stop thinking about onboarding as getting
businesses to register and start thinking about it as bringing businesses into
an economy that immediately gives them somewhere to stand, something to show,
someone to reach, and someone to work with… Build assisted onboarding next, but
make it the first doorway into all three layers."*

## The distinction that governs this build

1. **Presence** — every business has a place: a page, an identity, a location,
   a shareable presence. *Shipped here.*
2. **Participation** — every business can exhibit, publish, discover, enquire,
   connect and organise. *Already shipped; the claim's next-steps open it.*
3. **Economic relationships** — customers, suppliers, partners, collective
   opportunities, repeat trade. *Already shipped (runs, expo, collective,
   referrals); the claim's next-steps open it too.*

Registration is the doorway, not the product. Nothing in this build counts
registrations as success; the pulse counts **presences claimed** — businesses
that showed up and took their place.

## The journey, and where each step actually lives

| Step | What happens | Where it ships |
|---|---|---|
| Discover | A trader, or someone helping them, meets the invitation | `/for-business` — "Add or claim a business — free" |
| Submit | Five facts + recorded consent. No account. | `POST /api/onboarding/presences`, page `/add-business` |
| (Duplicates) | "Is this your business? Claim it instead." — a door, not a wall | 409 + duplicates list; `confirm_new` to proceed |
| Presence | A pending page, shareable immediately, same URL forever | `GET /api/business-pages/page/{handle}` falls back to the presence card |
| Claim | The handed-over claim link + the ordinary account | `POST /api/onboarding/claim/{token}`, page `/claim/:token` |
| Verify | Possession of the claim link **is** the ownership check — recorded as `verification_basis: claim_link`. The deeper paperwork ladder is the existing standing passport (`/api/passport`), linked, never demanded up front. | `verified_at` + standing module |
| Publish | The claim creates the REAL business page under the claimer's account — existing `business_pages` record, same handle, listed. No second directory. | `claim_presence()` in service |
| Participate | "Add what you sell" → the Stock Room | claim `next_steps` |
| Trade / Relationships | The network: runs, expo, collective, referrals | claim `next_steps` |
| Refer | "Bring another business with you" → `/add-business` | claim `next_steps` |

## The rules that are enforced in code, not promised in copy

- **Consent is a column** — `consent_at NOT NULL`, checked by a database
  constraint and by the API (422 without it). The stored sentence names
  exactly what was agreed (`consent_version 2026-12-presence-v1`).
- **Private by construction** — `contact_name` and `contact_phone` exist only
  to deliver the claim. No public payload contains them; a test asserts the
  phone appears nowhere in the page card, the journey, or the pulse.
- **Never a disconnected record** — the pending presence reserves its handle;
  the claim creates the real `BusinessPage` with that same handle, and the
  public URL serves whichever is current. One business, one page, one link.
- **Authorised helpers are facts, not claims** — `helper_role` is resolved
  server-side: `patron` (the patrons table), `organiser` (has organised an
  event or a collective), `field_rep` (membership verified), `member`,
  `self`. The submitter is attributed by account; their record of assisted
  businesses is visible at `/add-business`.
- **Ownership disputes are honest** — "This is my business" is public,
  recorded, and **pauses claiming**; the page says ownership is under
  review. Resolution belongs to the same verifier desk the standing passport
  uses (`settings.is_verifier` — a role that is a setting, never a database
  grant). History is never rewritten.
- **Never tomorrow's work today** — the photograph is optional ("it can be
  added any time"); the claim publishes NO contact number (the owner adds
  public contact details when ready); no catalogue is required.
- **Free means free** — there is no payment surface anywhere in this path.

## The measurement (participation, not registrations)

- Every journey step is a timestamp on the record: `submitted_at`,
  `claimed_at`, `verified_at`, `published_at` — visible on the public page
  and returned by `GET /api/onboarding/presences/{handle}/journey`.
- `GET /api/profiles/network-pulse` gained `presences_claimed` and
  `presences_waiting` — counts, never names, silent at zero on `/for-business`.
- `GET /api/onboarding/assisted/mine` gives each helper their real record.

## Deliberate non-goals (this build)

- No SMS/USSD — the claim link travels by WhatsApp, the way this network
  already communicates. A trader without a smartphone is assisted by one who
  has one; that is what the helper roles are for.
- No auto-merge of duplicates — suggestions only; the person decides.
- No public search of pending presences — a pending page is reached by its
  link; the directory lists claimed, populated pages only.

## Build notes

- Models: `app/models/business_presence.py` (`business_presences`,
  `presence_disputes`), migration `0110_business_presences`.
- Module: `app/modules/onboarding/` (service + router at `/api/onboarding`).
- The public `/page/{handle}` read gained the presence fallback in
  `business_pages.service.public_card` — same endpoint, same URL.
- Middleware: `/api/onboarding/` is a public read; the three stranger POSTs
  (submit, photo, dispute) are open; the claim POST still demands the bearer
  token — ownership must attach to a real account.
- Tests: `backend/tests/test_assisted_onboarding.py` (9),
  `frontend/src/test/assistedOnboarding.test.jsx` (10).
