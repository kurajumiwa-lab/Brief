import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

vi.mock("@/lib/api", () => ({
  corridorAPI: { priceHint: vi.fn() },
}));

import { corridorAPI } from "@/lib/api";
import CorridorPriceGap from "@/components/listings/CorridorPriceGap";
import { regionFromPlace } from "@/config/regions";

/**
 * THE PRICE ALONG THE CORRIDOR. The range is a 45-day band from confirmed
 * local trades; the endpoint may answer { available: false } and the card
 * must then render nothing rather than invent a number. The listing's own
 * declared price is placed against the band with the exact gap in shillings.
 */

const HINT = {
  available: true,
  scope_label: "Nairobi Index",
  p25_kes: 37000,
  p75_kes: 45000,
  median_kes: 41000,
  fair_price_ceiling_kes: 46000,
  sample_count: 12,
};

const ITEM = { id: "l-1", name: "Air fryer", category: "Appliances", wholesale_price: 39000 };

beforeEach(() => {
  corridorAPI.priceHint.mockReset();
});

describe("the corridor price-gap card", () => {
  it("places a priced line against the band and states the exact gap above", async () => {
    corridorAPI.priceHint.mockResolvedValue({ data: HINT });
    render(<CorridorPriceGap item={{ ...ITEM, wholesale_price: 50000 }} sellerPlace="Nairobi" />);

    const card = await screen.findByTestId("corridor-price-gap");
    expect(card).toHaveTextContent("Nairobi Index");
    expect(card).toHaveTextContent("37,000");
    expect(card).toHaveTextContent("45,000");
    expect(card).toHaveTextContent("median");
    expect(card).toHaveTextContent("12 confirmed local trades over 45 days");

    const position = screen.getByTestId("corridor-gap-position");
    expect(position).toHaveAttribute("data-position", "above");
    expect(position).toHaveTextContent("This line sits Ksh 5,000 above the local range.");
  });

  it("states the gap below, and 'within' without a number to invent", async () => {
    corridorAPI.priceHint.mockResolvedValue({ data: HINT });
    const { unmount } = render(<CorridorPriceGap item={{ ...ITEM, wholesale_price: 30000 }} sellerPlace="Nairobi" />);
    const below = await screen.findByTestId("corridor-gap-position");
    expect(below).toHaveAttribute("data-position", "below");
    expect(below).toHaveTextContent("This line sits Ksh 7,000 below the local range.");
    unmount();

    render(<CorridorPriceGap item={ITEM} sellerPlace="Nairobi" />);
    const within = await screen.findByTestId("corridor-gap-position");
    expect(within).toHaveAttribute("data-position", "within");
    expect(within).toHaveTextContent("This line sits within the local range.");
  });

  it("is silent when the engine answers available: false — no number is invented", async () => {
    corridorAPI.priceHint.mockResolvedValue({ data: { available: false } });
    const { container } = render(<CorridorPriceGap item={ITEM} sellerPlace="Nairobi" />);
    await waitFor(() => expect(corridorAPI.priceHint).toHaveBeenCalled());
    expect(container.firstChild).toBeNull();
  });

  it("is silent without a known region, and never asks", () => {
    const { container } = render(<CorridorPriceGap item={ITEM} sellerPlace="Nowhere-in-particular" />);
    expect(container.firstChild).toBeNull();
    expect(corridorAPI.priceHint).not.toHaveBeenCalled();
  });

  it("asks with the region slug and the line's own category", async () => {
    corridorAPI.priceHint.mockResolvedValue({ data: HINT });
    render(<CorridorPriceGap item={ITEM} sellerPlace="Nairobi" />);
    await waitFor(() => expect(corridorAPI.priceHint).toHaveBeenCalled());
    const region = regionFromPlace("Nairobi");
    expect(corridorAPI.priceHint).toHaveBeenCalledWith(region.slug, { category: "Appliances" });
  });

  it("shows the range but claims no position when the line has no declared price", async () => {
    corridorAPI.priceHint.mockResolvedValue({ data: HINT });
    render(<CorridorPriceGap item={{ ...ITEM, wholesale_price: null, unit_price: null }} sellerPlace="Nairobi" />);
    const card = await screen.findByTestId("corridor-price-gap");
    expect(card).toHaveTextContent("37,000");
    expect(screen.queryByTestId("corridor-gap-position")).toBeNull();
    expect(card).toHaveTextContent("no declared price");
  });
});
