import { create } from "zustand";
import { geoAPI, outsideAPI } from "@/lib/api";
import { describeFailure } from "@/lib/failure";
import { parseApiDate, relativeTime } from "@/lib/formatters";
import { metresBetween } from "@/lib/mapsLinks";

/**
 * THE OUTSIDE STORE — where you are, where you are looking, what is around
 * there, and what is waiting for you.
 *
 * Three pieces of state, deliberately kept together because they share one
 * question ("where am I?"):
 *
 *   location   the server's answer, and it answers THREE questions at once:
 *              `lat` / `lng` / `label` / `source` — the search location after
 *              the fallback chain (`gps`, `manual`, `vendor_profile`,
 *              `market_zone` or `unset`); `selected_*` — the area the person
 *              chose; `current_*` — where the device says they are. The last
 *              two are separate on purpose: a device fix never moves the
 *              search, and choosing an area never loses the fix.
 *   feed       one cursor-paged list. `loadMore` appends and dedupes by
 *              `kind:id`, so a re-ranked page cannot show a card twice.
 *   activity   grouped notifications and the two real waiting counts.
 *
 * Nothing here throws. Failures land in `status` so a screen can render an
 * error state with a retry instead of crashing the shell.
 *
 * A failure is never a single sentence. `failure` holds the classified
 * problem — kind, headline, description, whether a retry could plausibly work
 * — so the screen can say *why* the list is empty instead of the one generic
 * line this store used to print for every possible cause: a dead network, a
 * timed-out request, a rejected session and a broken deployment all read as
 * "We couldn't load what's around you".
 */

/** Discovery radii the product names, so the UI never hardcodes a number. */
export const RADII = [
  { value: 3, label: "Nearby", hint: "0–3 km · immediate neighbourhood" },
  { value: 15, label: "Around town", hint: "3–15 km · services, events, communities" },
  { value: 50, label: "Further out", hint: "trips, specialists, wider communities" },
];

export const LAYERS = [
  { value: "neighbourhood", label: "Neighbourhood" },
  { value: "town", label: "Town or city" },
  { value: "region", label: "Region" },
  { value: "country", label: "Country" },
  { value: "global", label: "Anywhere" },
];

const keyOf = (item) => `${item.kind}:${item.id}`;

/** How long a device fix waits for a readable name before it is saved without one. */
const GPS_NAME_TIMEOUT_MS = 3000;

/**
 * A device fix older than this is history, not "where you are". Ten minutes is
 * long enough that a tab left open in a pocket does not re-ask on every
 * glance, and short enough that someone who has driven across town is not
 * shown the town they left.
 */
const STALE_FIX_MS = 10 * 60 * 1000;

/** How far the device must have moved before "around me" is re-centred on it. */
const MOVED_METRES = 300;


/**
 * What the chip shows while a save is still in flight.
 *
 * Only the fields that were sent change. A new search point also moves the
 * resolved `lat` / `lng` / `label` / `source`, because those are what the
 * controls read; a device fix moves nothing but `current_*`.
 */
function mergeLocation(previous, patch) {
  const next = { ...(previous || {}), ...patch };
  if ("selected_latitude" in patch || "selected_longitude" in patch) {
    const chosen = patch.selected_latitude != null && patch.selected_longitude != null;
    next.lat = chosen ? patch.selected_latitude : null;
    next.lng = chosen ? patch.selected_longitude : null;
    next.label = chosen ? patch.selected_label ?? null : null;
    next.source = chosen
      ? patch.selected_source || "manual"
      : ["gps", "manual"].includes(previous?.source) ? "unset" : previous?.source;
  }
  if ("search_radius_km" in patch) next.radius_km = patch.search_radius_km;
  return next;
}

/**
 * THE REQUEST PARAMETERS FOR "AROUND YOU".
 *
 * A point, and the width the person chose. There is no point — no GPS, no
 * typed area — then there is no scope, and the feed is the whole network.
 * That is the honest answer: it is better to show everything than to show
 * everything as if it were nearby.
 */
export function locationScope(location) {
  if (!location) return null;
  if (location.lat == null || location.lng == null) return null;
  const radius = Number(location.radius_km);
  return {
    lat: location.lat,
    lng: location.lng,
    radius_km: Number.isFinite(radius) && radius > 0 ? radius : 15,
  };
}

export const useOutsideStore = create((set, get) => ({
  // ── location ─────────────────────────────────────────────────────────────
  location: null,
  // idle | loading | ready | saving | error | denied | unavailable
  locationStatus: "idle",

  loadLocation: async () => {
    if (get().locationStatus === "loading") return;
    set({ locationStatus: "loading" });
    try {
      const { data } = await outsideAPI.location();
      set({ location: data, locationStatus: "ready" });
      // A point recorded weeks ago is not where anyone is. If the person has
      // already granted the permission, there is no prompt to show and no
      // reason to keep showing them the town they left.
      get().syncDeviceIfStale();
      return data;
    } catch {
      set({ locationStatus: "error" });
      return null;
    }
  },

  /**
   * Bring a stale device fix up to date WITHOUT asking anyone anything.
   *
   * The rule the rest of this store keeps — permission is asked for, never
   * assumed — is about the prompt. A browser that already has the permission
   * shows no prompt, so refreshing from it costs nothing and removes the worst
   * failure this screen has: a person standing in Ruiru being told what is
   * around them in Kisumu, where their phone last was.
   *
   * It only moves the search when the search was already "around me" (source
   * `gps`) and the device has really moved. Someone deliberately looking
   * around another town keeps looking around that town.
   *
   * Outcomes: `fresh` (nothing to do), `not_granted` (we do not ask),
   * `unavailable` (no permissions API, or the device would not say),
   * or `{ ok: true, moved }` when the fix was recorded — `moved` saying
   * whether the search followed it.
   */
  syncDeviceIfStale: async () => {
    // idle → running → done. One check per page load, wherever the location
    // is first read, so two screens asking at once cannot double-ask.
    if (get().deviceSync !== "idle") return { ok: false, reason: "already_checked" };
    const location = get().location;
    if (!location) return { ok: false, reason: "unknown" };
    // Whatever happens to the fix, the point the feed is looking around gets
    // its name if the offline list knows it. This needs no permission.
    await get().nameUnnamedDeviceSearch();
    if (typeof navigator === "undefined" || !navigator.geolocation
        || typeof navigator.permissions?.query !== "function") {
      return { ok: false, reason: "unavailable" };
    }
    const fix = deviceFix(location);
    const fixedAt = parseApiDate(fix?.at);
    const age = fixedAt ? Date.now() - fixedAt.getTime() : Infinity;
    if (age < STALE_FIX_MS) {
      set({ deviceSync: "done" });
      return { ok: false, reason: "fresh" };
    }

    set({ deviceSync: "running" });
    let state = "prompt";
    try {
      state = (await navigator.permissions.query({ name: "geolocation" })).state;
    } catch {
      set({ deviceSync: "idle" });
      return { ok: false, reason: "unavailable" };
    }
    if (state !== "granted") {
      // `prompt` means asking would show a dialog. We do not ask.
      set({ deviceSync: "done" });
      return { ok: false, reason: "not_granted" };
    }

    // A silent failure must not turn the bar into an error message about a
    // permission the person has already given.
    const statusBefore = get().locationStatus;
    const result = await get().requestGps();
    if (!result.ok) {
      set({ locationStatus: statusBefore, deviceSync: "done" });
      return result;
    }
    const selected = selectedArea(location);
    const searchingFromDevice = location.source === "gps";
    const drift = selected ? metresBetween(selected, result.device) : Infinity;
    if (!searchingFromDevice || drift < MOVED_METRES) {
      set({ deviceSync: "done" });
      return { ok: true, moved: false, device: result.device };
    }
    const saved = await get().selectArea({
      latitude: result.device.lat,
      longitude: result.device.lng,
      label: result.device.label,
      source: "gps",
    });
    if (!saved) {
      set({ deviceSync: "done" });
      return { ok: false, reason: "save_failed" };
    }
    set({
      deviceSync: "done",
      syncNote: { label: saved.label || "your current location", at: Date.now() },
    });
    return { ok: true, moved: true, location: saved, device: result.device };
  },

  /**
   * Give an unnamed "around me" point its name.
   *
   * A fix that arrived before anything could name it leaves the screen saying
   * "Your current location" — true, but a wasted answer when the bundled
   * gazetteer knows the point as "Ruiru, Kiambu". This asks the list and
   * nothing else: no permission prompt, no public geocoder, no street lookup.
   *
   * Only a `gps` search is named, and only while it has no name: a point
   * someone chose keeps the words they chose, and a name that arrives after
   * the point has moved is dropped rather than applied to the wrong place.
   */
  nameUnnamedDeviceSearch: async () => {
    const before = get().location;
    if (!before || before.source !== "gps" || before.label) return false;
    const point = selectedArea(before);
    if (!point) return false;
    let label = null;
    try {
      const { data } = await geoAPI.nearest(point.lat, point.lng);
      label = data?.label || null;
    } catch {
      return false;
    }
    if (!label) return false;
    const still = get().location;
    if (!still || still.source !== "gps" || still.label
        || still.selected_latitude !== before.selected_latitude
        || still.selected_longitude !== before.selected_longitude) {
      return false;
    }
    const statusBefore = get().locationStatus;
    const saved = await get().setLocation({ selected_label: label });
    // A name is a nicety. Its failure must not turn the bar into an error.
    if (!saved) set({ locationStatus: statusBefore });
    return Boolean(saved);
  },

  /** idle | running | done — see `syncDeviceIfStale`. */
  deviceSync: "idle",
  /** The one-line "we moved you" notice the location panel can show. */
  syncNote: null,
  clearSyncNote: () => set({ syncNote: null }),

  /**
   * Ask the device where the person is — once, on request — and record it as
   * the DEVICE fix.
   *
   * It does not move the search. Someone in Nairobi CBD can be looking around
   * Kitengela, and nothing the device says changes that; only `searchFromDevice`
   * below puts the device point into the search location, and only because the
   * person asked for exactly that.
   *
   * Three honest outcomes, and none of them is an error page:
   *
   *   ok           the fix was recorded
   *   denied       the person said no — the previous area (or none) still works
   *   unavailable  this browser cannot share a location at all
   *
   * It lives in the store rather than in a component because "around you" is
   * one question for the whole app: the Regions screen, the location bar and
   * the map must never disagree about whether there is a point.
   */
  requestGps: async () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      set({ locationStatus: "unavailable" });
      return { ok: false, reason: "unavailable" };
    }
    set({ locationStatus: "loading" });
    const outcome = await new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ ok: true, coords: pos.coords }),
        (err) => resolve({
          ok: false,
          // 1 = PERMISSION_DENIED, 2 = POSITION_UNAVAILABLE, 3 = TIMEOUT.
          reason: err?.code === 1 ? "denied" : "unavailable",
        }),
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 },
      );
    });
    if (!outcome.ok) {
      set({ locationStatus: outcome.reason });
      return { ok: false, reason: outcome.reason };
    }
    const { latitude, longitude, accuracy } = outcome.coords;
    const device = {
      lat: latitude,
      lng: longitude,
      accuracy_m: Number.isFinite(accuracy) ? Math.round(accuracy) : null,
      label: null,
    };
    // Name the fix, best effort. A point with no name is still a point, so a
    // geocoder that cannot be reached costs the name and nothing else.
    //
    // The bundled gazetteer is asked FIRST because it answers from inside the
    // app: "Ruiru, Kiambu" in milliseconds, on any connection. The street-level
    // geocoder is then given a capped moment to improve on it, because a public
    // service must never hold up the one thing the person asked for.
    try {
      const { data } = await geoAPI.nearest(latitude, longitude);
      device.label = data?.label || null;
    } catch { /* the street-level answer may still name it */ }
    const controller = typeof AbortController === "undefined" ? null : new AbortController();
    const giveUp = controller ? setTimeout(() => controller.abort(), GPS_NAME_TIMEOUT_MS) : null;
    try {
      const { data } = await geoAPI.reverse(
        latitude, longitude, controller ? { signal: controller.signal } : undefined,
      );
      if (data?.label) device.label = data.label;
    } catch { /* the offline name, or "Your current location", is honest too */ }
    finally { if (giveUp) clearTimeout(giveUp); }

    const saved = await get().setLocation({
      current_latitude: latitude,
      current_longitude: longitude,
      current_accuracy_m: device.accuracy_m,
      current_label: device.label,
    });
    if (!saved) {
      set({ locationStatus: "error" });
      return { ok: false, reason: "save_failed" };
    }
    return { ok: true, device };
  },

  /**
   * "Look around where I am" — the device fix AND the search location, in one
   * press, because that is what the button says. A refusal leaves the previous
   * area exactly as it was.
   */
  searchFromDevice: async () => {
    const result = await get().requestGps();
    if (!result.ok) return result;
    const saved = await get().selectArea({
      latitude: result.device.lat,
      longitude: result.device.lng,
      label: result.device.label,
      source: "gps",
    });
    if (!saved) return { ok: false, reason: "save_failed" };
    return { ok: true, location: saved, device: result.device };
  },

  /**
   * Choose the area to look around: a searched place, a dropped pin, or the
   * device point. `source` records why — `gps` or `manual` — and nothing else
   * in the preference is touched.
   */
  selectArea: ({ latitude, longitude, label = null, source = "manual" }) =>
    get().setLocation({
      selected_latitude: latitude,
      selected_longitude: longitude,
      selected_label: label,
      selected_source: source,
    }),

  /** Forget the chosen area. The device fix, if any, is kept. */
  clearSelectedArea: () =>
    get().setLocation({ selected_latitude: null, selected_longitude: null }),

  /**
   * Save one change to the preference. Optimistic: the chip updates
   * immediately and the server answer replaces it, so a slow network never
   * makes the control feel broken. Only the fields in `patch` are sent —
   * changing the radius touches neither point, and recording a device fix
   * never moves the search. `share_location` is never implied by setting a
   * point.
   */
  setLocation: async (patch) => {
    const previous = get().location;
    set({ location: mergeLocation(previous, patch), locationStatus: "saving" });
    try {
      const { data } = await outsideAPI.setLocation(patch);
      set({ location: data, locationStatus: "ready" });
      return data;
    } catch {
      set({ location: previous, locationStatus: "error" });
      return null;
    }
  },

  // ── feed ─────────────────────────────────────────────────────────────────
  items: [],
  cursor: null,
  status: "idle",          // idle | loading | loading_more | ready | error
  error: "",               // one headline a person can read
  failure: null,           // the classified failure behind `error`
  kinds: null,
  lastQuery: null,
  lastLoadedAt: null,
  scope: null,              // the extra request parameters (lat/lng/radius) in force

  _fetch: async (params) => outsideAPI.search(params).then((r) => r.data),

  /**
   * First page. Replaces the list.
   *
   * `scope` carries the extra request parameters — the point the feed is
   * centred on and how wide it looks. It is remembered so that "load more"
   * and "try again" ask for exactly the same thing the first page asked for,
   * instead of quietly falling back to the person's saved location.
   */
  loadFeed: async ({ kinds = null, query = null, scope = null } = {}) => {
    const requestId = (get().feedRequestId || 0) + 1;
    // The scope in force. An explicit one — a region the person chose — wins.
    // Otherwise it is their own location and the radius they chose, so
    // "around you" really is around them and the radius control really
    // changes what comes back.
    const effectiveScope = scope ?? locationScope(get().location);
    set({ status: "loading", error: "", failure: null, kinds, lastQuery: query, scope: effectiveScope, feedRequestId: requestId });
    try {
      const data = await get()._fetch({ kinds, q: query, limit: 20, ...(effectiveScope || {}) });
      if (get().feedRequestId !== requestId) return null;
      set({
        items: data.items || [],
        cursor: data.next_cursor || null,
        status: "ready",
        error: "",
        failure: null,
        center: data.center || null,
        lastLoadedAt: Date.now(),
      });
      return data;
    } catch (err) {
      if (get().feedRequestId !== requestId) return null;
      // The one line this store used to print for every cause — offline,
      // timed out, signed out, broken server — is now the *headline* of a
      // classified failure, and the screen can say what happened and whether
      // trying again could possibly help.
      const failure = describeFailure(err, { subject: "what's around you" });
      set({ status: "error", failure, error: failure.title });
      return null;
    }
  },

  /** Next page. Appends, and drops anything already on screen. */
  loadMore: async () => {
    const { cursor, status, kinds, lastQuery, scope, feedRequestId } = get();
    if (!cursor || status === "loading" || status === "loading_more") return;
    set({ status: "loading_more" });
    try {
      const data = await get()._fetch({ kinds, q: lastQuery, limit: 20, cursor, ...(scope || {}) });
      if (get().feedRequestId !== feedRequestId) return;
      const seen = new Set(get().items.map(keyOf));
      const fresh = (data.items || []).filter((item) => !seen.has(keyOf(item)));
      set((state) => ({
        items: [...state.items, ...fresh],
        cursor: data.next_cursor || null,
        status: "ready",
      }));
    } catch {
      if (get().feedRequestId !== feedRequestId) return;
      // A failed *next page* is not a failed screen: the rows already on it
      // are still true. Keep them and stop paging.
      set({ status: "ready", cursor: null });
    }
  },

  /** Try the same request again. Used by the retry control on the error state. */
  retryFeed: () =>
    get().loadFeed({ kinds: get().kinds, query: get().lastQuery, scope: get().scope, force: true }),

  refreshFeed: () =>
    get().loadFeed({ kinds: get().kinds, query: get().lastQuery, scope: get().scope, force: true }),

  /**
   * Refresh the scope in one action: ask the device where the person is now,
   * make that the search location because they asked for it, then ask the feed
   * again around that point.
   *
   * The permission is only ever requested from a press — a prompt nobody
   * asked for is a prompt people refuse — and a refusal is reported, never
   * papered over with a substitute location. The feed is NOT reloaded when
   * the device says no: the previous scope is still true, and reloading it
   * would suggest the screen had changed when it had not.
   */
  refreshNearby: async () => {
    const result = await get().searchFromDevice();
    if (!result.ok) return result;
    await get().loadFeed({
      kinds: get().kinds,
      query: get().lastQuery,
      scope: locationScope(get().location),
      force: true,
    });
    return result;
  },

  /** Optimistic reaction: the heart fills now, the server confirms after. */
  toggleReaction: async (item, reaction) => {
    const id = keyOf(item);
    const before = get().items;
    const active = Boolean(item.reactions?.[reaction]);

    const patched = before.map((row) =>
      keyOf(row) === id
        ? { ...row, reactions: { ...row.reactions, [reaction]: !active } }
        : row,
    );
    set({ items: patched });

    const body = { content_kind: item.kind, content_id: item.id, reaction };
    try {
      if (active) await outsideAPI.unreact(body);
      else await outsideAPI.react(body);
      return true;
    } catch {
      set({ items: before });
      return false;
    }
  },

  // ── activity ─────────────────────────────────────────────────────────────
  activity: null,
  activityStatus: "idle",

  loadActivity: async () => {
    set({ activityStatus: "loading" });
    try {
      const { data } = await outsideAPI.activity();
      set({ activity: data, activityStatus: "ready" });
      return data;
    } catch {
      set({ activityStatus: "error" });
      return null;
    }
  },

  /**
   * Mark ONE notification read in the local record.
   *
   * Called after the server accepts `POST /notifications/{id}/read`. It is
   * deliberately per-record: there is no "mark all" here and there must not be,
   * because the Inbox shows a single list and opening one row may not clear the
   * others. Rebuilt immutably so every subscriber (tab bar, header bell, Home's
   * badge) re-renders from the same new object rather than three separate
   * counts.
   */
  markNotificationReadLocal: (notificationId) => {
    const activity = get().activity;
    if (!activity || !notificationId) return;
    set({
      activity: {
        ...activity,
        groups: (activity.groups || []).map((group) => ({
          ...group,
          items: (group.items || []).map((item) =>
            item.id === notificationId ? { ...item, is_read: true } : item,
          ),
        })),
        counts: activity.counts?.unread_notifications
          ? {
              ...activity.counts,
              unread_notifications: Math.max(0, activity.counts.unread_notifications - 1),
            }
          : activity.counts,
      },
    });
  },

  /** Everything unread across every group — the tab badge. */
  activityCount: () => {
    const activity = get().activity;
    if (!activity) return 0;
    const unread = activity.groups.reduce(
      (total, group) => total + group.items.filter((i) => !i.is_read).length, 0);
    return unread + (activity.counts?.rooms_active_today || 0);
  },

  reset: () => set({ items: [], cursor: null, status: "idle", activity: null, failure: null, error: "" }),
}));

/**
 * The words a location chip shows, whatever produced the point.
 *
 * The rule the brief sets is simple: never print a place the app does not
 * actually know. There is no town or county in here that was not typed by
 * the person or returned by the server, and a device that cannot share a
 * location says exactly that rather than guessing a town.
 *
 * A GPS fix with no reverse-geocoded name is "Your current location" — it is
 * true, and it claims no town. A point that is not there at all is
 * "Location unavailable", which is a fact about the device rather than a
 * failure to answer.
 */
export function locationLabel(location, now = Date.now()) {
  if (!location) return "Location unavailable";
  if (location.label) return location.label;
  const hasPoint = location.lat != null && location.lng != null;
  switch (location.source) {
    case "gps":
      // A fix from last month is not "current". The words are the claim.
      return hasPoint
        ? (locationStale(location, now) ? "Your last known location" : "Your current location")
        : "Location unavailable";
    case "request":
      return hasPoint ? "Your current location" : "Location unavailable";
    case "manual":
      return hasPoint ? "Your chosen area" : "Location unavailable";
    case "vendor_profile":
      return "Your business address";
    case "market_zone":
      return "Your nearest market";
    default:
      return "Location unavailable";
  }
}

/** The area the person chose to look around, or null when they have not. */
export function selectedArea(location) {
  if (!location || location.selected_latitude == null || location.selected_longitude == null) {
    return null;
  }
  return {
    lat: location.selected_latitude,
    lng: location.selected_longitude,
    label: location.selected_label || null,
    source: location.selected_source || "manual",
    radius_km: location.search_radius_km ?? location.radius_km ?? 15,
  };
}

/**
 * Where the device says the person is, or null. Never the search centre by
 * itself, and never shown to anyone but its owner.
 */
export function deviceFix(location) {
  if (!location || location.current_latitude == null || location.current_longitude == null) {
    return null;
  }
  return {
    lat: location.current_latitude,
    lng: location.current_longitude,
    accuracy_m: location.current_accuracy_m ?? null,
    label: location.current_label || null,
    at: location.current_at || null,
  };
}

/** True when the app has a point it can honestly stand behind. */
export function hasUsableLocation(location) {
  if (!location) return false;
  if (location.source === "unset") return false;
  return location.lat != null && location.lng != null;
}

/** Minutes since the device fix was recorded, or null when there is none. */
export function deviceFixAgeMinutes(location, now = Date.now()) {
  const at = parseApiDate(deviceFix(location)?.at);
  return at ? Math.max(0, Math.round((now - at.getTime()) / 60_000)) : null;
}

/**
 * True when a `gps` search point is old enough that calling it "where you
 * are" would be a claim rather than a fact. Half an hour: by then a person
 * has plausibly gone somewhere else, and the fix is no longer evidence.
 */
export function locationStale(location, now = Date.now()) {
  if (!location || location.source !== "gps") return false;
  const minutes = deviceFixAgeMinutes(location, now);
  return minutes === null || minutes > 30;
}

/** A sentence that explains why the app thinks you are here. */
export function locationExplain(location, now = Date.now()) {
  switch (location?.source) {
    case "gps": {
      if (!locationStale(location, now)) return "Using your device location.";
      const ago = relativeTime(deviceFix(location)?.at);
      return ago
        ? `From your device ${ago} — update it to see what is around you now.`
        : "From your device a while ago — update it to see what is around you now.";
    }
    case "manual": return "Using the area you chose.";
    case "vendor_profile": return "Using your business address. Change it any time.";
    case "market_zone": return "Using your nearest market as a starting point.";
    case "request": return "Using the point you picked.";
    default: return "No location yet — pick a neighbourhood to see what's nearby.";
  }
}
