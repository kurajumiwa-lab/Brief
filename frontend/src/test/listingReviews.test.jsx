import { describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { render, screen, within } from "@testing-library/react";
import ReviewBreakdown from "@/components/reviews/ReviewBreakdown";
import { TrustFacts, trustFacts } from "@/components/trust/TrustBadges";

/**
 * THE HONEST BREAKDOWN. The bars come from the same published rows the
 * average is built from; nothing is invented when the count is zero, and a
 * seller with no reviews says nothing at all — never "0 reviews".
 */

const DATA = {
  shop: { id: "s1", handle: "gikomba_textiles", business_name: "Gikomba Textiles", rating_avg: 4.5, rating_count: 12, five_star: false },
  reviews: [
    { id: "r1", source: "member", rating: 5, verified: false, reviewer: { handle: "a", name: "A" } },
    { id: "r2", source: "branch", rating: 4, verified: true, reviewer: null },
  ],
  distribution: { "5": 7, "4": 3, "3": 2, "2": 0, "1": 0 },
  can_review: true,
};

const mount = (data, handle = "gikomba_textiles") =>
  render(
    <MemoryRouter>
      <ReviewBreakdown data={data} handle={handle} />
    </MemoryRouter>,
  );

describe("the listing review breakdown", () => {
  it("shows the average, the honest count and every histogram row", () => {
    mount(DATA);
    const block = screen.getByTestId("review-breakdown");
    expect(within(block).getByText("4.5")).toBeInTheDocument();
    expect(within(block).getByText("12 reviews")).toBeInTheDocument();

    const rows = within(block).getByTestId("review-histogram").querySelectorAll("li");
    expect(rows).toHaveLength(5);
    // 5★ → 7, 4★ → 3, 3★ → 2, 2★ → 0, 1★ → 0 — the bars and the count agree.
    expect(within(rows[0]).getByText("7")).toBeInTheDocument();
    expect(within(rows[1]).getByText("3")).toBeInTheDocument();
    expect(within(rows[2]).getByText("2")).toBeInTheDocument();
    expect(within(rows[3]).getByText("0")).toBeInTheDocument();
    expect(within(rows[4]).getByText("0")).toBeInTheDocument();
  });

  it("states till-code provenance only when the returned reviews support it", () => {
    mount(DATA);
    expect(screen.getByText(/till-code-verified customers/i)).toBeInTheDocument();

    const memberOnly = { ...DATA, reviews: [DATA.reviews[0]] };
    mount(memberOnly);
    expect(screen.queryAllByText(/till-code-verified customers/i)).toHaveLength(1); // first render only
  });

  it("links to the shop front where the full reviews live", () => {
    mount(DATA);
    const link = screen.getByRole("link", { name: /read the reviews/i });
    expect(link).toHaveAttribute("href", "/@gikomba_textiles");
  });

  it("is silent when the shop has no published reviews — no empty counters", () => {
    const { container } = mount({ ...DATA, shop: { ...DATA.shop, rating_avg: null, rating_count: 0 } });
    expect(container.firstChild).toBeNull();
  });

  it("is silent when there is no data at all — a failed read claims nothing", () => {
    const { container } = mount(null);
    expect(container.firstChild).toBeNull();
  });
});

describe("the rating graduated into the full trust list", () => {
  it("declares the average and count when reviews exist", () => {
    render(<TrustFacts owner={{ rating_avg: 4.5, rating_count: 12 }} />);
    expect(screen.getByText("4.5 · 12 reviews")).toBeInTheDocument();
  });

  it("says nothing when the count is zero — never '0 reviews'", () => {
    const facts = trustFacts({ rating_avg: null, rating_count: 0 });
    expect(facts.find((f) => f.key === "rating_average")).toBeUndefined();
  });

  it("says nothing when an average exists without a count — a half-claim is no claim", () => {
    const facts = trustFacts({ rating_avg: 4.5, rating_count: 0 });
    expect(facts.find((f) => f.key === "rating_average")).toBeUndefined();
  });

  it("joins the facts beside trades and member since, never instead of them", () => {
    const facts = trustFacts({
      movements_completed: 3,
      rating_avg: 5,
      rating_count: 1,
      created_at: "2024-02-01T00:00:00Z",
    });
    const keys = facts.map((f) => f.key);
    expect(keys).toContain("trades");
    expect(keys).toContain("rating_average");
    expect(keys).toContain("member_since");
    expect(facts.find((f) => f.key === "rating_average").label).toBe("5.0 · 1 review");
  });
});
