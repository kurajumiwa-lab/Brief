import { fireEvent, render, screen, within } from "@testing-library/react";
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
    // THE DECLUTTER (2026-12-24, the person's own markup): the greeting is
    // the whole header — no slogan kicker, no date line.
    expect(screen.getByTestId("home-hero")).not.toHaveTextContent(/the power of the right connections/i);
    expect(screen.queryByText(/Thursday|December/)).not.toBeInTheDocument();
    // Chats and Notifications are persistent actions in AppHeader. Home must
    // not repeat the same controls or counts inside a second header surface.
    expect(screen.queryByTestId("home-chats")).not.toBeInTheDocument();
    expect(screen.queryByTestId("home-notifications")).not.toBeInTheDocument();
  });

  it("keeps location out of the glass entirely — ambient, not displayed", () => {
    // THE DECLUTTER (2026-12-24): Tinder-style location — aware in the
    // background, never a pill the eye must step over. The controls live on
    // the Regions screen; the store keeps the intelligence in the code.
    renderHome();
    expect(screen.queryByTestId("location-indicator")).not.toBeInTheDocument();
    expect(screen.queryByTestId("location-bar")).not.toBeInTheDocument();
  });

  it("never claims a town in the greeting, known or not", () => {
    // The greeting names the person, never a place — with a location or
    // without one, no town appears in the header.
    renderHome();
    expect(screen.getByTestId("home-hero")).not.toHaveTextContent(/Nyanza|Nairobi|Kisumu|Location unavailable/);
  });

  it("holds the area it was given in the code, not on the screen", () => {
    useOutsideStore.setState({
      location: { lat: -0.095, lng: 34.77, label: "Kondele, Kisumu", radius_km: 15, source: "manual" },
      loadLocation: vi.fn(),
    });
    renderHome();
    // The store still knows; the glass stays quiet. Nothing invented, nothing
    // displayed — discovery below is centred by the point, silently.
    expect(useOutsideStore.getState().location.label).toBe("Kondele, Kisumu");
    expect(screen.queryByTestId("location-indicator")).not.toBeInTheDocument();
    expect(screen.getByTestId("home-hero")).not.toHaveTextContent(/Kondele|Kisumu|Nairobi/);
  });

  it("has NO search on Home — search lives once, on Explore", () => {
    // THE DECLUTTER (2026-12-24, the person's own markup): the big search bar
    // and the duplicated Search shortcut are gone from Home. The Explore tab
    // is the one search.
    renderHome();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByTestId("quick-search")).not.toBeInTheDocument();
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

  it("keeps merch off Home — the Near-you doors point at the discovery page", () => {
    renderHome();
    // 2027-01-01: goods for sale (and their cards) live permanently on the
    // discovery page. Home carries only the doors, each with whatever real
    // nearby count stands behind it.
    expect(screen.queryByTestId("nearby-shelf")).not.toBeInTheDocument();
    expect(screen.queryByText("Maize flour 2kg")).not.toBeInTheDocument();
    const goods = screen.getByTestId("nearby-door-goods");
    expect(goods).toHaveAttribute("href", "/discover/goods");
    expect(goods).toHaveTextContent(/1 nearby/);
    const rentals = screen.getByTestId("nearby-door-rentals");
    expect(rentals).toHaveAttribute("href", "/discover/rentals");
    expect(rentals).toHaveTextContent(/1 nearby/);
    // No service is in the feed, so the Services door carries no count —
    // a door never invents a number to fill its chip.
    const services = screen.getByTestId("nearby-door-services");
    expect(services).toHaveAttribute("href", "/discover/services");
    expect(services).not.toHaveTextContent(/nearby/);
    expect(screen.getByTestId("nearby-door-offers")).toHaveAttribute("href", "/offers");
  });

  it("keeps community talk in the feed's one community block", () => {
    renderHome();
    // The neighbourhood conversation has one home: the Community cover's
    // stage — one shelf, rows unchanged, and the meet-nearby layer folded in.
    fireEvent.click(screen.getByTestId("bookmark-community"));
    const block = screen.getByTestId("feed-community");
    const shelf = within(block).getByTestId("community-shelf");
    expect(shelf).toHaveAttribute("aria-label", "Around the neighbourhood");
    const rows = within(shelf).getAllByTestId("community-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Water is back on in Kibera")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Notice")).toBeInTheDocument();
    expect(within(rows[0]).getByText("3 replies")).toBeInTheDocument();

    // And the meet-nearby layer is folded into that same stage — one action,
    // not a banner floating on its own.
    expect(within(block).getByTestId("meet-nearby")).toBeInTheDocument();
  });

  it("does not ship an empty community rail", () => {
    renderHome({ community: [] });
    fireEvent.click(screen.getByTestId("bookmark-community"));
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
    const hero = screen.getByTestId("home-hero");
    const quick = screen.getByTestId("quick-access");
    const desktop = screen.getByTestId("wasta-desktop");
    const feed = screen.getByTestId("discover-feed");

    const after = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(after(hero, quick)).toBeTruthy();
    expect(after(quick, desktop)).toBeTruthy();
    expect(after(desktop, feed)).toBeTruthy();

    // The movements read in the order the neighbourhood moves: the story
    // layer first, the person's own cover last among them.
    expect(screen.getByTestId("bookmark-magazine")).toHaveAccessibleName(/open wasta magazine/i);
    expect(after(screen.getByTestId("bookmark-community"), screen.getByTestId("bookmark-nearby"))).toBeTruthy();

    // Your week (the declutter, 2026-12-24) closes the journey only when it
    // is real — with no agenda and no tasks, no empty shell renders, and
    // the identity lives in the My Wasta window, not in the feed.
    expect(screen.queryByTestId("feed-you")).not.toBeInTheDocument();
    expect(screen.queryByTestId("identity-strip")).not.toBeInTheDocument();
    expect(after(screen.getByTestId("feed-magazine-wrap"), screen.getByTestId("feed-nearby"))).toBeTruthy();
  });

  it("carries no essay layer: no section header, no numbered blocks, no blurbs", () => {
    renderHome();
    // The review stroked these out — they must not come back.
    expect(screen.queryByText(/Discover what's happening/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/not another dashboard/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Around your neighbourhood/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Relevant goods, services and activities/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Opportunities around you/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Openings the neighbourhood is offering/i)).not.toBeInTheDocument();
    // What remains is covers and labels: each movement's mark speaks two
    // words at most.
    for (const key of ["nearby", "events", "work", "community"]) {
      expect(screen.getByTestId(`bookmark-${key}`).textContent.trim().length).toBeLessThanOrEqual(12);
    }
  });

  it("puts the options above the taste when a cover is picked", () => {
    renderHome({ taskData: { days: [{ available: 2 }] } });
    // Near you: the discovery doors ARE the movement now — no merch shelf
    // sits under them on Home (2027-01-01).
    const stage = screen.getByTestId("feed-nearby");
    const goods = within(stage).getByTestId("nearby-door-goods");
    expect(goods).toHaveAttribute("href", "/discover/goods");
    expect(within(stage).queryByTestId("nearby-shelf")).not.toBeInTheDocument();
    expect(within(stage).queryByTestId("deals-shelf")).not.toBeInTheDocument();

    // Work: the two options are the stage, no scroll to reach them.
    fireEvent.click(screen.getByTestId("bookmark-work"));
    const work = screen.getByTestId("feed-opportunities");
    const rows = within(work).getAllByTestId(/^feed-row-/);
    expect(rows[0]).toHaveTextContent("Local work and tasks");
    expect(rows[1]).toHaveTextContent("Business opportunities");
    // And a real count is shown only when it is real.
    expect(within(rows[0]).getByText(/2\s*open now/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("bookmark-magazine"));
    expect(within(screen.getByTestId("feed-magazine-wrap")).queryByText(/0 new/)).not.toBeInTheDocument();
  });
});
