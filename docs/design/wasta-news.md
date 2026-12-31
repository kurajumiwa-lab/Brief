# Wasta News — home block and secondary screens

- **Status**: Proposed
- **Date**: 2026-12-29
- **Prototype**: [`docs/design/wasta-news/index.html`](wasta-news/index.html) — self-contained, no dependencies
- **Related**: [ADR 0007](../adr/0007-programme-execution-model.md) (programmes are manifests),
  [ADR 0008](../adr/0008-notification-channels.md) (data and channel cost is a margin decision)

## The framing: a doorway, not a reading surface

News sits in the **lower section** of the home screen, beneath the programme cards
that people open daily. That placement is correct — news is the discovery layer,
not the reason someone opens the app — but it has a design consequence that is
easy to miss:

> A block below the fold sees a fraction of sessions and a second or two of
> attention. It is not where reading happens. It is where the decision to read
> happens.

So the block is optimised **for one tap into the index**, not for scrolling or
browsing. This single constraint kills two otherwise attractive options: the
dense cover grid (too much to scan, too many bytes) and the image carousel with
pagination (same, plus it invites swipe-browsing in a space that cannot support it).

Budget, stated as a requirement rather than a hope: **the block loads in under
100 KB.**

| Element | Height | Byte budget |
|---|---|---|
| Block header + "See all" | 40 px | ~0 |
| Hero edition card (16:9, lazy) | 200 px | 60 KB |
| Two text-forward rows | 2 × 64 px | 2 × 8 KB |
| **Total** | **~370 px** | **~76 KB** |

The prototype shows these budgets as labels when you toggle *Show image byte
budgets*. Image slots are deliberate gradient placeholders: shipping stock
photography into a design review hides exactly the cost that should be deciding
the layout.

## Two content types, two card types

The platform has two distinct content objects, and collapsing them into one
generic "story card" is what makes a news product look like every other
aggregator:

- **Edition** — a creator's publication. Represented by a **cover card**: masthead
  over an image, edition number, date. Stolen from reference #8 (Mogaz). A cover
  is a far better signifier of "an edition" than a headline card, and it is the
  clearest visual difference between this product and a wire-service feed.
- **Article** — a piece within an edition. Represented by a **text-forward row**:
  source logotype, headline, age, 46 px thumbnail, bookmark. Stolen from
  reference #1 (Apple News *Read Later*).

The home block leads with one edition cover, then article rows. Four items fit in
less vertical space than one Apple News "Breaking News" card would consume, at
roughly a tenth of the bytes.

The bookmark is not decoration. It feeds the Saved tab, and returning-reader and
save-rate are the two metrics that matter for creator payouts and for syndication
pricing.

## Screens

### 1. Home (block only)

Programme cards first — they are the reason to open the app. Then the news block:
header, one hero edition, two article rows, "See all →".

Deliberately shallow. If the block grows past four items it stops being a doorway
and starts competing with the index, which will always be better at being the index.

### 2. Wasta News index

Three tabs: **Today / Following / Saved**.

- **Today** — editorial curation. A lead cover card, then rows.
- **Following** — creator circles (reference #3) over a publication list with a
  latest-edition line each. This is the **default tab if daily curation cannot be
  staffed**; see the decision log.
- **Saved** — the Read Later list, with an honest empty state.

Reference #1's structure is taken almost verbatim because it is the best-executed
version of this screen in the reference set, and because it already solves source
attribution with the publisher-logotype treatment — which matters far more on a
platform of many creators than for a single masthead.

### 3. Edition reader

Full-bleed cover header with the masthead overlaid, then headline, byline, drop
cap, body.

Two things are opinionated here:

- **The paywall is explicit.** The free portion is given completely, in full, and
  then a plain card states the price: KES 50 for the edition, KES 300/month to
  subscribe. No fake blur, no sentence that dangles mid-clause to imply more text
  exists. A reader who hits a wall they can see and understand is a reader who
  might pay; a reader who feels tricked is one who leaves.
- **Tip the creator, separately from the sale.** A visible "support this creator"
  block with three fixed amounts, and copy stating the platform takes nothing on
  tips. This is a product promise, so finance must actually honour it — see the
  open questions.

Share is a **primary action**, not a buried icon, because WhatsApp is the
distribution channel for this audience.

### 4. Publication profile

Cover with name and one-line remit, then a metadata row, then Subscribe, then the
edition grid.

The metadata row shows **editions, cadence, last-published** — and deliberately
**not subscriber count**. See the decision log.

### 5. Discover / Browse

Search, category chips, two-column edition grid, "Load more".

This is the one screen where image density is acceptable, because the user has
opted into browsing. Even here the grid is paginated and lazy — reference #2's
density is the ceiling, not the target.

## Reference triage

Only four of the ten distinct supplied images were about news. Recording the
verdicts so the decision isn't re-litigated:

| Ref | Source | Verdict |
|---|---|---|
| #1 | Apple News — Breaking News / Read Later / Following | **Adopted** — rows, index tabs, source treatment |
| #8 | Mogaz — magazine cover | **Adopted** — edition-as-cover |
| #3 | "THE NEWS" — circles, chips, cards | Partially — circles and chips; hero carousel rejected |
| #2 | Comic Verse — dense grid | Browse screen only |
| #6 | Mara Vale portfolio | Brand direction, not a layout |
| #9 | Interface Market | Wrong section — utility hub |
| #10 | Hello Sandra | Wrong section — programmes/events |
| #5 | Fitness event cards | Wrong section — events |
| #4 | Comic Studio landing | Not a mobile screen |
| #7 | Wallpaper lock screen | Not UI |

## Decision log

**Curation is a staffing cost, not a layout choice.** "Today" implies an editor,
daily, indefinitely. If that cannot be committed, the index defaults to
**Following** and Today becomes weekly. Shipping a curated tab that is stale by
Thursday damages trust more than never having the tab. *Owner: product. Decide
before build.*

**Do not publish subscriber counts.** On a creator-marketplace page a low count
makes a new publication look abandoned, which suppresses the discovery the page
exists to produce. Show it to the creator in their dashboard.

**Paywall, not preview-tease.** Free content is the acquisition engine and paid
content is the monetisation engine, so the split must be visible and honest rather
than engineered to create doubt.

**No bottom-nav centre pill.** References #3 and #10 both use one. Rejected
because this home screen must carry programmes, money and news — a busier
information architecture than either reference assumes, and a floating pill costs
vertical space that the news block needs.

**No story circles with LIVE badges.** That is a broadcast-newsroom idiom. This is
a creator-published edition platform; it has no live crews and should not imply
that it does.

## Open questions

1. **Does the platform really take nothing on tips?** The reader states it. If
   payment-rail costs must be recovered, the copy has to change or the promise has
   to be subsidised deliberately. See [ADR 0002](../adr/0002-collection-model.md) —
   on a KES 50 tip the flat rail fee is a meaningful share.
2. **Offline reading.** Saved editions are claimed to be readable offline, which
   implies edition-level caching. Is that in scope for v1, or is the claim
   removed from the copy until it is?
3. **The 100 KB budget assumes the hero is lazy.** What does the block look like
   before the hero loads, and does it reflow badly? Needs a skeleton state.
4. **Edition vs article on the home block** — one cover plus two rows is the
   hypothesis. The alternative (three rows, no cover) is cheaper and more
   scannable but loses the differentiator entirely. Worth an A/B, not a meeting.

## What is not covered here

Dark mode, tablet/desktop breakpoints, empty and error states beyond the Saved
tab, accessibility audit (contrast, focus order, screen-reader labels for the
cover cards), and localisation — the prototype uses English with light Swahili
accents on the home greeting, which is a hypothesis about tone, not a decision.
