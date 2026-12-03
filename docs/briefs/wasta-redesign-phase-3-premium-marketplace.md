# The Wasta redesign — phase 3: a premium modern marketplace

Phases 1 and 2 built the editorial foundation and the discovery surfaces. This
phase answers the second review: keep Wasta's forest-green identity and make the
product feel like a *premium modern African marketplace* rather than a clean
admin panel. It is a visual-and-IA pass over the screens a person meets first,
plus the vocabulary needed to carry the same identity to every screen after it.

Nothing in the information architecture moved. Every route, every count and
every honest-status line is the one that was already there.

---

## 1. The palette, made exact

The brief names eight colours. They are now the tokens, byte for byte, and
`src/test/designSystem.test.js` pins each one:

| Role | Token | Value |
|---|---|---|
| Forest (identity, filled surfaces) | `--brand-600` | `#103D32` |
| Green (hover, secondary fill) | `--brand-500` | `#1C5A48` |
| Mint (tints, plates) | `--brand-50` | `#E5F0E9` |
| Cream (the canvas) | `--surface-0` | `#F7F5EF` |
| Terracotta (the second voice) | `--accent-600` | `#C14E36` |
| Gold (premium, verified, the weave) | `--gold-400` | `#D7B56D` |
| Charcoal (every heading) | `--ink-1` | `#282D2B` |
| White | `--surface-1` | `#FFFFFF` |

Gold arrived as a **new** ramp rather than a reuse of `amber`: amber is a warm
surface highlight, gold is a *premium* mark — verified standing, featured
moments, the woven band. Keeping them separate stops "this is special" and "this
is warm" from becoming the same colour.

Every pair that carries text is still measured in `src/test/contrast.test.js`
(72 assertions). Gold never carries small white type — charcoal on gold is
7.14:1, white on gold is 2.10:1 — so it is used as a bar, a plate or a border.

## 2. The type

Two self-hosted families, imported in `src/main.jsx` so there is no third-party
font request at runtime:

- **Fraunces** (600/700) — the display face. Every page `<h1>`, the hero
  greeting, the business name in the workspace masthead, and the one figure a
  screen is read for (`.ds-number`).
- **Plus Jakarta Sans Variable** — the body face. Everything else, including
  section titles: the serif is the page's voice, not every shelf's.

The `<h1>` rule lives once in `src/index.css` and applies to all 100+ pages, so
a new screen inherits the identity instead of choosing its own type ramp.

## 3. The signatures

Four new primitives in `src/styles/design-system.css`, safelisted in
`tailwind.config.js`:

| Class | What it is |
|---|---|
| `.wasta-kente` | A 5px woven band of gold, green and terracotta. Decoration only, always `aria-hidden`, never behind copy. |
| `.wasta-weave` | A quiet diamond field for large dark surfaces. |
| `.ds-number` / `.ds-stat` | The figure a screen is read for: display face, tabular numerals, never smaller than its label. |
| `.ds-masthead` | Eyebrow → title → one sentence. The opening block on every screen. |
| `.ds-category-card` | One equal-height category door: 4:3 picture box, icon plate, title, description, action. |

## 4. Screens changed

**Home** — the hero is shorter and bolder: greeting, one search, four category
chips, the location control beside the name, and the gold weave across the top.
Below it, in order: *Explore Wasta* (image-led category doors), *Opportunities
near you* (one scanning list of what is actionable), *Meet nearby* (the privacy
promise, not a map), then the trade shelves, then the business's own records.
Creator tools, the marketing library and today's briefing moved below the
market, where the review asked for them.

**Explore** — the same masthead as every other screen, so the discovery feed
opens like a page rather than a toolbar.

**Business workspace** — now a forest-green masthead with the gold band, the
business name in the display face, and the line that makes the separation the
review asked for explicit: *"Buyers never see this screen."* The four figures
are `.ds-number`, each with an uppercase label, and each card is equal height.

**Receipt rewards** — the reward ladder is drawn as a distance: three windows,
the percentage as the loudest figure, the active window the only tinted one. The
result card leads with the funded points.

**Work / Find a creator / Today's briefing** — same masthead, same hierarchy.

**Chrome** — the logo mark and wordmark now come from the brand ramp (no
hardcoded hex), the wordmark is set in the display face, and the tab bar's
Create action is forest with a cream ring.

## 5. What is asserted, not assumed

- `designSystem.test.js` pins the eight colours, both radii, the page/section
  hierarchy and every drawer destination.
- `contrast.test.js` measures every text token on every surface it is used on,
  in both themes.
- `homeDiscovery.test.jsx` / `homeShelves.test.jsx` pin Home's order: hero →
  categories → opportunities → nearby → community → the person's own records,
  with the editorial library and briefing below the market.
- `vite build` is the gate for `@apply` misuse: `group` cannot be applied from
  CSS, so the category card takes it from JSX.

---

## 6. Second review — the Explore page, the cards and trust

The follow-up review focused on Explore, the listing cards and trust. Its
priority order was: cards, search/filters, spacing, trust, sorting, navigation.

### The header and the search bar

Vertical space before the first listing was the first complaint. Explore now
opens with a title, one sentence, and the location row — the eyebrow, the
second location line and the radius caption are gone. The radius lives in the
panel behind `Change`, where a person goes when they actually want to move it.

The sticky search bar is one row tall again: the five categories and the
secondary "Pages" door moved *out* of the sticky block, below it, so scrolling
results do not carry two extra rows. "Browse business pages" is a quiet peer of
the categories rather than a filled button competing with the filters.

### The cards (`components/listings/ListingCard.jsx`)

Order, top to bottom: photograph (4:3) → category badge and save on the image →
title, two lines → **price** (display face, the loudest text on the card) →
`place · seller` on one quiet line → level chip and the one true trust signal →
the seller's address at metadata size → one full-width `View details` action.

The action goes to the listing when there is one and to the seller's page when
there is not. It is deliberately not "Contact seller": this card cannot start a
conversation, and a button that opens a page called something else is a
mislabelled door.

### Trust (`components/trust/TrustBadges.jsx`)

Five signals were asked for. Four are already records; one is not. What ships:

| Signal | Source | Shown when |
|---|---|---|
| Verified business | institutional `claim_status === "verified"` | a claim was confirmed |
| Verified seller | `is_verified` | the account's own standing is verified |
| `N` trades on record | `movements_completed + confirmed_trade_proofs` | at least one |
| Contact confirmed | `contact_exposed` / `phone_verified_at` / `email_verified_at` | one route is published |
| On Wasta since | `vendors.created_at` | the account has a join date |

A card shows **one** signal — the strongest true one — because three chips in a
row are read as texture. The listing page shows the full list. The trust ladder
(`ownerRank`) still decides the level chip, so a Level 1 trader is never painted
like a Level 5 one, and a seller with nothing proven says "New on Wasta" rather
than wearing a green tick.

**Ratings, response rate and review counts do not exist in this product.** They
are declared in `TRUST_GAPS` and asserted by
`src/test/marketplaceHierarchy.test.jsx`, so a screen cannot quietly invent a
star rating — adding one means editing that list and its test.

`vendors.created_at` did not exist, so `0093_vendor_created_at` adds it with
`server_default=now()`. That backfills every existing account at migration time,
which is never *later* than the true join date: the card understates rather than
overstates. The feed (`_owner`) and the service directory now return it.

### Sorting

`Popular · Closest to me · Lowest price · Highest price · Newest listings`.
"Closest" sends records with no position to the end — a missing distance is not
a short one. "Highest rated" is not offered, because there is no rating to sort.

### Navigation

Create stays the one prominent action but is set *into* the bar: forest at rest,
terracotta only while Create is open, with a ring in the bar's own colour. The
active tab is now known three ways — a filled pill, a weight change, and a 3px
rule across the top — so it does not depend on colour alone.

### The palette

The review re-specified four anchors one step from the previous set. They are
adopted exactly and pinned in `designSystem.test.js`:

| Role | New | Was |
|---|---|---|
| Primary | `#104C3D` | `#103D32` |
| Accent | `#B84C35` | `#C14E36` |
| Background | `#F5F3ED` | `#F7F5EF` |
| Text | `#252525` | `#282D2B` |

Because every screen goes through a token, nothing else had to be rewritten —
except `YouView.jsx`, which had 21 hardcoded hexes of its own and was converted.
Contrast is re-measured: all 72 pairs still pass.

**One deliberate exception to the review's rules:** type is a *pair*, not one
family — Fraunces for page titles only, Plus Jakarta Sans for every other word.
A single display face for the two or three largest words on a screen is what
separates a marketplace from a form, and the body face is uniform. If one family
is wanted, deleting the `h1` rule in `src/index.css` and the `display` key in
`tailwind.config.js` reverts it without touching a screen.

---

# The third review — the Home audit

*Principle: "Don't make Wasta smaller. Make it more organised." Minimalism in
navigation, clarity in content, richness in imagery.*

Home had grown to nine blocks in four visual registers: a forest hero, a five-door
category grid, an opportunities list, a green Meet Nearby plate, three separate
nearby rails, a quick-actions grid, an editorial library and a market briefing —
then the person's own calendar, rank, books and receipts. Nothing in it was
wrong. All of it was happening at once.

## The six shelves

Home is now one journey, and every shelf is a numbered step along it:

| # | Shelf | What it is |
|---|---|---|
| 01 | Welcome & search | The greeting, the honest location control and the one search |
| 02 | Explore Wasta | One large 16:9 image, one way into the market |
| 03 | Shop by category | The **only** category navigation on the page: All, Goods, Services, Rentals, Events |
| 04 | Around you | Nearby listings, deals, dated rounds and the neighbourhood — one heading, one featured image |
| 05 | Meet Nearby | A compact banner, one action, three chips (Co-buy, Delivery, Meetups) |
| 06 | Wasta Editions | Editorial, deliberately below the fold |

## What changed, and the rule behind it

**One category navigation.** Goods / Services / Rentals / Events used to appear
as hero chips, again as the door grid, and again in shelf titles. The chips are
gone; the grid carries photographs and descriptions, so a category is recognised
rather than decoded from four identical pills.

**Around you is one shelf, not four.** Nearby trade, deals, happening soon and
the neighbourhood each had a heading, a "see all" and a border. They keep their
own data and their own components — nothing was merged into a new feed — but
they are now parts of one container separated by hairlines, under one page-level
heading. A part with no records renders nothing, so an empty part never leaves a
gap, and a record that is both trade and neighbourhood talk appears once.

**Management left Home.** Quick actions, the marketing-deck library with its
"add a deck" tooling, and today's market briefing moved, wholesale, into the
Business workspace reached from Profile. A marketplace and a back office are
different rooms; a shopper should not walk past the stockroom. Editorial stays on
Home as shelf 06 — reading is discovery, publishing is management.

**The hero is light.** A full-width forest block above the fold spent most of the
page's green on a greeting. The greeting now sits on the ivory ground in charcoal,
and strong green is spent where it means something: the search action, the
selected tab, and the single Meet Nearby band.

**The frames.** One heading shape on every shelf (eyebrow, title, one sentence
where a sentence adds something, "See all" right). One phrase for one action:
"See all" means "open the complete shelf" and nothing else uses those words.
Cards are unframed unless the border carries information; no card inside a card;
image ratios are fixed per shelf (16:9 featured, 5:3 category, 1:1 thumb).

**The glossary is an info control.** "How Wasta works" opens a twelve-term panel
from the masthead. It is a popover, not a section, and it is the only place the
vocabulary is defined.

## The palette, settled

The review named `#104E40 / #0A352C / #F5F3EC / #E8E4D9 / #C9DFD3 / #D9A75D`.
The previous set was one step away on three of them. Rather than run a fourth
one-step drift, the anchors are adopted and the two the review had been picking
by hand are now tokens:

| Role | Token | Value |
|---|---|---|
| Primary | `brand-600` | `#104E40` |
| Deep forest (selected state, promotion band) | `brand-700` | `#0A352C` |
| Warm ivory (the page) | `surface-0` | `#F5F3EC` |
| Sand (quiet field) | `surface-2` | `#E8E4D9` |
| Soft sage | `brand-50` | `#C9DFD3` |
| Muted gold | `gold-400` | `#D7B56D` (review: `#D9A75D`, one step) |

**One deviation, measured rather than preferred.** Moving sage and sand darker
pushed metadata text (`ink-4`) to 4.05:1 and 4.47:1 — both under AA. The fix
belongs in the neighbour the review did not name, so `ink-4` moved from `#666761`
to `#5E5F59`: 5.81:1 on ivory, 5.08:1 on sand, 4.60:1 on sage. All 72 contrast
pairs pass, including the four the review's colours would have failed.

## What the review asked for that was already true

- **No floating presenter video.** There is none anywhere in the app; the only
  `<video>` element is the receipt scanner's camera preview. Nothing was removed.
- **Search stays persistent.** It is the first control after the greeting, and
  the header keeps its own entry point.
- **The five-tab bar.** Home / Explore / Create / Inbox / Profile is unchanged,
  and Create is still the one prominent action.

## Verification

Frontend: **936 tests across 124 files**, `vite build` clean. New file
`src/test/homeJourney.test.jsx` (12 tests) asserts the shelf order, the single
category navigation, the single "Around you" heading, no duplicate records, the
empty state's action, the one-action Meet Nearby banner, the glossary's twelve
terms behind an info control, and that management tools are in the workspace
rather than on Home.
