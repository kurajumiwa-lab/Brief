const HISTORY_PREFIX = "wasta.magazine.reading-history.v1";
const MAX_HISTORY = 30;

export function magazineHistoryScope(vendor) {
  const handle = String(vendor?.vendor_handle || "").trim().replace(/^@/, "").toLowerCase();
  return handle ? `account:${handle}` : "device";
}

function keyFor(scope) {
  return `${HISTORY_PREFIX}:${encodeURIComponent(scope || "device")}`;
}

function storage() {
  return typeof window !== "undefined" ? window.localStorage : null;
}

export function loadReadingHistory(scope = "device") {
  const store = storage();
  if (!store) return [];
  try {
    const value = JSON.parse(store.getItem(keyFor(scope)) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((entry) => entry && entry.slug && entry.title).slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

/** Record metadata only after a successful published read; never store body text. */
export function recordReading(item, scope = "device") {
  const store = storage();
  if (!store || !item?.slug || !item?.title) return loadReadingHistory(scope);
  // Private drafts and editorial previews are not reader history.
  if (item.status && item.status !== "published") return loadReadingHistory(scope);
  const entry = {
    id: item.id || item.slug,
    slug: item.slug,
    title: item.title,
    summary: item.summary || "",
    cover_url: item.cover_url || null,
    format: item.format || "article",
    department: item.department || null,
    published_at: item.published_at || null,
    read_at: new Date().toISOString(),
  };
  const next = [entry, ...loadReadingHistory(scope).filter((old) => old.slug !== item.slug)].slice(0, MAX_HISTORY);
  try { store.setItem(keyFor(scope), JSON.stringify(next)); } catch { /* storage can be disabled */ }
  return next;
}

export function clearReadingHistory(scope = "device") {
  const store = storage();
  if (!store) return;
  try { store.removeItem(keyFor(scope)); } catch { /* storage can be disabled */ }
}
