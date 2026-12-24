# The onboarding edge — leveling as the reason to join

*Philosophy + build notes (2026-12-23). We have the mall; the build now is the
businesses of Africa already trading — and the reason they walk in. This note
records the reading, what the world proved, and the promises the product must
keep because it already keeps them.*

## 1. The reading

Kenyan traders were formed inside a cadre economy: access — to tenders, to
stands, to shelves, to reach — routed through connection and payment. Who you
knew decided what you could sell. The counter-move is not a louder market
stall. It is **leveling**: a floor where reach is structural — proximity,
proof, record — and cannot be bought by the connected or withheld from the
stranger. A trader in Kondele gets the same mechanics as a trader on Kimathi
Street.

And the loop closes rather than ends: a client who joins does not merely
find customers — they find **other businesses to work with**. The platform's
unit is not the follow; it is the exchange between two traders, recorded,
repeated, and visible. That is the reason: not an audience, a working network.

## 2. What the world proved (the winning codes)

- **Google Business Profile** — the free storefront where people already
  search. Free was not the discount; free was the growth engine (a verified
  profile averages ~200 clicks a month; 97% of local searchers look online
  first). Lesson: *be the free, visible version of a thing businesses already
  pay for.*
- **WhatsApp Business** — meet merchants where they already are, at zero
  cost: profile, catalogue, quick replies. One shop's quote-reply rate moved
  from ~12% to 40% in six weeks — not from cleverness, but because **prices
  were visible**. Lesson: *a free catalogue with real prices converts.*
- **ONDC (India)** — register once, become visible across every buyer app;
  assisted onboarding (someone builds the catalogue *for* the trader) is what
  moved the kiranas; single-digit participation cost against 25% marketplace
  commissions was the stated reason to join; trust is two-layered and
  portable. Lesson: *onboard them for free, once, and let reputation travel.*
- **Kenya, now** — Hustler Fund has disbursed over KSh 92bn; the state is
  building 400+ markets; EAC trade fairs convene 1,500+ MSMEs — but a
  physical fair costs travel, a stand fee and an application committee, and
  the 30% AGPO reservation still stalls on awareness and procedure. Money and
  will exist; **access is still rationed**. That rationing is our opening.

## 3. The five free promises (each already shipped — this is publication, not promotion)

1. **Your business page, free** — `/p/<handle>`, public, shareable to
   WhatsApp with its own card. Others sell a website; here it is a handle.
2. **Your shelf, free** — stock and listings, no listing fee, no commission;
   the buyer pays the seller directly, and the platform holds no money.
3. **A stand at the expo, free** — events carry stands with `entry_fee: 0`;
   a physical fair costs travel and a stand fee — here the stand is free and
   the fair never closes.
4. **Reach that is leveled, not sold** — "nothing here is paid placement",
   nearest first; articles and editions publish free and stand in the feed.
5. **Your records, free** — receipts, invoices, the trade ledger: proof the
   trader keeps, not a subscription.

And the sixth, the reason beneath the reasons: **the loop** — runs,
collectives and groups mean a business joins and immediately has *other
businesses* to source from, run with, and refer. Clients who work together.

## 4. The surprise

Where every current option ends in an invoice, ours does not. The trader
brings the expectation — visibility costs, a page costs, a stand costs,
records cost — and meets **free**. Not free-for-now: the product has no
paywall to reveal later, no placement to sell, and no scarcity to invent.
That is the surprise, and it only works because it is true.

## 5. Build notes (this prescription's product form)

- A public `/for-business` page — readable signed-out, shareable into
  WhatsApp — carrying the five promises, the loop, and the surprise. Every
  line names the shipped feature it refers to, and the one door into the mall
  is the free account.
- Live counts on the page are **real and silent at zero**: businesses with a
  visible shelf, runs taking orders, free expo stands ahead. No empty
  counters; a zero is never rendered.
- `GET /api/profiles/network-pulse` — public market information (counts, no
  names), declared *before* `/{handle}` so a handle never shadows it.
- The register door already says "Create my free account"; it now also says
  *what* is free, and links to the page.

## 6. What we will not do

Sell placement later. Paywall reach. Inflate counts, seed fake businesses, or
render a zero as a number. The promise is the product or it is nothing.
