import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Crosshair, ExternalLink, Link2, MapPin, SlidersHorizontal, X } from "lucide-react";
import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select";
import { toast } from "@/components/ui/Toast";
import PlaceField from "@/components/location/PlaceField";

// Leaflet is ~150 kB and this bar is on Explore and Home. The map is fetched
// only when someone opens it, so the pin costs nothing until it is used.
const PinPickerMap = lazy(() => import("@/components/location/PinPickerMap"));
import { geoAPI } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  LAYERS, RADII, deviceFix, locationExplain, locationLabel, selectedArea, useOutsideStore,
} from "@/stores/outsideStore";
import { parsePin } from "@/lib/geoPin";
import { googleMapsSearch } from "@/lib/mapsLinks";

/**
 * THE LOCATION BAR — the one control that decides what "around you" means.
 *
 * Four things it has to get right:
 *
 *   · It always says WHERE it thinks you are looking and WHY. A point that
 *     came from your business address is labelled as such, so the app never
 *     quietly shows you your shop's neighbourhood and calls it your home.
 *   · WHERE YOU ARE and WHERE YOU ARE LOOKING are two different things. The
 *     device fix is recorded when you ask for it and is shown here, but it
 *     never moves the search on its own — "Look around there" does that, and
 *     only because you pressed it. Someone in Nairobi CBD can look around
 *     Kitengela all day.
 *   · Denying GPS is a normal path, not a dead end. The place field offers a
 *     list to choose from — counties and towns from the offline list, streets
 *     and landmarks from OpenStreetMap — and a pasted Google/WhatsApp pin is
 *     read locally. The pin can also be dragged. Nothing about Outside
 *     requires a location permission.
 *   · The radius is a filter, not a wall. Widening it adds content; it never
 *     hides unlocated content, which is enforced on the server.
 *
 * The permission itself is asked for from the store (`searchFromDevice`), so
 * the three outcomes — granted, declined, unavailable — are classified in one
 * place and every screen tells the same story about them. A refusal is
 * reported here; it is never answered with a substitute location.
 */

const samePoint = (a, b) =>
  Boolean(a && b) && Math.abs(a.lat - b.lat) < 0.0005 && Math.abs(a.lng - b.lng) < 0.0005;

/** Map links that hide the coordinates until someone opens them. */
const SHORT_MAP_LINK = /(?:maps\.app\.goo\.gl|goo\.gl\/maps)/i;

export default function LocationBar({ className, showRadius = true }) {
  const location = useOutsideStore((s) => s.location);
  const loadLocation = useOutsideStore((s) => s.loadLocation);
  const setLocation = useOutsideStore((s) => s.setLocation);
  const selectArea = useOutsideStore((s) => s.selectArea);
  const searchFromDevice = useOutsideStore((s) => s.searchFromDevice);
  const status = useOutsideStore((s) => s.locationStatus);

  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState("");
  const [locating, setLocating] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  // Which pin move is the latest, so a late place name cannot rename a newer point.
  const pinTicket = useRef(0);

  const selected = selectedArea(location);
  const device = deviceFix(location);

  useEffect(() => {
    if (!location) loadLocation();
  }, [location, loadLocation]);

  useEffect(() => {
    if (location?.label) setLabel(location.label);
  }, [location?.label]);

  const announce = (saved, message) => {
    if (saved) {
      setEditing(false);
      toast.success(message);
    } else {
      toast.error("Couldn't save that. Try again.");
    }
  };

  /**
   * Ask for GPS only when the person asks for it, and degrade to the place
   * field when it is refused. The permission prompt is a cost, so it is never
   * spent on first paint. A granted fix becomes the search location here
   * because the button says "Use my location", not because the device spoke.
   */
  const useMyLocation = async () => {
    setLocating(true);
    const result = await searchFromDevice();
    setLocating(false);
    if (result.ok) {
      toast.success("Showing what's around you.");
      return;
    }
    if (result.reason === "denied") {
      toast.error("Location permission declined — type your area instead.");
    } else if (result.reason === "unavailable") {
      toast.error("This browser can't share a location — type your area instead.");
    } else {
      toast.error("Couldn't save that location. Try typing your area.");
    }
  };

  /** The recorded device fix, put into the search without asking again. */
  const lookAroundDevice = async () => {
    if (!device) return;
    setLocating(true);
    const saved = await selectArea({
      latitude: device.lat, longitude: device.lng, label: device.label, source: "gps",
    });
    setLocating(false);
    announce(saved, "Looking around where you are.");
  };

  const choosePlace = async (place) => {
    setLocating(true);
    const saved = await selectArea({
      latitude: place.latitude, longitude: place.longitude, label: place.label, source: "manual",
    });
    setLocating(false);
    if (saved) setLabel(place.label);
    announce(saved, `Looking around ${place.label}.`);
  };

  /**
   * A pin dropped or dragged on the map.
   *
   * The point is saved first, under an honest name, and the readable one
   * follows when the geocoder answers. A geocoder that is slow or unreachable
   * must never be the reason a pin does not stick.
   */
  const movePin = async ({ latitude, longitude }) => {
    const ticket = (pinTicket.current += 1);
    setLocating(true);
    const saved = await selectArea({
      latitude, longitude, label: "Dropped pin", source: "manual",
    });
    setLocating(false);
    if (!saved) {
      toast.error("Couldn't save that point. Try again.");
      return;
    }
    setLabel("Dropped pin");
    toast.success("Looking around that point.");
    try {
      const { data } = await geoAPI.reverse(latitude, longitude);
      // A name that arrives after the pin has moved again belongs to the old
      // point, so it is dropped.
      if (data?.label && pinTicket.current === ticket) {
        await setLocation({ selected_label: data.label });
        setLabel(data.label);
      }
    } catch { /* "Dropped pin" is an honest name */ }
  };

  /** Enter with nothing highlighted, or the Save button. */
  const saveTyped = async () => {
    const text = label.trim();
    if (!text) {
      toast.error("Type a neighbourhood, town or venue.");
      return;
    }
    const pin = parsePin(text);
    if (pin) {
      setLocating(true);
      const saved = await selectArea({
        latitude: pin.lat, longitude: pin.lng, label: "Pasted pin", source: "manual",
      });
      setLocating(false);
      announce(saved, "Pinned that map link.");
      return;
    }
    if (SHORT_MAP_LINK.test(text)) {
      // Asking the place search to geocode a short link would answer "we
      // couldn't find that place", which is not the problem. Say what is.
      toast.error("A shortened map link hides its coordinates. Open it, then copy the full link or the two numbers.");
      return;
    }
    setLocating(true);
    try {
      const { data } = await geoAPI.geocode(text);
      const saved = await selectArea({
        latitude: data.lat, longitude: data.lng, label: text, source: "manual",
      });
      setLocating(false);
      announce(saved, `Looking around ${text}.`);
    } catch (err) {
      setLocating(false);
      // "We couldn't find it" and "we couldn't look" are different problems,
      // and only one of them is fixed by typing the name differently.
      const unreachable = !err?.response || err.response.status >= 500;
      toast.error(unreachable
        ? "We couldn't reach the place search. Choose a county or town from the list, or paste a map pin."
        : "We couldn't find that place. Try “Kondele, Kisumu”.");
    }
  };

  // The point the results are looking from, for the hand-off to Google Maps.
  const searchPoint = location?.lat != null && location?.lng != null
    ? { lat: location.lat, lng: location.lng }
    : null;
  const mapsHref = googleMapsSearch(searchPoint);

  /** The same hand-off, for pasting into a chat. */
  const copyMapLink = async () => {
    if (!mapsHref) return;
    try {
      await navigator.clipboard.writeText(mapsHref);
      toast.success("Map link copied.");
    } catch {
      toast.error("Couldn't copy the link. Open the map and copy its address instead.");
    }
  };

  return (
    <section
      aria-label="Your location"
      data-testid="location-bar"
      // `min-w-0 max-w-full` is what stops a long hint or a nowrap button from
      // making the panel — and the page around it — wider than the screen.
      className={cn("soft-card w-full min-w-0 max-w-full rounded-card bg-surface-1 p-3 sm:p-4", className)}
    >
      <div className="flex items-start gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
          <MapPin size={16} aria-hidden="true" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-snug text-ink-1 break-words" data-testid="location-label">
            {locationLabel(location)}
          </p>
          <p className="mt-0.5 text-2xs leading-snug text-ink-4 break-words">{locationExplain(location)}</p>
        </div>

        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-edge-2 px-3 text-xs font-semibold text-ink-2 transition-colors hover:bg-surface-2"
        >
          <SlidersHorizontal size={14} aria-hidden="true" />
          {editing ? "Close" : "Options"}
        </button>
      </div>

      {showRadius && (
        // Three equal columns rather than three pills that wrap: "how wide" is
        // one choice out of three, and it should look like one.
        <div className="mt-3 grid grid-cols-3 gap-1.5" role="group" aria-label="Discovery radius">
          {RADII.map((option) => {
            const active = Math.round(location?.radius_km ?? 15) === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                title={option.hint}
                onClick={() => setLocation({ search_radius_km: option.value })}
                data-testid={`radius-${option.value}`}
                className={cn(
                  "flex h-11 min-w-0 flex-col items-center justify-center rounded-xl border px-1 text-2xs font-semibold leading-tight transition-colors",
                  active
                    ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                    : "border-edge-2 text-ink-3 hover:border-ink-4 hover:text-ink-1",
                )}
              >
                <span className="truncate">{option.label}</span>
                <span className="tabular-nums opacity-70">{option.value} km</span>
              </button>
            );
          })}
        </div>
      )}

      {/* The place field and the device button are ALWAYS here. A person who
          refuses the permission must not have to hunt for the alternative.
          On a phone the two actions share the row under the field; on a wider
          screen they sit beside it. */}
      <div className="mt-3 space-y-2 border-t border-edge-1 pt-3">
        <PlaceField
          label="Your area"
          className="w-full min-w-0"
          value={label}
          onChange={setLabel}
          onPick={choosePlace}
          onEnterText={saveTyped}
          placeholder="Kondele, Kisumu or paste a map pin"
          hint="A county, town, estate, street, landmark — or a Google/WhatsApp map link."
          testId="location-input"
        />
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button onClick={saveTyped} loading={locating} disabled={locating} className="w-full sm:w-auto">
            Save
          </Button>
          <Button
            variant="secondary"
            icon={Crosshair}
            onClick={useMyLocation}
            loading={locating}
            className="w-full sm:w-auto"
          >
            Use my location
          </Button>
        </div>
      </div>

      {/* Where the device says you are — and the one press that makes it the
          search. Until then it changes nothing about what you see. */}
      {device && (
        <p className="mt-2 text-2xs leading-snug text-ink-4 break-words" data-testid="device-fix">
          Your device puts you {device.label ? `in ${device.label}` : "somewhere"}
          {device.accuracy_m ? ` (±${device.accuracy_m} m)` : ""}.{" "}
          {samePoint(device, selected) ? (
            <span>That is the area you are looking around.</span>
          ) : (
            <button
              type="button"
              onClick={lookAroundDevice}
              disabled={locating}
              className="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800 dark:text-brand-300"
            >
              Look around there
            </button>
          )}
        </p>
      )}

      {/* Wasta is not a navigation app. This is the whole hand-off: the point
          the results are looking from, opened in the map the person already
          uses. No embed, no key, nothing loaded until they tap it. */}
      {mapsHref && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-ink-4">
          <a
            href={mapsHref}
            target="_blank"
            rel="noreferrer"
            data-testid="location-open-maps"
            className="inline-flex items-center gap-1 font-semibold text-ink-3 underline underline-offset-2 hover:text-ink-1"
          >
            Open this area in Google Maps <ExternalLink size={11} aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={copyMapLink}
            data-testid="location-copy-maps"
            className="inline-flex items-center gap-1 font-semibold text-ink-3 underline underline-offset-2 hover:text-ink-1"
          >
            <Link2 size={11} aria-hidden="true" /> Copy link
          </button>
        </div>
      )}

      {status === "denied" && (
        <p role="status" data-testid="location-denied" className="mt-2 text-2xs font-semibold text-accent-700">
          Location permission declined — type your area instead.
        </p>
      )}
      {status === "unavailable" && (
        <p role="status" data-testid="location-unavailable" className="mt-2 text-2xs font-semibold text-accent-700">
          This device can&apos;t share a location — type your area instead.
        </p>
      )}
      {status === "error" && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-2xs font-medium text-danger">
          <X size={12} aria-hidden="true" />
          That didn&apos;t save. Your previous area is still in use.
        </p>
      )}

      {editing && (
        <div className="mt-3 space-y-3 border-t border-edge-1 pt-3">
          <div>
            <button
              type="button"
              onClick={() => setPinOpen((v) => !v)}
              aria-expanded={pinOpen}
              data-testid="pin-toggle"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-edge-2 px-3 text-2xs font-semibold text-ink-2 transition-colors hover:bg-surface-2"
            >
              <MapPin size={13} aria-hidden="true" />
              {pinOpen ? "Hide the map" : "Move the pin"}
            </button>
            <p className="mt-1 text-2xs text-ink-4">
              A town name lands in the middle of town. Drag the pin, or tap the map, to search from
              the exact spot.
            </p>
            {pinOpen && (
              <div className="mt-2 space-y-1.5">
                <Suspense
                  fallback={<div className="h-[220px] w-full animate-pulse rounded-xl border border-edge-2 bg-surface-2" />}
                >
                  <PinPickerMap
                    center={selected ? [selected.lat, selected.lng] : device ? [device.lat, device.lng] : null}
                    onMove={movePin}
                  />
                </Suspense>
                <p className="text-2xs text-ink-4" data-testid="pin-hint">
                  {locating ? "Saving that point…" : "Drag the pin or tap the map to choose the search point."}
                </p>
              </div>
            )}
          </div>

          <Select
            label="How wide should we look?"
            options={LAYERS}
            value={location?.layer || "town"}
            onChange={(e) => setLocation({ layer: e.target.value })}
            hint="A party is nearby. A specialist contractor serves a whole town. A trip draws people from further out."
          />

          <label className="flex min-h-tap cursor-pointer items-start gap-2.5 text-xs text-ink-3">
            <input
              type="checkbox"
              checked={Boolean(location?.share_location)}
              onChange={(e) => setLocation({ share_location: e.target.checked })}
              className="mt-0.5 h-4 w-4 rounded border-edge-2 text-brand-600 focus:ring-brand-500"
            />
            <span>
              Show me on the nearby shelf.
              <span className="block text-2xs text-ink-4">
                Off by default. Even on, we show your area — never your exact pin.
              </span>
            </span>
          </label>
        </div>
      )}
    </section>
  );
}
