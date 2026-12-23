import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ListingCard from "@/components/listings/ListingCard";
import {
  TRUST_GAPS, TrustFacts, TrustSignal, contactConfirmed, memberSince, trustFacts,
} from "@/components/trust/TrustBadges";
import { SORT_OPTIONS } from "@/components/discover/SortOptions";

/**
 * THE SECOND DESIGN REVIEW, AS ASSERTIONS.
 *
 * It asked for a stronger card hierarchy, a `View details` action, trust
 * indicators, and a fuller sort. Three of those are cheap to *look* done and
 * expensive to do honestly, so each has a test here:
 *
 *   · A trust badge must be earned. A brand-new seller gets "New on Wasta",
 *     never a green tick and never a rating.
 *   · A response rate does not exist in this product (and a rating existed nowhere when this was written —
 *     it has since graduated, from published shop reviews). Both are
 *     recorded as gaps, so no screen can quietly invent one.
 *   · Every sort option must be an ordering of data that exists.
 */

const owner = (patch = {}) => ({
  id: "v-1",
  handle: "milimani",
  name: "Milimani Cereals",
  movements_completed: 0,
  confirmed_trade_proofs: 0,
  contact_exposed: false,
  is_verified: false,
  ...patch,
});

const item = (patch = {}) => ({
  id: "l-1",
  kind: "listing",
  to: "/listing/l-1",
  title: "Maize flour 2kg",
  location: "Kisumu central",
  price_kes: 500,
  owner: owner(),
  counts: {},
  meta: {},
  ...patch,
});

const renderCard = (props) =>
  render(
    <MemoryRouter>
      <ListingCard item={item(props)} />
    </MemoryRouter>,
  );

describe("the card hierarchy", () => {
  it("puts the title, the price and one action on the card", () => {
    renderCard();
    expect(screen.getByRole("heading", { name: "Maize flour 2kg" })).toBeInTheDocument();
    expect(screen.getByTestId("listing-card-price")).toHaveTextContent("KSh 500");
    const action = screen.getByTestId("listing-card-action");
    expect(action).toHaveTextContent("View details");
    // It goes to the record the card is about, not to a transaction this card
    // cannot run.
    expect(action).toHaveAttribute("href", "/listing/l-1");
  });

  it("falls back to the seller's page when there is no listing page", () => {
    renderCard({ to: null });
    expect(screen.getByTestId("listing-card-action")).toHaveAttribute("href", "/@milimani");
  });

  it("says 'Price on request' rather than inventing a figure", () => {
    renderCard({ price_kes: null });
    expect(screen.getByTestId("listing-card-price")).toHaveTextContent("Price on request");
  });

  it("keeps the level chip other screens assert on", () => {
    renderCard();
    expect(screen.getByTestId("region-card-level")).toHaveTextContent(/^Lvl \d/);
  });
});

describe("trust is a record, not a decoration", () => {
  it("gives a brand-new seller no green tick at all", () => {
    render(<TrustSignal owner={owner()} />);
    const signal = screen.getByTestId("trust-signal");
    expect(signal).toHaveAttribute("data-signal", "none");
    expect(signal).toHaveTextContent(/new on wasta/i);
    expect(signal.textContent).not.toMatch(/verified/i);
  });

  it("only calls a business verified when a claim says so", () => {
    render(<TrustSignal owner={owner({ claim_status: "verified" })} />);
    expect(screen.getByTestId("trust-signal")).toHaveAttribute("data-signal", "verified_business");
    // A pending claim is not a verified one.
    render(<TrustSignal owner={owner({ claim_status: "pending" })} />);
    expect(screen.getAllByTestId("trust-signal")[1]).not.toHaveAttribute(
      "data-signal",
      "verified_business",
    );
  });

  it("shows a trade count from the record, and nothing when there is none", () => {
    expect(trustFacts(owner({ movements_completed: 2, confirmed_trade_proofs: 1 })))
      .toContainEqual({ key: "trades", label: "3 trades on record", value: 3 });
    expect(trustFacts(owner()).some((fact) => fact.key === "trades")).toBe(false);
  });

  it("derives 'member since' only from a real join date", () => {
    expect(memberSince(owner())).toBeNull();
    expect(memberSince(owner({ created_at: "2024-02-11T09:00:00Z" }))).toBe("Feb 2024");
  });

  it("counts a verified phone or email as a confirmed contact route", () => {
    expect(contactConfirmed(owner())).toBe(false);
    expect(contactConfirmed(owner({ contact_exposed: true }))).toBe(true);
    expect(contactConfirmed(owner({ phone_verified_at: "2026-01-01T00:00:00" }))).toBe(true);
  });

  it("renders the full list on a listing page and nothing when it is empty", () => {
    const { container } = render(
      <TrustFacts owner={owner({ is_verified: true, movements_completed: 4 })} />,
    );
    const facts = within(container).getAllByTestId("trust-fact");
    expect(facts.map((node) => node.getAttribute("data-signal"))).toEqual([
      "verified_standing",
      "trades",
    ]);

    // A confirmed institutional claim wins the one verification line.
    const shop = render(<TrustFacts owner={owner({ claim_status: "verified", is_verified: true })} />);
    expect(
      within(shop.container).getAllByTestId("trust-fact").map((node) => node.getAttribute("data-signal")),
    ).toEqual(["verified_business"]);

    const empty = render(<TrustFacts owner={owner()} />);
    expect(empty.container).toBeEmptyDOMElement();
  });

  it("names the trust signals the product does not have yet", () => {
    // The star rating graduated exactly where the old comment said it would:
    // published shop reviews feed owner.rating_avg, and it is declared in
    // trustFacts() — the full list, never the card signal. What is left is
    // still declared here so a screen cannot quietly invent it.
    expect(Object.keys(TRUST_GAPS).sort()).toEqual(["response_rate", "reviews"]);
    const rating = trustFacts({ rating_avg: 4.5, rating_count: 2 }).find((f) => f.key === "rating_average");
    expect(rating.label).toBe("4.5 · 2 reviews");
  });
});

describe("the sort is an ordering of data that exists", () => {
  it("offers exactly the orderings the feed can honour", () => {
    expect(SORT_OPTIONS.map((option) => option.value)).toEqual([
      "popular", "closest", "price_low", "price_high", "newest",
    ]);
  });

  it("does not offer a rating sort while there are no ratings", () => {
    expect(SORT_OPTIONS.some((option) => /rated/i.test(option.label))).toBe(false);
  });
});
