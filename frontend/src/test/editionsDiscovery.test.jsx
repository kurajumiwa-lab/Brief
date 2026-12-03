import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Editions discovery: the public feed. No account, a category filter, a
 * search, an invitation when the space is empty, and the publisher's own
 * editions when they are signed in.
 */

const api = vi.hoisted(() => ({ feed: vi.fn(), mine: vi.fn() }));
const auth = vi.hoisted(() => ({ vendor: null, token: null }));

vi.mock("@/lib/api", () => ({
  editionsAPI: api,
  apiError: (err, fallback) => err?.response?.data?.detail || fallback,
}));
vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) => selector(auth),
}));

import EditionsPage from "@/pages/editions/EditionsPage";

const cards = [
  {
    id: "1", slug: "come-with-us", title: "Come with us", summary: "A morning at the wholesale market.",
    category: "event", cover_url: null, cover_tone: "forest", slide_count: 5, opens: 3, taps: 1,
    publisher: { name: "Amina Otieno", handle: "amina" },
    subject: { kind: "event", title: "Sourcing trip", url: "/e/trip/site", state: "live" },
  },
  {
    id: "2", slug: "how-we-buy-maize", title: "How we buy maize", summary: "",
    category: "co_buy", cover_url: null, cover_tone: "gold", slide_count: 4, opens: 0, taps: 0,
    publisher: { name: "Kofi Mensah", handle: "kofi" },
    subject: { kind: "co_buy", title: "Maize, together", url: "/street", state: "live" },
  },
];

const empty = { items: [], total: 0 };

beforeEach(() => {
  api.feed.mockReset().mockResolvedValue({ data: { items: cards, total: 2 } });
  api.mine.mockReset().mockResolvedValue({ data: { items: [] } });
  auth.vendor = null;
  auth.token = null;
});

const renderPage = () => render(<MemoryRouter><EditionsPage /></MemoryRouter>);

describe("Editions discovery", () => {
  it("shows a public feed of covers, each with its category, title and publisher", async () => {
    renderPage();
    const list = await screen.findByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByRole("link")).toHaveAttribute("href", "/editions/come-with-us");
    // The title and category are on the card and again on the cover plate, so a
    // reader who sees only the picture still knows what they are looking at.
    expect(within(items[0]).getAllByText("Event")).toHaveLength(2);
    expect(within(items[0]).getAllByText("Come with us")).toHaveLength(2);
    expect(within(items[0]).getByText("Amina Otieno · 5 slides")).toBeInTheDocument();
    expect(within(items[1]).getAllByText("Co-buy")).toHaveLength(2);
    // A stranger is offered the way in, not a wall.
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/auth");
    expect(screen.getByRole("link", { name: /Publish an edition/ })).toHaveAttribute("href", "/auth");
  });

  it("filters by category and by words, and asks the server for both", async () => {
    renderPage();
    await screen.findAllByText("Come with us");
    fireEvent.click(screen.getByRole("button", { name: "Events" }));
    await waitFor(() => expect(api.feed).toHaveBeenLastCalledWith({ category: "event", limit: 48 }));
    api.feed.mockResolvedValue({ data: { items: [cards[0]], total: 1 } });
    expect(await screen.findByRole("button", { name: "Events" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "All" }));
    await waitFor(() => expect(api.feed).toHaveBeenLastCalledWith({ limit: 48 }));

    fireEvent.change(screen.getByLabelText("Search editions"), { target: { value: "maize" } });
    await waitFor(() => expect(api.feed).toHaveBeenLastCalledWith({ q: "maize", limit: 48 }), { timeout: 2000 });
  });

  it("turns an empty space into the seven doors, and an empty search into a way back", async () => {
    api.feed.mockResolvedValue({ data: empty });
    renderPage();
    expect(await screen.findByText("Be the first to publish here")).toBeInTheDocument();
    const doors = within(screen.getByRole("list")).getAllByRole("link");
    expect(doors).toHaveLength(7);
    expect(doors[0]).toHaveAttribute("href", "/editions/new?template=story");
    expect(doors.at(-1)).toHaveAttribute("href", "/editions/new?template=sponsored");

    fireEvent.click(screen.getByRole("button", { name: "Services" }));
    expect(await screen.findByText("Nothing matches that yet.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show everything" }));
    expect(await screen.findByText("Be the first to publish here")).toBeInTheDocument();
  });

  it("shows a publisher their own editions, drafts and counts included", async () => {
    auth.vendor = { business_name: "Amina Otieno" };
    auth.token = "token";
    api.mine.mockResolvedValue({
      data: {
        items: [
          { ...cards[0], status: "published", published_at: new Date().toISOString() },
          { ...cards[1], id: "3", title: "A draft", status: "draft", published_at: null },
        ],
      },
    });
    renderPage();
    const mine = await screen.findByRole("region", { name: "Your editions" });
    expect(within(mine).getAllByText("A draft")).toHaveLength(2);
    // One badge per edition, and the header above them is not a badge.
    expect(within(mine).getAllByText("Draft")).toHaveLength(1);
    expect(within(mine).getAllByText("Published")).toHaveLength(1);
    expect(within(mine).getByText("3 opens · 1 tap")).toBeInTheDocument();
    expect(within(mine).getByRole("link", { name: "Edit A draft" })).toHaveAttribute("href", "/editions/how-we-buy-maize/edit");
    expect(screen.getByRole("link", { name: /Publish an edition/ })).toHaveAttribute("href", "/editions/new");
    expect(screen.getByRole("link", { name: "Open Wasta" })).toHaveAttribute("href", "/");
  });

  it("says so when the feed could not be loaded", async () => {
    api.feed.mockRejectedValue({ response: { data: { detail: "The editions could not be loaded." } } });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("The editions could not be loaded.");
  });
});
