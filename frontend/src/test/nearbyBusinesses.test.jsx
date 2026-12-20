import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/api", () => ({
  invoicingAPI: { sellerBadge: vi.fn() },
}));

import { invoicingAPI } from "@/lib/api";
import NearbyBusinesses from "@/components/nearby/NearbyBusinesses";

const wrap = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

const item = (over = {}) => ({
  kind: "listing",
  id: over.id || "l1",
  title: "Dresses",
  price_kes: 600,
  image_url: "https://img.example/d.jpg",
  location: "Ziwa La Ng'ombe, Nyali",
  distance_km: 4.7,
  owner: {
    id: "v1",
    name: "FASHIONWAY ANYDAY",
    handle: "fashionway",
    rating_count: 0,
    movements_completed: 3,
    confirmed_trade_proofs: 2,
  },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  invoicingAPI.sellerBadge.mockResolvedValue({ data: { invoicing: false } });
});

describe("NearbyBusinesses", () => {
  it("presents the argument at business altitude: who, where, proven, priced", async () => {
    wrap(<NearbyBusinesses items={[item(), item({ id: "l2", title: "Ladies Fashion", price_kes: 1000 })]} />);
    const card = await screen.findByTestId("nearby-business-card");
    expect(card.textContent).toContain("FASHIONWAY ANYDAY");
    expect(card.textContent).toContain("Ziwa La Ng'ombe, Nyali");
    // the moat their card dead-ends at: a trust fact BEFORE trust is needed
    expect(card.textContent).toContain("5 confirmed trades");
    // the scan line is the honest floor — full prices live on the goods below
    expect(screen.getByTestId("business-price-floor").textContent).toContain("KSh 600");
    // one record, one place: the record's own text never appears here
    expect(card.textContent).not.toContain("Dresses");
  });

  it("keeps the honest empty state and links the shop into the network", async () => {
    const bare = item({
      owner: { id: "v2", name: "Godson potatoes king", handle: "godson" },
      price_kes: null,
    });
    wrap(<NearbyBusinesses items={[bare]} />);
    const link = await screen.findByTestId("nearby-business-link");
    expect(link.getAttribute("href")).toBe("/p/godson");
    expect(screen.getByText("No reviews yet")).toBeTruthy();
    // an unpriced business shows no invented floor
    expect(screen.queryByTestId("business-price-floor")).toBeNull();
  });

  it("groups by business and never leaks the action outside", async () => {
    wrap(
      <NearbyBusinesses
        items={[
          item({ id: "a" }),
          item({ id: "b", owner: { id: "v9", name: "Foshan enterprise", handle: "foshan" } }),
          item({ id: "c", owner: { id: "v1", name: "FASHIONWAY ANYDAY", handle: "fashionway" } }),
        ]}
      />,
    );
    const cards = await screen.findAllByTestId("nearby-business-card");
    expect(cards.length).toBe(2); // two businesses, not three item-cards
    const hrefs = screen
      .getAllByTestId("nearby-business-link")
      .map((a) => a.getAttribute("href"));
    expect(hrefs.every((h) => h.startsWith("/p/"))).toBe(true);
  });

  it("wears the tax-ready badge only when the public profile says so", async () => {
    invoicingAPI.sellerBadge.mockResolvedValue({ data: { invoicing: true } });
    wrap(<NearbyBusinesses items={[item()]} />);
    expect(await screen.findByTestId("tax-ready-chip")).toBeTruthy();

    invoicingAPI.sellerBadge.mockResolvedValue({ data: { invoicing: false } });
    const { container } = wrap(<NearbyBusinesses items={[item({ id: "z" })]} />);
    await waitFor(() => expect(invoicingAPI.sellerBadge).toHaveBeenCalled());
    expect(container.querySelector("[data-testid=tax-ready-chip]")).toBeNull();
  });

  it("renders nothing at all with no businesses", () => {
    const { container } = wrap(<NearbyBusinesses items={[]} />);
    expect(container.querySelector("[data-testid=nearby-businesses]")).toBeNull();
    // an ownerless record is not a business — it stays at item altitude
    const { container: second } = wrap(<NearbyBusinesses items={[item({ owner: null })]} />);
    expect(second.querySelector("[data-testid=nearby-businesses]")).toBeNull();
  });
});
