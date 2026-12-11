import { render, screen, within, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import DesktopHome from "@/components/desktop/DesktopHome";
import WorkspaceView from "@/components/workspace/WorkspaceView";
import { GLOSSARY } from "@/components/home/GlossaryButton";
import { WINDOWS, QUICK_ACTIONS } from "@/config/windows";
import { rankFor } from "@/config/identity";

/**
 * THE DIGITAL DESKTOP, ASSERTED.
 *
 * "Don't make Wasta smaller. Make it more organised" — and the desktop review
 * after it: "the eight windows should feel like opening applications on a
 * computer, not browsing eight ordinary website cards." Structure is the
 * product decision here, so structure is what is tested: the desktop, in
 * order, with the windows as the one map and every control a real link.
 */

vi.mock("@/components/home/WeekBand", () => ({
  default: () => <div data-testid="week-band" />,
}));
vi.mock("@/components/home/IdentityStrip", () => ({
  default: () => <div data-testid="identity-strip" />,
}));
vi.mock("@/components/location/LocationIndicator", () => ({
  default: () => <div data-testid="location-indicator" />,
}));

const region = { id: 1, name: "Kisumu", hub: "Kisumu", kind: "city" };
const trade = [
  {
    id: "l1", kind: "listing", title: "Maize flour 2kg", price_kes: 500,
    location: "Kisumu", to: "/listings/l1", image_url: null,
    seller: { name: "Milimani Cereals", handle: "milimani", rank_level: 3 },
    distance_km: 2.1,
  },
];
const happening = [
  {
    id: "e1", kind: "event", to: "/events?event=e1", title: "Saturday brunch",
    category: "trip", location: "Kisumu", starts_at: new Date(Date.now() + 86400000).toISOString(),
    counts: { attending: 3 }, meta: { capacity: 12 },
  },
];

function renderHome(overrides = {}) {
  const rank = rankFor({
    vendor: { business_name: "Ogallo", vendor_handle: "ogallo", movements_completed: 1 },
    identity: { contact: { phone: "0712000111" } },
  });
  return render(
    <MemoryRouter>
      <DesktopHome
        accountId={7}
        name="Amina"
        firstName="Amina"
        rank={rank}
        region={region}
        nearby={trade}
        happening={happening}
        deals={[]}
        community={[]}
        page={{ published: true, href: "/p/amina", counts: {} }}
        {...overrides}
      />
    </MemoryRouter>,
  );
}

const order = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;

describe("Home is a digital desktop, not a scroll of shelves", () => {
  it("runs greeting → quick access → the desktop → live activity → around you → meet nearby", () => {
    renderHome();
    const hero = screen.getByTestId("home-hero");
    const quick = screen.getByTestId("quick-access");
    const desktop = screen.getByTestId("wasta-desktop");
    const live = screen.getByTestId("live-activity");
    const around = screen.getByTestId("around-you");
    const meet = screen.getByTestId("meet-nearby");

    expect(order(hero, quick)).toBeTruthy();
    expect(order(quick, desktop)).toBeTruthy();
    expect(order(desktop, live)).toBeTruthy();
    expect(order(live, around)).toBeTruthy();
    expect(order(around, meet)).toBeTruthy();
  });

  it("puts the eight windows on the desktop exactly once each, as application icons", () => {
    renderHome();
    const desktop = screen.getByTestId("wasta-desktop");
    for (const win of WINDOWS) {
      const tile = within(desktop).getByTestId(`window-${win.slug}`);
      // A window opens the application, not some intermediate browse page.
      expect(tile).toHaveAttribute("href", `/apps/${win.slug}`);
      expect(within(tile).getByText(win.title)).toBeInTheDocument();
      // The icon is the window's own gradient badge — an image a person can
      // recognise before they read the label.
      expect(tile.querySelector("svg")).toBeTruthy();
    }
    expect(within(desktop).getAllByTestId(/^window-/)).toHaveLength(8);
  });

  it("keeps ONE map: the windows on the desktop are the only navigation of their kind", () => {
    renderHome();
    // No category chips, no second grid, no marketing deck: the eight windows
    // answer "where do I go?" and nothing else on Home competes with them.
    expect(screen.queryByTestId("discovery-band")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Marketing decks" })).not.toBeInTheDocument();
    for (const win of WINDOWS) {
      expect(screen.getAllByTestId(`window-${win.slug}`)).toHaveLength(1);
    }
  });

  it("names every shelf with the same heading shape: title left, See all right", () => {
    renderHome();
    for (const id of ["desktop-heading", "around-you-heading"]) {
      const heading = document.getElementById(id);
      expect(heading.tagName).toBe("H2");
    }
    // "See all" is one phrase for one job, used on the shelves that have more.
    const around = screen.getByTestId("around-you");
    expect(within(around).getAllByRole("link", { name: /^See all$/ })).toHaveLength(1);
  });

  it("collects nearby trade, deals, rounds and community under one heading", () => {
    renderHome({
      community: [{ id: "c1", kind: "post", title: "Water is back", to: "/c/1", counts: { reply: 2 } }],
    });
    const around = screen.getByTestId("around-you");
    expect(within(around).getByTestId("nearby-shelf")).toBeInTheDocument();
    expect(within(around).getByTestId("happening-shelf")).toBeInTheDocument();
    expect(within(around).getByTestId("community-shelf")).toBeInTheDocument();
    // One page-level heading for the whole group, not one per part.
    expect(screen.getAllByRole("heading", { level: 2, name: /Around you/i })).toHaveLength(1);
  });

  it("never shows the same record twice on Home", () => {
    const shared = { id: "x1", kind: "opportunity", title: "Need a tailor", to: "/o/x1" };
    renderHome({ nearby: [...trade, shared], community: [shared] });
    const titles = screen.getAllByText("Need a tailor");
    expect(titles).toHaveLength(1);
  });

  it("shows a meaningful empty state with an action when nothing is local", () => {
    renderHome({ nearby: [], happening: [], deals: [], community: [] });
    const around = screen.getByTestId("around-you");
    expect(within(around).getByText(/Nothing is listed/i)).toBeInTheDocument();
    expect(within(around).getByRole("link", { name: /publish something/i })).toHaveAttribute("href", "/create");
    expect(within(around).getByRole("link", { name: /look further out/i })).toBeInTheDocument();
  });

  it("explains Meet Nearby in one banner with ONE action", () => {
    renderHome();
    const meet = screen.getByTestId("meet-nearby");
    expect(within(meet).getAllByRole("link")).toHaveLength(1);
    expect(within(meet).getByText("Co-buy")).toBeInTheDocument();
    expect(within(meet).getByText("Delivery")).toBeInTheDocument();
    expect(within(meet).getByText("Meetups")).toBeInTheDocument();
    // Privacy is explained, in a sentence, not a second paragraph.
    expect(within(meet).getByText(/approximate area until you both agree/i)).toBeInTheDocument();
  });

  it("offers quick access as six real links, one row, no menus", () => {
    renderHome();
    const quick = screen.getByTestId("quick-access");
    const links = within(quick).getAllByRole("link");
    expect(links).toHaveLength(6);
    QUICK_ACTIONS.forEach((action, index) => {
      expect(links[index]).toHaveAttribute("href", action.to);
      expect(within(links[index]).getByText(action.label)).toBeInTheDocument();
    });
  });

  it("shows live activity as honest counts linking to the rooms that own them", () => {
    renderHome();
    const live = screen.getByTestId("live-activity");
    // Real data in, real numbers out — nothing invented.
    expect(within(live).getByTestId("live-nearby")).toHaveTextContent("1");
    expect(within(live).getByTestId("live-nearby")).toHaveTextContent("Maize flour 2kg");
    expect(within(live).getByTestId("live-nearby").closest("a")).toHaveAttribute("href", "/nearby");
    expect(within(live).getByTestId("live-chats").closest("a")).toHaveAttribute("href", "/inbox");
    expect(within(live).getByTestId("live-work").closest("a")).toHaveAttribute("href", "/tasks");
    expect(within(live).getByTestId("live-deals").closest("a")).toHaveAttribute("href", "/offers");
  });

  it("keeps the glossary behind an info control, never as a section", () => {
    renderHome();
    expect(screen.queryByTestId("glossary-panel")).not.toBeInTheDocument();
    const toggle = screen.getByTestId("glossary-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByTestId("glossary-panel");
    for (const [term] of GLOSSARY) {
      expect(within(panel).getByText(term)).toBeInTheDocument();
    }
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("glossary-panel")).not.toBeInTheDocument();
  });

  it("holds the twelve words the product uses with a specific meaning", () => {
    expect(GLOSSARY.map(([term]) => term)).toEqual([
      "Shelf", "Card", "Listing", "Goods", "Services", "Rentals", "Events",
      "Opportunity", "Meet Nearby", "Wasta Editions", "Create", "Business workspace",
    ]);
    // One sentence each: an explanation needing a second paragraph is a term
    // that needs renaming.
    for (const [, meaning] of GLOSSARY) expect(meaning.split(". ").length).toBe(1);
  });

  it("does not ship a floating video or a presenter overlay", () => {
    const { container } = renderHome();
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
  });
});

describe("The business workspace is a separate room", () => {
  it("carries the tools that left Home", () => {
    render(
      <MemoryRouter>
        <WorkspaceView accountId={7} vendor={{ business_name: "Ogallo", vendor_handle: "ogallo" }} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("navigation", { name: "Business tools" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Marketing decks" })).toBeInTheDocument();
    expect(screen.getByTestId("market-briefing")).toBeInTheDocument();
  });

  it("states plainly that it holds no money", () => {
    render(
      <MemoryRouter>
        <WorkspaceView vendor={{ business_name: "Ogallo" }} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("workspace-money-note")).toHaveTextContent(/holds no money/i);
  });

  it("keeps the management destinations reachable through the My Business window", () => {
    // The window registry is the map; the tools the old Home carried must be
    // behind the window that answers "how is my business doing?".
    const business = WINDOWS.find((win) => win.slug === "my-business");
    const targets = business.shelves.map((shelf) => shelf.to);
    for (const to of ["/workspace", "/stock", "/orders", "/orders/records", "/payments"]) {
      expect(targets, `My Business is missing ${to}`).toContain(to);
    }
  });
});
