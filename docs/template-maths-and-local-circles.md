# Template maths and local circles

*Five examples from real life, turned into templates a client can pick,
with the sums streamlined into one small library (`frontend/src/lib/templateMaths.js`)
and five new free blueprints + five template packs on the Templates shelf.*

The pattern behind all five is the same: **a global idea, run with local
capability**. Panera Bread's digital menu, the app-store local guide, the
chat-group chama — each arrives here attached to a place (Kisii), a person
(the host, the runner, the rider) and a number already in shillings
(KSh 559 a head, KSh 50 a trip).

## The five templates at a glance

| # | Example | Blueprint (free steps) | Pack (draft page) | Core sum |
|---|---|---|---|---|
| 1 | Family day pot, graduations, burials | `family-contribution-circle` | `family-gathering-host` | pot = members × each |
| 2 | Weekend listings from the newspaper | `local-weekend-guide` | `weekend-venue` | referrals counted per listing |
| 3 | Circle meetups and nights out | `circle-outings` | `outings-organiser` | expected = confirmed × show rate |
| 4 | Pooled local food ordering | `pooled-food-ordering` | `pooled-eatery` | fee ÷ orders on the trip |
| 5 | KSh 50 errand to a better seller | `errand-price-check` | `errand-runner` | worth it iff saving > fee |

Every pack follows the house rules: what it creates is a **draft**, and no
pack invents a price — starter offers are `ask_me` until the owner states
their own number.

---

## 1. The family contribution circle

**The example.** Once a year the cousins gather like an American barbecue.
Everyone contributes KSh 559, sent to the host, who makes sure the food is
cooked. The same bunch becomes a circle for children's graduations and for
burial preparations.

**Global → local.** The global pattern is the rotating savings circle
(ROSCA/chama) and the group pot for events. The local capability is trust:
one named host, one checker, and a ledger the whole family can check.

**The maths** (`contributionPlan`, `splitEqually`):

- pot = members × amount-each → 40 cousins × KSh 559 = **KSh 22,360**
- amount-each (from a target) = ceil(target ÷ members) → a KSh 25,000
  target over 40 members is KSh 625 each; rounding up means the pot never
  falls short by a shilling
- collected = amount-each × paid; still owed = pot − collected;
  progress = collected ÷ pot
- pacing = amount-each ÷ periods → KSh 559 over 12 monthly periods is
  KSh 47 a month, so the annual day is saved for, not scrambled for
- settle = pot − costs; the leftover is returned or rolled into the next
  circle **by agreement**, never kept silently

**Showing it to a group.** Open the group, show the member list, the
amount-each, and the ledger filling up name by name. Closing the screen on
"10 still owe KSh 559" is the whole demo.

**Powered by (existing).** Groups (`/community`, chat per group) and the
CollectivePanel's gathering → quota-met → fulfilled flow already model a
small version of this. The pot ledger is the next build (P1 below).

**Trust rails.** Money moves member → host **directly**; Wasta keeps the
record, never the cash ("you pay direct; the proof stays"). Burial and
graduation funds are sensitive: purpose is agreed before collecting, the
host shows receipts, and the checker role is separate from the host.

## 2. The weekend guide (site loving, from the newspaper)

**The example.** We are already a newspaper. Local sites and functions —
films this weekend, event line-ups, upcoming outings — deserve a secondary
screen of their own, and a reader should land on the venue's page, not a
dead end.

**Global → local.** The global pattern is the editorial local guide
("what's on this weekend") with outbound referral. The local capability is
that Wasta already publishes the listings *and* hosts the venue pages, so
the referral can be counted instead of guessed.

**The maths.** Referrals per listing: taps from guide → venue page, per
listing per week. A venue's renewal line writes itself: "this listing sent
you X visitors this month." Paid placements are labelled; the guide's
value is that free and paid listings are never dressed as the same thing.

**Showing it to a client.** The magazine's weekend page beside a venue's
own page: one tap apart, and a number attached to the tap.

**Powered by (existing).** Wasta Magazine (the newspaper), Events
(happening shelf, venues), and the public business pages (`/p/<handle>`)
the listings open. Referral counting per listing is the P2 build.

## 3. Circle outings and meetups

**The example.** Nights out with names attached: people meeting through
the site by proximity, by circle, or by outing type — a walk, coffee, a
film — agreed in public, with the cost settled before the day.

**Global → local.** The global pattern is meetup-by-interest and
location. The local capability is the circle: you mostly go out with
people who are one introduction away, near a place you already know.

**The maths** (`meetupPlan`):

- expected guests = confirmed × show rate → 20 confirmed at 80% = **16 expected**
- cost each = total ÷ expected → KSh 8,000 over 16 expected = **KSh 500**
  (quoted against the expected number, so a quiet night is a known risk,
  not an argument at the till)
- deposits come from confirmations; latecomers settle on the day

**Showing it to a group.** The outing card: place (approximate until the
group agrees), confirmed count, expected count, and "500 each" — before
anyone leaves home.

**Powered by (existing).** Events (dated rounds, RSVPs), the Meet nearby
layer (approximate area, report and block on every row), and connections
by proximity.

**Trust rails — non-negotiable.** Public places first; locations stay
approximate until the group agrees to meet; share the plan with someone
outside the outing; report and block are one tap away; nobody owes anybody
a private meeting. Group and circle outings lead; the template never
starts as a private one-to-one.

## 4. Pooled local food ordering

**The example.** The big cafe chains have a digital section: one menu,
order ahead, delivery. In Kisii the hotels already have bikes — but each
stands alone, pays for its own advert alone, and runs its own trips half
empty. Competitors meeting on one page pool both costs.

**Global → local.** The global pattern is the shared digital menu +
batched delivery. The local capability is geography: kitchens within a few
hundred metres of each other, riders already on the road, customers who
order from whichever smells good today.

**The maths** (`deliveryPool`):

- delivery each = trip fee ÷ orders on the trip → 20 orders share a
  KSh 200 trip at **KSh 10 each**, against KSh 200 alone
- advert each = advert budget ÷ shops → 5 kitchens split KSh 10,000 at
  **KSh 2,000 each**, against KSh 10,000 alone
- savings are always measured against trading alone — the comparison a
  lone kitchen actually faces — and shown per shop, per week

**Showing it to a client.** One menu page, five kitchen names, and the
line under the advert: "KSh 2,000 this week instead of KSh 10,000."

**Powered by (existing).** Logistics group orders already pool neighbours
onto one delivery; Market Runs already batch a traveller's orders. The
shared eatery menu page and rider batching windows are the P3 build.

## 5. The KSh 50 errand: connect me to a better seller

**The example.** You go to town for merchandise and pay too much because
the seller at hand marks it up. A registered errand runner, for a fixed
fifty shillings, takes you to the better shop — not a fixed return, just
exposure to a better seller for a one-time fee. The same fifty buys help
booking a cheap ticket online.

**Global → local.** The global pattern is paid price discovery /
concierge. The local capability is a person who knows which shop in town
actually charges less, and can prove it with a receipt.

**The maths** (`errandConnect`):

- saving = local price − better price
- net = saving − fee (KSh 50) → KSh 2,500 vs KSh 1,900 nets **KSh 550**
- the travel rule: go only if net > 0; the better price must beat
  *local − 50* (KSh 2,450 in the example) or the runner says so and stays
- a saving smaller than the fee is stated plainly, not travelled for

**Showing it to a client.** Two prices on one screen — "here: 2,500 ·
Mama Njoroge's lane: 1,900 · trip: 50 · you keep: 550" — quoted *before*
anyone moves. For ticket booking, the 50 buys the help; the ticket costs
what it costs, and both numbers are shown separately.

**Powered by (existing).** The work board (errands and tasks), Market Runs
(the traveller who buys along the way), and the price-range honesty rules
already on listing pages. A runner job type enforcing the quote-before-
travel rule is the P4 build.

**Trust rails.** The fee buys the trip and the quote — never a promised
bargain. Receipts or a photo of the price prove the buy; the seller is
paid direct at their own price; every trip is logged (quoted, better,
fee, net) so a runner's record is checkable.

---

## Shared rules (the streamlined maths)

1. **Whole shillings, rounded up when a target must be met.** A pot that
   falls KSh 1 short at the till teaches nobody to trust the template.
2. **Quote before you spend or travel.** Amount-each, per-head cost, both
   prices, the delivery share — every template shows its number before
   money moves.
3. **Record the same day.** Ledger first, arguments never.
4. **Pool the denominator.** Per-head, per-order and per-shop figures all
   improve as the group grows; the template's job is to make joining
   visibly cheaper than going alone.
5. **Plan on expected people, not invited people.** Show rates and paid
   counts, not hopes.
6. **No invented prices.** Templates propose structure; owners state
   numbers (`ask_me` until they do).
7. **Pay direct, prove it.** Wasta keeps the record; money moves between
   the people involved, with receipts.

## Roadmap

- **P0 — done here.** The maths library, five blueprints, five packs.
  Templates appear on the shelf today; starting a pack creates drafts.
- **P1 — pot ledger in Groups.** `contributionPlan` behind the group
  screen: member list, amount-each, paid ticks, shortfall list, host +
  checker roles. First client demo: a family circle.
- **P2 — weekend guide referrals.** Magazine listings link to venue pages
  with per-listing tap counts a venue can be shown at renewal.
- **P3 — pooled eatery ordering.** Shared menu page for neighbouring
  kitchens; rider trips batched by area/time on the Logistics group-order
  rails; pooled advert split shown weekly.
- **P4 — runner job type.** Errands carry the quote-before-travel rule:
  two prices recorded up front, fee KSh 50 stated, net saving computed,
  receipt attached. Ticket-booking help lists as the same job with the
  ticket price shown separately.
- **P5 — outings polish.** Outing cards with expected-guest maths,
  deposits from confirmations, approximate-location and report/block
  controls exactly as the Meet nearby layer already promises.
