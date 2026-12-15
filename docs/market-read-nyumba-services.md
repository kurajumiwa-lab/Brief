# The market read: Nyumba Services, and the professional aura

**Date:** 2026-12-13 · **Requested by:** the founder ("See our competitors… we are
trying to create a network of business services not consumer facing only. The
professional side is where the money is. However the UI should give that aura
and capabilities.")

Seven screenshots of **Nyumba Services** (Google Play · free · ~2.9K+
downloads · Kisumu/Nairobi): a consumer home-services marketplace — cleaners,
plumbers, nannies, movers, painters, chefs, care, electrical, gardens —
buying user acquisition on YouTube (app-install ad with "Visit advertiser" /
"Skip"), and shipping a polished dual-mode app with a "Switch to Provider"
side.

This is the read of what they get right, where they stop, and how Wasta takes
the aura while owning the ground they cannot: **the professional side**.

---

## 1. What Nyumba gets right — the aura, pattern by pattern

| # | Pattern | What it does for them |
|---|---|---|
| 1 | **Photography-forward, confident type, warm dark + gold** | Premium local brand, not a utility. The app feels like somewhere money is trusted. |
| 2 | **Seasonal editorial merchandising** ("Get holiday-ready at home", festive services, snowflake cues) | The catalogue feels alive and relevant this week, not last year. |
| 3 | **Live market signals** ("Active 28 min ago", "Taking work", "New on Nyumba", "~11 km · about 40 mins", "19 providers found") | The marketplace has a pulse. You can see supply breathing. |
| 4 | **Structured ask-a-price sheet** ("Ask Olufunsho for a price": tap-chip job type, rooms, supplies; "Olufunsho replies with a price and day, usually within a day. You can offer less before you book.") | Lead capture with expectations set in words. Negotiation pre-acknowledged. A form that feels like a conversation. |
| 5 | **Trust merchandised as a panel** ("Why Nyumba": verified badge = ID and profession checked; pay in the app = booking protected; book the same pro again) | Trust is a headline feature, not fine print. |
| 6 | **Quick action tiles** (Book by Date · Rebook Service · Saved Providers · Ask a Price) | Repeat behaviour is one tap. The app remembers you are a busy person. |
| 7 | **Dual mode** ("Switch to Provider") | Supply-side onboarding inside the consumer app. |
| 8 | **Money & safety clarity** ("M-Pesa or Card", "Free chat and the phone number open once your booking is confirmed, so the job stays tracked in Nyumba") | Honest about fees and anti-disintermediation. Local rails named first. |
| 9 | **Per-card calls to action** (Schedule · Request now · Ask for a price ›) | Every card can start a transaction. |

## 2. Where they stop — and why that is our opening

Nyumba is **C2C home services**: one-off jobs, consumer booking commissions.
Look at what the screenshots never show: no trade identity beyond "verified",
no books, no records, no invoices, no repeat-supply management, no
procurement, no B2B. The deepest data on their cards is "Active 28 min ago".

The professional side — **procurement, quote comparison, repeat trade,
fulfilment records, tax documents, logistics** — is where recurring money
lives, and it is untouched by a consumer booking app. That is the ground we
already stand on.

## 3. Wasta: the network of business services (the positioning, restated)

- Our buyer **and** our seller are businesses: dukas, clinics, schools,
  salons, contractors, SACCOs. The UI must carry Nyumba's aura while every
  capability speaks **trade**: request → quotes → accept → delivery → records
  → invoice.
- "The professional side is where the money is" translates to monetisation on
  **B2B trade rails** — fees on orders and settlements, logistics, boosts on
  requests, invoicing and journal services later — not consumer booking
  commissions.

## 4. The pattern map — steal, adapt, skip — grounded in what we already have

The headline of this section: **Wasta already owns most of the capabilities.
The gap is aura and surfacing.** Evidence, module by module:

| Nyumba pattern | Wasta reality (evidence) | Action |
|---|---|---|
| Ask-a-price sheet | **`trade` module**: `BusinessRequest` + `RequestOffer` + accept, with urgency chips ("A trader thinks in days, not timestamps"), optional budget ("open to quotes is a real answer"), verified-facts requirements (`fit` = "8 of 10, two still need confirmation"). UI: `components/requests/RequestComposer.jsx` (6 types, icons, examples). | **Aura pass** (done in this change): conversational sheet voice, expectation line, one strong CTA. |
| Verified badge | `membership.verification_status`, `TrustRow`, `VerifiedStrip` + business passport facts on `VendorProfile` | Keep; add the money badge below. |
| "Pay in the app / booking protected" | PSP money ledger, payment intents, receipts + OCR, delivery tracking, disputes | **Surface** as a trade-protection panel in B2B words. |
| Live signals ("Taking work", "Active…") | `ratings`, `merit`, `standing`, `pulse` modules; `has_stock`, `total_stock_moved` on the vendor | **Surface** only what data backs. Never invent a counter. |
| Rebook / Saved providers | `ordersAPI.repeatable` + Repeat Order flow, `VendorLists`, "Book the same pro again"-style repeats | **Surface** as quick tiles where they land, without new home shelves (binding constraint). |
| Seasonal editorial | DiscoverFeed (personalised covers) + Editions | Trade-calendar merchandising is a roadmap item, not a new shelf. |
| Dual mode ("Switch to Provider") | Identity intent + capabilities (`canSellGoods` etc.), role badges on profile | Roadmap: make the switch feel like an upgrade, one tap. |
| Per-card CTA | Message (chat), Connect (network), stock enquiry | Roadmap: targeted quote requests (`target_vendor_id`). |
| **— (they have nothing like this)** | **KRA invoicing** (`modules/invoicing`): PIN, serials, credit notes, pre-fiscalisation honesty | **"Tax-ready invoices" badge** (done in this change): the professional money signal a C2C app can never wear. |
| **— (nothing like this)** | Journal export (P1.5), receipts intelligence, market opportunities, price index, group orders | The professional moat; surfaced through records and the desk. |

## 5. What this change ships (aura pass one)

1. **The ask-a-price sheet voice** in `RequestComposer`: the type the trader
   picked speaks back ("Ask for stock…"), the expectation is set in words
   ("Nearby businesses reply with a rate — usually within a day. You can
   negotiate before you commit."), and the form is grouped the way a person
   answers: what → where → when → budget → evidence. No field removed.
2. **"Tax-ready invoices" badge** on the professional profile,
   backed by a real public endpoint (`GET /api/invoicing/sellers/{id}`) that
   never leaks the PIN: a business that sends invoices with KRA PIN and
   serial numbers is a professional counterparty. Copy is honest per the
   standing rule — pre-fiscalisation documents are commercial invoices; the
   badge says "tax-ready", not "eTIMS".
3. **The market read** (this document), so every later aura decision has a
   spine.

## 6. The roadmap after pass one (in money order)

1. **Live signals on trade identities** — "Accepting requests", "Quotes within
   a day", on-time fulfilment % (from `orders`/`pulse` data), shown on
   request-offer rows and directory cards.
2. **Trade protection panel** — "Every trade is recorded. Money moves on M-Pesa
   or card rails. Records, receipts and invoices stay in your books." Where:
   request completion moment + Browse aside.
3. **Targeted quote requests** — "Ask for a price" per supplier card
   (`BusinessRequest.target_vendor_id` + per-supplier offer highlighting).
4. **Quick tiles without new shelves** — Reorder + Saved suppliers + My
   requests as progressive-disclosure rows inside existing windows.
5. **Trade-calendar merchandising** — festive/term/harvest cues on the
   existing discovery feed.
6. **Dual-mode polish** — "Switch to provider" as a one-tap upgrade card.
7. **P1.5 journal export + P2 fiscalisation** — the backend moat that makes
   "the professional side" literal: books, tax, compliance.

## 7. The feed solve — articles in the feed, nothing under the covers (2026-12-15)

The home feed's lower half was a DVD menu — six covers and one stage — so a
passer-by who never tapped a cover never learned that stories, events, work,
community or their own week existed at all. The founder's direction, with the
YouTube in-feed story-card drift in hand, settles the shape: articles "all
over, product linked or marketing outreach" must be "accessible in the home
feed in a way they stand out", "in a minimalist look rather than the whole
screen", and the feed must be solved so nothing hides "under the bookmark
carousel".

- **The story layer leads the feed.** Editions render as slim in-feed cards:
  the publisher's tone plate with the category's own icon (a designed cover
  that costs no data), the desk it belongs to (The Enterprise Journal), the
  headline, a summary, the parts dots and "N slides", the publisher and the
  age. Editorial cards say "Editorial · Independent voice"; paid ones say
  "Sponsored · Paid partnership" on the card itself. A product-linked
  edition wears its live record's name as a real second door. No full-screen
  takeover — the tap opens the reader.
- **Nothing hides under a cover.** The stage is gone. The six movements —
  Stories · Near you · Events · Work · Community · You — are all visible on
  the one scroll, each wearing its cover as a small section mark (picture +
  two-word label) that still acts as its one named door. The reader's own
  bookmarks sit at the end as direct doors with the "+".
- **The five lower-home rules hold:** no duplicated navigation (Work's rows
  ARE its options, so its chips are suppressed), no empty counters (no
  stories? one quiet "publish here" line — the feed invents none), one
  discovery feed, personalised (the one search narrows the stories too),
  progressive disclosure (the story layer leads; the week stays a
  disclosure).

Pinned in `frontend/src/test/feedStories.test.jsx`; the home contracts moved
with it in `homeJourney`, `homeDiscovery` and `discoveryBookmarks`.

## 8. Constraints this all obeys (standing, binding)

- Upper shelves (greeting/search, quick access, eight windows) stay primary.
- No new lower-home shelves; lighter, more editorial, more intelligent.
- Bottom nav fixed: Home · Explore · Create · Inbox · Profile.
- Windows feel like opening applications, not website cards.
- No dummy data, no invented counters, no duplicate destinations.
- Small screens and low data first (Kenyan UX).
- The invoicing honesty rule: pre-fiscalisation documents are labelled; only
  KRA's control number + QR make a tax invoice.

---

*Sources: the founder's seven screenshots of Nyumba Services (2026-12-13,
Android); `backend/app/modules/trade/models.py`; `backend/app/modules/{invoicing,
membership,professional_card,market_opportunities,leads}`; `frontend/src/
components/requests/RequestComposer.jsx`; `frontend/src/pages/vendor/
VendorProfile.jsx`; `frontend/src/lib/api.js` (requestsAPI, professionalAPI).*
