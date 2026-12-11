import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/receiptsApi", () => ({
  receiptsAPI: {
    vouchers: vi.fn().mockResolvedValue({ data: { vouchers: [] } }),
    offers: vi.fn().mockResolvedValue({ data: { offers: [] } }),
  },
}));

import DesktopHome from "@/components/desktop/DesktopHome";
import { useOutsideStore } from "@/stores/outsideStore";
import { REGION_BY_SLUG } from "@/config/regions";
import { windowBySlug } from "@/config/windows";

const region = REGION_BY_SLUG.nyanza;

const trade = [
  {
    id: "l-1", kind: "listing", to: "/listing/l-1", title: "Maize flour 2kg",
    category: "bulk groceries", location: "Kisumu central", price_kes: 500, distance_km: 2.1,
    owner: { id: "v-1", name: "Milimani Cereals", movements_completed: 3 },
  },
  {
    id: "r-1", kind: "rental", to: "/rentals/r-1", title: "Tent hire for a round",
    category: "rentals", location: "Kondele", price_kes: 1500, distance_km: 4.1,
    owner: { id: "v-2", name: "Kondele Hire" },
  },
];

const communityItems = [
  {
    id: "p-1", kind: "post", to: "/feed/p-1", title: "Water is back on in Kibera",
    location: "Kibera", created_at: new Date(Date.now() - 3600000).toISOString(),
    counts: { reply: 3 },
  },
  {
    id: "w-1", kind: "wanted", to: "/activities/w-1", title: "Anyone with a wheelbarrow?",
    location: "Kisumu", created_at: new Date(Date.now() - 7200000).toISOString(),
  },
];

beforeEach(() => {
  // The location store is real, but it must not reach the network in a unit
  // test: the Home page only needs to know what the app would be told.
  useOutsideStore.setState({
    location: null,
    locationStatus: "idle",
    loadLocation: vi.fn(),
  });
});

function renderHome(overrides = {}) {
  return render(
    <MemoryRouter>
      <DesktopHome
        name="Amina"
        firstName="Amina"
        region={region}
        nearby={trade}
        community={communityItems}
        page={{ published: true, href: "/p/amina", counts: { offers: 1, trades: 2 } }}
        {...overrides}
      />
    </MemoryRouter>,
  );
}

describe("The desktop opens on discovery", () => {
  it("leads with the greeting and keeps inbox shortcuts in the global header", () => {
    renderHome({ attention: { chats: 1, notifications: 2, waiting: 0 } });
    expect(screen.getByRole("heading", { name: /Amina/ })).toBeInTheDocument();
    expect(screen.getByTestId("home-hero")).toHaveTextContent(/the power of the right connections/i);
    // Chats and Notifications are persistent actions in AppHeader. Home must
    // not repeat the same controls or counts inside a second header surface.
    expect(screen.queryByTestId("home-chats")).not.toBeInTheDocument();
    expect(screen.queryByTestId("home-notifications")).not.toBeInTheDocument();
  });

  it("puts one compact location control under the greeting", () => {
    renderHome();
    const indicator = screen.getByTestId("location-indicator");
    expect(indicator).toBeInTheDocument();
    expect(screen.getByTestId("location-indicator-toggle")).toHaveAttribute("aria-expanded", "false");
    // The full controls are one press away, never permanently on screen.
    expect(screen.queryByTestId("location-bar")).not.toBeInTheDocument();
  });

  it("says plainly when no area is known, instead of naming one", () => {
    renderHome();
    expect(screen.getByTestId("location-indicator-label")).toHaveTextContent(/Location unavailable/i);
    // The location control may not claim a town the app was never told.
    expect(screen.getByTestId("location-indicator")).not.toHaveTextContent(/Nyanza|Nairobi|Kisumu/);
  });

  it("names the area it was actually given, and no other", () => {
    useOutsideStore.setState({
      location: { lat: -0.095, lng: 34.77, label: "Kondele, Kisumu", radius_km: 15, source: "manual" },
      loadLocation: vi.fn(),
    });
    renderHome();
    const label = screen.getByTestId("location-indicator-label");
    expect(label).toHaveTextContent("Kondele, Kisumu");
    // A named area is not permission to invent a second one.
    expect(label).not.toHaveTextContent(/Nairobi/);
  });

  it("has ONE search, and it is the app's search", () => {
    renderHome();
    const fields = screen.getAllByRole("searchbox");
    expect(fields).toHaveLength(1);
    expect(fields[0]).toHaveAttribute("aria-label", "Search everything");
  });

  it("opens the marketplace categories through the one Marketplace window", () => {
    renderHome();
    // The five category doors exist — in the Marketplace window, not as a
    // second set of chips on Home. One map, one place.
    const market = windowBySlug("marketplace");
    const doors = [
      ["/regions", "All categories"],
      ["/regions?kind=listing", "Goods"],
      ["/regions?kind=service", "Services"],
      ["/regions?kind=rental", "Rentals"],
      ["/events", "Events"],
    ];
    for (const [href, title] of doors) {
      const folder = market.shelves.find((shelf) => shelf.title === title);
      expect(folder, `Marketplace is missing ${title}`).toBeTruthy();
      expect(folder.to).toBe(href);
    }
    // And Home carries the window once, as a tile, with no category chips
    // competing with it.
    expect(screen.getAllByTestId("window-marketplace")).toHaveLength(1);
    expect(screen.queryByTestId("discovery-band")).not.toBeInTheDocument();
    expect(screen.queryByTestId("explore-categories")).not.toBeInTheDocument();
  });

  it("shows the nearby listings on the standard card", () => {
    renderHome();
    const shelf = screen.getByTestId("nearby-shelf");
    const cards = within(shelf).getAllByTestId(/^content-card-/);
    expect(cards).toHaveLength(2);
    // The facts the brief names, on every card.
    expect(within(cards[0]).getByText("Maize flour 2kg")).toBeInTheDocument();
    expect(within(cards[0]).getByText("KSh 500")).toBeInTheDocument();
    expect(within(cards[0]).getByTestId("region-card-distance")).toHaveTextContent("about 2.1 km");
    expect(within(cards[0]).getByTestId("listing-card-seller")).toHaveTextContent("Milimani Cereals");
    expect(within(cards[0]).getByTestId("region-card-level")).toBeInTheDocument();
    expect(within(cards[0]).getByTestId("merch-card-save")).toBeInTheDocument();
  });

  it("keeps community talk in the feed's one community block", () => {
    renderHome();
    // The neighbourhood conversation has one home now: block 03 of the
    // feed — one shelf, named and labelled, rows unchanged.
    const block = screen.getByTestId("feed-community");
    const shelf = within(block).getByTestId("community-shelf");
    expect(shelf).toHaveAttribute("aria-label", "Around the neighbourhood");
    const rows = within(shelf).getAllByTestId("community-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Water is back on in Kibera")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Notice")).toBeInTheDocument();
    expect(within(rows[0]).getByText("3 replies")).toBeInTheDocument();

    // And the meet-nearby layer is folded into that same block — one action,
    // not a banner floating on its own.
    expect(within(block).getByTestId("meet-nearby")).toBeInTheDocument();
  });

  it("does not ship an empty community rail", () => {
    renderHome({ community: [] });
    expect(screen.queryByTestId("community-shelf")).not.toBeInTheDocument();
  });

  it("carries no promotional banner and no second map door", () => {
    renderHome();
    // A marketplace page must not open with a marketing plate competing with
    // the listings, and the map lives in the Around You window, beside the
    // places it maps — not as a second door on Home.
    expect(screen.queryByText(/See what is trading in the city today/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId("map-discovery")).not.toBeInTheDocument();
    const aroundYou = windowBySlug("around-you");
    expect(aroundYou.shelves.some((shelf) => shelf.to === "/map")).toBe(true);
  });

  it("orders the page: hero, quick access, windows, then the discovery feed", () => {
    renderHome();
    const hero = screen.getByTestId("location-indicator");
    const quick = screen.getByTestId("quick-access");
    const desktop = screen.getByTestId("wasta-desktop");
    const feed = screen.getByTestId("discover-feed");
    const nearby = screen.getByTestId("feed-nearby");
    const community = screen.getByTestId("feed-community");

    const after = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(after(hero, quick)).toBeTruthy();
    expect(after(quick, desktop)).toBeTruthy();
    expect(after(desktop, feed)).toBeTruthy();
    expect(after(nearby, community)).toBeTruthy();

    // The person's own records sit at the END of the feed, not above the
    // marketplace — the neighbourhood first, yourself last.
    const records = screen.getByTestId("identity-strip");
    const you = screen.getByTestId("feed-you");
    expect(after(community, you)).toBeTruthy();
    expect(within(you).getByTestId("identity-strip")).toBe(records);
  });
});
