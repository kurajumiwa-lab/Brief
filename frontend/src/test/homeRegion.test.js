import { describe, expect, it } from "vitest";
import { homeRegion } from "@/lib/homeRegion";
import { REGION_BY_SLUG } from "@/config/regions";

// Ruiru bypass, on the Thika superhighway — the place the defect was seen at.
const RUIRU = { lat: -1.158, lng: 36.947 };

describe("the place Home's 'around you' shelf names", () => {
  it("names the area the search is actually looking at", () => {
    // The device is at Ruiru; the shop is in Kisumu. The feed looks around
    // the device, so the heading must say Nairobi Metro — and not Nyanza.
    const region = homeRegion(
      { ...RUIRU, label: "Ruiru, Kiambu", source: "gps" },
      { physical_location: "Kisumu" },
    );
    expect(region?.slug).toBe(REGION_BY_SLUG["nairobi-metro"].slug);
    expect(region?.name).not.toMatch(/Nyanza/i);
  });

  it("prefers the area someone chose over the address on their shop", () => {
    const region = homeRegion(
      { lat: -1.476, lng: 36.961, label: "Kitengela, Kajiado", source: "manual" },
      { physical_location: "Kisumu" },
    );
    expect(region?.slug).not.toBe("nyanza");
  });

  it("does not name a place when the point has no name to stand behind", () => {
    // A fix the gazetteer could not name. Inventing a region here is how a
    // screen ends up contradicting the results under it.
    expect(homeRegion({ ...RUIRU, label: null, source: "gps" }, { physical_location: "Kisumu" })).toBeNull();
    expect(homeRegion({ ...RUIRU, label: "", source: "gps" }, null)).toBeNull();
  });

  it("falls back to the business address only when there is no point at all", () => {
    expect(homeRegion(null, { physical_location: "Kisumu" })?.slug).toBe("nyanza");
    expect(homeRegion({ source: "unset", lat: null, lng: null, label: null }, { physical_location: "Kisumu" })?.slug)
      .toBe("nyanza");
    expect(homeRegion(null, null)).toBeNull();
  });
});
