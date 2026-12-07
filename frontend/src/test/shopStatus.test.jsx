import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE STATUS ROW AND THE SHOP REVIEW — what a screen must not lose.
 *
 *   · a stranger reads the row and a shop's statuses; only a member posts
 *   · followed shops first, then nearby — the server's order is the screen's order
 *   · a view is counted by a member's account, or by a customer's device key
 *   · a price is shown in the currency it was stated in, never converted
 *   · a pinned status and its out-of-stock stamp stay on the shop's page
 *   · any member may review a shop, once, and may edit or remove that review
 */

const mocks = vi.hoisted(() => ({
  auth: { token: null, vendor: null },
  confirm: vi.fn(async () => true),
  api: {
    feed: vi.fn(),
    shop: vi.fn(),
    mine: vi.fn(),
    post: vi.fn(),
    pin: vi.fn(),
    stock: vi.fn(),
    remove: vi.fn(),
    view: vi.fn(),
    tap: vi.fn(),
    seen: vi.fn(),
    tapped: vi.fn(),
    followState: vi.fn(),
    follow: vi.fn(),
    unfollow: vi.fn(),
    upload: vi.fn(),
    stockMine: vi.fn(),
    reviewsRead: vi.fn(),
    reviewsByHandle: vi.fn(),
    reviewsWrite: vi.fn(),
    reviewsEdit: vi.fn(),
    reviewsRemove: vi.fn(),
  },
  sokoMine: vi.fn(),
}));

vi.mock("@/stores/authStore", () => ({ useAuthStore: (selector) => selector(mocks.auth) }));
vi.mock("@/stores/uiStore", () => ({ useUIStore: (selector) => selector({ askConfirm: mocks.confirm }) }));
vi.mock("@/components/ui/Toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/sokoApi", () => ({ sokoAPI: { mine: (...args) => mocks.sokoMine(...args) } }));
vi.mock("@/lib/api", () => ({
  apiError: (error, fallback) => error?.response?.data?.detail || fallback,
  statusesAPI: {
    feed: (...args) => mocks.api.feed(...args),
    shop: (...args) => mocks.api.shop(...args),
    mine: (...args) => mocks.api.mine(...args),
    post: (...args) => mocks.api.post(...args),
    pin: (...args) => mocks.api.pin(...args),
    stock: (...args) => mocks.api.stock(...args),
    remove: (...args) => mocks.api.remove(...args),
    view: (...args) => mocks.api.view(...args),
    tap: (...args) => mocks.api.tap(...args),
    seen: (...args) => mocks.api.seen(...args),
    tapped: (...args) => mocks.api.tapped(...args),
    followState: (...args) => mocks.api.followState(...args),
    follow: (...args) => mocks.api.follow(...args),
    unfollow: (...args) => mocks.api.unfollow(...args),
  },
  shopReviewsAPI: {
    read: (...args) => mocks.api.reviewsRead(...args),
    byHandle: (...args) => mocks.api.reviewsByHandle(...args),
    write: (...args) => mocks.api.reviewsWrite(...args),
    edit: (...args) => mocks.api.reviewsEdit(...args),
    remove: (...args) => mocks.api.reviewsRemove(...args),
  },
  fileAPI: { upload: (...args) => mocks.api.upload(...args) },
  stockAPI: { mine: (...args) => mocks.api.stockMine(...args) },
}));

import RatingBadge from "@/components/reviews/RatingBadge";
import ShopReviews from "@/components/reviews/ShopReviews";
import ShopStatuses from "@/components/status/ShopStatuses";
import StatusCarousel from "@/components/status/StatusCarousel";
import { statusPrice, statusSaving, timeLeft } from "@/config/statuses";

const ok = (data) => Promise.resolve({ data });
const inHours = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString();

const group = (over = {}) => ({
  vendor: {
    id: "shop-1", handle: "kitchen_one", business_name: "Kitchen One", place: "Kondele, Kisumu",
    rating_avg: 4.5, rating_count: 2,
  },
  following: true,
  distance_km: 0.4,
  unseen: true,
  latest_at: new Date().toISOString(),
  statuses: [{
    id: "s1", kind: "text", purpose: "offer", body: "Lunch plate, 12.30", media_url: null,
    created_at: new Date().toISOString(), expires_at: inHours(6), viewed: false,
    price_amount: 350, price_currency: "KES", was_amount: 500, discount_percent: null,
    pinned: false, out_of_stock: false,
    product: { type: "soko", id: "l1", name: "Lunch plate", to: "/l/WST-ABC234", available: 20 },
  }],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth = { token: null, vendor: null };
  mocks.api.feed.mockReturnValue(ok({ groups: [group()] }));
  mocks.api.shop.mockReturnValue(ok({ shop: {}, statuses: [] }));
  mocks.api.mine.mockReturnValue(ok({ statuses: [] }));
  mocks.api.post.mockReturnValue(ok({ id: "s9", expires_at: inHours(24) }));
  mocks.api.pin.mockReturnValue(ok({ pinned: true }));
  mocks.api.stock.mockReturnValue(ok({ out_of_stock: true }));
  mocks.api.remove.mockReturnValue(ok({ removed: true }));
  mocks.api.view.mockReturnValue(ok({ viewed: true, new: true }));
  mocks.api.tap.mockReturnValue(ok({ tapped: true, new: true }));
  mocks.api.seen.mockReturnValue(ok({ viewed: true, new: true }));
  mocks.api.tapped.mockReturnValue(ok({ tapped: true, new: true }));
  mocks.api.followState.mockReturnValue(ok({ following: false, followers: 3 }));
  mocks.api.stockMine.mockReturnValue(ok([{ id: "st1", name: "Beans 2 kg" }]));
  mocks.sokoMine.mockReturnValue(ok({ items: [{ id: "l1", title: "Lunch plate", reference: "WST-ABC234", status: "active" }] }));
});

const renderAt = (ui, path = "/") =>
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={ui} /></Routes></MemoryRouter>);

describe("the status row", () => {
  it("shows the shops the server ordered, and a stranger can read them", async () => {
    mocks.api.feed.mockReturnValue(ok({
      groups: [
        group(),
        group({
          vendor: { id: "shop-2", handle: "far_shop", business_name: "Far Shop", rating_avg: null, rating_count: 0 },
          following: false, distance_km: 27, unseen: false,
          statuses: [{ ...group().statuses, id: "s2", viewed: true, price_amount: 3000, price_currency: "UGX" }],
        }),
      ],
    }));
    renderAt(<StatusCarousel scope={{ lat: -0.09, lng: 34.77, radius_km: 50 }} />);

    const shops = await screen.findAllByTestId("status-shop");
    expect(shops.map((node) => node.textContent)).toEqual([
      expect.stringContaining("Kitchen One"),
      expect.stringContaining("Far Shop"),
    ]);
    expect(shops[0]).toHaveTextContent("Following");
    expect(shops[1]).toHaveTextContent("27 km");
    // A stranger has no "your status" tile: posting needs an account.
    expect(screen.queryByTestId("status-post")).toBeNull();
    expect(mocks.api.feed).toHaveBeenCalledWith({ lat: -0.09, lng: 34.77, radius_km: 50 });
  });

  it("renders nothing when there is nothing to show", async () => {
    mocks.api.feed.mockReturnValue(ok({ groups: [] }));
    const { container } = renderAt(<StatusCarousel />);
    await waitFor(() => expect(mocks.api.feed).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("opens a status full screen, counts the view by device, and shows the price as stated", async () => {
    renderAt(<StatusCarousel />);
    fireEvent.click(await screen.findByTestId("status-shop"));

    const viewer = await screen.findByTestId("status-viewer");
    expect(within(viewer).getByText("Lunch plate, 12.30")).toBeInTheDocument();
    expect(within(viewer).getByText("Offer")).toBeInTheDocument();
    // The formatter uses a non-breaking space between the code and the amount,
    // and en-KE writes shillings of Kenya as "Ksh".
    expect(within(viewer).getByText(/Ksh\s350/)).toBeInTheDocument();
    expect(within(viewer).getByText(/Ksh\s500/)).toBeInTheDocument();
    expect(within(viewer).getByText("30% off")).toBeInTheDocument();
    // No account: counted by the device key, never by a name.
    expect(mocks.api.seen).toHaveBeenCalledWith("s1");
    expect(mocks.api.view).not.toHaveBeenCalled();
  });

  it("counts a member's view by account and a tap on the product", async () => {
    mocks.auth = { token: "t", vendor: { id: "me", country: "KE" } };
    renderAt(<StatusCarousel />);
    fireEvent.click(await screen.findByTestId("status-shop"));
    await screen.findByTestId("status-viewer");
    expect(mocks.api.view).toHaveBeenCalledWith("s1");
    expect(mocks.api.seen).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("status-product"));
    expect(mocks.api.tap).toHaveBeenCalledWith("s1");
  });

  it("moves through one shop's statuses by tapping, and closes after the last", async () => {
    mocks.api.feed.mockReturnValue(ok({
      groups: [group({
        statuses: [
          group().statuses[0],
          { ...group().statuses[0], id: "s2", body: "Supper, 7pm", viewed: true, price_amount: null, was_amount: null, product: null },
        ],
      })],
    }));
    renderAt(<StatusCarousel />);
    fireEvent.click(await screen.findByTestId("status-shop"));

    const viewer = await screen.findByTestId("status-viewer");
    expect(within(viewer).getByText("Lunch plate, 12.30")).toBeInTheDocument();
    // Each status is counted once, as it comes on screen.
    expect(mocks.api.seen).toHaveBeenCalledTimes(1);

    fireEvent.click(within(viewer).getByLabelText("Next update"));
    expect(within(viewer).getByText("Supper, 7pm")).toBeInTheDocument();
    expect(mocks.api.seen).toHaveBeenCalledWith("s2");
    // Nothing to go back to from the first one.
    fireEvent.click(within(viewer).getByLabelText("Previous update"));
    expect(within(viewer).getByText("Lunch plate, 12.30")).toBeInTheDocument();

    fireEvent.click(within(viewer).getByLabelText("Next update"));
    fireEvent.click(within(viewer).getByLabelText("Next update"));
    await waitFor(() => expect(screen.queryByTestId("status-viewer")).toBeNull());
  });

  it("keeps the status being read open, and on its shop, when the row refreshes", async () => {
    mocks.api.feed
      .mockReturnValueOnce(ok({
        groups: [
          group(),
          group({ vendor: { id: "shop-2", handle: "far_shop", business_name: "Far Shop", rating_avg: null, rating_count: 0 } }),
        ],
      }))
      .mockReturnValueOnce(ok({
        // The same two shops, the other way round, and a new status on the first.
        groups: [
          group({ vendor: { id: "shop-2", handle: "far_shop", business_name: "Far Shop", rating_avg: null, rating_count: 0 } }),
          group({ statuses: [{ ...group().statuses, id: "s1b", body: "Supper, 7pm" }] }),
        ],
      }));
    const { rerender } = renderAt(<StatusCarousel scope={{ lat: -0.09, lng: 34.77, radius_km: 50 }} />);
    fireEvent.click((await screen.findAllByTestId("status-shop"))[0]);
    expect(await within(await screen.findByTestId("status-viewer")).findByText("Lunch plate, 12.30")).toBeInTheDocument();

    // The scope changes, so the row is read again and comes back in a new order.
    rerender(<MemoryRouter initialEntries={["/"]}><Routes><Route path="*" element={<StatusCarousel scope={{ lat: -0.09, lng: 34.77, radius_km: 15 }} />} /></Routes></MemoryRouter>);

    const viewer = await screen.findByTestId("status-viewer");
    expect(within(viewer).getByText("Kitchen One")).toBeInTheDocument();
    expect(within(viewer).getByText("Supper, 7pm")).toBeInTheDocument();
    expect(within(viewer).queryByText("Far Shop")).toBeNull();
  });

  it("stamps an out-of-stock status and closes on Escape", async () => {
    mocks.api.feed.mockReturnValue(ok({
      groups: [group({ statuses: [{ ...group().statuses, out_of_stock: true, pinned: true }] })],
    }));
    renderAt(<StatusCarousel />);
    fireEvent.click(await screen.findByTestId("status-shop"));
    const viewer = await screen.findByTestId("status-viewer");
    expect(within(viewer).getByTestId("status-out-of-stock")).toBeInTheDocument();
    expect(within(viewer).getByText("Pinned")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("status-viewer")).toBeNull());
  });
});

describe("posting a status", () => {
  it("sends what the seller chose: purpose, price, period, pin and product", async () => {
    mocks.auth = { token: "t", vendor: { id: "me", country: "UG" } };
    renderAt(<StatusCarousel />);
    fireEvent.click(await screen.findByTestId("status-post"));

    const form = await screen.findByTestId("status-form");
    fireEvent.change(within(form).getByLabelText(/^What is today/), { target: { value: "Rolex, hot" } });
    fireEvent.change(within(form).getByLabelText(/^Price/), { target: { value: "3000" } });
    fireEvent.change(within(form).getByLabelText(/^How long/), { target: { value: "72" } });
    fireEvent.change(within(form).getByLabelText(/^About a product/), { target: { value: "soko:l1" } });
    fireEvent.click(within(form).getByTestId("status-pin"));
    fireEvent.click(within(form).getByTestId("status-submit"));

    await waitFor(() => expect(mocks.api.post).toHaveBeenCalled());
    expect(mocks.api.post).toHaveBeenCalledWith({
      kind: "text",
      body: "Rolex, hot",
      media_url: null,
      purpose: "offer",
      price_amount: 3000,
      // The shop trades in Uganda, so the price is stated in shillings of Uganda.
      price_currency: "UGX",
      was_amount: null,
      discount_percent: null,
      stock_item_id: null,
      listing_id: "l1",
      hours: 72,
      pinned: true,
    });
  });

  it("leaves the composer open on what was posted while the row is read again", async () => {
    mocks.auth = { token: "t", vendor: { id: "me", country: "KE" } };
    // The second read of the row is still on its way when the post lands.
    mocks.api.feed
      .mockReturnValueOnce(ok({ groups: [group()] }))
      .mockReturnValueOnce(new Promise(() => {}));
    mocks.api.mine.mockReturnValue(ok({
      statuses: [{ ...group().statuses, id: "s9", body: "Rolex, hot", price_amount: 3000, price_currency: "UGX" }],
    }));
    renderAt(<StatusCarousel />);
    fireEvent.click(await screen.findByTestId("status-post"));

    const form = await screen.findByTestId("status-form");
    fireEvent.change(within(form).getByLabelText(/^What is today/), { target: { value: "Rolex, hot" } });
    fireEvent.change(within(form).getByLabelText(/^Price/), { target: { value: "3000" } });
    fireEvent.click(within(form).getByTestId("status-submit"));

    // Not closed, not reset: the seller sees it under "Yours" straight away.
    const mine = await screen.findByTestId("status-mine");
    expect(within(mine).getByText("Rolex, hot")).toBeInTheDocument();
    // The desk is still there, now on "Yours": what was typed is not lost.
    expect(screen.getByRole("tablist", { name: "Status desk" })).toBeInTheDocument();
    expect(screen.getByTestId("status-tab-yours")).toHaveAttribute("aria-selected", "true");
    expect(mocks.api.feed).toHaveBeenCalledTimes(2);
  });

  it("hides the price on a reminder, and shows the server's own words when it refuses", async () => {
    mocks.auth = { token: "t", vendor: { id: "me", country: "KE" } };
    mocks.api.post.mockImplementation(() => Promise.reject({
      response: { data: { detail: "The old price has to be higher than the price now." } },
    }));
    renderAt(<StatusCarousel />);
    fireEvent.click(await screen.findByTestId("status-post"));

    const form = await screen.findByTestId("status-form");
    fireEvent.change(within(form).getByLabelText(/^What is today/), { target: { value: "We close at 5" } });
    fireEvent.change(within(form).getByLabelText(/^What is it for/), { target: { value: "reminder" } });
    expect(within(form).queryByLabelText(/^Price/)).toBeNull();

    fireEvent.click(within(form).getByTestId("status-submit"));
    expect(await within(form).findByRole("alert")).toHaveTextContent("The old price has to be higher than the price now.");
    expect(mocks.api.post).toHaveBeenCalledWith(expect.objectContaining({ purpose: "reminder", price_amount: null }));
  });

  it("lets the seller pin, stamp out of stock and remove what is already out", async () => {
    mocks.auth = { token: "t", vendor: { id: "me", country: "KE" } };
    mocks.api.mine.mockReturnValue(ok({
      statuses: [{
        id: "s1", purpose: "price", body: "Beans 2 kg", price_amount: 180, price_currency: "KES",
        expires_at: inHours(-2), pinned: true, out_of_stock: true, live: false, view_count: 12, tap_count: 3,
      }],
    }));
    renderAt(<StatusCarousel />);
    fireEvent.click(await screen.findByTestId("status-post"));
    fireEvent.click(await screen.findByTestId("status-tab-yours"));

    const mine = await screen.findByTestId("status-mine");
    expect(within(mine).getByText("Ended — kept by its pin")).toBeInTheDocument();
    expect(within(mine).getByText("Out of stock")).toBeInTheDocument();
    expect(within(mine).getByText("12 reached")).toBeInTheDocument();

    fireEvent.click(within(mine).getByRole("button", { name: /Back in stock/ }));
    await waitFor(() => expect(mocks.api.stock).toHaveBeenCalledWith("s1", true));
    fireEvent.click(within(mine).getByRole("button", { name: /Unpin/ }));
    await waitFor(() => expect(mocks.api.pin).toHaveBeenCalledWith("s1", false));
    fireEvent.click(within(mine).getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(mocks.api.remove).toHaveBeenCalledWith("s1"));
  });
});

describe("a shop's own page", () => {
  it("keeps a pinned status and its out-of-stock stamp after it ended", async () => {
    mocks.api.shop.mockReturnValue(ok({
      shop: { id: "shop-1", handle: "kitchen_one", business_name: "Kitchen One", rating_avg: 5, rating_count: 1 },
      statuses: [{
        id: "s1", purpose: "price", body: "Beans 2 kg", price_amount: 180, price_currency: "KES",
        expires_at: inHours(-30), pinned: true, out_of_stock: true, viewed: false,
      }],
    }));
    renderAt(<ShopStatuses handle="kitchen_one" />);

    const section = await screen.findByTestId("shop-statuses");
    expect(within(section).getByTestId("shop-status-pinned")).toBeInTheDocument();
    expect(within(section).getByTestId("shop-status-out-of-stock")).toBeInTheDocument();
    expect(within(section).getByText("Ended")).toBeInTheDocument();
    expect(within(section).getByText(/Ksh\s180/)).toBeInTheDocument();
    expect(mocks.api.shop).toHaveBeenCalledWith("kitchen_one");
  });

  it("says nothing when the shop has posted nothing", async () => {
    const { container } = renderAt(<ShopStatuses handle="quiet_shop" />);
    await waitFor(() => expect(mocks.api.shop).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe("reviews of a shop", () => {
  const reviews = (over = {}) => ({
    shop: { id: "shop-1", handle: "kitchen_one", business_name: "Kitchen One", rating_avg: 4.5, rating_count: 2, five_star: false },
    reviews: [
      { id: "r1", source: "member", rating: 5, comment: "Great lunch.", created_at: new Date().toISOString(), reviewer: { id: "v2", handle: "ann", name: "Ann" }, mine: false, verified: false },
      { id: "r2", source: "branch", rating: 4, comment: "Quick service.", created_at: new Date().toISOString(), reviewer: null, branch: { id: "b1", name: "Main road" }, mine: false, verified: true },
    ],
    branches: [{ id: "b1", name: "Main road" }],
    mine: null,
    can_review: false,
    ...over,
  });

  it("lets a stranger read every review, and asks for an account only to write one", async () => {
    mocks.api.reviewsByHandle.mockReturnValue(ok(reviews()));
    renderAt(<ShopReviews handle="kitchen_one" />);

    const section = await screen.findByTestId("shop-reviews");
    expect(within(section).getAllByTestId("shop-review")).toHaveLength(2);
    expect(within(section).getByText("Great lunch.")).toBeInTheDocument();
    expect(within(section).getByText("A customer")).toBeInTheDocument();
    expect(within(section).getByText("Till code")).toBeInTheDocument();
    expect(within(section).getByRole("link", { name: "Sign in" })).toBeInTheDocument();
    expect(within(section).queryByTestId("review-form")).toBeNull();
    expect(within(section).getByTestId("rating-badge")).toHaveTextContent("4.5");
  });

  it("lets a member write one review, then edit and remove it", async () => {
    mocks.auth = { token: "t", vendor: { id: "v9", country: "KE" } };
    mocks.api.reviewsRead.mockReturnValue(ok(reviews({ can_review: true })));
    mocks.api.reviewsWrite.mockReturnValue(ok({ id: "r9", rating: 5 }));
    mocks.api.reviewsEdit.mockReturnValue(ok({ id: "r9", rating: 4 }));
    mocks.api.reviewsRemove.mockReturnValue(ok({ removed: true }));
    renderAt(<ShopReviews shopId="shop-1" />);

    const form = await screen.findByTestId("review-form");
    // The next read is what the server would answer once the review exists:
    // the form becomes an edit, and the button says so.
    mocks.api.reviewsRead.mockReturnValue(ok(reviews({
      can_review: true, mine: { id: "r9", rating: 5, comment: "Served on time." },
    })));
    fireEvent.click(within(form).getByTestId("review-star-5"));
    fireEvent.change(within(form).getByLabelText(/^A sentence/), { target: { value: "Served on time." } });
    fireEvent.click(within(form).getByTestId("review-submit"));
    await waitFor(() => expect(mocks.api.reviewsWrite).toHaveBeenCalledWith("shop-1", { rating: 5, comment: "Served on time." }));

    await screen.findByRole("button", { name: "Update my review" });
    fireEvent.click(screen.getByTestId("review-star-4"));
    fireEvent.click(screen.getByTestId("review-submit"));
    await waitFor(() => expect(mocks.api.reviewsEdit).toHaveBeenCalledWith("shop-1", { rating: 4, comment: "Served on time." }));

    fireEvent.click(screen.getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(mocks.api.reviewsRemove).toHaveBeenCalledWith("shop-1"));
  });

  it("will not post a review with no stars", async () => {
    mocks.auth = { token: "t", vendor: { id: "v9", country: "KE" } };
    mocks.api.reviewsRead.mockReturnValue(ok(reviews({ can_review: true })));
    renderAt(<ShopReviews shopId="shop-1" />);
    fireEvent.click(within(await screen.findByTestId("review-form")).getByTestId("review-submit"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a number of stars first.");
    expect(mocks.api.reviewsWrite).not.toHaveBeenCalled();
  });

  it("says why a shop with five stars is at the top", async () => {
    mocks.api.reviewsByHandle.mockReturnValue(ok(reviews({
      shop: { id: "shop-1", handle: "kitchen_one", business_name: "Kitchen One", rating_avg: 5, rating_count: 3, five_star: true },
    })));
    renderAt(<ShopReviews handle="kitchen_one" />);
    const section = await screen.findByTestId("shop-reviews");
    expect(within(section).getByText(/shown first/i)).toBeInTheDocument();
    expect(within(section).getByText("Top rated")).toBeInTheDocument();
  });
});

describe("the words on a status", () => {
  it("never converts a price, and says how long is left", () => {
    expect(statusPrice({ price_amount: 3000, price_currency: "UGX" }).replace(/\s/g, " ")).toBe("UGX 3,000");
    expect(statusPrice({ price_amount: null })).toBe("");
    expect(statusSaving({ price_amount: 350, was_amount: 500 })).toBe(30);
    expect(statusSaving({ price_amount: 350, was_amount: 300 })).toBeNull();
    expect(timeLeft(inHours(3))).toBe("3 h left");
    expect(timeLeft(inHours(50))).toBe("3 days left");
    expect(timeLeft(inHours(-1))).toBe("Ended");
  });

  it("shows no rating rather than a zero", () => {
    const { container, rerender } = render(<RatingBadge avg={null} count={0} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<RatingBadge avg={4.5} count={2} />);
    expect(screen.getByTestId("rating-badge")).toHaveTextContent("4.5");
  });
});
