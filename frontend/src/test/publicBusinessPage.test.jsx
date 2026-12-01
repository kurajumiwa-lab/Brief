import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const api = vi.hoisted(() => ({
  page: vi.fn(),
  trust: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  professionalAPI: { page: (...args) => api.page(...args) },
  socialTrustAPI: { publicCard: (...args) => api.trust(...args) },
  apiError: (_error, fallback) => fallback,
}));
vi.mock("@/components/social/SocialTrustCard", () => ({
  default: () => <div data-testid="operator-trust-card">Trust summary</div>,
}));

import PublicPage from "@/pages/page/PublicPage";

const business = {
  handle: "virtual-kitchen",
  name: "Virtual Kitchen & Catering",
  categories: ["Food & Catering"],
  location: "Kisii",
  tagline: "Fresh meals for people and events.",
  description: "Meals, catering and food orders.",
  preset: "service",
  services: [{
    id: "meal-packages",
    name: "Event food packages",
    duration_minutes: 0,
    modes: [{ mode: "in_shop", price_mode: "fixed", price_kes: 2500, price_unit: "per_person" }],
  }],
  hours: [],
  registrations: [],
  sections: { offers: true, hours: true, credentials: true },
  completed_appointments: 12,
  whatsapp_phone: "+254712345678",
  gallery_items: [],
  preset_content: null,
};

beforeEach(() => {
  api.page.mockReset().mockResolvedValue({ data: business });
  api.trust.mockReset().mockResolvedValue({ data: { trust: "history" } });
});

function mount() {
  return render(
    <MemoryRouter initialEntries={["/page/virtual-kitchen"]}>
      <Routes><Route path="/page/:handle" element={<PublicPage />} /></Routes>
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
    await waitFor(() => expect(api.page).toHaveBeenCalledWith("virtual-kitchen"));
  });
});
