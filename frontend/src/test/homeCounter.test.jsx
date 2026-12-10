import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import DesktopHome from "@/components/desktop/DesktopHome";
import AppWindowPage from "@/pages/desktop/AppWindowPage";
import { windowBySlug } from "@/config/windows";

vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) => (selector ? selector({ vendor: { vendor_handle: "amina", business_name: "Amina" } }) : {}),
}));

vi.mock("@/components/onboarding/useSetupProgress", () => ({
  useSetupProgress: () => ({ loaded: true, steps: [{ done: false }] }),
}));

vi.mock("@/components/home/WeekBand", () => ({ default: () => null }));
vi.mock("@/components/home/IdentityStrip", () => ({ default: () => null }));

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

  it("keeps the next step above the live tiles on the desktop", () => {
    const { container } = renderHome();
    const html = container.innerHTML;
    // The next step is still the first card a person meets after the desktop,
    // above the live tiles it belongs with.
    expect(html.indexOf("Get verified")).toBeLessThan(html.indexOf('data-testid="live-nearby"'));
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
