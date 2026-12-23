import { describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { render, screen, within } from "@testing-library/react";
import AlsoSourced from "@/components/listings/AlsoSourced";

/**
 * THE SHARED BUYER SET. Every row is counted from lines that actually reached
 * a buyer's shelf — shared buyers are named honestly, and a lonely line is
 * never given invented company.
 */

const ROWS = [
  {
    item: { id: "l-9", name: "Beans 1kg", wholesale_price: 180, images: ["https://example.com/b.jpg"] },
    shared_buyers: 2,
  },
  {
    item: { id: "l-8", name: "Rice 1kg", unit_price: 210, images: [] },
    shared_buyers: 1,
  },
];

const mount = (items) =>
  render(
    <MemoryRouter>
      <AlsoSourced items={items} />
    </MemoryRouter>,
  );

describe("buyers also sourced", () => {
  it("shows each shared line with its real count and a real link", () => {
    mount(ROWS);
    const section = screen.getByTestId("also-sourced");
    expect(within(section).getByText("Buyers also sourced")).toBeInTheDocument();

    const options = screen.getAllByTestId("also-sourced-option");
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveAttribute("href", "/listing/l-9");
    expect(within(options[0]).getByText("2 shared buyers")).toBeInTheDocument();
    expect(within(options[1]).getByText("1 shared buyer")).toBeInTheDocument();
  });

  it("says where the count comes from — shelves, never clicks", () => {
    mount(ROWS);
    expect(screen.getByText(/reached a buyer's shelf/)).toBeInTheDocument();
  });

  it("is silent when nobody shared — no invented company for a lonely line", () => {
    const { container } = mount([]);
    expect(container.firstChild).toBeNull();
  });

  it("is silent without data", () => {
    const { container } = mount(null);
    expect(container.firstChild).toBeNull();
  });

  it("drops a row whose count is zero or whose item is gone — a half-claim is no claim", () => {
    const { container } = mount([{ item: ROWS[0].item, shared_buyers: 0 }, { item: null, shared_buyers: 3 }]);
    expect(container.firstChild).toBeNull();
  });
});
