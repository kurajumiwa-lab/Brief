import { Suspense, lazy, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import Input from "@/components/ui/Input";
import PlaceField from "@/components/location/PlaceField";
import { geoAPI } from "@/lib/api";

const PinPickerMap = lazy(() => import("@/components/location/PinPickerMap"));

/**
 * WHERE A BUSINESS PAGE IS.
 *
 * Three ways to say it, and they never fight: search for the place and pick
 * it (which fills the parts and the pin), type the parts by hand (which never
 * moves a pin that already exists), or drag the pin to the exact front.
 *
 * The public page shows the area, never the door: the server rounds the pin
 * for everyone but the owner. That is why the map is a tool for choosing, not
 * a map on the page.
 */
export default function PagePlaceFields({ value, onChange }) {
  const [query, setQuery] = useState("");
  const [mapOpen, setMapOpen] = useState(false);
  // Which pin move is the latest, so a late place name cannot rename a newer point.
  const ticket = useRef(0);

  const set = (key) => (event) => onChange({ [key]: event.target.value });
  const hasPin = value.latitude !== null && value.latitude !== undefined
    && value.longitude !== null && value.longitude !== undefined;

  const pick = (place) => {
    setQuery(place.label);
    onChange({
      county: place.county || value.county || "",
      town: place.town || value.town || "",
      estate: place.estate || value.estate || "",
      latitude: place.latitude,
      longitude: place.longitude,
      pin_changed: true,
    });
  };

  const movePin = async ({ latitude, longitude }) => {
    const mine = (ticket.current += 1);
    onChange({ latitude, longitude, pin_changed: true });
    // Naming the new point is best effort: a pin that cannot be named is still a pin.
    try {
      const { data } = await geoAPI.reverse(latitude, longitude);
      if (ticket.current !== mine) return;
      onChange({
        county: data?.county || value.county || "",
        town: data?.town || value.town || "",
        estate: data?.estate || value.estate || "",
      });
    } catch { /* the parts stay as the owner typed them */ }
  };

  return (
    <div className="space-y-3">
      <PlaceField
        label="Find the place"
        value={query}
        onChange={setQuery}
        onPick={pick}
        placeholder="Kondele, Kisumu"
        hint="Pick a result to fill the parts below and set the pin. You can still edit them."
        testId="page-place"
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Input label="County" value={value.county || ""} onChange={set("county")} placeholder="Kisumu" />
        <Input label="Town" value={value.town || ""} onChange={set("town")} placeholder="Kisumu" />
        <Input label="Estate" value={value.estate || ""} onChange={set("estate")} placeholder="Kondele" />
      </div>

      <Input
        label="Address line (optional)"
        value={value.location || ""}
        onChange={set("location")}
        maxLength={240}
        placeholder="Next to Kondele stage"
        hint="How you would say it out loud. Leave it empty to use the parts above."
      />

      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setMapOpen((open) => !open)}
          aria-expanded={mapOpen}
          data-testid="page-pin-toggle"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 dark:text-brand-300"
        >
          <MapPin size={13} aria-hidden="true" />
          {mapOpen ? "Hide the map" : hasPin ? "Move the pin on a map" : "Pin the exact spot on a map"}
        </button>
        {mapOpen && (
          <Suspense fallback={<div className="h-[220px] w-full animate-pulse rounded-xl border border-edge-2 bg-surface-2" />}>
            <PinPickerMap
              center={hasPin ? [value.latitude, value.longitude] : null}
              onMove={movePin}
              testId="page-pin-picker"
            />
          </Suspense>
        )}
        <p className="text-2xs text-ink-4">
          {hasPin
            ? "A pin is set. Customers see how far away the page is, never the exact point."
            : "Without a pin the page still shows its area; it simply cannot say how far away it is."}
        </p>
      </div>
    </div>
  );
}
