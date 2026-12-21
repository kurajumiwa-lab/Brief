import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PriceContext, { priceBand } from "@/components/listings/PriceContext";

const alternatives = [
  { id: "a1", unit_price: 35000 },
  { id: "a2", unit_price: 42000 },
  { id: "a3", wholesale_price: 38000 },
];

describe("where this price sits (docs/market-read-sharkninja.md P1)", () => {
  it("reads a band only from real priced listings, at least two", () => {
    expect(priceBand({ unit_price: 38000 }, alternatives)).toMatchObject({
      lo: 35000,
      hi: 42000,
      count: 3,
      position: "within the range",
    });
    expect(priceBand({ unit_price: 30000 }, alternatives)).toMatchObject({ position: "below the others" });
    expect(priceBand({ unit_price: 50000 }, alternatives)).toMatchObject({ position: "above the others" });
    // no price of our own: the band still stands, with no position claim
    expect(priceBand({}, alternatives).position).toBe(null);
    // one priced listing is not a comparison — silence, not a counter
    expect(priceBand({ unit_price: 10 }, [{ unit_price: 10 }])).toBe(null);
    expect(priceBand({ unit_price: 10 }, [])).toBe(null);
  });

  it("states the range and the count — never a computed market price", () => {
    render(<PriceContext item={{ unit_price: 30000, category: "appliances" }} alternatives={alternatives} />);
    const line = screen.getByTestId("price-context").textContent;
    expect(line).toContain("Others in appliances list between");
    expect(line).toContain("3 listings");
    expect(line).toContain("below the others");
  });

  it("renders nothing without a real comparison", () => {
    const { container } = render(<PriceContext item={{ unit_price: 10 }} alternatives={[]} />);
    expect(container.querySelector("[data-testid=price-context]")).toBe(null);
  });
});
