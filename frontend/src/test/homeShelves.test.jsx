import { windowBySlug } from "@/config/windows";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/receiptsApi", () => ({
  receiptsAPI: {
    vouchers: vi.fn().mockResolvedValue({ data: { vouchers: [] } }),
    offers: vi.fn().mockResolvedValue({ data: { offers: [] } }),
  },
}));

import DesktopHome from "@/components/desktop/DesktopHome";
import NearbyShelf from "@/components/home/NearbyShelf";
import FeaturedDealsShelf from "@/components/home/FeaturedDealsShelf";
import { rankFor } from "@/config/identity";
import { REGION_BY_SLUG } from "@/config/regions";

const region = REGION_BY_SLUG.nyanza;

const trade = [
  {
    id: "l-1", kind: "listing", to: "/listing/l-1", title: "Maize flour 2kg",
    category: "bulk groceries", location: "Kisumu central", price_kes: 500, distance_km: 2.1,
  },
  {
    id: "r-1", kind: "rental", to: "/rentals/r-1", title: "Tent hire for a round",
    category: "rentals", location: "Kondele", price_kes: 1500, distance_km: 4.1,
  },
  {
    id: "s-1", kind: "service", to: "/tools?listing=s-1", title: "School uniform tailoring",
    category: "repairs", location: "Kisumu", price_kes: null, distance_km: 3.4,
  },
];

const future = new Date(Date.now() + 3 * 86400000).toISOString();
const past = new Date(Date.now() - 86400000).toISOString();

const deals = [
  {
    id: "d-1", feed_kind: "SPOTTED_DEAL", title: "Unga offer on the shelf",
    merchant_name: "Milimani Cereals", discount_summary: "50 kg at 4,200",
    expires_at: future,
  },
  {
    id: "d-2", feed_kind: "SPOTTED_DEAL", title: "Yesterday's offer",
    merchant_name: "Closed Shop", discount_summary: "anything",
    expires_at: past,
  },
];

function wrap(ui) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe("Home step 6 — nearby goods, services and rentals", () => {
  it("renders one shelf covering all three trade kinds", () => {
    wrap(<NearbyShelf items={trade} region={region} />);
    const shelf = screen.getByTestId("nearby-shelf");
    expect(within(shelf).getByRole("heading", { name: "Goods, services and rentals" })).toBeInTheDocument();
    expect(within(shelf).getAllByTestId("nearby-card")).toHaveLength(3);
  });

  it("prints a seller's real price and says Price on request when there is none", () => {
    wrap(<NearbyShelf items={trade} region={region} />);
    const shelf = screen.getByTestId("nearby-shelf");
    // A real price is shown as the seller set it.
    expect(within(shelf).getByText("KSh 500")).toBeInTheDocument();
    // No price is "Price on request". The card never invents a figure to fill
    // the space, and it never says "Open", which reads like a price.
    expect(within(shelf).getByText("Price on request")).toBeInTheDocument();
    expect(within(shelf).queryByText("Open")).not.toBeInTheDocument();
  });

  it("renders nothing at all when the shelf is empty", () => {
    const { container } = wrap(<NearbyShelf items={[]} region={region} />);
    // An empty carousel above the fold is furniture; it must not ship.
    expect(container).toBeEmptyDOMElement();
  });
});

describe("Home step 7 — featured deals", () => {
  it("shows a live deal with its merchant's own wording", () => {
    wrap(<FeaturedDealsShelf deals={deals} />);
    const shelf = screen.getByTestId("deals-shelf");
    expect(within(shelf).getByText("Unga offer on the shelf")).toBeInTheDocument();
    expect(within(shelf).getByText("50 kg at 4,200")).toBeInTheDocument();
    expect(within(shelf).getByText("Milimani Cereals")).toBeInTheDocument();
  });

  it("drops an expired deal rather than featuring yesterday's offer", () => {
    wrap(<FeaturedDealsShelf deals={deals} />);
    expect(screen.queryByText("Yesterday's offer")).not.toBeInTheDocument();
  });

  it("never invents a was/now pair the deal did not carry", () => {
    // The deal has no was-price. The rail must not compute a discount.
    wrap(<FeaturedDealsShelf deals={deals} />);
    expect(screen.queryByText(/was\s/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/%\s*off/i)).not.toBeInTheDocument();
  });

  it("tears like a voucher — the ticket seam is decorative, the facts stay", () => {
    // docs/frameless-home.md: deals are vouchers, so the card wears the
    // perforation. The seam is aria-hidden decoration; it never replaces a fact.
    wrap(<FeaturedDealsShelf deals={deals} />);
    const seams = within(screen.getByTestId("deals-shelf")).getAllByTestId("ticket-seam");
    expect(seams).toHaveLength(1); // one live deal, one seam
    for (const seam of seams) expect(seam).toHaveAttribute("aria-hidden", "true");
  });

  it("renders nothing when there are no live deals", () => {
    const { container } = wrap(<FeaturedDealsShelf deals={[deals[1]]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("The desktop home puts nearby trade, rounds and deals in one discovery feed", () => {
  function renderHome() {
    const rank = rankFor({
      vendor: { business_name: "Ogallo", vendor_handle: "ogallo", movements_completed: 1 },
      identity: { contact: { phone: "0712000111" } },
    });
    return render(
      <MemoryRouter>
        <DesktopHome
          name="Ogallo"
          firstName="Ogallo"
          rank={rank}
          region={region}
          happening={[{
            id: "e1", kind: "event", to: "/events?event=e1", title: "Saturday brunch",
            category: "trip", location: "Kisumu", starts_at: future, price_kes: null,
            counts: { attending: 3 }, meta: { capacity: 12 },
          }]}
          nearby={trade}
          deals={deals}
          page={{ published: true, url: "/p/ogallo", href: "/p/ogallo", counts: {} }}
        />
      </MemoryRouter>,
    );
  }

  it("moves selling and management tools off the tiles and into the windows", () => {
    renderHome();
    // Discovery is the desktop; management is behind the My Business window.
    // None of the old management blocks may sit on Home...
    expect(screen.queryByRole("navigation", { name: "Business tools" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Marketing decks" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Today’s briefing" })).not.toBeInTheDocument();
    // ...and the window that carries them is one tap away.
    const business = screen.getByTestId("window-my-business");
    expect(business).toHaveAttribute("href", "/apps/my-business");
    // The unified home: editorial discovery is the Wasta Magazine movement
    // right here in the feed — and the Wasta Editions window keeps its registry
    // entry and route, one tap from the drawer.
    expect(screen.getByTestId("feed-magazine-wrap")).toBeInTheDocument();
    const editions = windowBySlug("wasta-editions");
    expect(editions).toBeTruthy();
  });

  it("keeps merch off Home: the Nearby cover carries discovery doors, dated rounds their own shelf", () => {
    renderHome();
    const stage = screen.getByTestId("feed-nearby");

    // 2027-01-01: what is for sale and what is on offer live permanently on
    // the discovery page. The Nearby cover carries only its doors — the
    // shelves themselves still exist as components (tested above), but
    // Home no longer composes them.
    expect(within(stage).queryByTestId("nearby-shelf")).not.toBeInTheDocument();
    expect(within(stage).queryByTestId("deals-shelf")).not.toBeInTheDocument();
    expect(within(stage).getByTestId("nearby-door-goods")).toHaveAttribute("href", "/discover/goods");
    expect(within(stage).getByTestId("nearby-door-services")).toHaveAttribute("href", "/discover/services");
    expect(within(stage).getByTestId("nearby-door-rentals")).toHaveAttribute("href", "/discover/rentals");
    expect(within(stage).getByTestId("nearby-door-offers")).toHaveAttribute("href", "/offers");

    // Dated rounds have their own cover — picked, not scrolled past.
    fireEvent.click(screen.getByTestId("bookmark-events"));
    expect(within(screen.getByTestId("feed-events")).getByTestId("happening-shelf")).toBeInTheDocument();
  });

  it("keeps the no-paid-placement promise visible on the feed", () => {
    renderHome();
    // The promise belongs to the one local block, under its own heading.
    const feedNearby = screen.getByTestId("feed-nearby");
    expect(within(feedNearby).getByTestId("around-you-disclosure").textContent)
      .toMatch(/Nothing here is paid placement/i);
  });
});
