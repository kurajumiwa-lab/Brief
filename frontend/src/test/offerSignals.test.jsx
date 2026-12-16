import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import RequestCard from "@/components/requests/RequestCard";
import TradeProtectionPanel from "@/components/trust/TradeProtectionPanel";

/**
 * The compare-offers screen: who is quoting, with signals a buyer can check —
 * and the trade-protection panel that says why the trade is safe here.
 * What these pin:
 *
 *   · an offer names its maker, linked to their business page;
 *   · chips appear only when a fact backs them — a bare offer shows the name
 *     and invents nothing;
 *   · the waiting moment carries the protection panel; a busy compare screen
 *     keeps the space for the offers themselves.
 */

vi.mock("@/lib/api", () => ({
  requestsAPI: { accept: vi.fn(), offer: vi.fn() },
  apiError: (_err, fallback) => fallback,
}));
vi.mock("@/components/ui/ConfirmDialog", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/components/ui/Toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const RESPONDER = {
  id: "v-2",
  business_name: "Kibuye Wholesalers",
  vendor_handle: "kibuye_wholesalers",
  is_verified: true,
  is_patron: false,
  fulfillment_rate: 92.3,
  movements_completed: 12,
  tax_ready: true,
  quotes_label: "Usually quotes within a day",
  active_label: "Active today",
};

function makeRequest(overrides = {}) {
  return {
    id: "req-1",
    request_type: "stock",
    description: "20 bags of maize flour for Friday",
    location: "Kondele",
    needed_by: "this_week",
    budget_kes: null,
    requirements: [],
    status: "open",
    offers_count: 1,
    offers: [
      {
        id: "off-1",
        price_kes: 42000,
        note: "I can supply 20 bags, ready tomorrow",
        lead_time: "ready now",
        status: "offered",
        is_mine: false,
        created_at: "2026-12-13T10:00:00",
        responder: RESPONDER,
      },
    ],
    my_offer: null,
    accepted_offer_id: null,
    is_mine: true,
    created_at: "2026-12-13T09:00:00",
    closed_at: null,
    distance_km: 3.2,
    events: [],
    ...overrides,
  };
}

function renderCard(request) {
  return render(
    <MemoryRouter>
      <RequestCard request={request} mode="mine" onChange={() => {}} />
    </MemoryRouter>,
  );
}

describe("the compare-offers screen", () => {
  it("names the maker of every offer, linked to their business page", () => {
    renderCard(makeRequest());
    const row = screen.getByTestId("offer-responder");
    const link = within(row).getByRole("link", { name: "Kibuye Wholesalers" });
    expect(link).toHaveAttribute("href", "/page/kibuye_wholesalers");
  });

  it("shows only the signals a fact backs", () => {
    renderCard(makeRequest());
    expect(screen.getByText("92% fulfilled")).toBeInTheDocument();
    expect(screen.getByText("Usually quotes within a day")).toBeInTheDocument();
    expect(screen.getByText("Tax-ready invoices")).toBeInTheDocument();
    expect(screen.getByText("Active today")).toBeInTheDocument();
    expect(screen.getByText("Level 2")).toBeInTheDocument();
  });

  it("invents nothing for a bare offer — the name stays, the chips do not", () => {
    renderCard(makeRequest({
      offers: [{
        ...makeRequest().offers[0],
        responder: {
          id: "v-3", business_name: "Mama Njeri Stores", vendor_handle: "mama_njeri",
          is_verified: false, is_patron: false,
          fulfillment_rate: null, movements_completed: 0,
          tax_ready: false, quotes_label: null, active_label: null,
        },
      }],
    }));
    expect(screen.getByText("Mama Njeri Stores")).toBeInTheDocument();
    expect(screen.queryByText(/fulfilled/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Usually quotes/)).not.toBeInTheDocument();
    expect(screen.queryByText("Tax-ready invoices")).not.toBeInTheDocument();
    expect(screen.queryByText(/Active/)).not.toBeInTheDocument();
    // A business with no completed movements is "new", and honest about it.
    expect(screen.getByText("New to the network")).toBeInTheDocument();
  });
});

describe("the trade-protection panel", () => {
  it("says why the trade is safe here — in trade words, all of them true", () => {
    render(<TradeProtectionPanel />);
    expect(screen.getByText("Why businesses trade here")).toBeInTheDocument();
    expect(screen.getByText("Every trade is on the record")).toBeInTheDocument();
    expect(screen.getByText("Money moves on rails you know")).toBeInTheDocument();
    expect(screen.getByText(/Wasta holds no money for you and lends you none/)).toBeInTheDocument();
    expect(screen.getByText("The paperwork follows the trade")).toBeInTheDocument();
  });

  it("waits with the anxious requester — and stays out of a busy compare screen", () => {
    const waiting = renderCard(makeRequest({ offers: [], offers_count: 0 }));
    expect(waiting.getByTestId("trade-protection")).toBeInTheDocument();
    waiting.unmount();

    const busy = renderCard(makeRequest());
    expect(busy.queryByTestId("trade-protection")).not.toBeInTheDocument();
  });
});
