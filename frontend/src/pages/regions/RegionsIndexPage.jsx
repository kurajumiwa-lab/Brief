import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import RegionsView from "@/components/regions/RegionsView";
import LocationBar from "@/components/outside/LocationBar";
import { REGIONS, regionFromPlace } from "@/config/regions";

/**
 * The region directory. Discovery itself is the feed at /regions; this is the
 * list behind its knob, kept at one address so "All regions" is linkable.
 *
 * The country filter and the search are URL state, so a link to "Uganda" or to
 * "Kisumu" can be shared and the back button restores the list.
 */
export default function RegionsIndexPage() {
  const [params, setParams] = useSearchParams();
  const country = params.get("country") || "";
  const initialSearch = params.get("q") || params.get("search") || "";
  const [search, setSearch] = useState(initialSearch);

  function update(patch) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  }

  const regions = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return REGIONS;
    const byPlace = regionFromPlace(needle);
    return REGIONS.filter((region) => {
      if (region === byPlace) return true;
      return [region.name, region.hub, region.summary, ...region.knownFor, ...region.aliases]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [search]);

  return (
    <div className="space-y-4">
      {/* THE DISCREET DOOR FOR MANUAL LOCATION (2026-12-24 declutter): the
          visible selector is gone from Explore — location is ambient there —
          but a person must still be able to say where they are. This is that
          place: "All regions" from Explore, then set your area — GPS, a
          typed area, or the radius. */}
      <section
        data-testid="regions-manual-location"
        aria-label="Set your area"
        className="rounded-xl border border-edge-1 bg-surface-1 p-3"
      >
        <h2 className="text-2xs font-bold uppercase tracking-[0.14em] text-ink-4">Your area</h2>
        <p className="mt-1 text-2xs text-ink-3">
          Wasta follows your location in the background. To set it yourself — or if your
          device cannot share it — do it here.
        </p>
        <LocationBar showRadius className="mt-2" />
      </section>
      <RegionsView
      country={country}
      onCountry={(code) => update({ country: code })}
      regions={regions}
      search={search}
      onSearch={(value) => {
        setSearch(value);
        update({ q: value });
      }}
      />
    </div>
  );
}
