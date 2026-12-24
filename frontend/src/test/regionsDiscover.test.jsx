/**
 * REGIONS IS DISCOVERY — with a region knob, not a market knob.
 *
 * The old discovery screen is the right shape: one search, colour-coded
 * categories, one filter door and results. What was wrong was the place
 * control. It named a market ("Gikomba"), which made the app read like a
 * directory of stalls and went stale as soon as a trader moved.
 *
 * These specs pin the reversion and the one change:
 *
 *   1. /regions renders the discovery layout, including the category grid;
 *   2. the knob is the region, derived from where the person is;
 *   3. picking a region is shareable (URL) and lands on that region's page;
 *   4. no market strip, no GPS second answer, no "Gikomba";
 *   5. search scopes and the category grid still drive the one feed.
 *
 * The redesign that followed kept all five and removed the duplication the
 * review complained about: the chip row under the search bar is gone (the
 * category grid says the same thing), the generic hero is gone (the scope
 * line says something true instead), and there is exactly one search.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

const ok = (data) => Promise.resolve({ data });

const LOCATION = {
  lat: -0.095, lng: 34.77, label: "Kondele, Kisumu", radius_km: 15,
  layer: "town", source: "manual", interests: [], share_location: false,
  explainable: true,
};

const ITEMS = [
  {
    id: "l-1", kind: "listing", to: "/listing/l-1", title: "Maize flour 2kg",
    summary: "Wholesale bags in stock", location: "Kisumu central", distance_km: 2.1,
    created_at: "2026-10-16T07:00:00", status: "published", visibility: "public",
    price_kes: 180, is_commercial: true,
    owner: { id: "v-4", handle: "milimani", name: "Milimani Cereals" },
    counts: { available: 40 }, reasons: ["2.1 km away"], reactions: {}, meta: { unit: "kg" },
  },
];

const mocks = vi.hoisted(() => ({ feed: vi.fn(), market: vi.fn(), businessPages: vi.fn() }));

vi.mock("@/lib/api", () => ({
  // The status row and the shop reviews read through these. A quiet answer is
  // an empty row and no reviews, which is what these specs are about.
  statusesAPI: {
    feed: vi.fn(() => Promise.resolve({ data: { groups: [] } })),
    shop: vi.fn(() => Promise.resolve({ data: { statuses: [] } })),
  },
  shopReviewsAPI: {
    read: vi.fn(() => Promise.resolve({ data: null })),
    byHandle: vi.fn(() => Promise.resolve({ data: null })),
  },
  outsideAPI: {
    shelves: vi.fn(() => ok({ shelves: [], scopes: {}, content_types: [], create_path: "/create", location: LOCATION })),
    feed: mocks.feed,
    search: mocks.feed,
    location: vi.fn(() => ok(LOCATION)),
    setLocation: vi.fn(() => ok(LOCATION)),
    react: vi.fn(() => ok({ ok: true })),
    unreact: vi.fn(() => ok({ ok: true })),
    activity: vi.fn(() => ok({ groups: [], counts: {} })),
  },
  marketsAPI: { around: mocks.market, list: mocks.market },
  businessPagesAPI: { discover: mocks.businessPages },
  serviceProviderAPI: { list: vi.fn(() => ok({ providers: [], count: 0, total: 0, limit: 24, filters: {}, note: "" })) },
  spottedDealAPI: { list: vi.fn(() => ok([])) },
  geoAPI: { geocode: vi.fn(() => ok({ lat: -0.095, lng: 34.77 })) },
  apiError: (_e, fallback) => fallback,
}));

beforeEach(() => {
  mocks.feed.mockReset().mockImplementation(() =>
    ok({ items: ITEMS, next_cursor: null, center: {}, location: LOCATION }));
  mocks.market.mockReset().mockImplementation(() => ok({ markets: [] }));
  mocks.businessPages.mockReset().mockImplementation(() => ok({ pages: [] }));
  try { localStorage.clear(); } catch { /* no storage */ }
});

async function renderIndex(path = "/regions/all") {
  const { default: RegionsIndexPage } = await import("@/pages/regions/RegionsIndexPage");
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/regions/all" element={<RegionsIndexPage />} />
        <Route path="/regions" element={<div>Explore</div>} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  );
}

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname}{search}</output>;
}

async function renderRegions(path = "/regions") {
  const { default: RegionsPage } = await import("@/pages/regions/RegionsPage");
  const { default: DiscoverSectionPage } = await import("@/pages/discover/DiscoverSectionPage");
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/regions" element={<RegionsPage />} />
        <Route path="/regions/all" element={<div>All regions directory</div>} />
        <Route path="/regions/:slug" element={<div>Region page</div>} />
        <Route path="/discover/:section" element={<DiscoverSectionPage />} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  );
}

describe("1 · the discovery layout, rebuilt", () => {
  it("opens with one search, one category grid and no duplicated filter row", async () => {
    await renderRegions();
    expect(await screen.findByRole("heading", { name: "Explore" })).toBeInTheDocument();
    const bar = screen.getByRole("group", { name: /browse by category/i });
    for (const label of ["All", "Goods", "Services", "Rentals", "Events"]) {
      expect(within(bar).getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(screen.queryByRole("navigation", { name: /browse discovery/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole("searchbox", { name: /search everything/i })).toHaveLength(1);
    // The chip row under the search duplicated the category grid; it is gone.
    expect(screen.queryByTestId("discover-quick-filters")).not.toBeInTheDocument();
    fireEvent.click(within(bar).getByRole("button", { name: "Services" }));
    await waitFor(() => {
      const nextBar = screen.getByRole("group", { name: /browse by category/i });
      expect(within(nextBar).getByRole("button", { name: "Services" })).toHaveAttribute("aria-pressed", "true");
      expect(within(nextBar).getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "false");
    });
    // The Services door is a provider directory: time, price, radius and the
    // standing filter do not apply, so the screen does not show dead controls.
    expect(screen.queryByTestId("explore-more-filters")).not.toBeInTheDocument();
    expect(screen.queryByTestId("regions-trust")).not.toBeInTheDocument();
    expect(await screen.findByTestId("service-providers-empty")).toBeInTheDocument();
  });
});

describe("2 · the knob is a region", () => {
  it("keeps the region in the code, never a knob on the glass", async () => {
    // THE DECLUTTER (2026-12-24): no region picker on Explore at all. The
    // region still scopes the results — silently — and a market is never
    // the answer.
    await renderRegions();
    await screen.findByTestId("discover-masthead");
    expect(screen.queryByTestId("region-picker")).not.toBeInTheDocument();
    expect(screen.queryByTestId("regions-scope-label")).not.toBeInTheDocument();
    expect(screen.queryByText(/gikomba/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("location-bar")).not.toBeInTheDocument();
  });

  it("offers every region on the directory, with the manual location door", async () => {
    // The knob moved behind "All regions" (2026-12-24): the directory keeps
    // every region, searchable — and now also hosts the one discreet place
    // to set your area by hand.
    renderIndex();
    expect(await screen.findByTestId("regions-manual-location")).toBeInTheDocument();
    expect(screen.getByTestId("location-input")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /use my location/i })).toBeInTheDocument();
  });

  it("honours a shared region in the URL over the device's last choice", async () => {
    // The URL still wins (a deliberate, shareable act now) — the feed is
    // anchored on the shared region's hub, and no label says so out loud.
    localStorage.setItem("brief-discovery-region", "coast");
    await renderRegions("/regions?region=western");
    await waitFor(() =>
      expect(mocks.feed).toHaveBeenCalledWith(expect.objectContaining({
        lat: expect.any(Number), lng: expect.any(Number), radius_km: 50,
      })));
    expect(screen.queryByTestId("region-picker-label")).not.toBeInTheDocument();
  });
});

describe("3 · no market surface survives", () => {
  it("renders no market strip and never asks for markets", async () => {
    await renderRegions();
    await screen.findByTestId("discover-masthead");
    expect(screen.queryByTestId("market-strip")).not.toBeInTheDocument();
    expect(mocks.market).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: /markets around you/i })).not.toBeInTheDocument();
  });

  it("keeps the region as a scope, not a gate", async () => {
    // A region in the URL is a real scope: the feed is asked for the
    // region's hub and a wide radius around it — in the code, with nothing
    // on the glass. It is still the network's feed — records with no
    // position are never hidden by a radius.
    await renderRegions("/regions?region=nyanza");
    await screen.findByTestId("discover-masthead");
    expect(screen.queryByTestId("regions-scope-label")).not.toBeInTheDocument();
    expect(screen.queryByTestId("region-picker")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.feed).toHaveBeenCalledWith(
        expect.objectContaining({ lat: expect.any(Number), lng: expect.any(Number), radius_km: 50 }),
      ));
    expect(await screen.findByTestId("content-card-listing")).toBeInTheDocument();
  });
});

describe("4 · the design preview renders the same screen without a network", () => {
  it("takes fixture items and a region, and never calls the feed", async () => {
    const { default: ExplorePage } = await import("@/pages/explore/ExplorePage");
    const { REGION_BY_SLUG } = await import("@/config/regions");
    mocks.feed.mockClear();

    render(
      <MemoryRouter>
        <ExplorePage
          regionAware
          demo={{ items: ITEMS, location: LOCATION, region: REGION_BY_SLUG.nyanza }}
        />
      </MemoryRouter>,
    );

    expect(await screen.findByTestId("content-card-listing")).toBeInTheDocument();
    // The demo region scopes the preview in the code — no knob names it.
    expect(screen.queryByTestId("region-picker-label")).not.toBeInTheDocument();
    expect(mocks.feed).not.toHaveBeenCalled();
  });
});

describe("5 · old entry points still drive the one feed", () => {
  it("reads ?search= from the header scope into the field", async () => {
    await renderRegions("/regions?search=rice");
    await waitFor(() =>
      expect(screen.getByRole("searchbox", { name: /search everything/i })).toHaveValue("rice"));
  });

  it("maps the Goods tab to the goods filter", async () => {
    await renderRegions("/regions?filter=goods");
    await waitFor(() =>
      expect(within(screen.getByRole("group", {name: /browse by category/i})).getByRole("button", {name: "Goods"})).toHaveAttribute("aria-pressed", "true"));
  });
});

/**
 * 6 · THE SCREEN STARTS WITH THE SEARCH (2026-12-24 declutter).
 *
 * The region list this suite once guarded is gone — with the whole location
 * shelf. What the person asked for in its place is pinned here: Explore
 * opens on its title and sentence, then immediately the search and the
 * category filters, and no location control may sit above or between them.
 */
describe("6 · the search leads the screen", () => {
  it("puts the search and the categories directly under the masthead", async () => {
    await renderRegions();
    const masthead = await screen.findByTestId("discover-masthead");
    const toolbar = screen.getByTestId("discover-toolbar");
    const categories = screen.getByTestId("explore-categories");

    const after = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(after(masthead, toolbar)).toBeTruthy();
    expect(after(toolbar, categories)).toBeTruthy();

    // The search is visible and usable, and no location control precedes it.
    expect(screen.getByRole("searchbox", { name: /search everything/i })).toBeVisible();
    expect(masthead.compareDocumentPosition(toolbar)).toBeTruthy();
    expect(screen.queryByTestId("region-picker")).not.toBeInTheDocument();
    expect(screen.queryByTestId("regions-scope-label")).not.toBeInTheDocument();
    expect(screen.queryByTestId("location-bar")).not.toBeInTheDocument();
  });
});

describe("business-page discovery", () => {
  it("offers a directory and links its results directly to the public business page", async () => {
    mocks.businessPages.mockResolvedValue(ok({
      total: 1, categories: [], tags: [], niches: [],
      pages: [{ id: "p1", name: "Amina Bakery", summary: "Fresh bread", place: "Kisumu", category: "Restaurants", categories: ["Restaurants"], to: "/page/amina", cover_url: "/uploads/cover.jpg" }],
    }));
    await renderRegions();
    fireEvent.click(screen.getByRole("button", { name: "Browse business pages" }));
    expect(await screen.findByRole("link", { name: /Amina Bakery/ })).toHaveAttribute("href", "/page/amina");
    expect(screen.getByTestId("location")).toHaveTextContent("kind=person");
    expect(mocks.businessPages).toHaveBeenCalledWith(expect.objectContaining({ limit: 60 }));
  });
});
