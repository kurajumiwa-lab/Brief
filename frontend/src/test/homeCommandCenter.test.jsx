import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/receiptsApi", () => ({
  receiptsAPI: {
    vouchers: vi.fn().mockResolvedValue({ data: { vouchers: [] } }),
    offers: vi.fn().mockResolvedValue({ data: { offers: [] } }),
  },
}));

import { marketOpportunitiesAPI } from "@/lib/api";
import DesktopHome from "@/components/desktop/DesktopHome";
import { rankFor } from "@/config/identity";
import { WINDOWS } from "@/config/windows";
import { REGION_BY_SLUG } from "@/config/regions";

const region = REGION_BY_SLUG.nyanza;
const starts = new Date(Date.now() + 2 * 86400000).toISOString();

const happening = [
  {
    id: "a1", kind: "scheduled", to: "/activities/a1",
    title: "Groceries bulk purchase", category: "bulk groceries",
    location: "Kisii", starts_at: starts, price_kes: 500,
    counts: { booked: 4 }, meta: { capacity: 10 },
  },
  {
    id: "e1", kind: "event", to: "/events?event=e1",
    title: "Saturday brunch and bike ride", category: "trip",
    location: "Kisumu", starts_at: starts, price_kes: null,
    image: "/images/brunch.jpg", counts: { attending: 3 }, meta: { capacity: 12 },
  },
];

const page = {
  published: true,
  url: "/p/ogallo",
  href: "/p/ogallo",
  counts: { offers: 2, trades: 4, verified: false },
};

function renderHome(overrides = {}) {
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
        identity={{ intent: "offer" }}
        region={region}
        happening={happening}
        page={page}
        institution={{ name: "Kisumu Hospitality Association", line: "Member · Kisumu" }}
        {...overrides}
      />
    </MemoryRouter>,
  );
}

describe("The desktop as a command centre", () => {
  it("keeps Home usable when an upstream returns HTML instead of the market feed", async () => {
    const list = vi.spyOn(marketOpportunitiesAPI, "list").mockResolvedValue({ data: "<!doctype html>" });
    try {
      renderHome();
      // A broken upstream must not empty the page: the desktop and the
      // discovery feed still render. (The identity strip left the feed in
      // the 2026-12-24 declutter — it lives in the My Wasta window, pinned
      // in appWindowPage, so the home stays honest without it.)
      expect(screen.getByTestId("home-hero")).toBeInTheDocument();
      expect(screen.getByTestId("wasta-desktop")).toBeInTheDocument();
      expect(screen.getByTestId("discover-feed")).toBeInTheDocument();
      expect(screen.queryByTestId("identity-strip")).not.toBeInTheDocument();
      // Selling tools are not on Home at all — they live behind the My
      // Business window, so an upstream failure cannot strand them here.
      expect(screen.queryByRole("navigation", { name: "Business tools" })).not.toBeInTheDocument();
    } finally {
      list.mockRestore();
    }
  });

  it("keeps the identity out of the feed — page, office and WhatsApp share live in My Wasta", () => {
    // The merged identity strip (page + home office + WhatsApp share) used
    // to close the home feed's "You" movement. The 2026-12-24 declutter
    // moved it whole into the My Wasta window — the pin for its content
    // now lives in appWindowPage.test. Home itself must stay clean of it:
    // one identity, one place, no duplicated navigation in the feed.
    renderHome();
    expect(screen.queryByTestId("identity-strip")).not.toBeInTheDocument();
    expect(screen.queryByTestId("bookmark-you")).not.toBeInTheDocument();
    expect(screen.queryByTestId("feed-you")).not.toBeInTheDocument();
  });

  it("shows dated rounds as a compact shelf with real join counts, not a second feed", () => {
    renderHome();
    fireEvent.click(screen.getByTestId("bookmark-events"));
    const shelf = screen.getByTestId("happening-shelf");
    // On the Events cover the rounds are one part of the collection, not a
    // page-level section of their own.
    expect(
      within(screen.getByTestId("feed-events")).getByTestId("happening-shelf"),
    ).toBe(shelf);
    const cards = within(shelf).getAllByTestId("happening-card");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText("Groceries bulk purchase")).toBeInTheDocument();
    expect(within(cards[0]).getByTestId("happening-joined")).toHaveTextContent("4/10 joined");
    expect(within(cards[0]).getByText(/Kisii/)).toBeInTheDocument();
    // No uploaded photo: the category paints the header instead of a text row.
    expect(within(cards[0]).getByTestId("happening-art")).toHaveAttribute("data-fallback", "true");
    // An uploaded photo is used as-is.
    expect(within(cards[1]).getByTestId("happening-art")).toHaveAttribute("data-fallback", "false");
    expect(within(cards[1]).getByTestId("happening-joined")).toHaveTextContent("3/12 joined");
    // The old region listing rows are gone from Home.
    expect(screen.queryByTestId("merchant-row")).not.toBeInTheDocument();
  });

  it("says what a returned person actually needs when nothing is scheduled", () => {
    renderHome({ happening: [], region: null });
    // With nothing dated, the rounds part steps aside entirely rather than
    // leaving an empty rail; the block still explains what it will hold once
    // someone publishes, and offers the action.
    expect(screen.queryByTestId("happening-shelf")).not.toBeInTheDocument();
    const feed = screen.getByTestId("feed-nearby");
    expect(within(feed).queryByRole("heading", { name: /happening/i })).not.toBeInTheDocument();
    expect(within(feed).getByRole("link", { name: /publish something/i })).toHaveAttribute("href", "/create");
  });

  it("keeps the receipt scanner one tap away in the Rewards & Wallet window", () => {
    renderHome();
    // The unified home (2026-12-24): the scanner left the quick lane — it
    // keeps its real door in the window whose question it answers, and the
    // window itself is one tap from the workspace.
    const rewards = WINDOWS.find((item) => item.slug === "rewards-and-wallet");
    const scanner = rewards.shelves.find((folder) => folder.to === "/receipts");
    expect(scanner).toBeTruthy();
    expect(scanner.title).toMatch(/scan a receipt/i);
    const wallet = rewards.shelves.find((folder) => folder.to === "/receipts#voucher-wallet");
    expect(wallet).toBeTruthy();
    expect(screen.getByTestId("window-rewards-and-wallet")).toHaveAttribute("href", "/apps/rewards-and-wallet");
    // And the quick lane no longer carries a duplicated shortcut to it.
    expect(screen.queryByTestId("quick-scan")).not.toBeInTheDocument();
  });
});
