import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  BROWSE_NAV, CREATE_NAV, CREATE_TYPES, DRAWER_ITEMS, PRIMARY_NAV, SEARCH_SCOPES,
  SECTION_GROUPS, isDrawerActive, isInboxPath, isPrimaryActive, isRegionPath, isYouPath,
} from "@/config/navigation";

/**
 * THE NEW MAP (v5): five destinations, three drawer sections, one identity.
 *
 * The contract these tests pin is smaller than the old one on purpose:
 *
 *   · exactly five tabs, one of which is Create;
 *   · Explore is the only discovery tab, and it absorbs Local network, Mall,
 *     Markets, Map and Browse;
 *   · Inbox absorbs everything waiting on a person;
 *   · Profile absorbs the workspace, the page and the settings;
 *   · the drawer is a short list, never a second copy of the tabs, and Home
 *     office is in it;
 *   · no path ever highlights two tabs.
 */
describe("v5 navigation map", () => {
  it("defines five destinations, with Create as the one prominent action", () => {
    expect(PRIMARY_NAV.map(({ label }) => label)).toEqual([
      "Home", "Explore", "Create", "Inbox", "Profile",
    ]);
    expect(PRIMARY_NAV.map(({ to }) => to)).toEqual([
      "/", "/regions", "/create", "/inbox", "/you",
    ]);
    expect(PRIMARY_NAV.filter(({ action }) => action)).toHaveLength(1);
    expect(PRIMARY_NAV.find(({ action }) => action).label).toBe("Create");
    expect(CREATE_NAV.to).toBe("/create");
    for (const item of PRIMARY_NAV) {
      expect(item.label.length).toBeLessThanOrEqual(8);
      expect(item.icon).toBeTruthy();
    }
  });

  it("cuts the drawer to thirteen rows in the three Wasta 2.0 sections", () => {
    expect(SECTION_GROUPS.map(({ title }) => title)).toEqual([
      "My workspace", "Network", "Account",
    ]);
    expect(DRAWER_ITEMS).toHaveLength(13);
    expect(SECTION_GROUPS.map((g) => g.items.length)).toEqual([6, 4, 3]);

    // The workspace is first because it is what the business owns.
    const workspace = SECTION_GROUPS[0].items;
    expect(workspace[0].label).toBe("Business overview");
    expect(workspace[0].to).toBe("/workspace");
    for (const item of DRAWER_ITEMS) {
      expect(item.icon, `${item.label} has no icon`).toBeTruthy();
      expect(item.to.startsWith("/"), `${item.label} → ${item.to}`).toBe(true);
    }
  });

  it("keeps activity, history and what is available on three different modules", () => {
    const byLabel = Object.fromEntries(DRAWER_ITEMS.map((item) => [item.label, item.to]));
    // "Orders & trades" is the live work, "Records & receipts" is the ledger,
    // "Offers & inventory" is the shelf. One nav row each, three routes.
    expect(byLabel["Orders & trades"]).toBe("/orders");
    expect(byLabel["Records & receipts"]).toBe("/orders/records");
    expect(byLabel["Offers & inventory"]).toBe("/stock");
    expect(new Set(["Orders & trades", "Records & receipts", "Offers & inventory"].map((l) => byLabel[l])).size).toBe(3);
  });

  it("never repeats a primary destination in the drawer, except the one it names", () => {
    const drawer = DRAWER_ITEMS.map((item) => item.to);
    for (const tab of PRIMARY_NAV) {
      if (tab.to === "/regions") continue; // "Markets & regions", labelled as Explore
      expect(drawer, `drawer repeats the ${tab.label} tab`).not.toContain(tab.to);
    }
    // The Explore row is honest about being the same screen as the tab.
    const regions = DRAWER_ITEMS.find((item) => item.to === "/regions");
    expect(regions.label).toBe("Markets & regions");
    expect(regions.tab).toBe("Explore");
  });

  it("highlights exactly one drawer row per screen", () => {
    const lit = (path) => DRAWER_ITEMS.filter((item) => isDrawerActive(path, item.to)).map((i) => i.label);

    expect(lit("/workspace")).toEqual(["Business overview"]);
    expect(lit("/stock")).toEqual(["Offers & inventory"]);
    expect(lit("/calendar")).toEqual(["Calendar"]);
    expect(lit("/more")).toEqual(["Settings"]);
    expect(lit("/regions")).toEqual(["Markets & regions"]);

    // The defect this exists to prevent: `/orders` is a prefix of
    // `/orders/records`, and both rows used to light up on the ledger.
    expect(lit("/orders")).toEqual(["Orders & trades"]);
    expect(lit("/orders/records")).toEqual(["Records & receipts"]);
    // A single trade is still the Orders row, not the ledger.
    expect(lit("/orders/abc-123")).toEqual(["Orders & trades"]);

    // The two legal rows never claim the page without their hash.
    expect(lit("/legal")).toEqual([]);
    for (const path of ["/", "/you", "/inbox", "/create", "/groups", "/learn", "/events"]) {
      expect(lit(path).length, `${path} lights ${lit(path).join(", ")}`).toBeLessThanOrEqual(1);
    }
  });

  it("absorbs every discovery surface into Regions — including the retired markets", () => {
    for (const path of [
      "/regions", "/regions/nyanza", "/explore", "/browse", "/network",
      "/nearby/food", "/map", "/markets", "/markets/ki-1", "/mall", "/news",
      "/search/goods", "/listing/item-7", "/place/p-1", "/feed", "/events",
      "/groups", "/lists",
    ]) {
      expect(isRegionPath(path), path).toBe(true);
    }
    expect(isRegionPath("/orders")).toBe(false);
    // The old areas still answer to their old helpers.
    expect(isPrimaryActive(PRIMARY_NAV[1], "/network")).toBe(true);
	expect(isPrimaryActive(PRIMARY_NAV[1], "/markets")).toBe(true);
  });

  it("absorbs Work, Mail, chat and the bell into Inbox", () => {
    for (const path of ["/inbox", "/activity", "/work", "/orders", "/chat", "/tasks", "/locks", "/tools", "/mail"]) {
      expect(isInboxPath(path), path).toBe(true);
      expect(isPrimaryActive(PRIMARY_NAV[3], path), path).toBe(true);
    }
    expect(isInboxPath("/regions")).toBe(false);
  });

  it("keeps the page, the workspace and the long tail under You", () => {
    for (const path of ["/you", "/you/page", "/you/identity", "/you/rank", "/me", "/stock",
      "/analytics", "/pos", "/passport", "/growth", "/enterprise", "/office", "/more",
      "/creator-hub", "/grabhub", "/campaigns"]) {
      expect(isYouPath(path), path).toBe(true);
      expect(isPrimaryActive(PRIMARY_NAV[4], path), path).toBe(true);
    }
    expect(isPrimaryActive(PRIMARY_NAV[4], "/@mama_mboga", "mama_mboga")).toBe(true);
    expect(isPrimaryActive(PRIMARY_NAV[4], "/@another_vendor", "mama_mboga")).toBe(false);
  });

  it("never highlights two tabs for the same path", () => {
    const paths = ["/", "/home", "/regions", "/regions/nyanza", "/create", "/inbox", "/you",
      "/work", "/orders", "/chat", "/stock", "/office", "/more", "/map", "/@someone"];
    for (const path of paths) {
      const active = PRIMARY_NAV.filter((item) => isPrimaryActive(item, path, "mama_mboga"));
      expect(active.length, `${path} → ${active.map((a) => a.label).join(",")}`).toBeLessThanOrEqual(1);
    }
  });

  it("retires markets from the browse rail and from search", () => {
    expect(BROWSE_NAV.map(({ label }) => label)).not.toContain("Markets");
    expect(SEARCH_SCOPES.map(({ value }) => value)).not.toContain("markets");
    expect(SEARCH_SCOPES.find((scope) => scope.value === "vendors").to("rice")).toBe("/regions?search=rice");
    // The header scopes feed the same discovery screen as the category tiles.
    expect(SEARCH_SCOPES.find((scope) => scope.value === "stock").to("rice"))
      .toBe("/regions?filter=goods&search=rice");
    expect(SEARCH_SCOPES.find((scope) => scope.value === "services").to("rice"))
      .toBe("/regions?filter=services&search=rice");
  });

  it("pins /markets and /mall to a redirect, so old links still land", () => {
    const app = fs.readFileSync(path.resolve("src/App.jsx"), "utf8");
    expect(app).toContain('path="/markets" element={<Navigate to="/regions" replace />}');
    expect(app).toContain('path="/mall" element={<Navigate to="/regions" replace />}');
    expect(app).toContain('path="/explore" element={<Navigate to="/regions" replace />}');
  });

  it("keeps the six creation types behind the one Create tab", () => {
    expect(CREATE_TYPES.map(({ value }) => value).sort()).toEqual(
      ["collection", "community", "event", "listing", "opportunity", "post"],
    );
  });
});
