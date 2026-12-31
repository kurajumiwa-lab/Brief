# Wasta — lower homepage as a discovery dashboard

- **Status**: Proposed
- **Date**: 2026-12-29
- **Prototype**: [`docs/design/wasta-discovery/index.html`](wasta-discovery/index.html)
- **Companions**: [Wasta News](wasta-news.md) (now Layer 3), [ADR 0007](../adr/0007-programme-execution-model.md)

## What this changes

The lower homepage stops being a collection of information sections and becomes a
discovery dashboard. The three-layer model is adopted as proposed:

| Layer | Role | Contains |
|---|---|---|
| 1. The desktop | **Navigate** | The eight windows — identity, unchanged |
| 2. Discover | **Find** | Around you, Opportunities, Near you |
| 3. The network | **Engage** | Magazine banner, Trending, Saved |

The magazine is reduced from several explanatory paragraphs to **one editorial
banner**, Condensed Reads is renamed **Trending on Wasta** with three headlines,
Work is merged into Opportunities, and publishing collapses to a single primary
CTA in the tab bar.

## Adopted as-is

- **Labels over descriptions.** "Business leads / Customers · suppliers · partners"
  rather than a sentence explaining what business leads are.
- **Useful empty states.** Every empty state carries an action, not an apology.
- **Counts.** On the five categories people scan first.
- **Dynamic sections.** Sections shrink or vanish rather than reserving space.
- **One primary publish action.** The bottom nav already has Create; the page does
  not repeat it.
- **Layer separation.** The desktop remains untouched as the navigation concept.

## Where I pushed back

Four things in the proposal need correcting, and the prototype demonstrates each
rather than just asserting it.

### 1. "Near You" cannot be the primary discovery feed on a new network

This is the most consequential issue, because it inverts the proposal's own
priority order. Making geography the primary discovery surface means that on the
day the product launches — the day it most needs to feel alive — the primary
surface is empty.

Order-of-magnitude estimate, using the group sizes already in
[`edge-model.py`](../economics/edge-model.py):

| Launch scale | People | Effect on a 2 km radius feed |
|---|---|---|
| 10 chamas × 25 members | 250 | Scattered across a city; a handful of items within 2 km, if any |
| 40 chamas + 5 estates | ~1,600 | Feels thin; most users see an empty or near-empty feed |
| 200 groups | ~6,000 | Geography starts to work in dense neighbourhoods only |

Meanwhile the same 10 chamas will each have roughly one or two live needs at any
time — a plumber, a supplier quotation, a contribution deadline — and those items
are relevant **without** being nearby, because the group is the context.

So the prototype seeds "Near you" from **your programmes first**, and falls back
to geography. This is the same conclusion as the platform strategy: network effects
through utility, not through the accident of shared postcodes. Geography becomes
the default once density exists, which the density toggle lets you see.

**Rule to adopt:** geography is a *filter on a populated feed*, never the
*generator* of it, until a catchment has roughly 30+ live listings.

### 2. The saved-items block breaks the proposal's own principle 4

Principle 4 says not to permanently reserve space for sections with no content.
"Your saved items" as a full card is exactly that: every new user has zero saved
items, and the card is ~90 px of permanent emptiness inviting a tap that goes
nowhere useful.

In the prototype it is a **single-line strip**, and it is the first thing cut if
the page needs to be shorter. At zero saved items it should not render at all.

Same issue, smaller: "Around you" adds a neighbourhood empty card inside a card
that already has an empty state. Two empty states stacked read as a broken page,
not a new one.

### 3. Counts at zero are worse than no counts

"Jobs (0)" does not make an interface feel alive; it reads as abandoned, and it is
the most common way launch-stage products look dead. The prototype **suppresses
counts entirely** in the new-network state — flip the toggle and watch them
disappear. A count is a promise that there is something to count.

### 4. Nine blocks below the desktop is still too many

The proposal replaces long descriptive cards with compact ones, which is right,
but it keeps every section. This prototype is **six** blocks — three per layer —
and I would still cut one. My order of sacrifice:

1. **Saved strip** — cut at zero, per point 2.
2. **Magazine banner** — if measurement shows it gets tapped less than Trending.
   Keep Trending; it is cheaper and more scannable.
3. **Merge Around you into Near you** — the chips are effectively filters on the
   feed below them, so two cards is double-chrome.

A homepage with six compact blocks is a dashboard. Ten is a portal, which is what
we are trying to get away from.

## Data budget

A useful side effect of "labels over descriptions": the dashboard is **cheaper**
than the news block it replaces, because it uses icons and type where the earlier
version used photography.

| Block | Bytes |
|---|---|
| Desktop strip (8 windows, no images) | ~0 |
| Around you — chips, no images | ~0 |
| Opportunities — 4 icon tiles | ~0 |
| Near you — 3 rows, no images | ~0 |
| Magazine banner — flat colour, no photo | ~0 |
| Trending — 3 rows | ~0 |
| Saved strip | ~0 |
| Page CSS + HTML + JS | **~30 KB** |
| Optional magazine photograph (lazy) | +40 KB |

So: **~30 KB with no images, ~70 KB with one editorial photograph.** Under the
100 KB block budget from the news work, with room for a photo.

The honest trade-off: less photography means less editorial atmosphere. The
mitigation is to spend the entire image budget on the one place it earns
attention — the magazine banner — and keep everything else typographic.

## Screen-by-screen mapping

| Existing section | Change |
|---|---|
| Wasta Magazine | One editorial banner; links to the Wasta News screens |
| Condensed Reads | Renamed **Trending on Wasta**, three numbered headlines |
| Write for a Desk | Removed; publishing sits in the Create tab |
| Work | Merged into **Opportunities** |
| Events | Now a count in Opportunities plus a row in Near you |
| Near You | Becomes the feed, **seeded from programmes** (see point 1) |
| Your Status | Removed from the homepage |
| Diaspora Gifts | Deferred; not on the lower homepage |
| Bookmarks | **Saved** strip, one line, hidden at zero |
| Why Wasta | Moved to About / How Wasta Works |

## Open questions

1. **Where does the density threshold actually sit?** I've used 30+ live listings
   per catchment as the point to switch geography on. That is an estimate, not a
   measurement, and it should be replaced by the first real catchment data.
2. **Do the eight windows deserve a strip on a phone at all?** Eight targets in a
   4×2 grid is a lot of small tap areas on a 390 px screen, and it duplicates the
   tab bar. The strip is here because the desktop is your stated identity — but
   the mobile home may want *four* windows and a "More".
3. **Is "Habari, Achieng'" the right voice?** It is a tone hypothesis. A greeting
   plus a personal name is warm; it is also the first thing that looks wrong if
   localisation is incomplete.
4. **Does Trending need to be signed-in content?** If it is the same three
   headlines for everyone, it is editorial — and therefore a daily staffing
   commitment, same problem as the "Today" tab in the news work.

## Not covered

Dark mode, tablet layout, accessibility audit (the desktop windows are 8 small
targets and will need ~44 px minimum hit areas), and real photography.
