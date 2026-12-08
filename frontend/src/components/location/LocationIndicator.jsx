import { useEffect, useState } from "react";
import { ChevronDown, MapPin, RefreshCw } from "lucide-react";
import LocationBar from "@/components/outside/LocationBar";
import { locationLabel, useOutsideStore } from "@/stores/outsideStore";
import { cn } from "@/lib/utils";

/**
 * THE LOCATION INDICATOR — one small, honest control.
 *
 * The brief asked for a compact dynamic location indicator in place of an
 * assumed, hardcoded place, and this is it. It is a PILL first and a panel
 * second: the pill says where the app thinks you are looking, and one press
 * opens the full controls — GPS, a typed area, the radius, the layer and
 * whether you appear on the nearby shelf.
 *
 * The rules it exists to keep:
 *
 *   · NEVER A GUESS. If the device will not share a location and no area has
 *     been chosen, the pill says "Location unavailable". It never names a
 *     town or a county it was not told, because a wrong town is worse than
 *     no town: it silently moves every result on the screen.
 *   · PERMISSION IS ASKED FOR, NOT ASSUMED. The device is asked only when
 *     the person presses "Use my location" — or the refresh control. A
 *     refusal is a route, not a dead end: the typed area is right there.
 *     (A permission already granted is a different thing: nothing is asked,
 *     so a fix from weeks ago is quietly brought up to date — see
 *     `syncDeviceIfStale` in the store.)
 *   · THE RADIUS IS THE PERSON'S. Three named widths, one line, no jargon.
 *   · REFRESH. One control asks the device again and asks the feed again.
 *
 * The panel is the existing `LocationBar`, unchanged in behaviour, so the
 * street screen and this one can never disagree about where the person is.
 *
 * THE PANEL DOES NOT PUSH THE PAGE SIDEWAYS. It used to be an ordinary block
 * inside the masthead row, and because that row is `shrink-0` the panel's
 * content set the row's width: on a phone the Save button sat off the right
 * edge of the screen and the whole page could be scrolled sideways to reach
 * it. A panel is an overlay now — it opens under the pill, it is as wide as
 * the screen allows and no wider, and it scrolls inside itself.
 */
export default function LocationIndicator({ className, children = null, tone = "default" }) {
  const location = useOutsideStore((s) => s.location);
  const locationStatus = useOutsideStore((s) => s.locationStatus);
  const loadLocation = useOutsideStore((s) => s.loadLocation);
  const refreshNearby = useOutsideStore((s) => s.refreshNearby);
  const syncNote = useOutsideStore((s) => s.syncNote);
  const clearSyncNote = useOutsideStore((s) => s.clearSyncNote);
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!location) loadLocation();
  }, [location, loadLocation]);

  // The "we moved you" line is about the moment it happened, so it is gone
  // the next time the panel is opened.
  useEffect(() => {
    if (open) clearSyncNote();
  }, [open, clearSyncNote]);

  const label = locationLabel(location);
  const unavailable = !location || location.source === "unset";
  const locating = locationStatus === "loading" || refreshing;

  const refresh = async () => {
    setRefreshing(true);
    await refreshNearby();
    setRefreshing(false);
  };

  return (
    <div data-testid="location-indicator" className={cn("relative min-w-0", className)}>
      <div className="flex min-w-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="location-indicator-panel"
          data-testid="location-indicator-toggle"
          className={cn(
            "inline-flex h-9 min-w-0 max-w-full items-center gap-1.5 rounded-full border px-3 text-2xs font-semibold transition-colors",
            tone === "inverse"
              ? "border-white/30 bg-white/10 text-white hover:border-white/60 hover:bg-white/15"
              : unavailable
                ? "border-dashed border-edge-2 text-ink-3 hover:border-ink-4 hover:text-ink-1"
                : "border-edge-2 bg-surface-1 text-ink-1 hover:border-brand-500",
          )}
        >
          <MapPin
            size={13}
            aria-hidden="true"
            className={cn("shrink-0", tone === "inverse" ? "text-brand-100" : unavailable ? "text-ink-4" : "text-brand-600 dark:text-brand-300")}
          />
          <span className="min-w-0 truncate" data-testid="location-indicator-label">
            {label}
          </span>
          <ChevronDown
            size={13}
            aria-hidden="true"
            className={cn("shrink-0 transition-transform", tone === "inverse" ? "text-white/70" : "text-ink-4", open && "rotate-180")}
          />
        </button>

        <button
          type="button"
          onClick={refresh}
          disabled={locating}
          aria-label="Refresh my location and results"
          data-testid="location-indicator-refresh"
          className={cn(
            "grid h-9 w-9 shrink-0 place-items-center rounded-full border transition-colors disabled:opacity-60",
            tone === "inverse"
              ? "border-white/30 bg-white/10 text-white/80 hover:border-white/60 hover:text-white"
              : "border-edge-2 text-ink-3 hover:border-brand-500 hover:text-brand-700",
          )}
        >
          <RefreshCw size={13} className={cn(refreshing && "animate-spin")} aria-hidden="true" />
        </button>
      </div>

      {open && (
        <div
          id="location-indicator-panel"
          data-testid="location-indicator-panel"
          // `100vw` minus the page gutter, and never wider than a readable
          // panel. `max-h` plus `overflow-y-auto` keeps a small phone usable
          // when the keyboard is up.
          // Left-anchored on a phone (the pill sits at the left edge), right-
          // anchored once the masthead puts the pill on the right.
          className="absolute left-0 top-full z-40 mt-2 max-h-[75vh] w-[min(calc(100vw-1.5rem),26rem)] overflow-y-auto rounded-2xl border border-edge-1 bg-surface-1 p-2 shadow-lg sm:left-auto sm:right-0"
        >
          {syncNote && (
            <p
              role="status"
              data-testid="location-sync-note"
              className="mb-2 rounded-xl bg-brand-50 px-3 py-2 text-2xs font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
            >
              Updated to {syncNote.label} — you had moved.
            </p>
          )}
          {unavailable && (
            <p
              role="status"
              data-testid="location-indicator-unavailable"
              className="mb-2 rounded-xl border border-dashed border-edge-2 bg-surface-1 px-3 py-2 text-2xs text-ink-3"
            >
              We don&apos;t know where you are yet. Turn on your location, or type the area
              you want to look around.
            </p>
          )}

          <LocationBar showRadius />

          {children}
        </div>
      )}
    </div>
  );
}
