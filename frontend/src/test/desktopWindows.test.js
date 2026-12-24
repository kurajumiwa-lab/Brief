import { describe, expect, it } from "vitest";
import { WINDOWS, QUICK_ACTIONS, windowBySlug } from "@/config/windows";

/**
 * THE WINDOWS REGISTRY, ASSERTED.
 *
 * The digital desktop's whole information architecture lives in one file.
 * These invariants are what keep it honest: eight windows, real destinations,
 * one destination appearing once, and every window wearing its own colour
 * identity. If someone adds a ninth window or a placeholder folder, the map
 * fails here rather than on a phone in Kisumu.
 */

const totalShelves = WINDOWS.reduce((sum, win) => sum + win.shelves.length, 0);

describe("the Wasta desktop registry", () => {
  it("has exactly eight windows, each with a title, tagline, icon and colour identity", () => {
    expect(WINDOWS).toHaveLength(8);
    for (const win of WINDOWS) {
      expect(win.slug, `${win.title} has no slug`).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(win.title.length, `${win.slug} title`).toBeGreaterThan(2);
      expect(win.tagline.length, `${win.slug} tagline`).toBeGreaterThan(5);
      expect(win.icon, `${win.slug} icon`).toBeTruthy();
      // One gradient, one wash, one text colour, one chip — the four places a
      // window's identity is allowed to show.
      expect(win.tint, `${win.slug} tint`).toMatch(/^from-\S+ to-\S+$/);
      expect(win.wash, `${win.slug} wash`).toMatch(/^bg-\S+$/);
      expect(win.text, `${win.slug} text`).toMatch(/^text-\S+$/);
      expect(win.chip, `${win.slug} chip`).toMatch(/^bg-\S+ text-\S+$/);
      expect(win.icon).toBeTruthy();
    }
  });

  it("names the eight windows the product map promises", () => {
    expect(WINDOWS.map((win) => win.title)).toEqual([
      "Marketplace",
      "Around You",
      "Work & Earn",
      "My Business",
      "Community",
      "Rewards & Wallet",
      "Wasta Editions",
      "My Wasta",
    ]);
  });

  it("gives every window real folders and a plain-words note", () => {
    for (const win of WINDOWS) {
      expect(win.shelves.length, `${win.slug} has no folders`).toBeGreaterThanOrEqual(5);
      expect(win.note || "", `${win.slug} note`).not.toBe("");
      for (const shelf of win.shelves) {
        expect(shelf.title, `${win.slug} folder title`).toBeTruthy();
        expect(shelf.blurb, `${shelf.title} has no blurb`).toBeTruthy();
        expect(shelf.icon, `${shelf.title} icon`).toBeTruthy();
      }
    }
  });

  it("opens only real destinations — and each destination once", () => {
    const seen = new Set();
    for (const win of WINDOWS) {
      for (const shelf of win.shelves) {
        expect(shelf.to.startsWith("/"), `${win.slug} → ${shelf.title} → ${shelf.to}`).toBe(true);
        expect(seen.has(shelf.to), `duplicate destination ${shelf.to}`).toBe(false);
        seen.add(shelf.to);
      }
    }
    expect(seen.size).toBe(totalShelves);
  });

  it("resolves slugs both ways and refuses to invent a window", () => {
    for (const win of WINDOWS) {
      expect(windowBySlug(win.slug)).toBe(win);
    }
    expect(windowBySlug("not-a-window")).toBe(null);
    expect(windowBySlug("")).toBe(null);
  });

  it("offers three quick actions, all real routes, no repeated key", () => {
    // The declutter (2026-12-24): the Search tile is gone — search lives
    // once, on Explore. The unified home (same day): exactly the three the
    // redesign names. Scan a receipt keeps its door in the Rewards & Wallet
    // window; Inbox lives in the fixed bottom navigation.
    expect(QUICK_ACTIONS).toHaveLength(3);
    expect(QUICK_ACTIONS.some((action) => action.key === "search")).toBe(false);
    expect(QUICK_ACTIONS.some((action) => action.key === "scan")).toBe(false);
    expect(QUICK_ACTIONS.some((action) => action.key === "inbox")).toBe(false);
    const keys = new Set();
    const targets = new Set();
    for (const action of QUICK_ACTIONS) {
      expect(action.label).toBeTruthy();
      expect(action.icon).toBeTruthy();
      expect(action.to.startsWith("/"), `${action.label} → ${action.to}`).toBe(true);
      expect(action.hint).toBeTruthy();
      expect(keys.has(action.key), `repeated key ${action.key}`).toBe(false);
      keys.add(action.key);
      targets.add(action.to);
    }
    expect(targets.size).toBe(QUICK_ACTIONS.length);
  });

  it("keeps the promises the product makes in its window notes", () => {
    // Money, placement and privacy — the three claims that must never drift.
    const notes = WINDOWS.map((win) => win.note).join(" ");
    expect(notes).toMatch(/no money/i);
    expect(notes).toMatch(/paid placement/i);
    expect(notes).toMatch(/Approximate areas/i);
    expect(notes).toMatch(/shop-funded/i);
  });
});
