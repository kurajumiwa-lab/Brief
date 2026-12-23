# Frameless home — the frame language

*From five design references (floating editorial card, wireframe grid, gradient
tint cards, numbered step carousel, health-app tiles). The ask: frames in this
app go faint or disappear; surfaces speak with elevation, spacing and tint.*

## The five rules

1. **Elevation over line.** A card is a surface that floats: a soft, wide,
   low shadow. The hairline, when it exists at all, is a whisper. The old
   token philosophy said "cards separate by line first, shadow second" — this
   flips it.
2. **One `--tint`, a whole card theme.** A card may carry a single hue; the
   background wash and the lift shadow both derive from it
   (`rgb(var(--tint) / a)`). Category palettes already know the hue — the
   recipe turns it into shadow.
3. **Fill defines tiles, not frames.** App tiles and stat tiles are gradient
   fills on a quiet page. When fill and spacing already speak, a stroke only
   adds noise.
4. **The page stays quiet so cards can be loud.** The ivory page and white
   surfaces hold the calm; one loud element at a time (the promo plate is the
   sanctioned one).
5. **Faint ≠ gone where function needs an edge — and fields solved it
   differently.** Buttons and window chrome keep edge-2/3-level definition.
   Fields are **dents in the paper**: fill (surface-2 sand) plus a recess
   shadow (`--shadow-field`) is the affordance — a tinted fill alone washes
   out in market daylight (the v3 lesson), but a shadow reads in any light.
   The states form a pull: rest is a dent, hover starts to lift it, focus
   completes the lift with the brand halo. Errors speak as soft red halos.
   A field must still look like a field in market daylight.

## Where it lands

| Layer | Change |
|---|---|
| `tokens.css` | `--edge-1` becomes a whisper; shadows become airy floats; the philosophy comment flips; the `--tint` recipe arrives |
| `windows.css` | `.desk-tile` is a wash of the window's own hue + hue-matched lift (`--tint` derived from the palette class, no duplicated colours); `.quick-chip` is a brand wash; folder/live rows join the frameless language; `.win-frame` chrome keeps a whisper |
| Home + the standard card | card wrappers trade `border border-edge-1` for `shadow-sm` (+ hover lift); `ListingCard` gains a hue-matched hover shadow from its category palette (`--tint`) |
| Controls | fields become dents (`--shadow-field` recess on sand fill; the `fieldBase` recipe covers input, select, textarea and search — plus the chat composer, notice forms and file inputs); buttons keep `edge-2/3` |

## What we did NOT take

Shadow-on-everything (chips stay contact-shadowed); bare fill-only fields
with no depth (that is the washout trap — the dent's recess is what makes
the borderless look work in daylight); strokes on buttons and window
chrome (function needs those edges).
