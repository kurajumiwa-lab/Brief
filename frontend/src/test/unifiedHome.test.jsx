/**
 * THE UNIFIED HOME — the redesign specification (2026-12-24).
 *
 * "One application. One homepage. One continuous experience." The exact
 * order the spec names, the compact shapes it draws, and the rules it states
 * — pinned here so the home can never quietly drift back into looking like
 * several separate dashboards:
 *
 *   welcome → quick access (3) → workspace (6 compact tiles) → stories →
 *   condensed reads → community → work → events → near you → diaspora →
 *   (the person's own movement) — with one shared rhythm and no oversized
 *   promotional banners.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.setConfig({ testTimeout: 20000 });

vi.mock("@/lib/api", () => ({
  magazineAPI: { feed: vi.fn(() => Promise.resolve({ data: { items: [] } })) },
  receiptsAPI: { vouchers: vi.fn(() => Promise.resolve({ data: { vouchers: [] } })) },
  digestAPI: {
    items: vi.fn(() => Promise.resolve({ data: { items: [] } })),
    today: vi.fn(() => Promise.resolve({ data: null })),
    businessPower: vi.fn(() => Promise.resolve({ data: null })),
  },
  statusesAPI: {
    feed: vi.fn(() => Promise.resolve({ data: { groups: [] } })),
    shop: vi.fn(() => Promise.resolve({ data: { statuses: [] } })),
  },
  outsideAPI: {
    shelves: vi.fn(() => Promise.resolve({ data: { shelves: [], scopes: {}, content_types: [], create_path: "/create", location: null } })),
    feed: vi.fn(() => Promise.resolve({ data: { items: [], next_cursor: null, center: {}, location: null } })),
    search: vi.fn(() => Promise.resolve({ data: { items: [] } })),
    location: vi.fn(() => Promise.resolve({ data: null })),
    react: vi.fn(() => Promise.resolve({ data: { ok: true } })),
    unreact: vi.fn(() => Promise.resolve({ data: { ok: true } })),
    activity: vi.fn(() => Promise.resolve({ data: { groups: [], counts: {} } })),
  },
  notificationsAPI: { unreadCount: vi.fn(() => Promise.resolve({ data: { count: 0 } })) },
  bodyAPI: { pulse: vi.fn(() => Promise.resolve({ data: {} })), raiseAlarm: vi.fn() },
  growthAPI: { overview: vi.fn(() => Promise.resolve({ data: {} })) },
  fileAPI: { upload: vi.fn() },
  apiError: (_e, fallback) => fallback,
}));

import DesktopHome from "@/components/desktop/DesktopHome";
import { magazineAPI, statusesAPI } from "@/lib/api";

const renderHome = () => render(
  <MemoryRouter>
    <DesktopHome name="Ogallo" firstName="Ogallo" rank={null} region={null} />
  </MemoryRouter>,
);

describe("the unified home keeps the specification's order", () => {
  it("opens with the welcome line under the greeting", () => {
    renderHome();
    const hero = screen.getByTestId("home-hero");
    expect(hero).toHaveTextContent(/good (morning|afternoon|evening), ogallo\./i);
    expect(screen.getByTestId("home-welcome-line")).toHaveTextContent(
      "Your network. Your opportunities. Your business.",
    );
  });

  it("walks the order: welcome, quick access, workspace, then the feed in its named sequence", () => {
    renderHome();
    const after = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    const hero = screen.getByTestId("home-hero");
    const quick = screen.getByTestId("quick-access");
    const workspace = screen.getByTestId("wasta-desktop");
    const feed = screen.getByTestId("discover-feed");
    expect(after(hero, quick)).toBeTruthy();
    expect(after(quick, workspace)).toBeTruthy();
    expect(after(workspace, feed)).toBeTruthy();

    // The fixed sequence — Your week joins the end only when it is real
    // (the declutter, 2026-12-24).
    const order = ["feed-magazine-wrap", "feed-reads", "feed-community", "feed-opportunities",
                   "feed-events", "feed-nearby", "feed-diaspora"];
    for (let index = 1; index < order.length; index += 1) {
      const before = screen.getByTestId(order[index - 1]);
      const next = screen.getByTestId(order[index]);
      expect(after(before, next), `${order[index]} should follow ${order[index - 1]}`).toBeTruthy();
    }
    expect(screen.queryByTestId("feed-you")).not.toBeInTheDocument();
  });

  it("lifts the status row to just above the Wasta desktop, out of the lower feed", async () => {
    // 2027-01-01: the shop-status row used to sit halfway down the lower
    // feed, inside Near you. It now sits between quick access and the
    // desktop — and the feed below carries no status row at all.
    statusesAPI.feed.mockResolvedValueOnce({
      data: {
        groups: [{
          vendor: { id: "s-1", business_name: "Milimani Cereals", handle: "milimani" },
          statuses: [{ id: "st-1" }], unseen: true, following: false, distance_km: 2,
        }],
      },
    });
    renderHome();
    const status = await screen.findByTestId("status-carousel");
    const after = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(after(screen.getByTestId("quick-access"), status)).toBeTruthy();
    expect(after(status, screen.getByTestId("wasta-desktop"))).toBeTruthy();
    expect(within(screen.getByTestId("discover-feed")).queryByTestId("status-carousel")).not.toBeInTheDocument();
  });
});

describe("the compact shapes the specification draws", () => {
  it("quick access is exactly the three named actions, in one row", () => {
    renderHome();
    const quick = screen.getByTestId("quick-access");
    expect(within(quick).getAllByRole("link")).toHaveLength(3);
    expect(screen.getByTestId("quick-create")).toHaveAttribute("href", "/create");
    expect(screen.getByTestId("quick-offer")).toHaveAttribute("href", "/create?type=available");
    expect(screen.getByTestId("quick-work")).toHaveAttribute("href", "/scout");
    // The retired shortcuts are gone from the lane — their doors remain.
    expect(screen.queryByTestId("quick-scan")).not.toBeInTheDocument();
    expect(screen.queryByTestId("quick-inbox")).not.toBeInTheDocument();
  });

  it("the workspace is back to the eight application tiles, the person's own older version", () => {
    renderHome();
    // RESTORED (2026-12-24, the person's explicit word): the desktop tiles —
    // "Your Wasta desktop / Eight windows. Tap one to open it — every folder
    // inside works." — exactly as they were before the compact experiment.
    const workspace = screen.getByTestId("wasta-desktop");
    expect(workspace).toHaveTextContent("Your Wasta desktop");
    expect(workspace).toHaveTextContent(/eight windows\. tap one to open it/i);
    const tiles = workspace.querySelectorAll("[data-testid^='window-']");
    expect(tiles).toHaveLength(8);
    for (const tile of tiles) {
      expect(tile).toHaveAttribute("href", expect.stringMatching(/^\/apps\//));
    }
  });

  it("the week is a slim movement that exists only when it is real", () => {
    renderHome();
    // No agenda, no tasks, no error → no week section at all. The identity
    // card and level facts live in the My Wasta window, not in the feed.
    expect(screen.queryByTestId("feed-you")).not.toBeInTheDocument();
    expect(screen.queryByTestId("identity-strip")).not.toBeInTheDocument();
  });

  it("prints the paid-placement disclosure once, not under every section", () => {
    renderHome();
    const lines = screen.getAllByText(/nothing here is paid placement/i);
    expect(lines).toHaveLength(1);
  });

  it("keeps the diaspora offer as a compact card with its honest line", () => {
    renderHome();
    const diaspora = screen.getByTestId("feed-diaspora");
    expect(diaspora).toHaveTextContent(/from the diaspora/i);
    expect(diaspora).toHaveTextContent(/you pay them directly/i);
    expect(screen.getByTestId("diaspora-link")).toHaveAttribute("href", "/browse?search=diaspora-gift");
    // The oversized photo banner is gone from the home feed.
    expect(screen.queryByText(/gift your loved ones in kenya$/i, { selector: "h2, h3" })).not.toBeInTheDocument();
  });

  it("keeps meet-nearby to one quiet row with the privacy sentence intact", () => {
    renderHome();
    const meet = screen.getByTestId("meet-nearby");
    expect(meet).toHaveTextContent(/meet nearby/i);
    expect(meet).toHaveTextContent(/approximate area until you both agree to meet/i);
    expect(meet.textContent).toMatch(/meetups/i);
    expect(within(meet).getAllByRole("link")).toHaveLength(1);
  });

  it("carries the magazine with its landing door and publish invitation", () => {
    renderHome();
    expect(screen.getByTestId("bookmark-magazine")).toHaveAttribute("href", "/magazine");
    // With no editions published the shelf still says so, quietly, and
    // keeps both doors — read and write.
    const stories = screen.getByTestId("feed-magazine-wrap");
    expect(stories).toHaveTextContent(/publish a story/i);
    expect(within(stories).getByRole("link", { name: /publish a story/i })).toHaveAttribute("href", "/magazine/publish");
  });

  it("keeps attached Editions promotions out of the magazine shelf", async () => {
    magazineAPI.feed.mockResolvedValueOnce({ data: { items: [
      {
        id: "magazine-1", slug: "real-magazine-story", title: "Real magazine story",
        department: "stories", format: "article", category: "story", category_label: "Story",
        publisher: { handle: "writer", name: "Writer" }, slides: [],
      },
      {
        id: "edition-1", slug: "attached-partner-promotion", title: "Attached partner promotion",
        category: "sponsored", category_label: "Sponsored", publisher: { handle: "partner", name: "Partner" },
      },
    ] } });
    renderHome();
    expect(await screen.findAllByText("Real magazine story")).not.toHaveLength(0);
    expect(screen.queryByText("Attached partner promotion")).not.toBeInTheDocument();
  });
});

describe("the shared rhythm", () => {
  it("uses the tighter section rhythm on home, not the old wide stack", () => {
    renderHome();
    const home = screen.getByTestId("desktop-home");
    expect(home.className).toMatch(/space-y-5/);
    expect(home.className).not.toMatch(/ds-stack/);
  });
});
