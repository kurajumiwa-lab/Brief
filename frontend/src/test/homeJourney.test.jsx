import { render, screen, within, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import TodayView from "@/components/home/TodayView";
import WorkspaceView from "@/components/workspace/WorkspaceView";
import { GLOSSARY } from "@/components/home/GlossaryButton";
import { rankFor } from "@/config/identity";

/**
 * THE THIRD HOME REVIEW, ASSERTED.
 *
 * "Don't make Wasta smaller. Make it more organised." The structure is the
 * product decision here, so the structure is what is tested: the six shelves,
 * in order, once each, with one category navigation and one "See all" shape.
 */

vi.mock("@/components/receipts/ReceiptScanCard", () => ({
  default: () => <div data-testid="receipt-card" />,
}));
vi.mock("@/components/home/WeekBand", () => ({
  default: () => <div data-testid="week-band" />,
}));
vi.mock("@/components/home/CounterShelf", () => ({
  default: () => <div data-testid="counter-shelf" />,
}));
vi.mock("@/components/home/MarketBriefing", () => ({
  default: () => <div data-testid="market-briefing" />,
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
      <TodayView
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

describe("Home is six shelves in one journey", () => {
  it("runs search → categories → around you → meet nearby → editions", () => {
    renderHome();
    const hero = screen.getByTestId("home-hero");
    const categories = screen.getByTestId("discovery-band");
    const around = screen.getByTestId("around-you");
    const meet = screen.getByTestId("meet-nearby");
    const editions = screen.getByTestId("wasta-editions");

    expect(order(hero, categories)).toBeTruthy();
    expect(order(categories, around)).toBeTruthy();
    expect(order(around, meet)).toBeTruthy();
    expect(order(meet, editions)).toBeTruthy();
  });

  it("keeps ONE category navigation: no chips above the grid of the same words", () => {
    renderHome();
    const categories = screen.getByTestId("discovery-band");
    const labels = ["Goods", "Services", "Rentals", "Events"];
    for (const label of labels) {
      expect(within(categories).getAllByRole("link", { name: new RegExp(`^${label}\\b`) })).toHaveLength(1);
      // ...and nowhere else on Home.
      expect(within(screen.getByTestId("home-hero")).queryByText(label)).not.toBeInTheDocument();
    }
  });

  it("names every shelf with the same heading shape: title left, See all right", () => {
    renderHome();
    for (const id of ["discovery-heading", "around-you-heading"]) {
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
});
