import {
  BookOpen, Calendar, Boxes, Store, Wrench, Users, Megaphone,
} from "lucide-react";

/**
 * WASTA EDITIONS — the vocabulary the three screens share.
 *
 * An edition is a presentation layer attached to something that already exists
 * on Wasta. The category is therefore not a label somebody chose: it is the
 * kind of record the edition is attached to, and it is what the discovery feed
 * filters by. The server owns the list (`GET /api/editions/templates`); this
 * is the same list with the words and icons a screen needs, so a category
 * never renders as a raw key while the catalogue is still loading.
 */

export const CATEGORIES = [
  { key: "story", label: "Stories", one: "Story", icon: BookOpen,
    blurb: "A short read with one thing to do next." },
  { key: "event", label: "Events", one: "Event", icon: Calendar,
    blurb: "Why to come, what is included, where to book." },
  { key: "co_buy", label: "Co-buys", one: "Co-buy", icon: Boxes,
    blurb: "What the table is buying together, and how to join." },
  { key: "seller", label: "Sellers", one: "Seller", icon: Store,
    blurb: "Who you are, what you sell, why people buy from you." },
  { key: "service", label: "Services", one: "Service", icon: Wrench,
    blurb: "What is included, how it works, how to book." },
  { key: "group", label: "Groups", one: "Group", icon: Users,
    blurb: "Who the group is for, and what members do together." },
  { key: "sponsored", label: "Sponsored", one: "Sponsored", icon: Megaphone,
    blurb: "An advertiser's story with one destination." },
];

export const CATEGORY_BY_KEY = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

export function categoryLabel(key) {
  return CATEGORY_BY_KEY[key]?.one || "Edition";
}

/**
 * THE PUBLICATIONS — the editorial desks of the African Stories Network.
 *
 * A category says what record an edition is attached to; a publication says
 * which desk it belongs to. These are the network's launch sections —
 * real filterable surfaces backed by `editions.section`, not labels. Named
 * publications grow from them as local editors join: an editor builds The
 * Enterprise Journal for their city on top of the `enterprise` desk. The
 * Networking Kitchen is the first desk to grow past the launch four — the
 * recurring editorial theme where culinary talent meets opportunity.
 */
export const PUBLICATIONS = [
  { key: "enterprise", name: "The Enterprise Journal", blurb: "Business, trade and markets.",
    photo: "commerce-goods" },
  { key: "ideas", name: "The African Essay", blurb: "Ideas, literature and opinion.",
    photo: "people-street" },
  { key: "experiences", name: "The Human Story", blurb: "Personal experiences and professions.",
    photo: "work-technician" },
  { key: "neighbourhoods", name: "The Local Ledger", blurb: "Neighbourhoods, traders and local news.",
    photo: "banner-street" },
  { key: "networking-kitchen", name: "The Networking Kitchen",
    blurb: "Where culinary talent meets opportunity.",
    photo: "commerce-goods" },
];

export const PUBLICATION_BY_KEY = Object.fromEntries(PUBLICATIONS.map((p) => [p.key, p]));

/** How long the words in an edition take to read: about 200 words a minute. */
export function readingMinutes(edition) {
  const words = [edition?.title, edition?.summary, ...(edition?.slides || [])]
    .flatMap((part) => (typeof part === "string" ? [part] : [part?.heading, part?.body, ...(part?.bullets || [])]))
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

/**
 * The trust marker every piece of content carries. A sponsored edition is a
 * paid partnership and says so; everything else is editorial and says that.
 * Both link to the policy — the label and the promise live in one place.
 */
export function disclosureFor(edition) {
  return edition?.category === "sponsored"
    ? { label: "Sponsored · Paid partnership", sponsored: true }
    : { label: "Editorial · Independent voice", sponsored: false };
}

/**
 * The five plates a cover can be when there is no photograph. A cover without
 * an image is a designed object, not a missing one — which is what lets a
 * first-time publisher with no photographs still put out something that looks
 * deliberate.
 *
 * Every pair here is measured in the token file: white on forest and on
 * terracotta, charcoal on gold, ivory on ink, deep forest on sage.
 */
export const THEMES = {
  forest: {
    label: "Forest",
    swatch: "bg-brand-700",
    stage: "bg-brand-800 text-white",
    muted: "text-white/75",
    faint: "text-white/60",
    rule: "bg-gold-400",
    fill: "bg-white",
    track: "bg-white/25",
    chip: "bg-white/10 text-white",
    button: "bg-white text-brand-800 hover:bg-brand-50",
    panel: "bg-white/10",
  },
  clay: {
    label: "Terracotta",
    swatch: "bg-accent-600",
    stage: "bg-accent-700 text-white",
    muted: "text-white/80",
    faint: "text-white/65",
    rule: "bg-gold-300",
    fill: "bg-white",
    track: "bg-white/25",
    chip: "bg-white/10 text-white",
    button: "bg-white text-accent-800 hover:bg-accent-50",
    panel: "bg-white/10",
  },
  gold: {
    label: "Gold",
    swatch: "bg-gold-400",
    stage: "bg-gold-200 text-ink-1",
    muted: "text-ink-2",
    faint: "text-ink-3",
    rule: "bg-brand-600",
    fill: "bg-brand-700",
    track: "bg-ink-1/15",
    chip: "bg-ink-1/10 text-ink-1",
    button: "bg-brand-700 text-white hover:bg-brand-800",
    panel: "bg-surface-1/60",
  },
  ink: {
    label: "Charcoal",
    swatch: "bg-ink-1",
    stage: "bg-ink-1 text-surface-0",
    muted: "text-surface-0/80",
    faint: "text-surface-0/60",
    rule: "bg-gold-400",
    fill: "bg-surface-0",
    track: "bg-surface-0/25",
    chip: "bg-surface-0/10 text-surface-0",
    button: "bg-surface-0 text-ink-1 hover:bg-surface-2",
    panel: "bg-surface-0/10",
  },
  sage: {
    label: "Sage",
    swatch: "bg-brand-200",
    stage: "bg-brand-50 text-brand-900",
    muted: "text-brand-800",
    faint: "text-brand-700",
    rule: "bg-accent-600",
    fill: "bg-brand-700",
    track: "bg-brand-900/15",
    chip: "bg-brand-900/10 text-brand-900",
    button: "bg-brand-700 text-white hover:bg-brand-800",
    panel: "bg-surface-1/70",
  },
};

export const TONE_KEYS = Object.keys(THEMES);

export function themeFor(tone) {
  return THEMES[tone] || THEMES.forest;
}

/** The slide kinds a publisher may add, in the words the composer uses. */
export const SLIDE_KINDS = [
  { key: "story", label: "A scene", hint: "A heading and a paragraph." },
  { key: "list", label: "A list", hint: "A heading and up to six lines." },
  { key: "media", label: "A file", hint: "A photograph, a voice note or a clip." },
  { key: "quote", label: "A line", hint: "One sentence worth repeating." },
  { key: "action", label: "The next step", hint: "A heading and the button." },
];

/**
 * A template's slides as editable objects — empty, and guided.
 *
 * Nothing is pre-filled with the template's example words. A slide that
 * arrives holding "Why come" and nothing else is a slide nobody wrote, and
 * it would publish. The template's heading becomes the placeholder and its
 * `prompt` becomes the one line of guidance above the field; the words
 * themselves are the publisher's to write.
 */
export function blankSlides(template) {
  // A story is the only template with nothing to attach: its closing button
  // has no record to open, so the template's own is kept as a working default.
  const attached = template.subject_kind !== "story";
  return template.slides.map((slide) => {
    const row = blankSlide(slide.kind);
    row.prompt = slide.prompt || "";
    row.hint = slide.heading || "";
    row.ctaHint = slide.cta_label || "";
    if (slide.kind === "action" && !attached) {
      // A button is a default, not example prose. The template's own button
      // stays, so the last slide works the moment the story is written.
      row.cta_label = slide.cta_label || "";
      row.cta_url = "/";
    }
    return row;
  });
}

/** One empty slide of a kind. `prompt` is the guidance shown above its fields. */
export function blankSlide(kind, prompt = "") {
  return {
    kind,
    heading: "",
    body: "",
    bullets: [],
    media_url: "",
    media_kind: null,
    cta_label: "",
    cta_url: "",
    note: "",
    prompt,
    hint: "",
    ctaHint: "",
  };
}

/** What the API is sent: the same fields, with blanks left out. The writer's
 *  guidance (`prompt`, `hint`, `ctaHint`) is a composing aid and is never stored. */
export function wireSlides(slides) {
  return slides.map((slide) => ({
    kind: slide.kind,
    heading: slide.heading || "",
    body: slide.body || "",
    bullets: (slide.bullets || []).filter((line) => line.trim()),
    media_url: slide.media_url || null,
    media_kind: slide.media_url ? slide.media_kind : null,
    cta_label: slide.cta_label || "",
    cta_url: slide.cta_url || "",
    note: slide.note || "",
  }));
}

/** A slide with nothing in it is the one thing that blocks publishing. */
export function slideIsEmpty(slide) {
  if (slide.kind === "cover") return false; // the cover is the title
  if (slide.heading?.trim() || slide.body?.trim()
    || (slide.bullets || []).some((line) => line.trim()) || slide.media_url) return false;
  // The closing slide is its button: a label and a link are its content.
  return !(slide.kind === "action" && slide.cta_label?.trim() && slide.cta_url?.trim());
}

/** `/…` is a page inside Wasta; anything else is somebody's website. */
export function isExternal(url) {
  return typeof url === "string" && !url.startsWith("/");
}

/** What the live record is called on the slide that points at it. */
export function subjectName(subject) {
  if (!subject) return "";
  if (subject.kind === "sponsored") return "the partner";
  return categoryLabel(subject.kind).toLowerCase();
}

/** "3 slides" — the quiet line under a card, beside the publisher's name. */
export function editionMeta(edition) {
  const slides = edition.slide_count ?? edition.slides?.length ?? 0;
  return `${slides} ${slides === 1 ? "slide" : "slides"}`;
}

/** A short relative date for a published edition. Empty for a draft — its
 *  status badge already says "Draft", and saying it twice is noise. */
export function publishedLabel(iso) {
  if (!iso) return "";
  const then = new Date(iso);
  const days = Math.floor((Date.now() - then.getTime()) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString("en-KE", { day: "numeric", month: "short" });
}
