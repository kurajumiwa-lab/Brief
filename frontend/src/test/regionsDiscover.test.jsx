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
  it("names the region the person is in, not a market", async () => {
    await renderRegions();
    const knob = await screen.findByTestId("region-picker");
    await waitFor(() =>
      expect(screen.getByTestId("region-picker-label")).toHaveTextContent(/Nyanza · Kisumu/i));
    expect(knob).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/gikomba/i)).not.toBeInTheDocument();
    // The full location card is never on the screen: it is one press away,
    // and a market is never the answer.
    expect(screen.queryByTestId("location-bar")).not.toBeInTheDocument();
  });

  it("offers every region, searchable, and picks one from the list", async () => {
    await renderRegions();
    fireEvent.click(await screen.findByTestId("region-picker"));

    const panel = await screen.findByTestId("region-picker-panel");
    expect(within(panel).getByRole("link", { name: /all regions/i })).toHaveAttribute("href", "/regions/all");
    expect(within(panel).getByTestId("region-option-nyanza")).toHaveAttribute("aria-pressed", "true");
    expect(within(panel).getByTestId("region-option-coast")).toBeInTheDocument();

    fireEvent.change(within(panel).getByRole("searchbox"), { target: { value: "mombasa" } });
    await waitFor(() => expect(within(panel).queryByTestId("region-option-nyanza")).not.toBeInTheDocument());

    fireEvent.click(within(panel).getByTestId("region-option-coast"));
    await waitFor(() =>
      expect(screen.getByTestId("region-picker-label")).toHaveTextContent(/Coast · Mombasa/i));
    expect(screen.getByTestId("location")).toHaveTextContent("/regions?region=coast");
    // The scope line says what the region actually did to the search.
    expect(screen.getByTestId("regions-scope-label")).toHaveTextContent(/Centred on Mombasa/i);
  });

  it("honours a shared region in the URL over the device's last choice", async () => {
    localStorage.setItem("brief-discovery-region", "coast");
    await renderRegions("/regions?region=western");
    await waitFor(() =>
      expect(screen.getByTestId("region-picker-label")).toHaveTextContent(/Western · Kakamega/i));
  });
});

describe("3 · no market surface survives", () => {
  it("renders no market strip and never asks for markets", async () => {
    await renderRegions();
    await screen.findByTestId("region-picker");
    expect(screen.queryByTestId("market-strip")).not.toBeInTheDocument();
    expect(mocks.market).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: /markets around you/i })).not.toBeInTheDocument();
  });

  it("keeps the region as a scope, not a gate", async () => {
    await renderRegions("/regions?region=nyanza");
    // The scope line says what the region did to the search…
    const scope = await screen.findByTestId("regions-scope-label");
    expect(scope).toHaveTextContent(/Centred on Kisumu/i);
    // …and the region's own page is one press away, from the same knob.
    fireEvent.click(screen.getByTestId("region-picker"));
    const panel = await screen.findByTestId("region-picker-panel");
    expect(within(panel).getByRole("link", { name: /open nyanza/i })).toHaveAttribute("href", "/regions/nyanza");
    // A chosen region is a real scope: the feed is asked for the region's hub
    // and a wide radius around it. It is still the network's feed — records
    // with no position are never hidden by a radius.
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
    expect(screen.getByTestId("region-picker-label")).toHaveTextContent(/Nyanza · Kisumu/i);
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
 * 6 · THE SEARCH BAR IS PERMANENT WHILE THE KNOB IS OPEN.
 *
 * On a 412 × 915 phone the region list used to be an absolutely positioned
 * child of the scrolling masthead. It landed on top of the sticky search bar
 * and the TRY chips, so the one control the knob exists to narrow became
 * unusable. jsdom cannot see paint, but it can see the two things that caused
 * it: the panel's containing context and the coordinates it is given.
 */
describe("6 · the region list never covers the permanent search", () => {
  const rect = (extra = {}) => ({
    top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0,
    toJSON: () => ({}), ...extra,
  });

  function stubPhoneGeometry() {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 412 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 915 });
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function mockRect() {
      const id = this.getAttribute?.("data-testid");
      // The search bar, in flow just under the masthead: 60px header + two rows.
      if (id === "discover-toolbar") {
        return rect({ top: 132, bottom: 224, height: 92, left: 0, right: 412, width: 412 });
      }
      // The knob: up in the masthead, above the bar, right-aligned.
      if (id === "region-picker") {
        return rect({ top: 84, bottom: 116, height: 32, left: 250, right: 398, width: 148 });
      }
      return rect();
    });
    return () => {
      spy.mockRestore();
      Object.defineProperty(window, "innerWidth", { configurable: true, value: viewport.width });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: viewport.height });
    };
  }

  it("opens below the sticky search bar, inside the viewport, out of the masthead", async () => {
    await renderRegions();
    const restore = stubPhoneGeometry();
    try {
      fireEvent.click(await screen.findByTestId("region-picker"));
      const panel = await screen.findByTestId("region-picker-panel");

      // Portalled out of the masthead, so the sticky bar can never paint under it.
      expect(panel.parentElement).toBe(document.body);
      expect(screen.getByTestId("discover-masthead")).not.toContainElement(panel);
      expect(panel.className).toMatch(/\bfixed\b/);
      // …and it loses to the bar if the geometry is ever a frame stale.
      expect(panel.className).toMatch(/z-\[25\]/);

      // It starts at or below the bar's bottom edge (224px), never over it —
      // even though the knob itself sits 108px higher up the page.
      const top = Number.parseFloat(panel.style.top);
      expect(top).toBeGreaterThanOrEqual(224);

      // It stays on the phone: right edge inside 412, and it scrolls internally.
      const width = Number.parseFloat(panel.style.width);
      const left = Number.parseFloat(panel.style.left);
      expect(width).toBeLessThanOrEqual(412 - 16);
      expect(left + width).toBeLessThanOrEqual(412 - 8);
      expect(Number.parseFloat(panel.style.maxHeight)).toBeGreaterThan(0);
      expect(panel.className).toMatch(/overflow-y-auto/);

      // The permanent search and the category grid are still on screen and
      // usable while the region list is open.
      expect(screen.getByRole("searchbox", { name: /search everything/i })).toBeVisible();
      expect(screen.getByTestId("explore-categories")).toBeInTheDocument();
    } finally {
      restore();
    }
  });

  it("closes on Escape and on a press outside, returning focus to the knob", async () => {
    await renderRegions();
    const knob = await screen.findByTestId("region-picker");

    fireEvent.click(knob);
    await screen.findByTestId("region-picker-panel");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("region-picker-panel")).not.toBeInTheDocument());
    expect(knob).toHaveAttribute("aria-expanded", "false");
    expect(knob).toHaveFocus();

    fireEvent.click(knob);
    await screen.findByTestId("region-picker-panel");
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByTestId("region-picker-panel")).not.toBeInTheDocument());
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
