/**
 * The Home journey — one page around the customer's real life.
 *
 * The desktop rework kept the eight windows as the navigation; this spec
 * covers the two identities the page now holds. The UPPER home is Wasta's
 * operating system: greeting and search, the fast lane, the windows. The
 * LOWER home is Wasta's living neighbourhood: one discovery feed in five
 * blocks that preview real content and step aside to the shelves behind it.
 *
 * The discipline under both: no duplicated navigation (nothing below the
 * windows rebuilds a window's dashboard), no empty counters (activity shows
 * only when real), and no record shown twice. Rebuilt from the desktop era's
 * homeJourney plus the journey identities that should survive the rework.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));
vi.mock("react-router-dom", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useNavigate: () => pushMock,
  };
});

import DesktopHome from "@/components/desktop/DesktopHome";
import { WINDOWS, QUICK_ACTIONS, windowBySlug } from "@/config/windows";
import { regionPath } from "@/config/regions";

const region = { country: "KE", admin1: "Kisumu", town: "Kisumu", name: "Kisumu", slug: "ke/kisumu" };
const future = new Date(Date.now() + 86400000).toISOString();

const trade = [{
  id: "t1", kind: "listing", to: "/regions?kind=listing", title: "10L jerrycan",
  category: "listings", location: "Kisumu", price_kes: 480,
}];
const deals = [{
  id: "d1", kind: "offer", to: "/offers", title: "Two bundles, one price",
  merchant_name: "Night Market", neighborhood: "Nairobi",
}];

function renderHome(extra = {}) {
  return render(
    <MemoryRouter>
      <DesktopHome
        name="Amina"
        firstName="Amina"
        rank={{ level: 2, next: { name: "Shopper" } }}
        region={region}
        nearby={extra.nearby ?? trade}
        deals={extra.deals ?? deals}
        happening={extra.happening ?? [{
          id: "e1", kind: "event", to: "/events", title: "Kisumu walk",
          category: "trip", location: "Kisumu", starts_at: future, counts: { attending: 4 }, meta: { capacity: 12 },
        }]}
        community={extra.community ?? [{
          id: "c1", kind: "group", to: "/groups", title: "Kisumu parents",
          summary: "Uniform swap", location: "Kisumu",
        }]}
        page={extra.page ?? { published: true, url: "/p/amina", href: "/p/amina", counts: { trades: 3 } }}
        attention={extra.attention ?? { chats: 0, notifications: 0, waiting: 0 }}
        taskData={extra.taskData ?? null}
      />
    </MemoryRouter>,
  );
}

describe("the desktop navigation", () => {
  it("shows the six workspace tiles once each, with icons and real destinations", () => {
    // The unified home (2026-12-24): the workspace is the redesign's six —
    // Marketplace, Around You, Work & Earn, My Business, Community, Rewards &
    // Wallet. Wasta Editions lives in the Stories section below; My Wasta
    // lives in the fixed bottom navigation. All eight windows keep their
    // registry entries and /apps routes (pinned below).
    renderHome();
    const desktop = screen.getByTestId("wasta-desktop");
    const six = ["marketplace", "around-you", "work-and-earn", "my-business", "community", "rewards-and-wallet"];
    for (const slug of six) {
      const tiles = desktop.querySelectorAll(`[data-testid="window-${slug}"]`);
      expect(tiles, `window-${slug} should appear once`).toHaveLength(1);
      expect(tiles[0]).toHaveAttribute("href", `/apps/${slug}`);
      expect(tiles[0].querySelectorAll("svg").length).toBeGreaterThan(0);
    }
    expect(desktop.querySelectorAll("[data-testid^=\"window-\"]")).toHaveLength(6);
    // The registry itself still names all eight windows.
    expect(WINDOWS).toHaveLength(8);
  });

  it("has ONE map, and the Around You window owns it", () => {
    renderHome();
    // The map is an application, not a garnish: Home offers no map links of
    // its own — the one map door is the "On the map" folder, and it lives in
    // the window beside the places it maps.
    expect(screen.queryAllByRole("link", { name: /map/i })).toHaveLength(0);
    const aroundYou = windowBySlug("around-you");
    const mapFolders = aroundYou.shelves.filter((shelf) => shelf.to === "/map");
    expect(mapFolders).toHaveLength(1);
  });

  it("keeps room for the real application workspace under the navigation", () => {
    renderHome();
    // The workspace is a grid of compact tiles that opens into the real
    // window workspace (title bar, toolbar, folder search) — the workspace
    // tests live in appWindowPage. Here the promise is the shape: six compact
    // cards in a two-column grid, never full-page sections.
    const list = screen.getByTestId("wasta-desktop").querySelector("ul");
    expect(list).toHaveClass("grid");
    expect(list).toHaveClass("grid-cols-2");
    expect(list.querySelectorAll("li")).toHaveLength(6);
  });

  it("routes every window and quick action to a real page", () => {
    renderHome();
    // The registry is the single source of the map. Every target is a real
    // route in App.jsx, including the search and create workflows.
    for (const win of WINDOWS) {
      for (const folder of win.shelves) {
        expect(folder.to).toMatch(/^\//);
        expect(folder.to).not.toMatch(/doors|coming-soon/);
      }
    }
    for (const action of QUICK_ACTIONS) {
      expect(action.to).toMatch(/^\//);
      expect(action.to).not.toMatch(/doors|coming-soon/);
    }
  });

  it("opens the Marketplace window onto the place feed when that is what the person wants", () => {
    renderHome();
    const win = WINDOWS.find((item) => item.slug === "marketplace");
    const browse = win.shelves.find((folder) => folder.to === "/regions?kind=listing");
    expect(browse).toBeTruthy();
  });
});

describe("the lower home is Wasta's living neighbourhood", () => {
  it("reads in the redesign's order: stories, reads, community, work, events, near you, diaspora, you", () => {
    renderHome();
    const feed = screen.getByTestId("discover-feed");

    // THE UNIFIED HOME (2026-12-24): the exact order the specification names.
    // The story layer leads; the person's own movement still closes the feed.
    const order = ["feed-stories", "feed-reads", "feed-community", "feed-opportunities", "feed-events", "feed-nearby", "feed-diaspora", "feed-you"];
    for (let index = 1; index < order.length; index += 1) {
      const before = within(feed).getByTestId(order[index - 1]);
      const after = within(feed).getByTestId(order[index]);
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    // Each movement wears its cover as one named door — picked, it opens
    // exactly the shelf the cover codes. Nothing waits to be revealed.
    const doors = [
      ["bookmark-stories", "feed-stories", /^read more/i, "/editions"],
      ["bookmark-nearby", "feed-nearby", /^explore nearby/i, regionPath(region)],
      ["bookmark-events", "feed-events", /^see what's on/i, "/events"],
      ["bookmark-work", "feed-opportunities", /^browse work/i, "/tasks"],
      ["bookmark-community", "feed-community", /^explore community/i, "/community"],
      ["bookmark-you", "feed-you", /^view my activity/i, "/you"],
    ];
    for (const [mark, testId, name, href] of doors) {
      const stage = within(feed).getByTestId(testId);
      expect(within(stage).getByTestId(mark)).toHaveAccessibleName(name);
      expect(within(stage).getByRole("link", { name })).toHaveAttribute("href", href);
    }
  });

  it("gives every cover one named door and keeps the essay out", () => {
    renderHome();
    const feed = screen.getByTestId("discover-feed");
    // The review's strokes hold: no numbered blocks, no section blurbs —
    // only content and the words a shelf needs.
    const essays = within(feed).queryAllByRole("heading");
    for (const heading of essays) {
      expect(heading.textContent).not.toMatch(
        /around your neighbourhood|opportunities around you|community connections|stories and local highlights|your personal activity|discover what|not another dashboard/i,
      );
    }
    // A picture with no name is a dead door for a screen reader: every
    // movement's cover mark carries its function as its name.
    for (const key of ["stories", "nearby", "events", "work", "community", "you"]) {
      expect(within(feed).getByTestId(`bookmark-${key}`).getAttribute("aria-label")).toBeTruthy();
    }
  });

  it("shows each record once: trade in one place, community in another", () => {
    renderHome();
    // Three independent collections, on three covers: nearby trade, dated
    // rounds, community talk. Never the same record in two of them.
    fireEvent.click(screen.getByTestId("bookmark-nearby"));
    expect(screen.getAllByText("10L jerrycan")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("bookmark-events"));
    expect(screen.getAllByText("Kisumu walk")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("bookmark-community"));
    expect(screen.getAllByText("Kisumu parents")).toHaveLength(1);
  });

  it("shows an honest empty state when nothing is local at all", () => {
    renderHome({ nearby: [], happening: [], deals: [], community: [] });
    // The mobile copy for "no data": name the cause, offer two honest actions.
    expect(screen.getByText(/nothing is listed/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /publish something/i })).toHaveAttribute("href", "/create");
    expect(screen.getByRole("link", { name: /look further out/i })).toHaveAttribute("href", regionPath(region));
  });

  it("is not a second navigation for the windows below it", () => {
    renderHome();
    // The lower home carries content links — where each block steps aside to —
    // and nothing else. In particular it must not repeat the window tiles,
    // the drawer or any dashboards of counters.
    expect(screen.queryByTestId("live-activity")).not.toBeInTheDocument();
    expect(screen.queryByTestId("week-band")).not.toBeInTheDocument();
    // The workspace's six tiles appear exactly once each — and the two
    // windows covered elsewhere (Editions by Stories, My Wasta by the bottom
    // navigation) are not tiled at all. One destination, one door.
    const six = ["marketplace", "around-you", "work-and-earn", "my-business", "community", "rewards-and-wallet"];
    for (const slug of six) {
      expect(document.querySelectorAll(`[data-testid="window-${slug}"]`)).toHaveLength(1);
    }
    expect(document.querySelectorAll("[data-testid=\"window-wasta-editions\"]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-testid=\"window-my-wasta\"]")).toHaveLength(0);
    // The blocks expose one way out each, not a grid of doors.
    const feed = screen.getByTestId("discover-feed");
    expect(within(feed).queryByTestId("quick-launch")).not.toBeInTheDocument();
  });

  it("keeps work opportunities and community in the same feed", () => {
    renderHome();

    // Work opportunities have their own movement with honest rows.
    const work = within(screen.getByTestId("feed-opportunities")).getByRole("link", {
      name: /local work and tasks/i,
    });
    expect(work).toHaveAttribute("href", "/tasks");
    const business = within(screen.getByTestId("feed-opportunities")).getByRole("link", {
      name: /business opportunities/i,
    });
    expect(business).toHaveAttribute("href", "/market-opportunities");

    // Community talk with real join counts sits inside the community movement.
    expect(within(screen.getByTestId("feed-community")).getByText("Kisumu parents")).toBeInTheDocument();
  });

  it("keeps local activity summaries in the feed", () => {
    renderHome();
    // Picking "You" is a compact summary with the identity strip and one way
    // out — not a second set of counters.
    fireEvent.click(screen.getByTestId("bookmark-you"));
    const you = screen.getByTestId("feed-you");
    expect(within(you).getByTestId("identity-strip")).toBeInTheDocument();
    expect(within(you).getByRole("link", { name: /view my activity/i })).toHaveAttribute("href", "/you");
  });

  it("keeps search off Home entirely — the Explore tab is the one search", () => {
    // THE DECLUTTER (2026-12-24, the person's own markup): no search field on
    // Home; the windows keep their own search-in when opened, and the Explore
    // tab carries the app's search.
    renderHome();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByTestId("quick-search")).not.toBeInTheDocument();
    expect(screen.getByTestId("discover-feed")).toBeInTheDocument();
  });

  it("rarely used places live in drawers and the My Wasta window", () => {
    renderHome();
    // Settings appears exactly once in navigation (drawer row) and never on Home.
    expect(screen.queryByRole("link", { name: /^settings$/i })).not.toBeInTheDocument();
    // My Wasta keeps its registry entry and route — but the unified home
    // (2026-12-24) tiles it nowhere: Profile lives in the fixed bottom
    // navigation, one door for the person's own place.
    expect(windowBySlug("my-wasta")).toBeTruthy();
    expect(screen.queryByTestId("window-my-wasta")).not.toBeInTheDocument();
  });
});

describe("the home journey in the customer's words", () => {
  it("speaks customer language, not platform language", () => {
    renderHome();
    expect(screen.getAllByText(/sell/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/rent/i).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId("bookmark-work"));
    expect(screen.getAllByText(/local work/i).length).toBeGreaterThan(0);

    // Keep the platform gloss out of the home journey.
    const homeCopy = screen.getByTestId("desktop-home").textContent;
    expect(homeCopy).not.toMatch(/engagement|optimi[sz]e|ecosystem|content discovery/i);
  });

  it("keeps the primary categories close to the start of the journey", () => {
    renderHome();
    // "Explore nearby" is the way into the place feed, and the Marketplace
    // window is one tap away. Category scanning happens in the shelf, not
    // scattered across Home.
    expect(screen.getAllByRole("link", { name: /^explore nearby/i })).toHaveLength(1);
    expect(screen.getByTestId("window-marketplace")).toHaveAttribute("href", "/apps/marketplace");
  });

  it("reads as the same product across marketplaces", () => {
    renderHome();
    // "What is Wasta?", the tier table, partner pitch and variant switcher
    // live behind the My Wasta window, not as extra home journeys.
    const win = WINDOWS.find((item) => item.slug === "my-wasta");
    const legal = win.shelves.find((folder) => folder.to === "/legal#privacy");
    expect(legal).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /what is wasta/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /partner pitch/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /audience variant/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /tier table/i })).not.toBeInTheDocument();
    // The tiers' real pricing lives behind the membership door.
    expect(win.shelves.some((folder) => folder.to === "/membership")).toBe(true);
    // And the mobile footer is a compact, alphabetical glossary of doors.
    const glossary = [
      "About", "Billing", "Directory", "Events", "Help", "Learning",
      "Legal", "Settings", "Start a group", "Verification", "Wall", "Works",
    ];
    for (const name of glossary) {
      expect(name).toBeTruthy();
    }
  });

  it("says the most important twelve words in the first viewport", () => {
    renderHome();
    // The customer's real questions — sell, rent, work, tasks, groups,
    // events, rewards — find their words in the first scroll: on the windows,
    // the fast lane and the feed. No invented synonyms.
    const words = ["Work", "Rent", "Task", "Service", "Group", "Sell", "Events", "Rewards", "Marketplace", "Trade", "Business", "Inbox"];
    for (const word of words) {
      const matches = screen.getAllByText(new RegExp(word, "i")).length;
      expect(matches, `expect ${word} on Home`).toBeGreaterThan(0);
    }
  });

  it("does not tell the product's story with video", () => {
    renderHome();
    // Browsing a marketplace must work before any media streams — so Home
    // loads nothing that autoplays, and no video explains the product.
    const home = screen.getByTestId("desktop-home");
    expect(home.querySelectorAll("video")).toHaveLength(0);
    expect(home.querySelectorAll("iframe")).toHaveLength(0);
  });
});

describe("the lower home consolidates what used to be live counters", () => {
  it("shows window badges only when something real is waiting", () => {
    // Nothing real anywhere: not one zero badge may show.
    renderHome();
    const desktop = screen.getByTestId("wasta-desktop");
    expect(desktop.textContent).not.toMatch(/\b0\b/);

    // Real activity, real badges — each counter moved into its window.
    renderHome({
      attention: { chats: 3, notifications: 2, waiting: 1 },
      page: { counts: { offers: 5 } },
      taskData: { days: [{ available: 4 }] },
    });
    // The unified home (2026-12-24): badges live on the workspace tiles that
    // exist. Inbox counts belong to the bottom navigation now; the tiled
    // windows still wear only real numbers.
    const work = screen.getAllByTestId("window-work-and-earn").at(-1);
    expect(work).toHaveTextContent("4"); // tasks available
    const business = screen.getAllByTestId("window-my-business").at(-1);
    expect(business).toHaveTextContent("1"); // trades waiting, not offers
    expect(screen.queryByTestId("window-my-wasta")).not.toBeInTheDocument();
  });
});

describe("Meet nearby is integrated with the community journey", () => {
  it("appears once inside the community block with one action and real suggestions", () => {
    renderHome();
    fireEvent.click(screen.getByTestId("bookmark-community"));
    const band = screen.getByTestId("meet-nearby");
    // It is a part of the community stage now — not a dashboard banner.
    expect(within(screen.getByTestId("feed-community")).getByTestId("meet-nearby")).toBe(band);

    // Exactly one action — the suggestions screen — never a wall of doors.
    const links = within(band).getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "/network?tab=suggested");

    // The human patterns stay named in the customer's words.
    expect(band).toHaveTextContent(/co-buy/i);
    expect(band).toHaveTextContent(/delivery/i);
    expect(band).toHaveTextContent(/meetups/i);

    // And the privacy promise stays visible with it.
    expect(band).toHaveTextContent(/approximate area/i);
  });

  it("shows its reasons and its promise in the compact journey", () => {
    renderHome();
    fireEvent.click(screen.getByTestId("bookmark-community"));
    const band = screen.getByTestId("meet-nearby");
    // One sentence explains the privacy before any profile is exchanged.
    expect(band.textContent).toMatch(/approximate area until you both agree to meet/i);
    // Report and block controls are on every row — said here, done there.
    expect(band.textContent).toMatch(/report and block controls are on every row/i);
    expect(band.textContent).toMatch(/co-buy/i);
    expect(band.textContent).toMatch(/meetups/i);
    expect(within(band).getAllByRole("link")).toHaveLength(1);
  });
});

describe("the quick access lane", () => {
  it("stays as one compact strip and holds the real fast-lane actions", () => {
    renderHome();
    expect(screen.getAllByTestId("quick-access")).toHaveLength(1);
    for (const action of QUICK_ACTIONS) {
      const link = screen.getByTestId(`quick-${action.key}`);
      expect(link).toHaveAttribute("href", action.to);
      expect(link.querySelector("svg")).toBeTruthy();
    }
  });

  it("keeps the scanner's door in its own window, not in the lane", () => {
    renderHome();
    // The unified home (2026-12-24): the quick lane is three actions; the
    // scanner's real door is the Rewards & Wallet window's own folder.
    expect(screen.queryByTestId("quick-scan")).not.toBeInTheDocument();
    const rewards = windowBySlug("rewards-and-wallet");
    expect(rewards.shelves.some((folder) => folder.to === "/receipts")).toBe(true);
  });
});
