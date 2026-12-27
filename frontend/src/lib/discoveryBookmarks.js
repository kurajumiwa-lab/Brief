/**
 * DISCOVERY BOOKMARKS — the cover library.
 * ============================================================================
 *
 * The discovery feed is a DVD collection menu: a strip of mini bookmarks and
 * one stage that previews whichever cover is picked. This module is the whole
 * vocabulary — the system bookmarks, the destinations a bookmark may open,
 * the images it may wear, and the rules both live by. The stage component
 * renders from here and nothing else.
 *
 * THE RULES (a bookmark that breaks one is not a bookmark):
 *
 * 1. ONE IMAGE, ONE FUNCTION. A cover's picture always codes the same
 *    destination — recognition instead of reading. The single exception the
 *    product allows is merch & services: those covers may wear the live
 *    item's own photograph, and even then the function never moves.
 *
 * 2. PICK, DON'T READ. A cover is a picture and a label of two words at
 *    most. Nothing on a cover explains itself; nothing on the strip is a
 *    sentence. Show, don't tell.
 *
 * 3. THE OPTIONS COME FIRST. Picking a cover reveals its sub-shelf options
 *    immediately — above the fold, before any browsing content. Choosing is
 *    cheap; only exploring may cost a scroll.
 *
 * 4. REAL DOORS ONLY. Every option, action and destination is a route that
 *    exists in the app. A cover that leads nowhere is not allowed in the
 *    library, system or custom.
 *
 * 5. THE READER CAN BECOME AN AUTHOR. Anybody may add their own bookmarks
 *    from the same destination and image lists the system uses. Custom
 *    covers live on the device today (`loadCustom` / `saveCustom` is the seam
 *    where a share endpoint plugs in later), capped at six, and are labelled
 *    nowhere as lesser — a user's cover obeys every rule above.
 *
 * 6. PREVIEWS SHOW REAL SHELVES. Merch previews live records, events preview
 *    the happening shelf, and the magazine previews published magazine
 *    records (which share Editions rows). An empty shelf previews its honest
 *    empty state — never invented content.
 */

import { photoFor, photoUrl } from "@/lib/photos";

/** The images a cover may wear. Real photo-library subjects only. */
export const IMAGE_CHOICES = [
  "commerce-goods",
  "commerce-street",
  "banner-produce",
  "banner-people",
  "banner-street",
  "hero-market",
  "culture-conference",
  "work-technician",
  "people-street",
  "city-street",
  "city-cbd",
  "rental-tools",
];

/**
 * The destinations a bookmark may open. A curated shelf list — every entry
 * is a route that exists, which is rule 4 made mechanical: a custom cover
 * cannot name its own door.
 */
export const DESTINATIONS = [
  { value: "/regions", label: "Marketplace" },
  { value: "/regions?kind=listing", label: "Goods" },
  { value: "/regions?kind=service", label: "Services" },
  { value: "/regions?kind=rental", label: "Rentals" },
  { value: "/offers", label: "Offers" },
  { value: "/events", label: "Events" },
  { value: "/soko", label: "Soko" },
  { value: "/market-opportunities", label: "Business opportunities" },
  { value: "/tasks", label: "Local work" },
  { value: "/jobs", label: "Jobs" },
  { value: "/routines", label: "Routines" },
  { value: "/you/earnings", label: "Earnings" },
  { value: "/price-work", label: "Know your price" },
  { value: "/community", label: "Community" },
  { value: "/network?tab=suggested", label: "Connections" },
  { value: "/noticeboard", label: "Noticeboard" },
  { value: "/editions", label: "Wasta Editions" },
  { value: "/magazine", label: "Wasta Magazine" },
  { value: "/magazine/publish", label: "Publish with Wasta" },
  { value: "/templates", label: "Templates" },
  { value: "/news", label: "Wasta news" },
  { value: "/discover/favorites", label: "Saved" },
  { value: "/receipt-rewards", label: "Receipt rewards" },
  { value: "/map", label: "The map" },
  { value: "/street", label: "The street" },
];

const DESTINATION_LABELS = Object.fromEntries(DESTINATIONS.map((d) => [d.value, d.label]));

/**
 * THE SYSTEM BOOKMARKS — the six covers of the living neighbourhood, in the
 * order the neighbourhood moves. Each carries its label, its permanent image
 * code (or the live-item resolver allowed for merch & services), the one
 * destination its picture opens, and its sub-shelf options.
 *
 * `testId` keeps each stage under the hook the home tests have always used.
 */
export const SYSTEM_BOOKMARKS = [
  {
    key: "nearby",
    label: "Near you",
    heroLabel: "Explore nearby",
    testId: "feed-nearby",
    // The merch & services exception: the cover wears the top item's own
    // photograph when one exists — and still always opens the same shelf.
    dynamicImage: true,
    image: "commerce-street",
    target: "nearby", // resolved by the stage against the reader's region
    options: [
      { label: "Goods", to: "/regions?kind=listing" },
      { label: "Services", to: "/regions?kind=service" },
      { label: "Rentals", to: "/regions?kind=rental" },
      { label: "Offers", to: "/offers" },
    ],
  },
  {
    key: "events",
    label: "Events",
    heroLabel: "See what's on",
    testId: "feed-events",
    image: "culture-conference",
    target: "/events",
    options: [
      { label: "What's on", to: "/events" },
      { label: "Host one", to: "/create" },
    ],
  },
  {
    key: "work",
    label: "Work",
    heroLabel: "Browse work",
    testId: "feed-opportunities",
    image: "work-technician",
    target: "/tasks",
    options: [
      { label: "Local work and tasks", to: "/tasks" },
      { label: "Business opportunities", to: "/market-opportunities" },
    ],
  },
  {
    key: "community",
    label: "Community",
    heroLabel: "Explore community",
    testId: "feed-community",
    image: "banner-people",
    target: "/community",
    options: [
      { label: "Groups", to: "/community" },
      { label: "Connections", to: "/network?tab=suggested" },
      { label: "Noticeboard", to: "/noticeboard" },
    ],
  },
  {
    key: "magazine",
    label: "Magazine",
    heroLabel: "Open Wasta Magazine",
    testId: "feed-magazine-wrap",
    image: "hero-market",
    target: "/magazine",
    options: [
      { label: "Stories Desk", to: "/magazine/department/stories" },
      { label: "Comics", to: "/magazine/department/comics" },
      { label: "Publish", to: "/magazine/publish" },
    ],
  },
  {
    key: "you",
    label: "You",
    heroLabel: "View my activity",
    testId: "feed-you",
    // A personal cover: the stage wears the reader's own face. The function
    // is still fixed — this cover always opens their Wasta.
    image: null,
    target: "/you",
    options: [
      { label: "My Wasta", to: "/you" },
      { label: "Saved", to: "/discover/favorites" },
      { label: "Inbox", to: "/inbox" },
    ],
  },
];

export const MAX_CUSTOM = 6;
const STORE_KEY = "wasta.discoveryBookmarks.v1";

/**
 * The photograph a cover wears. `live` is the merch & services exception —
 * the top item's own image when there is one (rule 1). Falls back to the
 * cover's permanent code, so the exception never loses the function.
 */
export function bookmarkImage(bookmark, live = null) {
  if (bookmark?.dynamicImage && live) {
    const own = photoFor(live);
    if (own) return own;
  }
  return photoUrl(bookmark?.image) || null;
}

function read() {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** The reader's own bookmarks, newest last. */
export function loadCustom() {
  return read();
}

function write(list) {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    // A full or locked store must never break discovery itself.
  }
}

/**
 * Author a bookmark (rule 5). Returns the saved cover, or throws with a
 * sentence a person can act on — the same standard the composer holds.
 */
export function addCustomBookmark({ name, target, image }) {
  const cleanName = String(name || "").trim();
  if (!cleanName) throw new Error("Give the bookmark a name.");
  if (cleanName.length > 20) throw new Error("Keep the name to 20 characters or fewer.");
  if (!DESTINATION_LABELS[target]) throw new Error("Choose a door that exists.");
  if (!IMAGE_CHOICES.includes(image)) throw new Error("Choose one of the library images.");
  const list = read();
  if (list.length >= MAX_CUSTOM) throw new Error(`You can keep ${MAX_CUSTOM} bookmarks. Remove one first.`);
  const cover = {
    id: `cb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    target,
    image,
  };
  write([...list, cover]);
  return cover;
}

/** Remove one of the reader's bookmarks by id. */
export function removeCustomBookmark(id) {
  write(read().filter((cover) => cover.id !== id));
}

export function destinationLabel(target) {
  return DESTINATION_LABELS[target] || "Open";
}
