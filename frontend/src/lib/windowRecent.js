/**
 * RECENTLY VISITED — the small memory that makes a window feel like a place
 * you have been, rather than a page you landed on.
 *
 * Stored per window on the device only (no request, no account): the last few
 * folder destinations opened from a window, newest first. A window with no
 * history shows nothing rather than a fake "recent" list.
 */

const KEY_PREFIX = "wasta.windowRecent.";
const LIMIT = 4;

export function recentFor(slug) {
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + slug);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((item) => item && item.to && item.title) : [];
  } catch {
    return [];
  }
}

export function rememberVisit(slug, { title, to }) {
  try {
    const current = recentFor(slug).filter((item) => item.to !== to);
    const next = [{ title, to }, ...current].slice(0, LIMIT);
    window.localStorage.setItem(KEY_PREFIX + slug, JSON.stringify(next));
  } catch {
    // A full or locked-down localStorage must never break navigation.
  }
}
