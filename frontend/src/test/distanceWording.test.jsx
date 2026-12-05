import { describe, it, expect } from "vitest";
import { distanceAway, distanceShort } from "@/lib/distance";
import { leadReason } from "@/components/outside/ContentCard";

// ─────────────────────────────────────────────────────────────────────────────
// How a distance is said, and how precisely.
//
// The server measures every distance to the point it is willing to show. When
// that point is an area, the number is an "about": a figure finer than the
// area itself ("350 m away" beside a ~1 km grid square) reads as a door.
// ─────────────────────────────────────────────────────────────────────────────

describe("a distance to a point that is exactly where it says", () => {
  it("is said to the nearest 50 m below a kilometre, and never as zero", () => {
    expect(distanceAway(0.35)).toBe("350 m away");
    expect(distanceAway(0.02)).toBe("50 m away");
    expect(distanceAway(0)).toBe("50 m away");
  });

  it("is said to a tenth of a kilometre up to 10 km, and to the kilometre after", () => {
    expect(distanceAway(1)).toBe("1.0 km away");
    expect(distanceAway(2.34)).toBe("2.3 km away");
    expect(distanceAway(14.2)).toBe("14 km away");
  });

  it("has a short form for a list row", () => {
    expect(distanceShort(0.4)).toBe("0.4 km");
    expect(distanceShort(14.2)).toBe("14.2 km");
  });
});

describe("a distance to an area", () => {
  it("is never said to the metre", () => {
    expect(distanceAway(0.35, true)).toBe("under 1 km away");
    expect(distanceAway(0.99, true)).toBe("under 1 km away");
    expect(distanceShort(0.4, true)).toBe("under 1 km");
  });

  it("is an 'about', at the same precision the exact form would claim", () => {
    expect(distanceAway(2.34, true)).toBe("about 2.3 km away");
    expect(distanceAway(14.2, true)).toBe("about 14 km away");
    expect(distanceShort(2.1, true)).toBe("about 2.1 km");
    expect(distanceShort(14.2, true)).toBe("about 14 km");
  });
});

describe("a missing distance", () => {
  it("is never invented", () => {
    for (const missing of [null, undefined, NaN, "not a number"]) {
      expect(distanceAway(missing)).toBeNull();
      expect(distanceAway(missing, true)).toBeNull();
      expect(distanceShort(missing)).toBeNull();
      expect(distanceShort(missing, true)).toBeNull();
    }
  });
});

describe("the reason chip on a feed card", () => {
  it("skips a reason that only restates the distance the card already shows", () => {
    expect(leadReason(["About 2.1 km away", "Ends today"])).toBe("Ends today");
    expect(leadReason(["0.4 km away"])).toBeNull();
    expect(leadReason(["About 1.2 km away."])).toBeNull();
  });

  it("keeps a reason that adds something, and survives no reasons at all", () => {
    expect(leadReason(["Matches your interests"])).toBe("Matches your interests");
    expect(leadReason([])).toBeNull();
    expect(leadReason(undefined)).toBeNull();
  });
});
