import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Editions as a destination: the African Stories Network front page and the
 * policy that makes its trust promise binding. What is pinned here is the
 * repositioning itself — the identity, the editor's pick chosen by what
 * readers read (never by what an advertiser paid), the publications as
 * real filterable desks, and the three-way disclosure distinction on the
 * card and in the reader.
 */

const api = vi.hoisted(() => ({ feed: vi.fn(), read: vi.fn(), open: vi.fn(), tap: vi.fn() }));
const auth = vi.hoisted(() => ({ vendor: null, token: null }));

vi.mock("@/lib/api", () => ({
  editionsAPI: api,
  apiError: (err, fallback) => err?.response?.data?.detail || fallback,
}));
vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) => selector(auth),
}));

import EditionsHome from "@/pages/editions/EditionsHome";
import EditionsPolicyPage from "@/pages/editions/EditionsPolicyPage";
import EditionViewer from "@/components/editions/EditionViewer";

const words = Array.from({ length: 420 }, (_, i) => `word${i}`).join(" ");
const slides = [
  { kind: "cover", heading: "Fresh from the market" },
  { kind: "story", heading: "What happened", body: words },
];

const cards = [
  {
    id: "1", slug: "border-traders", title: "Traders at the border", summary: "How the women who move goods across borders really work.",
    category: "story", section: "enterprise", cover_url: null, cover_tone: "forest",
    slide_count: 2, opens: 12, taps: 0, slides,
    publisher: { name: "Wasta Editorial Desk", handle: "wasta" },
    subject: null,
  },
  {
    id: "2", slug: "the-picked-poem", title: "A poem for the rains", summary: "An essay on waiting.",
    category: "story", section: "ideas", cover_url: null, cover_tone: "gold",
    slide_count: 2, opens: 200, taps: 0, slides,
    publisher: { name: "Njeri W.", handle: "njeri" },
    subject: null,
  },
  {
    id: "3", slug: "the-sponsor", title: "The sponsor", summary: "A paid partnership.",
    category: "sponsored", section: null, cover_url: null, cover_tone: "ink",
    slide_count: 2, opens: 999, taps: 0, slides,
    publisher: { name: "Brand Co", handle: "brand" },
    subject: null,
  },
];

beforeEach(() => {
  api.feed.mockReset().mockResolvedValue({ data: { items: cards, total: 3 } });
  auth.vendor = null;
  auth.token = null;
});

const renderHome = () => render(<MemoryRouter><EditionsHome /></MemoryRouter>);

describe("The African Stories Network destination", () => {
  it("says what it is: the network identity, the promise, and the positioning", () => {
    renderHome();
    expect(screen.getByRole("heading", { name: "The African Stories Network" })).toBeInTheDocument();
    expect(screen.getByText("The stories shaping Africa.")).toBeInTheDocument();
    expect(screen.getByText("Independent voices. Local knowledge. African perspectives.")).toBeInTheDocument();
    expect(screen.getByText("Stories. People. Ideas. Business. Opportunity.")).toBeInTheDocument();
    expect(screen.getByText(/Read freely\. Publish freely\. Discover locally\. Build commercially\./)).toBeInTheDocument();
    expect(screen.getByText(/Where independent voices meet opportunity\./)).toBeInTheDocument();
    expect(
      screen.getByText(/Free to read\. Free to publish\. Earn from your influence, expertise and audience\./)
    ).toBeInTheDocument();
  });

  it("makes the editor's pick the story readers opened most, and never a purchased slot", async () => {
    renderHome();
    const pick = await screen.findByRole("region", { name: "Editor's pick" });
    // The sponsored edition has the most opens of all (999) — but a paid
    // partnership can never be the editorial pick; the poem (200) wins.
    expect(within(pick).getByRole("link", { name: "A poem for the rains" })).toHaveAttribute(
      "href", "/editions/the-picked-poem"
    );
    expect(within(pick).queryByText("The sponsor")).not.toBeInTheDocument();
    expect(within(pick).getByText(/By Njeri W\. · \d+ min read/)).toBeInTheDocument();
  });

  it("still surfaces a paid partnership in its own slot, labelled where it is read", async () => {
    renderHome();
    const latest = await screen.findByRole("region", { name: "The latest stories" });
    expect(within(latest).getByText("Sponsored · Paid partnership")).toBeInTheDocument();
  });

  it("maps the network as five publications, each a real filterable desk", async () => {
    renderHome();
    const grid = await screen.findByRole("region", { name: "Explore the publications" });
    expect(within(grid).getByRole("link", { name: /The Enterprise Journal/ })).toHaveAttribute(
      "href", "/editions/feed?section=enterprise"
    );
    expect(within(grid).getByRole("link", { name: /The African Essay/ })).toHaveAttribute(
      "href", "/editions/feed?section=ideas"
    );
    expect(within(grid).getByRole("link", { name: /The Human Story/ })).toHaveAttribute(
      "href", "/editions/feed?section=experiences"
    );
    expect(within(grid).getByRole("link", { name: /The Local Ledger/ })).toHaveAttribute(
      "href", "/editions/feed?section=neighbourhoods"
    );
    expect(within(grid).getByRole("link", { name: /The Networking Kitchen/ })).toHaveAttribute(
      "href", "/editions/feed?section=networking-kitchen"
    );
    expect(within(grid).getByText("Business, trade and markets.")).toBeInTheDocument();
    expect(within(grid).getByText("Neighbourhoods, traders and local news.")).toBeInTheDocument();
    expect(within(grid).getByText("Where culinary talent meets opportunity.")).toBeInTheDocument();
  });

  it("states the three-way trust distinction before pitching anything, and links the policy", async () => {
    renderHome();
    const promise = screen.getByRole("region", { name: "How Wasta Editions is funded" });
    expect(within(promise).getByText("Editorial")).toBeInTheDocument();
    expect(within(promise).getByText("Sponsored content")).toBeInTheDocument();
    expect(within(promise).getByText("Commercial recommendations")).toBeInTheDocument();
    expect(within(promise).getByText(/Advertisers can never\s+buy a favourable editorial conclusion\./)).toBeInTheDocument();
    expect(within(promise).getByRole("link", { name: /editorial & sponsorship policy/i })).toHaveAttribute(
      "href", "/editions/policies"
    );
  });

  it("opens the reader with its disclosure label, whatever the edition is", () => {
    const edition = { ...cards[0], category: "sponsored", publisher: { name: "Brand Co" } };
    render(
      <MemoryRouter>
        <EditionViewer edition={{ ...edition, slides: [slides[0]] }} />
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: "Sponsored · Paid partnership" })).toHaveAttribute(
      "href", "/editions/policies"
    );
    render(
      <MemoryRouter>
        <EditionViewer edition={{ ...cards[0], slides: [slides[0]] }} />
      </MemoryRouter>
    );
    expect(screen.getAllByRole("link", { name: "Editorial · Independent voice" })[0]).toHaveAttribute(
      "href", "/editions/policies"
    );
  });

  it("labels a sponsored story on the card in the feed", async () => {
    renderHome();
    const latest = await screen.findByRole("region", { name: "The latest stories" });
    const sponsoredCard = within(latest).getByRole("link", { name: /The sponsor/ });
    expect(within(sponsoredCard).getByText("Sponsored · Paid partnership")).toBeInTheDocument();
  });
});

describe("The editorial & sponsorship policy", () => {
  it("binds the distinction: editorial is never for sale, paid placement is always disclosed", () => {
    render(<MemoryRouter><EditionsPolicyPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Editorial & sponsorship policy" })).toBeInTheDocument();
    expect(screen.getByText("Editorial")).toBeInTheDocument();
    expect(screen.getByText("Sponsored content")).toBeInTheDocument();
    expect(screen.getByText("Commercial recommendations")).toBeInTheDocument();
    expect(
      screen.getByText(/Sponsorship helps pay for publishing, distribution and creator earnings, but it does not buy editorial conclusions\./)
    ).toBeInTheDocument();
    expect(screen.getByText(/Advertisers cannot purchase\s+favourable conclusions\./)).toBeInTheDocument();
    expect(screen.getByText(/Every paid placement is clearly disclosed/)).toBeInTheDocument();
  });

  it("keeps reading free, keeps publishing free, and keeps the hybrid model", () => {
    render(<MemoryRouter><EditionsPolicyPage /></MemoryRouter>);
    expect(
      screen.getByText(/Reading Wasta Editions is free and stays free\. Publishing is free/)
    ).toBeInTheDocument();
    expect(screen.getByText(/will\s+never do is become a platform where reading depends on a paywall/)).toBeInTheDocument();
    expect(screen.getByText(/Anybody can publish\. Local editors build trusted publications and select\s+contributors/)).toBeInTheDocument();
    expect(screen.getByText(/The editor’s pick is chosen by\s+what readers actually read, not by what an advertiser paid for\./)).toBeInTheDocument();
  });
});
