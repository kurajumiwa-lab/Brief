import { describe, expect, it } from "vitest";
import { isUrgent, nerveRank, urgentFirst } from "@/lib/nerves";

describe("nerves — priority is not flat", () => {
  it("orders reflex above pain above touch above proprioception", () => {
    expect(nerveRank("reflex")).toBeLessThan(nerveRank("pain"));
    expect(nerveRank("pain")).toBeLessThan(nerveRank("touch"));
    expect(nerveRank("touch")).toBeLessThan(nerveRank("proprioception"));
    expect(nerveRank(undefined)).toBe(nerveRank("touch"));
    expect(nerveRank("loud-typo")).toBe(nerveRank("touch"));
  });

  it("sorts urgent-first, newest-first inside each class", () => {
    const rows = [
      { key: "a", nerve: "proprioception", at: "2026-12-17T10:00:00Z" },
      { key: "b", nerve: "touch", at: "2026-12-17T12:00:00Z" },
      { key: "c", nerve: "reflex", at: "2026-12-17T09:00:00Z" },
      { key: "d", nerve: "pain", at: "2026-12-17T08:00:00Z" },
      { key: "e", nerve: "pain", at: "2026-12-17T11:00:00Z" },
    ];
    const ordered = urgentFirst(rows).map((r) => r.key);
    expect(ordered).toEqual(["c", "e", "d", "b", "a"]);
  });

  it("marks only reflex and pain as urgent", () => {
    expect(isUrgent("reflex")).toBe(true);
    expect(isUrgent("pain")).toBe(true);
    expect(isUrgent("touch")).toBe(false);
    expect(isUrgent("proprioception")).toBe(false);
    expect(isUrgent(undefined)).toBe(false);
  });
});
