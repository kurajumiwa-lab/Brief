import { describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { render, screen, within } from "@testing-library/react";
import MoreFromCounter from "@/components/listings/MoreFromCounter";

/**
 * THE HONEST SWATCH ROW. Every option is its own listing — no variant matrix
 * is invented, nothing is shown when the counter has nothing else, and a
 * missing price is "not stated", never a guess.
 */

const ITEMS = [
  { id: "l-2", name: "Kitenge — red/blue", wholesale_price: 450, images: ["https://example.com/a.jpg"] },
  { id: "l-3", name: "Kitenge — green", unit_price: 500, images: [] },
  { id: "l-4", name: "Kitenge — large piece", wholesale_price: null, unit_price: null, images: [] },
];

const mount = (props) =>
  render(
    <MemoryRouter>
      <MoreFromCounter items={ITEMS} category="Textiles" shopName="Gikomba Textiles" {...props} />
    </MemoryRouter>,
  );

describe("more from this counter", () => {
  it("shows each option as its own listing, with name, price and a real link", () => {
    mount({});
    const section = screen.getByTestId("more-from-counter");
    expect(within(section).getByText("More from this counter")).toBeInTheDocument();
    expect(within(section).getByText(/Other Textiles lines from Gikomba Textiles/)).toBeInTheDocument();

    const options = screen.getAllByTestId("counter-option");
    expect(options).toHaveLength(3);
    expect(options[0]).toHaveAttribute("href", "/listing/l-2");
    expect(within(options[0]).getByText("Kitenge — red/blue")).toBeInTheDocument();
    expect(within(options[1]).getByText("Kitenge — green")).toBeInTheDocument();
  });

  it("says 'not stated' when a counter has declared no price — never a guess", () => {
    mount({});
    const options = screen.getAllByTestId("counter-option");
    expect(within(options[2]).getByText("not stated")).toBeInTheDocument();
  });

  it("is silent when the counter has nothing else to show — no empty shelf", () => {
    const { container } = mount({ items: [] });
    expect(container.firstChild).toBeNull();
  });

  it("is silent when there are no items at all", () => {
    const { container } = mount({ items: null });
    expect(container.firstChild).toBeNull();
  });

  it("copes without a category or shop name — the line just gets simpler", () => {
    mount({ category: null, shopName: null });
    expect(screen.getByText(/Other lines from this shop/)).toBeInTheDocument();
  });
});
