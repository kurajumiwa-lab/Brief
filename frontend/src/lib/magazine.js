/**
 * Wasta Magazine's shared vocabulary.
 *
 * The backend owns the records and permissions; this module owns only the
 * words and presentation vocabulary shared by the masthead, cards and reader.
 * Keeping the six departments in one place prevents a card from saying one
 * desk while its destination opens another.
 */

export const MAGAZINE_DEPARTMENTS = [
  {
    key: "stories",
    name: "The Stories Desk",
    shortName: "Stories",
    format: "article",
    tagline: "People, enterprise and personal journeys.",
    description: "Business, innovation, culture, education, technology and the journeys behind them.",
    className: "bg-magazine-forest text-white",
  },
  {
    key: "satire",
    name: "Satire Desk",
    shortName: "Satire",
    format: "satire",
    tagline: "Parody. Perspective. A clearly labelled point of view.",
    description: "Social commentary, business satire and everyday African experiences — never presented as factual reporting.",
    className: "bg-magazine-terracotta text-white",
  },
  {
    key: "comics",
    name: "Wasta Comics",
    shortName: "Comics",
    format: "comic",
    tagline: "Original characters. Serial adventures. Panel by panel.",
    description: "Comic series and episodes from African illustrators and storytellers.",
    className: "bg-magazine-gold text-magazine-charcoal",
  },
  {
    key: "cartoons",
    name: "Cartoon Corner",
    shortName: "Cartoons",
    format: "cartoon",
    tagline: "One panel. One idea. Lots to laugh about.",
    description: "Single-panel cartoons, caricatures and editorial illustrations with their cartoonists named.",
    className: "bg-magazine-lavender text-magazine-charcoal",
  },
  {
    key: "opinion",
    name: "Opinion & Perspectives",
    shortName: "Opinion",
    format: "opinion",
    tagline: "Independent voices, clearly distinguished from reporting.",
    description: "Commentary, debates and professional perspectives from contributors across the network.",
    className: "bg-magazine-cobalt text-white",
  },
  {
    key: "photo_video",
    name: "Photo & Video Stories",
    shortName: "Photo & Video",
    format: "photo_story",
    tagline: "A place, a person, a moment — told visually.",
    description: "Photo essays, documentary photography, interviews and short visual stories.",
    className: "bg-magazine-coral text-magazine-charcoal",
  },
];

export const MAGAZINE_FORMATS = [
  { key: "article", label: "Article / Story", department: "stories", hint: "A rich-text story with a cover and scenes." },
  { key: "satire", label: "Satire", department: "satire", hint: "Parody or commentary, always labelled as satire." },
  { key: "comic", label: "Comic", department: "comics", hint: "A series or an episode with panels in reading order." },
  { key: "cartoon", label: "Cartoon", department: "cartoons", hint: "One strong illustration with attribution and a caption." },
  { key: "opinion", label: "Opinion", department: "opinion", hint: "A personal viewpoint, clearly marked as opinion." },
  { key: "photo_story", label: "Photo Story", department: "photo_video", hint: "A gallery of photographs with captions." },
  { key: "video_story", label: "Video Story", department: "photo_video", hint: "A short video or an approved embed." },
];

export const DEPARTMENT_BY_KEY = Object.fromEntries(MAGAZINE_DEPARTMENTS.map((item) => [item.key, item]));
export const FORMAT_BY_KEY = Object.fromEntries(MAGAZINE_FORMATS.map((item) => [item.key, item]));

export function departmentForFormat(format) {
  return FORMAT_BY_KEY[format]?.department || "stories";
}

export function departmentLabel(key) {
  return DEPARTMENT_BY_KEY[key]?.name || "Wasta Magazine";
}

export function formatLabel(key) {
  return FORMAT_BY_KEY[key]?.label || "Publication";
}

export function magazineHref(slug) {
  return `/magazine/${encodeURIComponent(slug)}`;
}

export function isSatire(item) {
  return item?.format === "satire" || item?.department === "satire" || item?.is_satire === true;
}

const NAIVE_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?$/;

/** Parse the API's naive UTC timestamps without interpreting them as local time. */
export function parseMagazineDate(value) {
  if (!value) return null;
  const raw = String(value);
  const date = new Date(NAIVE_UTC.test(raw) ? `${raw}Z` : raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function magazineDate(value) {
  const date = parseMagazineDate(value);
  if (!date) return "";
  return date.toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });
}
