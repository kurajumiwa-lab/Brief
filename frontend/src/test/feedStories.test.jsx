import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE STORY LAYER IN THE HOME FEED — the drift, made Wasta.
 * ============================================================================
 *
 * Articles live IN the feed where a passer-by meets them: editorial, product
 * linked and marketing outreach alike. What is pinned here is the honesty of
 * the card as much as its presence:
 *
 *   · a story is visible without tapping anything — no cover, no button;
 *   · the trust distinction is on the card: Editorial · Independent voice,
 *     or Sponsored · Paid partnership;
 *   · a product-linked edition wears its live record's name as a real door;
 *   · the parts dots are the edition's own slides, never an invented count;
 *   · with no stories at all the feed says where they will publish — it
 *     invents none;
 *   · and no movement hides behind a tab: every section is in the document
 *     at first render.
 */

const outside = vi.hoisted(() => ({ location: null }));
vi.mock("@/stores/outsideStore", () => ({
  useOutsideStore: (selector) => selector(outside),
}));

import DiscoverFeed from "@/components/desktop/DiscoverFeed";
import { EditionLead } from "@/components/editions/EditionLead";

const editorial = {
  id: "e-1",
  slug: "sugar-prices-quiet",
  title: "Sugar prices are quiet — for now",
  summary: "What the millers' move means for a shop in Kisumu.",
  category: "story",
  category_label: "Story",
  section: "enterprise",
  cover_tone: "forest",
  cover_url: null,
  slide_count: 3,
  published_at: new Date().toISOString(),
  publisher: { handle: "@ogallo", name: "Ogallo Press", logo_url: null },
  subject: null,
};

const sponsored = {
  id: "e-2",
  slug: "telco-fibre-week",
  title: "Fibre week is here",
  summary: "A partner's offer, one destination.",
  category: "sponsored",
  category_label: "Sponsored",
  section: null,
  cover_tone: "gold",
  cover_url: null,
  slide_count: 1,
  published_at: new Date().toISOString(),
  publisher: { handle: "@telco", name: "SafNet Business", logo_url: null },
  subject: { kind: "sponsored", title: "SafNet Business", url: "https://safnet.example/fibre" },
};

const linked = {
  id: "e-3",
  slug: "cold-room-open",
  title: "The cold room is open again",
  summary: "Why the produce co-op restarted its store.",
  category: "seller",
  category_label: "Seller",
  section: "neighbourhoods",
  cover_tone: "clay",
  cover_url: null,
  slide_count: 4,
  published_at: new Date().toISOString(),
  publisher: { handle: "@coop", name: "Kisumu Produce Co-op", logo_url: null },
  subject: { kind: "seller", title: "Kisumu Produce Co-op", url: "/page/@coop" },
};

const renderFeed = (props = {}) =>
  render(
    <MemoryRouter>
      <DiscoverFeed {...props} />
    </MemoryRouter>,
  );

beforeEach(() => {
  window.localStorage.clear();
});

describe("stories lead the home feed", () => {
  it("shows the lead story at first render — no cover, no button, no tap", () => {
    renderFeed({ stories: [editorial] });
    const lead = screen.getByTestId("story-lead");
    expect(within(lead).getByTestId("story-lead-link")).toHaveTextContent(
      "Sugar prices are quiet — for now",
    );
    // The parts dots are the edition's own slides.
    expect(within(lead).getByText(/3 slides/)).toBeInTheDocument();
  });

  it("wears the desk it belongs to, so 'all over' articles have a home", () => {
    renderFeed({ stories: [editorial] });
    const lead = screen.getByTestId("story-lead");
    expect(within(lead).getByText("Story")).toBeInTheDocument();
    expect(within(lead).getByText(/The Enterprise Journal/)).toBeInTheDocument();
  });

  it("labels a paid partnership where it is read, and editorial where it is not", () => {
    // The lead carries the label at its loudest…
    const leadCase = render(
      <MemoryRouter>
        <DiscoverFeed stories={[sponsored, editorial]} />
      </MemoryRouter>,
    );
    expect(
      within(screen.getByTestId("story-lead")).getByTestId("story-sponsored"),
    ).toHaveTextContent(/sponsored · paid partnership/i);
    leadCase.unmount();

    // …and a follow-up row keeps its own — every card, not just the lead.
    render(
      <MemoryRouter>
        <DiscoverFeed stories={[editorial, sponsored]} />
      </MemoryRouter>,
    );
    const row = screen.getByTestId("story-row");
    expect(within(row).getByTestId("story-sponsored")).toHaveTextContent(/sponsored/i);
  });

  it("puts a product-linked edition's live record one tap away", () => {
    renderFeed({ stories: [linked] });
    const chip = within(screen.getByTestId("story-lead")).getByTestId("story-subject");
    expect(chip).toHaveTextContent("Kisumu Produce Co-op");
    expect(chip).toHaveAttribute("href", "/page/@coop");
  });

  it("carries more stories as slim rows and never invents one", () => {
    renderFeed({ stories: [editorial, sponsored, linked] });
    const rows = screen.getAllByTestId("story-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Fibre week is here")).toBeInTheDocument();
    expect(within(rows[1]).getByText("The cold room is open again")).toBeInTheDocument();
    // No fourth story exists and none appears.
    expect(screen.getAllByTestId("story-row")).toHaveLength(2);
  });

  it("says where stories will publish when none exist — and writes none", () => {
    renderFeed({ stories: [] });
    expect(screen.queryByTestId("story-lead")).not.toBeInTheDocument();
    expect(screen.getByText(/publish a story/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /publish a story/i })).toHaveAttribute(
      "href",
      "/magazine/publish",
    );
  });
});

describe("no movement hides under a cover", () => {
  it("has every fixed section in the document at first render — the week only when it is real", () => {
    renderFeed({
      stories: [editorial],
      nearby: [{ id: "n-1", kind: "listing", title: "Maize flour", price: "KES 180" }],
    });
    // No movement hides under a cover: every fixed section is visible at
    // first render, even empty. The one exception is Your week (the
    // 2026-12-24 declutter): with no agenda, no tasks and no error it is
    // an empty shell, and shells do not render.
    for (const id of [
      "feed-magazine-wrap",
      "feed-reads",
      "feed-nearby",
      "feed-events",
      "feed-opportunities",
      "feed-community",
      "feed-diaspora",
    ]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
    expect(screen.queryByTestId("feed-you")).not.toBeInTheDocument();
  });

  it("keeps each cover as its section's one named door", () => {
    renderFeed({});
    const near = screen.getByTestId("bookmark-nearby");
    expect(near).toHaveAccessibleName(/explore nearby/i);
    const storiesDoor = screen.getByTestId("bookmark-magazine");
    expect(storiesDoor).toHaveAccessibleName(/open wasta magazine/i);
    expect(storiesDoor).toHaveAttribute("href", "/magazine");
  });

  it("keeps the reader's own covers as direct doors, with the add kept", () => {
    renderFeed({});
    fireEvent.click(screen.getByTestId("bookmark-add"));
    fireEvent.change(screen.getByPlaceholderText("Two words at most"), {
      target: { value: "Tea prices" },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Door" }), {
      target: { value: "/market-opportunities" },
    });
    fireEvent.click(screen.getByRole("radio", { name: "banner-produce" }));
    fireEvent.click(screen.getByRole("button", { name: "Add bookmark" }));

    const shelf = within(screen.getByTestId("your-bookmarks"));
    // The cover is a direct door — no stage, no tab to pick first.
    expect(shelf.getByRole("link", { name: /tea prices/i })).toHaveAttribute(
      "href",
      "/market-opportunities",
    );
    expect(shelf.getByText(/opens Business opportunities/i)).toBeInTheDocument();
  });
});
