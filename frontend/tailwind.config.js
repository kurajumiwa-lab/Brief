/** @type {import('tailwindcss').Config} */

// Every colour resolves to a CSS variable declared in src/styles/tokens.css, so
// one token file re-skins the entire product and `.dark` is a true peer theme
// rather than a pile of `dark:` overrides.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

const scale = (prefix, steps) =>
  Object.fromEntries(steps.map((s) => [s, token(`${prefix}-${s}`)]));

const RAMP = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  /**
   * The design system's own primitives always ship.
   *
   * Tailwind removes a `@layer components` rule that nothing happens to use
   * yet, which is right for a one-off utility and wrong for a kit: a screen
   * that adopts `.ds-cta` next week must not have to wait for someone else
   * to use it first. These names are the documented kit, so they are pinned.
   *
   * `src/test/designSystem.test.js` reads this list back out of the config
   * and fails if the stylesheet and the safelist drift apart.
   */
  safelist: [
    // Type
    "ds-display", "ds-title", "ds-lede", "ds-meta", "ds-eyebrow",
    // Surfaces
    "ds-card", "ds-card-interactive", "ds-panel",
    // Actions
    "ds-cta", "ds-cta-secondary", "ds-action",
    // Touch targets
    "ds-tap", "ds-tap-icon", "ds-tap-row",
    // Focus and rhythm
    "ds-focus", "ds-stack", "ds-shelf",
    // The premium marketplace layer
    "ds-masthead", "ds-stat", "ds-stat-label", "ds-section-head",
    "ds-card-premium", "ds-category-card", "ds-category-icon",
    "ds-number", "ds-badge-gold", "ds-progress",
    "wasta-kente", "wasta-weave",
  ],
  theme: {
    extend: {
      colors: {
        // The one action colour: trade green — go, confirm, source.
        brand: scale("brand", RAMP),
        // Terracotta: the second voice — merchandising, referrals, rewards.
        accent: scale("accent", RAMP),
        // Premium gold: verified standing, featured moments and the weave.
        gold: scale("gold", RAMP),
        // Merchandising only: a spotlit sale, a trending lane, a discount, or
        // the Level 3+ verified badge. Never a status or a price claim.
        hot: { DEFAULT: token("hot"), soft: token("hot-soft") },
        // Warm secondary (the brief's amber). Surface and highlight only —
        // white on amber-400 is 1.97:1, so it never carries white text.
        amber: scale("amber", RAMP),
        // Category colours. These classify a listing (goods / services /
        // rentals / events), which is the one job that justifies a hue
        // outside the brand family. `-soft` is the chip background, the
        // DEFAULT is the icon or border, `-text` is a label on the tint.
        cat: {
          all: token("cat-all"),
          "all-soft": token("cat-all-soft"),
          "all-text": token("cat-all-text"),
          goods: token("cat-goods"),
          "goods-soft": token("cat-goods-soft"),
          "goods-text": token("cat-goods-text"),
          services: token("cat-services"),
          "services-soft": token("cat-services-soft"),
          "services-text": token("cat-services-text"),
          rentals: token("cat-rentals"),
          "rentals-soft": token("cat-rentals-soft"),
          "rentals-text": token("cat-rentals-text"),
          events: token("cat-events"),
          "events-soft": token("cat-events-soft"),
          "events-text": token("cat-events-text"),
        },
        // Legacy name, cool slate value: identity, selected state, focus.
        orchid: scale("orchid", RAMP),
        // v2.18 (direction C). `tech` is confirmation and live state — the
        // "this exists and works" green. It is never an action colour.
        // `electric` is the one place a screen points forward.
        tech: scale("tech", RAMP),
        electric: scale("electric", RAMP),
        surface: { ...scale("surface", [0, 1, 2, 3, 4]), inverse: token("surface-inverse") },
        // Semantic status colours. A screen picks `danger`, never a hue, so
        // there is exactly one red in the product and it always means the same
        // thing. `-soft` is the matching tinted background.
        ok: { DEFAULT: token("ok"), soft: token("ok-soft") },
        warn: { DEFAULT: token("warn"), soft: token("warn-soft") },
        danger: { DEFAULT: token("danger"), soft: token("danger-soft") },
        info: { DEFAULT: token("info"), soft: token("info-soft") },
        // v3: hairlines are back. Separation is a line *and* elevation, which
        // is what makes a light UI readable in daylight and in forced-colours.
        edge: scale("edge", [1, 2, 3]),
        ink: { ...scale("ink", [1, 2, 3, 4]), inverse: token("ink-inverse") },
        // Discovery shopfront: warm paper, plum ink, tomato action. Scoped to
        // merchandising surfaces so trade screens keep their own language.
        mk: {
          cream: token("mk-cream"),
          warm: token("mk-warm"),
          card: token("mk-card"),
          ink: token("mk-ink"),
          "ink-soft": token("mk-ink-soft"),
          orange: token("mk-orange"),
          "orange-soft": token("mk-orange-soft"),
          line: token("mk-line"),
          green: token("mk-green"),
        },
        // Wasta Magazine's editorial palette. These are intentionally a
        // separate, restrained family: the business ecosystem keeps its
        // existing tokens, while the magazine can carry a distinct cover.
        magazine: {
          // Semantic editorial tokens. Legacy names remain as aliases so the
          // existing magazine surfaces keep working during the redesign.
          forest: "#104B3D",
          dark: "#07372F",
          ivory: "#F4F0E6",
          cream: "#F4F0E6",
          ink: "#24211F",
          charcoal: "#24211F",
          earth: "#C77B45",
          // Earth remains the visual accent; small text uses this darker
          // accessible derivative on ivory and paper surfaces.
          "earth-ink": "#8A4B24",
          violet: "#7250DB",
          gold: "#E6B84B",
          pink: "#E9A3B7",
          teal: "#48B6A3",
          paper: "#FFFFFF",
          // Compatibility accents used by the original magazine components.
          terracotta: "#B94D36",
          "terracotta-ink": "#A6422F",
          cobalt: "#4856D9",
          lavender: "#E8E7FA",
          coral: "#E9A18B",
        },
        // The cold-start screen wears its own palette — forest and gold —
        // because it exists before the product's theme has been chosen. The
        // scale is deliberately small and deliberately separate: a screen that
        // borrows the product's tokens would be re-skinned with them, and a
        // loading screen that changes colour with the app is a flicker.
        wasta: {
          forest: token("wasta-forest"),
          green: token("wasta-green"),
          gold: token("wasta-gold"),
          "gold-soft": token("wasta-gold-soft"),
          ivory: token("wasta-ivory"),
          surface: token("wasta-surface"),
          muted: token("wasta-muted"),
        },
      },
      fontFamily: {
        sans: ["Plus Jakarta Sans Variable", "Plus Jakarta Sans", "Inter var", "Inter", "system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"],
        display: ["Fraunces", "Plus Jakarta Sans Variable", "Georgia", "serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
        // Opt-in seven-segment readout, now reserved for hero figures only.
        digital: ['"DSEG7 Classic"', "Orbitron", "JetBrains Mono", "ui-monospace", "monospace"],
      },
      spacing: {
        // The Outside spacing scale. Tailwind's own numeric scale still
        // resolves; these are the eight values a page is expected to choose
        // from, which is what stops arbitrary margins coming back.
        // The brief's 8px rhythm. These are the values new layout should
        // reach for; the 4px scale above stays for the 1,000+ existing usages.
        g1: "0.5rem", g2: "1rem", g3: "1.5rem", g4: "2rem",
        g5: "2.5rem", g6: "3rem", g7: "4rem", g8: "5rem",
        s1: "var(--space-1)", s2: "var(--space-2)", s3: "var(--space-3)",
        s4: "var(--space-4)", s5: "var(--space-5)", s6: "var(--space-6)",
        s7: "var(--space-7)", s8: "var(--space-8)",
        shelf: "var(--shelf-gap)", section: "var(--section-gap)",
        tap: "var(--tap-target)",
      },
      fontSize: {
        // The meta floor is 12px — the audience reads this in market daylight.
        // (Was 10px; 10px survives only as `text-micro` for uppercase tags.)
        micro: ["0.6875rem", { lineHeight: "1rem", letterSpacing: "0.04em" }],
        "2xs": ["0.75rem", { lineHeight: "1.125rem" }],
        xs: ["0.8125rem", { lineHeight: "1.25rem" }],
        sm: ["0.875rem", { lineHeight: "1.375rem" }],
        base: ["0.9375rem", { lineHeight: "1.5rem" }],
        lg: ["1.0625rem", { lineHeight: "1.625rem" }],
        xl: ["1.25rem", { lineHeight: "1.75rem" }],
        "2xl": ["1.5rem", { lineHeight: "2rem", letterSpacing: "-0.015em" }],
        "3xl": ["1.875rem", { lineHeight: "2.25rem", letterSpacing: "-0.02em" }],
        // The top of the scale is deliberately compressed. On a discovery
        // feed a 3rem heading competes with the content it introduces; these
        // are now the largest sizes a page may use, and `title-*` below names
        // the three a page is *expected* to use.
        "4xl": ["1.875rem", { lineHeight: "2.25rem", letterSpacing: "-0.02em" }],
        "5xl": ["2.25rem", { lineHeight: "2.5rem", letterSpacing: "-0.025em" }],
        // Semantic headings: page / section / card. Prefer these over picking
        // a numeric size, so hierarchy is a decision and not a taste.
        //
        // THE THREE TEXT LEVELS. A design review asked for exactly three
        // clearly-defined levels and this is where they are declared, so a
        // screen can stop inventing a fourth:
        //
        //   primary    titles and the one thing a page is about  → ink-1 + title-*
        //   secondary  descriptions, the sentence under a title   → ink-2/ink-3 + text-xs/sm
        //   muted      metadata only: timestamps, counts, hints   → ink-4 + text-micro/2xs
        //
        // The pairing is the contract: `text-ink-4` at `text-base` is a screen
        // using muted colour for something a person has to read, which is the
        // defect the review found. ink-4 clears 4.5:1 on every light surface
        // (see src/test/contrast.test.js) so the pairing is legible either way,
        // but the *hierarchy* only holds if the levels are used as declared.
        "title-page": ["1.75rem", { lineHeight: "2.125rem", letterSpacing: "-0.02em" }],
        "title-section": ["1.125rem", { lineHeight: "1.5rem", letterSpacing: "-0.01em" }],
        "title-card": ["0.9375rem", { lineHeight: "1.375rem" }],
        meta: ["0.8125rem", { lineHeight: "1.25rem" }],
        caption: ["0.75rem", { lineHeight: "1.125rem" }],
        // The brief's type ramp (section 2), named so a screen picks a level
        // rather than a number:
        //   page heading 26–30px · section 19–22px · card title 16–18px
        //   body 14–15px · metadata 12–13px · button 15–16px
        "page": ["1.75rem", { lineHeight: "2.125rem", letterSpacing: "-0.02em" }],
        "section": ["1.25rem", { lineHeight: "1.75rem", letterSpacing: "-0.01em" }],
        "card-title": ["1.0625rem", { lineHeight: "1.5rem" }],
        "body-lg": ["0.9375rem", { lineHeight: "1.5rem" }],
        "button": ["0.9375rem", { lineHeight: "1.25rem" }],
      },
      borderRadius: {
        xl: "0.75rem", "2xl": "1rem", "3xl": "1.5rem", "4xl": "2rem",
        // One radius per card size, so cards stop drifting apart.
        card: "var(--card-radius)", "card-sm": "var(--card-radius-sm)",
        "card-lg": "var(--card-radius-lg)",
        // A control's corner. 12px, named, so a button never borrows the card
        // radius — the design system keeps those two apart on purpose.
        btn: "var(--btn-radius)",
      },
      boxShadow: {
        xs: "var(--shadow-xs)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        xl: "var(--shadow-xl)",
        // Legacy aliases — every existing `shadow-glass*`/`shadow-lift` usage
        // keeps working and simply resolves to the new elevation scale.
        glass: "var(--shadow-sm)",
        "glass-lg": "var(--shadow-lg)",
        lift: "var(--shadow-md)",
        focus: "0 0 0 3px rgb(var(--brand-500) / 0.28)",
      },
      transitionTimingFunction: {
        out: "var(--ease-out)",
        spring: "var(--ease-spring)",
      },
      transitionDuration: { 1: "var(--dur-1)", 2: "var(--dur-2)", 3: "var(--dur-3)" },
      animation: {
        "fade-in": "fadeIn var(--dur-2) var(--ease-out) both",
        "slide-up": "slideUp var(--dur-3) var(--ease-out) both",
        "slide-down": "slideDown var(--dur-2) var(--ease-out) both",
        "slide-right": "slideRight var(--dur-2) var(--ease-out) both",
        "scale-in": "scaleIn var(--dur-2) var(--ease-spring) both",
        pulse_slow: "pulse 3s ease-in-out infinite",
        float: "float 7s ease-in-out infinite",
        "float-slow": "float 10s ease-in-out infinite",
        "dot-pulse": "dotPulse 1.8s ease-in-out infinite",
        "glow-breathe": "glowBreathe 4s ease-in-out infinite",
        shimmer: "shimmer 1.4s linear infinite",
      },
      keyframes: {
        fadeIn: { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        slideUp: { "0%": { opacity: "0", transform: "translateY(10px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
        slideDown: { "0%": { opacity: "0", transform: "translateY(-8px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
        slideRight: { "0%": { opacity: "0", transform: "translateX(-10px)" }, "100%": { opacity: "1", transform: "translateX(0)" } },
        scaleIn: { "0%": { opacity: "0", transform: "scale(0.96)" }, "100%": { opacity: "1", transform: "scale(1)" } },
        float: { "0%, 100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-5px)" } },
        dotPulse: { "0%, 100%": { opacity: "1", transform: "scale(1)" }, "50%": { opacity: "0.55", transform: "scale(0.82)" } },
        glowBreathe: { "0%, 100%": { opacity: "0.55" }, "50%": { opacity: "1" } },
        shimmer: { "0%": { backgroundPosition: "-200% 0" }, "100%": { backgroundPosition: "200% 0" } },
      },
    },
  },
  plugins: [],
};
