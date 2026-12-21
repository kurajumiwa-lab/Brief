# Market read: SharkNinja (sharkninja.ke + sharkninja.com)

*Evidence: the live Kenyan and USA storefronts, December 2026, plus the
launch coverage. The founder's note: our lower home past the windows is "kind
of a letdown" next to this — and they are selling Hotpoint-distributed
premium appliances we could be lifting upcountry.*

## 1. What this is

An official brand storefront that landed in Kenya on **3 December 2026**:
SharkNinja appointed **Hotpoint Appliances Ltd as official distributor** —
36 products at launch (growing to 50), sold through Hotpoint's 14 outlets
(expanding to 200+ including supermarkets), hotpoint.co.ke, and
sharkninja.ke. Ninja air fryers run **KSh 15,000–40,000**, blenders
KSh 13,000–40,000; **discounts up to 20% until 18 January 2027**. The
Hotpoint Promise adds delivery + installation, financing, price matching and
after-sales. Genuine products, UK 3-pin plugs, local warranty — "no adapters,
no grey imports".

## 2. The merchandising anatomy (what we are looking at)

Their homepage is a stacked campaign machine:

| Block | What it does |
|---|---|
| Promo strip | "Free Delivery in Nairobi over KSh 5,000 · within 2 days" |
| **Diaspora line** | "Shopping from the Diaspora? **Gift Your Loved Ones in Kenya** — pay securely with your USD card" |
| "Latest Innovations" | campaign product cards: lifestyle photo, punchy tagline ("Beat the heat. Slush on demand."), name, **was/now price** |
| "Find your perfect match" | need-based collection tiles: *The Kenyan kitchen starter kit · Stay cool · Spotless floors · Glossy hair* |
| "Kenyan favourites, made easy" | **local recipes** (Masala Chips, Nyama Choma, Mango Sorbet, Dawa Slush) driving product desire |
| "The season's most wanted" | curated grid with **persona tabs** (Green With Envy / Wishlist-Worthy / Newest; The Beauty Obsessed / The Coffee Connoisseur) |
| Product tiles | ★ rating + count (4.7 (318)), colour swatches, Sale badge, was/now, "Low stock, likely to sell out" |
| "Trending on social" | TikTok-style UGC video wall — "From your feed to their wish list" |
| Bundles | "Build Your Own… choose 2 accessories", "Bundle up for the holidays, online only" |
| **"Why buy… Shop official and unlock premium benefits"** | four icon blocks: Genuine Built for Kenya · 7-Day Returns · Free Delivery · 5-Year Guarantee |
| Recipes detail | byline (Laura Fuentes), Total Time / Easy / Serves meta, "Contains Dairy" tags |

## 3. What we pick

| Their pattern | Our version | Status |
|---|---|---|
| Persona tabs on collections | **The near-you edit** — tabs derived from the real categories beside you, filtering the same records (one record, one place) | **built now** |
| "Shop official and unlock premium benefits" | **Why Wasta** — the network's guarantees: trade-proven sellers, tax-ready invoices, pay-direct-and-keep-the-proof, no paywalls | **built now** |
| Local recipes as product desire | Business Power + a brief a day — the local content engine already runs in the feed | have |
| "Trending on social" UGC wall | Editions — our editorial layer is the social layer | have |
| was/now + ratings on tiles | ratings on the standard card, was/now on deal cards | have |
| Free-delivery promo | delivery terms declared by the seller, shown at the point of sale | **built now** |
| 60-day returns / warranty at the PDP | "What comes with it" — declared warranty, returns and delivery terms + a tax-invoice request from the invoicing registry (migration 0106) | **built now** |
| **Diaspora gifting (pay in USD)** | a diaspora window: gift upcountry/Nairobi from abroad, paid in hard currency | roadmap |
| Bundle builders | group orders through chamas and runs | roadmap |
| "Low stock, likely to sell out" | — (we don't fake scarcity) | not copied |

## 4. The Nairobi lift — the upcountry premium trade

**The opening (the founder's read, confirmed by the numbers).** Premium
genuine goods are priced for Nairobi: an official Ninja air fryer at
KSh 15–40k, on promo up to 20% off, with warranty. Upcountry, village shops
and supermarkets stock thin ranges at padded prices — the alternative to
Nairobi is worse on *both* price and choice. The margin is real: buy official
in Nairobi, mark up moderately for the value delivered, parcel the goods
upcountry.

**How we achieve it — four pieces, and we already hold all of them:**

1. **The goods** — marketplace/listings: the trader lists the appliance at a
   real price with "parcel upcountry" delivery terms. (For diaspora buyers:
   the same listing, paid in USD, delivered in Kenya — their line, our rails.)
2. **The proof of the gap** — **corridors**: price ranges per route
   (Nairobi → Kisumu, Nairobi → Nakuru…) make the markup honest. The
   corridor is the arbitrage made visible: "these run KSh 37,000 in Nairobi;
   shops out there ask 45,000."
3. **The lift** — **runs** (the roving market): someone travelling to
   Nairobi carries the order down or the goods back; the market run *is* the
   logistics. The runner earns the parcel fee; the buyer earns the gap.
4. **The trust** — receipts, trade proofs and Trade Protection: a KSh 30k
   appliance demands proof of purchase, delivery confirmation and a route to
   dispute. That stack is what Hotpoint gets from being Hotpoint. We hand it
   to the trader.

**The honest rules of the lift.** Mark up for value delivered — choice,
convenience, delivery, warranty — never for fake scarcity. Genuine goods
only: "no grey imports" is *their* marketing line and our marketplace rule.
Tax-ready invoices ride along where the counterparty is professional (our
badge already publishes it).

**Built (P0, trust at the point of sale).** Seller-declared terms
(`warranty_days`, `returns_days`, `delivery_note`) sit on the shelf line and
surface in the "What comes with it" block on the listing page — labelled
"seller-declared", silent when nothing is on file, clearable when a promise is
taken back. The tax-invoice line is the one claim the network vouches for: it
comes from the invoicing registry and the button opens the seller's room with
the request already written.

**Built (P1, money convenience).** Payment promises are codes, not free text
(`payment_methods`: M-Pesa Paybill/Till, cash, bank, card, pay-in-3) — the
chip a buyer sees is exactly what the seller ticked, with the pay-direct
truth printed beside it ("the platform never holds money; pay in 3 is the
seller's own plan"). "Where this price sits" states the real network range in
the category over priced listings (min to max, with the count) and where this
line falls — never a computed market price, silent under two comparisons.

**Built (P2, bundles & the trade calendar).** A bundle is a declared unit
(`is_bundle`, `bundle_contents`): two or three goods, one price, one parcel —
their "Bundle up… online only" and the upcountry traveller's natural load in
one move. The near-you edit now names the next REAL event in its kicker
("Ahead of {event}.") — their "Holiday 2026" machine driven by the network's
actual calendar, silent when nothing is dated ahead. Real people's picks ride
the same two rails: bundle combos (built here) and organizer/patron
collections (already live at `/lists`, carried in the feed as collections).

**Built (P3, the diaspora window).** Their KE line ("Gift Your Loved Ones in
Kenya — pay with your USD card") on our rails: a seller declares
`diaspora_gift` ("I deliver gifts within Kenya for buyers abroad"), the
listing gains a "Gift from abroad — you pay the seller direct; they deliver
in Kenya" chip, the `diaspora-gift` tag makes it findable (shown in the
form), and the home feed carries the promo line into
`/browse?search=diaspora-gift`. Payment stays direct — the platform never
holds money.

**Next builds (roadmap).** (1) durable-goods corridor ranges — the price-gap
card in the feed and the corridor delivery ETA ("arrives via the Friday run");
(2) run "taking orders" mode — a traveller accepts orders
before the trip (targeted quotes carry this today); (3) parcel states on
runs (picked / in transit / delivered).
## 5. What we will not copy

Inflated review counts. Scarcity lines without stock data. Drip pricing.
"Pricing for the season" that never ends. Their aura is in the *editing* —
bold lines, real tabs, local content — and that costs nothing but taste.
