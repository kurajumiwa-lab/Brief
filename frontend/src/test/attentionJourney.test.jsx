import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

/**
 * ATTENTION IS A ROUTE, NOT A DUPLICATE HOME SURFACE.
 *
 * Chats and Notifications are persistent shortcuts in AppHeader, with
 * separate counts and the matching Inbox destinations. Home keeps its focus
 * on discovery and only surfaces a trade waiting when one needs attention.
 */

vi.mock("@/components/location/LocationIndicator", () => ({
  default: () => <div data-testid="location-indicator" />,
}));

vi.mock("@/components/search/MarketplaceSearch", () => ({
  default: () => <input aria-label="Search everything" />,
}));

import HomeHero from "@/components/home/HomeHero";

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname}{search}</output>;
}

function renderHome() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <LocationProbe />
      <Routes>
        <Route
          path="/"
          element={(
            <HomeHero
              name="Amina"
              firstName="Amina"
              attention={{ chats: 4, notifications: 2, waiting: 1 }}
              now={new Date("2026-11-26T09:00:00")}
            />
          )}
        />
        <Route path="/inbox" element={<p>Inbox screen</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Home keeps its attention surface focused", () => {
  it("shows a waiting trade without duplicating the global Inbox shortcuts", () => {
    renderHome();
    expect(screen.getByText(/1 trade waiting on your confirmation/i)).toBeInTheDocument();
    expect(screen.queryByTestId("home-chats")).not.toBeInTheDocument();
    expect(screen.queryByTestId("home-notifications")).not.toBeInTheDocument();
  });
});
