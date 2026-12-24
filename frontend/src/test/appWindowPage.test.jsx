import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AppWindowPage from "@/pages/desktop/AppWindowPage";
import { WINDOWS, windowBySlug } from "@/config/windows";

/**
 * A WINDOW, OPENED — asserted like a person uses it.
 *
 * The defining experience of the Wasta desktop: tapping a window opens an
 * application — a real title bar, a working toolbar and a folder workspace
 * where every folder is a real page. These tests walk the whole surface:
 * open, search, sort, switch views, come back, and recover from a bad URL.
 */

// The two notices a window may surface read the account stores. The stores
// are mocked here so the notices can be asserted by state: mid-setup shows the
// one next step in My Wasta; waiting trades show in My Business; nothing real
// shows nothing at all.
const { identityState, stockState, officeState } = vi.hoisted(() => ({
  identityState: {
    contact: null,
    affiliation: null,
    licence: null,
    load: () => Promise.resolve(),
  },
  stockState: {
    movements: [],
    fetchMovements: () => Promise.resolve(),
  },
  officeState: { office: null },
}));

vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) =>
    (selector ? selector({ token: "t", vendor: { vendor_handle: "amina", business_name: "Amina", movements_completed: 2 } }) : {}),
}));

vi.mock("@/stores/identityStore", () => ({
  useIdentityStore: (selector) => (selector ? selector(identityState) : identityState),
}));

vi.mock("@/stores/stockStore", () => ({
  useStockStore: (selector) => (selector ? selector(stockState) : stockState),
}));

vi.mock("@/hooks/useOffice", () => ({
  useOffice: () => ({ office: officeState.office, loading: false, error: false }),
}));

function openWindow(slug, { path } = {}) {
  return render(
    <MemoryRouter initialEntries={[path || `/apps/${slug}`]}>
      <Routes>
        <Route path="/apps/:slug" element={<AppWindowPage />} />
        <Route path="*" element={<div data-testid="elsewhere" />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  identityState.contact = null;
  identityState.affiliation = null;
  identityState.licence = null;
  stockState.movements = [];
  officeState.office = null;
});

describe("the opened window", () => {
  it("shows the window's own title bar: back, breadcrumb and home", () => {
    openWindow("marketplace");
    const win = windowBySlug("marketplace");
    expect(screen.getByRole("heading", { level: 1, name: "Marketplace" })).toBeInTheDocument();
    expect(screen.getByText(win.tagline)).toBeInTheDocument();
    // The chrome has no decorative controls: back is a real button, home a
    // real link, and the breadcrumb names where the window sits.
    expect(screen.getByRole("button", { name: /go back/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /wasta home/i })).toHaveAttribute("href", "/");
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeInTheDocument();
  });

  it("lists every folder as a real link to a real page", () => {
    openWindow("marketplace");
    const win = windowBySlug("marketplace");
    for (const shelf of win.shelves) {
      const link = screen.getByTestId(`folder-${shelf.to}`);
      expect(link).toHaveAttribute("href", shelf.to);
      expect(within(link).getByText(shelf.title)).toBeInTheDocument();
      expect(within(link).getByText(shelf.blurb)).toBeInTheDocument();
    }
  });

  it("navigates to the folder's real destination when it is tapped", () => {
    openWindow("marketplace");
    fireEvent.click(screen.getByTestId("folder-/regions?kind=listing"));
    expect(screen.getByTestId("elsewhere")).toBeInTheDocument();
  });

  it("searches inside the window and says plainly when nothing matches", async () => {
    openWindow("marketplace");
    fireEvent.change(screen.getByRole("searchbox", { name: /search in marketplace/i }), {
      target: { value: "rental" },
    });
    // The field debounces so typing does not thrash the list; wait for it.
    await waitFor(() => {
      expect(screen.queryByTestId("folder-/regions?kind=listing")).not.toBeInTheDocument();
    });
    // Only the rentals folder matches "rental".
    expect(screen.getByTestId("folder-/regions?kind=rental")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: /search in marketplace/i }), {
      target: { value: "zzzz" },
    });
    await waitFor(() => {
      expect(screen.getByText(/nothing matches “zzzz”/i)).toBeInTheDocument();
    });
    // The empty state carries the way out, and it works.
    fireEvent.click(screen.getByRole("button", { name: /show every folder/i }));
    expect(screen.getByTestId("folder-/regions?kind=listing")).toBeInTheDocument();
    expect(screen.queryByText(/nothing matches/i)).not.toBeInTheDocument();
  });

  it("sorts folders on request, and returns to suggested order", () => {
    openWindow("my-business");
    const win = windowBySlug("my-business");
    const titleByTo = Object.fromEntries(win.shelves.map((shelf) => [shelf.to, shelf.title]));
    const renderedTitles = () =>
      screen.getAllByTestId(/^folder-/).map((el) => titleByTo[el.getAttribute("data-testid").replace("folder-", "")]);

    // Suggested order is the registry's own order; it differs from A–Z here.
    expect(renderedTitles()).toEqual(win.shelves.map((shelf) => shelf.title));
    fireEvent.change(screen.getByRole("combobox", { name: /sort folders/i }), {
      target: { value: "az" },
    });
    const sorted = renderedTitles();
    expect(sorted[0]).toBe("Business performance");
    expect(sorted).toEqual([...sorted].sort((a, b) => a.localeCompare(b)));
    fireEvent.change(screen.getByRole("combobox", { name: /sort folders/i }), {
      target: { value: "suggested" },
    });
    expect(renderedTitles()).toEqual(win.shelves.map((shelf) => shelf.title));
  });

  it("switches between the grid and the list view", () => {
    openWindow("marketplace");
    // Grid view renders tiles; the same folders re-render as rows on request.
    fireEvent.click(screen.getByRole("button", { name: /list view/i }));
    expect(screen.getByRole("button", { name: /list view/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("folder-/regions?kind=rental").className).toMatch(/folder-row/);
    fireEvent.click(screen.getByRole("button", { name: /grid view/i }));
    expect(screen.getByTestId("folder-/regions?kind=rental").className).toMatch(/folder-tile/);
  });

  it("remembers the folders this window opened, per device", () => {
    const first = openWindow("marketplace");
    fireEvent.click(screen.getByTestId("folder-/regions?kind=rental"));
    first.unmount();

    // Reopening the window offers the visit back — and only this window's
    // visits: the memory is per window, not a global trail.
    openWindow("marketplace");
    const recent = screen.getByRole("navigation", { name: /recently visited/i });
    expect(within(recent).getByRole("link", { name: /rentals/i })).toHaveAttribute(
      "href",
      "/regions?kind=rental",
    );
  });

  it("shows nothing fake when a window has no history yet", () => {
    openWindow("work-and-earn");
    expect(screen.queryByRole("navigation", { name: /recently visited/i })).not.toBeInTheDocument();
  });

  it("recovers from an unknown window with the whole desktop, not a blank page", () => {
    openWindow("not-a-window");
    expect(screen.getByText(/that window does not exist/i)).toBeInTheDocument();
    for (const win of WINDOWS) {
      expect(screen.getByRole("link", { name: new RegExp(win.title, "i") })).toHaveAttribute(
        "href",
        `/apps/${win.slug}`,
      );
    }
  });

  it("opens the five other windows with their own folders", () => {
    for (const slug of ["around-you", "work-and-earn", "my-business", "community", "my-wasta"]) {
      const view = openWindow(slug);
      const win = windowBySlug(slug);
      expect(screen.getByRole("heading", { level: 1, name: win.title })).toBeInTheDocument();
      for (const shelf of win.shelves.slice(0, 2)) {
        expect(screen.getByTestId(`folder-${shelf.to}`)).toHaveAttribute("href", shelf.to);
      }
      view.unmount();
    }
  });
});

describe("a window surfaces what is waiting inside it — only when something is", () => {
  it("shows the one setup step in the My Wasta window", () => {
    // A person mid-setup meets their next step inside their own window —
    // one action, never a stack of zero counters.
    openWindow("my-wasta");
    const prompt = screen.getByTestId("setup-prompt");
    expect(prompt).toHaveTextContent(/next step/i);
    const link = within(prompt).getByRole("link");
    expect(link.getAttribute("href")).toBeTruthy();
  });

  it("carries the identity strip in the My Wasta window — the page and its WhatsApp share", () => {
    // The 2026-12-24 declutter took the identity card out of the home feed
    // ("You" movement). Nothing was lost: it lives here, in the window that
    // owns the person — page address, office, and the one-tap WhatsApp share.
    officeState.office = { name: "Kisumu Hospitality Association", my_role: "Member", area: "Kisumu" };
    openWindow("my-wasta");
    const strip = screen.getByTestId("identity-strip");
    expect(within(strip).getByText(/\/p\/amina/)).toBeInTheDocument();
    expect(within(strip).getByText("Kisumu Hospitality Association")).toBeInTheDocument();
    expect(within(strip).getByTestId("identity-share").getAttribute("href")).toMatch(
      /^https:\/\/wa\.me\/\?text=/,
    );
    expect(within(strip).getByTestId("identity-share").getAttribute("href"))
      .toContain(encodeURIComponent("/p/amina"));
  });

  it("shows waiting trades in the My Business window, and nothing when none wait", () => {
    stockState.movements = [
      { id: "m1", status: "pending" },
      { id: "m2", status: "confirmed" },
    ];
    const view = openWindow("my-business");
    const notice = screen.getByTestId("window-notice");
    expect(notice).toHaveTextContent(/2 trades waiting on your confirmation/i);
    expect(within(notice).getByRole("link", { name: /open orders/i })).toHaveAttribute("href", "/orders");
    view.unmount();

    // Nothing waiting: the notice is gone entirely — no empty slot, no zero.
    stockState.movements = [];
    openWindow("my-business");
    expect(screen.queryByTestId("window-notice")).not.toBeInTheDocument();
  });

  it("surfaces nothing in a window that has nothing to say", () => {
    openWindow("marketplace");
    expect(screen.queryByTestId("window-notice")).not.toBeInTheDocument();
    expect(screen.getByTestId("folder-/regions")).toHaveAttribute("href", "/regions");
  });
});
