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
