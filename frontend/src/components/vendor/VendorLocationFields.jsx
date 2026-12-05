import Input from "@/components/ui/Input";
import PlaceField from "@/components/location/PlaceField";

/**
 * WHERE A BUSINESS IS — county, town, estate, pin, and how far it serves.
 *
 * The parts are what customers search by and what a card can say without a
 * pin. The pin is set by picking a place, never by typing: a county typed by
 * hand must not move a pin that already exists. How far the business serves is
 * shown on its cards; it never widens the radius a customer chose.
 *
 * The state lives with the drawer. This component owns none of it: it renders
 * `value` and reports every change through `onChange(patch)`.
 */

export const emptyVendorLocation = (vendor = {}) => ({
  place_query: "",
  county: vendor.county || "",
  town: vendor.town || "",
  estate: vendor.estate || "",
  service_radius_km: vendor.service_radius_km ?? "",
  physical_location: vendor.physical_location || "",
  // Only sent when the person picks a place in this drawer.
  pin_lat: vendor.geo_lat ?? null,
  pin_lng: vendor.geo_lng ?? null,
  pin_changed: false,
});

/**
 * What the profile save sends for "where you are".
 *
 * An empty string clears a field — `null` would mean "leave it alone" — and a
 * radius of 0 says "I have not said how far I serve". The pin travels only
 * when it was chosen here, and always as a pair.
 */
export function vendorLocationPayload(form = {}) {
  return {
    physical_location: (form.physical_location || "").trim(),
    county: (form.county || "").trim(),
    town: (form.town || "").trim(),
    estate: (form.estate || "").trim(),
    service_radius_km: Number(form.service_radius_km) || 0,
    ...(form.pin_changed ? { geo_lat: form.pin_lat, geo_lng: form.pin_lng } : {}),
  };
}

export default function VendorLocationFields({ value, onChange }) {
  const set = (key) => (event) => onChange({ [key]: event.target.value });

  return (
    <div className="space-y-3 rounded-xl border border-edge-1 bg-surface-0 p-3">
      <div>
        <h3 className="text-xs font-bold text-ink-1">Where you are</h3>
        <p className="text-2xs text-ink-4">
          Customers search by county, town and estate. Your exact pin is never shown unless you
          turn that on in your location settings.
        </p>
      </div>

      <PlaceField
        label="Find your place"
        value={value.place_query || ""}
        onChange={(text) => onChange({ place_query: text })}
        onPick={(place) => onChange({
          place_query: place.label,
          county: place.county || value.county || "",
          town: place.town || value.town || "",
          estate: place.estate || value.estate || "",
          pin_lat: place.latitude,
          pin_lng: place.longitude,
          pin_changed: true,
        })}
        placeholder="Kondele, Kisumu"
        hint="Pick a result to fill the parts below and set your pin. You can still edit them."
        testId="business-place"
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Input label="County" value={value.county || ""} onChange={set("county")} placeholder="Kisumu" />
        <Input label="Town" value={value.town || ""} onChange={set("town")} placeholder="Kisumu" />
        <Input label="Estate" value={value.estate || ""} onChange={set("estate")} placeholder="Kondele" />
      </div>

      <Input
        label="How far do you serve? (km)"
        type="number"
        min="0"
        max="200"
        step="0.5"
        value={value.service_radius_km ?? ""}
        onChange={set("service_radius_km")}
        placeholder="0"
        hint="From your pin. Shown on your cards as “serves within X km”. 0 leaves it unset."
      />

      <Input
        label="Address line (optional)"
        value={value.physical_location || ""}
        onChange={set("physical_location")}
        placeholder="Next to Kondele stage"
        hint="How you would say it out loud. Leave it empty to use the parts above."
      />
    </div>
  );
}
