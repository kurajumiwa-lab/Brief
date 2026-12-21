import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import CuratedEdit, { editTabs } from "@/components/home/CuratedEdit";
import PromoBanner from "@/components/home/PromoBanner";
import WhyWasta from "@/components/home/WhyWasta";

describe("the near-you edit (docs/market-read-sharkninja.md)", () => {
  const items = [
    { id: "i-1", category: "kitchen" },
    { id: "i-2", category: "kitchen" },
    { id: "i-3", category: "dresses" },
    { id: "i-4" },
  ];

  it("derives tabs from the categories actually present, nothing invented", () => {
    expect(editTabs(items)).toEqual(["kitchen", "dresses"]);
  });

  it("renders the campaign header and real tabs, and hands the filter back", () => {
    const onChange = vi.fn();
    render(<CuratedEdit items={items} active="all" onChange={onChange} />);
    expect(screen.getByText("Find your perfect match, near you.")).toBeTruthy();
    expect(screen.getByTestId("edit-tab-all")).toBeTruthy();
    expect(screen.getByTestId("edit-tab-kitchen")).toBeTruthy();
    expect(screen.getByTestId("edit-tab-dresses")).toBeTruthy();
    fireEvent.click(screen.getByTestId("edit-tab-kitchen"));
    expect(onChange).toHaveBeenCalledWith("kitchen");
  });

  it("stays silent with fewer than two real category groups", () => {
    const { container } = render(<CuratedEdit items={[items[0], items[1]]} />);
    expect(container.querySelector("[data-testid=curated-edit]")).toBe(null);
    const empty = render(<CuratedEdit items={[]} />);
    expect(empty.container.querySelector("[data-testid=curated-edit]")).toBe(null);
  });

  it("names the next real event in the kicker, and stays silent without one", () => {
    render(<CuratedEdit items={items} active="all" occasion="Ramadhan Night Market" />);
    expect(screen.getByTestId("edit-occasion").textContent).toBe("Ahead of Ramadhan Night Market.");
    const without = render(<CuratedEdit items={items} active="all" />);
    expect(without.container.querySelector("[data-testid=edit-occasion]")).toBe(null);
  });
});

describe("the diaspora gift line (docs/market-read-sharkninja.md P3)", () => {
  it("carries their KE line on our rails — pay direct, deliver in Kenya", () => {
    render(
      <MemoryRouter>
        <PromoBanner plate="diaspora" />
      </MemoryRouter>,
    );
    expect(screen.getByText("Gift your loved ones in Kenya")).toBeTruthy();
    expect(screen.getByText(/you pay them directly/)).toBeTruthy();
    const cta = screen.getByRole("link", { name: /See diaspora gifts/i });
    expect(cta.getAttribute("href")).toBe("/browse?search=diaspora-gift");
  });
});

describe("why Wasta (the network's guarantees)", () => {
  it("publishes the four real benefits in the premium-benefits pattern", () => {
    render(<WhyWasta />);
    expect(screen.getByText("Trade-proven sellers")).toBeTruthy();
    expect(screen.getByText("Tax-ready invoices")).toBeTruthy();
    expect(screen.getByText("You pay direct. The proof stays.")).toBeTruthy();
    expect(screen.getByText("Free to read, free to publish")).toBeTruthy();
  });
});
