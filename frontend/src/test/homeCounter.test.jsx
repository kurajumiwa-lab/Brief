/**
 * Where the counters moved when the home deck was reshaped.
 *
 * The old home kept a live-activity counter deck and a rank next-step card
 * under the windows. Both are gone from Home — counters live as badges on the
 * windows they belong to, and the next step lives inside the My Wasta window
 * as a setup prompt. The books were never on Home at all: they open from the
 * My Business window, and that is where this spec keeps them.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import DesktopHome from "@/components/desktop/DesktopHome";
import AppWindowPage from "@/pages/desktop/AppWindowPage";
import { windowBySlug } from "@/config/windows";

vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) => (selector ? selector({ vendor: { vendor_handle: "amina", business_name: "Amina" } }) : {}),
}));

vi.mock("@/stores/identityStore", () => {
  const state = {
    contact: { phone: "0712000111" },
    affiliation: null,
    licence: null,
    load: () => Promise.resolve(),
  };
  return { useIdentityStore: (selector) => (selector ? selector(state) : state) };
});

vi.mock("@/stores/stockStore", () => {
  const state = {
    movements: [],
    fetchMovements: () => Promise.resolve(),
  };
  return { useStockStore: (selector) => (selector ? selector(state) : state) };
});

vi.mock("@/components/onboarding/useSetupProgress", () => ({
  useSetupProgress: () => ({ loaded: true, steps: [{ done: false }] }),
}));

vi.mock("@/components/home/WeekBand", () => ({ default: () => null }));
vi.mock("@/components/home/IdentityStrip", () => ({ default: () => null }));
vi.mock("@/hooks/useOffice", () => ({
  useOffice: () => ({ office: null, loading: false, error: false }),
}));

const rank = {
  level: 2,
  next: { label: "Get verified", blurb: "A record beats a promise." },
  nextAction: { label: "Get verified", detail: "Add your licence.", to: "/you/identity" },
};

const renderHome = () =>
  render(
    <MemoryRouter>
      <DesktopHome name="Amina" rank={rank} />
    </MemoryRouter>,
  );

const renderWindow = (slug) =>
  render(
    <MemoryRouter initialEntries={[`/apps/${slug}`]}>
      <Routes>
        <Route path="/apps/:slug" element={<AppWindowPage />} />
      </Routes>
    </MemoryRouter>,
  );

describe("The books live in the My Business window", () => {
  it("carries the records shelf as folders — workspace, offers, orders, receipts, records", () => {
    renderWindow("my-business");
    const win = windowBySlug("my-business");
    // The five doors the old home's "Your business today" counter carried,
    // each to the same real module it always opened.
    const expected = {
      "Business workspace": "/workspace",
      "Your page": "/you/page",
      "What you offer": "/desk",
      "Offers & inventory": "/stock",
      "Orders & trades": "/orders",
      "Receipts & record": "/payments",
      "Every record": "/orders/records",
    };
    for (const [title, to] of Object.entries(expected)) {
      const folder = screen.getByTestId(`folder-${to}`);
      expect(within(folder).getByText(title), `window is missing ${title}`).toBeInTheDocument();
      expect(folder).toHaveAttribute("href", to);
    }
    expect(win.shelves.length).toBeGreaterThanOrEqual(7);
  });

  it("offers the books even for a business with no rank yet", () => {
    render(
      <MemoryRouter>
        <DesktopHome name="New" rank={null} />
      </MemoryRouter>,
    );
    // The window is on every desktop, for every account, at every rank.
    expect(screen.getByTestId("window-my-business")).toHaveAttribute("href", "/apps/my-business");
  });
});

describe("the counters are gone from Home and the next step moved with them", () => {
  it("keeps no counter deck and no next-step card on the desktop", () => {
    renderHome();
    // The live-activity rows and the rank card are not part of the lower home
    // any more — the neighbourhood feed took their place.
    expect(screen.queryByTestId("live-activity")).not.toBeInTheDocument();
    expect(screen.queryByText("Get verified")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /next step/i })).not.toBeInTheDocument();
    // The declutter (2026-12-24): the identity card and the level facts
    // left the feed entirely — rank lives on /you and in the My Wasta
    // window. The feed shows Your week only when there is a real week.
    expect(screen.queryByTestId("feed-you")).not.toBeInTheDocument();
    expect(screen.queryByTestId("identity-strip")).not.toBeInTheDocument();
    expect(screen.queryByText(/level 2 of 5/i)).not.toBeInTheDocument();
  });

  it("carries the next step inside the My Wasta window as a setup prompt", () => {
    renderWindow("my-wasta");
    // The one next action the account needs — surfaced where the person's
    // own setup lives, never as a permanent card under the navigation.
    const prompt = screen.getByTestId("setup-prompt");
    expect(prompt).toHaveTextContent(/next step/i);
    const link = within(prompt).getByRole("link");
    expect(link.getAttribute("href")).toBeTruthy();
    expect(link.textContent.trim().length).toBeGreaterThan(0);
  });
});
