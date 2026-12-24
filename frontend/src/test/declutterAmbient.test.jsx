/**
 * THE DECLUTTER, 2026-12-24 — "remove the visible location selector, not the
 * location functionality."
 *
 * The person marked up the live app: the Home banner/date/location pill/big
 * search, the duplicated Search shortcut, and the whole Explore location
 * shelf had to go. The promise made back to them was that the location
 * intelligence stays in the code — ambient, permission-based, discreet.
 *
 * This file pins the promises that survive the removal:
 *
 *   · Explore still loads the location on mount — with NO visible control.
 *   · Explore opens on the title, then IMMEDIATELY the search and the
 *     category filters; the status row follows them.
 *   · The manual door exists, discreetly, on the All regions screen.
 *   · A denied or missing GPS never invents a town.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

vi.setConfig({ testTimeout: 20000 });

const ok = (data) => Promise.resolve({ data });

const LOCATION = {
  lat: -0.095, lng: 34.77, label: "Kondele, Kisumu", radius_km: 15,
  layer: "town", source: "gps", interests: [], share_location: false,
  explainable: true,
};

const mocks = vi.hoisted(() => ({
  feed: vi.fn(),
  location: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  statusesAPI: {
    feed: vi.fn(() => ok({
      groups: [{
        vendor: { id: "v1", handle: "amina-bakery", business_name: "Amina Bakery" },
        unseen: true,
        statuses: [{ id: "s1", body: "Fresh bread at 12.30", created_at: "2026-12-24T09:00:00Z" }],
      }],
    })),
    shop: vi.fn(() => ok({ statuses: [] })),
  },
  shopReviewsAPI: {
    read: vi.fn(() => ok(null)),
    byHandle: vi.fn(() => ok(null)),
  },
  outsideAPI: {
    shelves: vi.fn(() => ok({ shelves: [], scopes: {}, content_types: [], create_path: "/create", location: null })),
    feed: mocks.feed,
    search: mocks.feed,
    location: mocks.location,
    setLocation: vi.fn(() => ok(LOCATION)),
    react: vi.fn(() => ok({ ok: true })),
    unreact: vi.fn(() => ok({ ok: true })),
    activity: vi.fn(() => ok({ groups: [], counts: {} })),
  },
  marketsAPI: { around: vi.fn(() => ok({ markets: [] })), list: vi.fn(() => ok({ markets: [] })) },
  businessPagesAPI: { discover: vi.fn(() => ok({ pages: [], total: 0, categories: [], tags: [], niches: [] })) },
  serviceProviderAPI: { list: vi.fn(() => ok({ providers: [], count: 0, total: 0, limit: 24, filters: {}, note: "" })) },
  spottedDealAPI: { list: vi.fn(() => ok([])) },
  geoAPI: { geocode: vi.fn(() => ok({ lat: -0.095, lng: 34.77 })) },
  apiError: (_e, fallback) => fallback,
}));

beforeEach(() => {
  mocks.feed.mockReset().mockImplementation(() =>
    ok({ items: [], next_cursor: null, center: {}, location: null }));
  mocks.location.mockReset().mockImplementation(() => ok(LOCATION));
  try { localStorage.clear(); } catch { /* no storage in this env */ }
});

const renderExplore = async (path = "/explore") => {
  const { default: ExplorePage } = await import("@/pages/explore/ExplorePage");
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path="*" element={<ExplorePage />} /></Routes>
    </MemoryRouter>,
  );
};

describe("the declutter keeps location working, invisibly", () => {
  it("loads the device location on mount without showing a single location control", async () => {
    const { useOutsideStore } = await import("@/stores/outsideStore");
    useOutsideStore.setState({ location: null, locationStatus: "idle", deviceSync: "done" });

    await renderExplore();
    await screen.findByTestId("discover-masthead");

    // THE PROMISE: the visible selector is gone, the functionality is not.
    // The screen itself asks for the location — no pill pressed, no button.
    await waitFor(() => expect(mocks.location).toHaveBeenCalled());
    expect(screen.queryByTestId("location-indicator")).not.toBeInTheDocument();
    expect(screen.queryByTestId("location-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("region-picker")).not.toBeInTheDocument();
    expect(screen.queryByTestId("regions-scope-label")).not.toBeInTheDocument();
  });

  it("starts with the title, then immediately the search and category filters", async () => {
    await renderExplore();
    const masthead = await screen.findByTestId("discover-masthead");
    const toolbar = screen.getByTestId("discover-toolbar");
    const categories = screen.getByTestId("explore-categories");
    const status = await screen.findByTestId("status-carousel");

    const after = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    // The person's own order: title → search → categories → then the status row.
    expect(after(masthead, toolbar)).toBeTruthy();
    expect(after(toolbar, categories)).toBeTruthy();
    expect(after(categories, status)).toBeTruthy();
  });

  it("never invents a town when the device cannot provide one", async () => {
    const { useOutsideStore } = await import("@/stores/outsideStore");
    mocks.location.mockRejectedValue(new Error("no location"));
    useOutsideStore.setState({ location: null, locationStatus: "idle", deviceSync: "done" });

    await renderExplore();
    const masthead = await screen.findByTestId("discover-masthead");
    // GPS unavailable → general results, and no place name anywhere.
    await waitFor(() => expect(mocks.feed).toHaveBeenCalled());
    expect(masthead).not.toHaveTextContent(/Nairobi|Kisumu|Kisii|unavailable/i);
  });

  it("keeps the manual door on the All regions screen, discreet and complete", async () => {
    const { default: RegionsIndexPage } = await import("@/pages/regions/RegionsIndexPage");
    render(
      <MemoryRouter initialEntries={["/regions/all"]}>
        <Routes><Route path="*" element={<RegionsIndexPage />} /></Routes>
      </MemoryRouter>,
    );
    // Manual area selection still works: GPS, a typed area, the radius —
    // behind "All regions", never on the Explore glass.
    expect(await screen.findByTestId("regions-manual-location")).toBeInTheDocument();
    expect(screen.getByTestId("location-input")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /use my location/i })).toBeInTheDocument();
  });
});
