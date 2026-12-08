import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const api = vi.hoisted(() => ({
  page: vi.fn(),
  trust: vi.fn(),
  followState: vi.fn(),
  follow: vi.fn(),
  unfollow: vi.fn(),
}));
const session = vi.hoisted(() => ({ vendor: null, location: null }));
const chat = vi.hoisted(() => ({ openDirect: vi.fn() }));

vi.mock("@/lib/api", () => ({
  professionalAPI: { page: (...args) => api.page(...args) },
  socialTrustAPI: { publicCard: (...args) => api.trust(...args) },
  statusesAPI: {
    followState: (...args) => api.followState(...args),
    follow: (...args) => api.follow(...args),
    unfollow: (...args) => api.unfollow(...args),
    // A shop with nothing posted shows no status section at all.
    shop: vi.fn(() => Promise.resolve({ data: { statuses: [] } })),
  },
  shopReviewsAPI: {
    read: vi.fn(() => Promise.resolve({ data: null })),
    byHandle: vi.fn(() => Promise.resolve({ data: null })),
  },
  apiError: (_error, fallback) => fallback,
}));
vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) => selector({ vendor: session.vendor }),
}));
vi.mock("@/stores/chatStore", () => ({
  useChatStore: (selector) => selector({ openDirect: chat.openDirect }),
}));
vi.mock("@/stores/outsideStore", () => ({
  useOutsideStore: (selector) => selector({ location: session.location, loadLocation: vi.fn() }),
}));
vi.mock("@/components/ui/Toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/social/SocialTrustCard", () => ({
  default: () => <div data-testid="operator-trust-card">Trust summary</div>,
}));

import PublicPage from "@/pages/page/PublicPage";

const business = {
  handle: "virtual-kitchen",
  operator_handle: "virtual-kitchen",
  operator_id: "op-1",
  name: "Virtual Kitchen & Catering",
  categories: ["Food & Catering"],
  location: "Kisii",
  place: "Kisii, Kisii County",
  tagline: "Fresh meals for people and events.",
  description: "Meals, catering and food orders.",
  preset: "service",
  services: [{
    id: "meal-packages",
    name: "Event food packages",
    duration_minutes: 0,
    modes: [{ mode: "in_shop", price_mode: "fixed", price_kes: 2500, price_unit: "per_person" }],
  }],
  hours: [{ day: "Monday", windows: ["08:00-17:00"] }],
  registrations: [],
  sections: { offers: true, hours: true, credentials: true },
  completed_appointments: 12,
  whatsapp_phone: "+254712345678",
  phone: "+254712345678",
  website: "https://virtualkitchen.co.ke",
  gallery_items: [],
  preset_content: null,
  // the showcase
  tags: ["Home delivery", "Same-day service"],
  badges: ["verified", "popular", "open_now"],
  followers: 12,
  distance_km: 2.34,
  open_now: true,
};

beforeEach(() => {
  session.vendor = null;
  session.location = null;
  api.page.mockReset().mockResolvedValue({ data: business });
  api.trust.mockReset().mockResolvedValue({ data: { trust: "history" } });
  api.followState.mockReset().mockResolvedValue({ data: { following: false, followers: 12 } });
  api.follow.mockReset().mockResolvedValue({ data: { following: true, followers: 13 } });
  api.unfollow.mockReset().mockResolvedValue({ data: { following: false, followers: 12 } });
  chat.openDirect.mockReset().mockResolvedValue("room-9");
});

function mount() {
  return render(
    <MemoryRouter initialEntries={["/page/virtual-kitchen"]}>
      <Routes>
        <Route path="/page/:handle" element={<PublicPage />} />
        <Route path="/auth" element={<div data-testid="auth-screen">Sign in</div>} />
        <Route path="/chat" element={<div data-testid="chat-screen">Chat</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("public business page hierarchy", () => {
  it("leads with the business and its offering, and keeps operator trust secondary", async () => {
    mount();

    const title = await screen.findByRole("heading", { name: "Virtual Kitchen & Catering" });
    const offerHeading = screen.getByRole("heading", { name: "Event food packages" });
    const locationHeading = screen.getByRole("heading", { name: /location and availability/i });
    const operator = screen.getByText(/operated by/i);
    const trust = screen.getByTestId("operator-trust-card");

    expect(title).toBeInTheDocument();
    expect(screen.getByText("Food & Catering")).toBeInTheDocument();
    expect(screen.getByText(/2,500/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /book or ask on whatsapp/i })).toHaveAttribute("href", "https://wa.me/254712345678");
    expect(screen.getByRole("link", { name: /^call$/i })).toHaveAttribute("href", "tel:+254712345678");
    expect(offerHeading.compareDocumentPosition(locationHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(locationHeading.compareDocumentPosition(trust) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(trust.compareDocumentPosition(operator) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(operator).toHaveTextContent("@virtual-kitchen");
    await waitFor(() => expect(api.page).toHaveBeenCalledWith("virtual-kitchen", undefined));
  });

  it("is a business page first: cover, badges, tags, place, distance and the ways to reach it", async () => {
    mount();
    await screen.findByRole("heading", { name: "Virtual Kitchen & Catering" });

    const badges = screen.getByTestId("business-badges");
    expect(within(badges).getByText("Verified")).toBeInTheDocument();
    expect(within(badges).getByText("Open now")).toBeInTheDocument();
    // "Popular" is a claim, so it travels with the number that supports it.
    expect(within(badges).getByText("Popular · 12")).toBeInTheDocument();

    expect(screen.getByText("Home delivery")).toBeInTheDocument();
    expect(screen.getByText("Same-day service")).toBeInTheDocument();
    // Once beside the name, once where the hours are.
    expect(screen.getAllByText("Kisii, Kisii County")).toHaveLength(2);
    expect(screen.getByText("about 2.3 km away")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /website/i })).toHaveAttribute("href", "https://virtualkitchen.co.ke");
    expect(screen.getByRole("link", { name: /view details/i })).toHaveAttribute("href", "#business-details");
    // hours are said the way a person says them
    expect(screen.getByText("8:00 am – 5:00 pm")).toBeInTheDocument();
  });

  it("sends a signed-out visitor to sign in, and back to the page", async () => {
    mount();
    await screen.findByRole("heading", { name: "Virtual Kitchen & Catering" });
    expect(screen.getByRole("link", { name: /^follow$/i })).toHaveAttribute("href", "/auth");
    expect(screen.getByRole("link", { name: /^message$/i })).toHaveAttribute("href", "/auth");
  });

  it("follows the operator, with the follower count as the evidence", async () => {
    session.vendor = { id: "me" };
    mount();
    const button = await screen.findByTestId("follow-button");
    await waitFor(() => expect(api.followState).toHaveBeenCalledWith("op-1"));
    expect(button).toHaveTextContent("Follow");
    expect(button).toHaveTextContent("12");

    fireEvent.click(button);
    await waitFor(() => expect(api.follow).toHaveBeenCalledWith("op-1"));
    await waitFor(() => expect(screen.getByTestId("follow-button")).toHaveTextContent("Following"));
    expect(screen.getByTestId("follow-button")).toHaveTextContent("13");
  });

  it("opens a direct conversation with the operator from Message", async () => {
    session.vendor = { id: "me" };
    mount();
    await screen.findByRole("heading", { name: "Virtual Kitchen & Catering" });
    fireEvent.click(screen.getByRole("button", { name: /^message$/i }));
    await waitFor(() => expect(chat.openDirect).toHaveBeenCalledWith("op-1"));
    expect(await screen.findByTestId("chat-screen")).toBeInTheDocument();
  });

  it("shows an owner their own page without Follow or Message", async () => {
    session.vendor = { id: "op-1" };
    api.page.mockResolvedValue({ data: { ...business, is_owner: true } });
    mount();
    await screen.findByRole("heading", { name: "Virtual Kitchen & Catering" });
    expect(screen.queryByTestId("follow-button")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^message$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^follow$/i })).not.toBeInTheDocument();
  });

  it("asks for the page with where the visitor is, so the page can say how far it is", async () => {
    session.vendor = { id: "me" };
    session.location = { lat: -0.09, lng: 34.77, radius_km: 15 };
    mount();
    await screen.findByRole("heading", { name: "Virtual Kitchen & Catering" });
    await waitFor(() => expect(api.page).toHaveBeenCalledWith("virtual-kitchen", { lat: -0.09, lng: 34.77, radius_km: 15 }));
  });
});
