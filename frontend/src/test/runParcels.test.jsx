import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMocks = vi.hoisted(() => ({
  runTemplates: vi.fn(() => Promise.resolve({ data: { templates: [] } })),
  runs: vi.fn(() => Promise.resolve({
    data: [
      {
        id: "run-open", title: "Githurai Sukari — morning run", market_name: "Githurai",
        run_date: "2027-01-16", status: "open", order_deadline: "2027-01-15T12:00:00",
        funding_model: "mixed_open", buyer_handle: "buyer_boss", cold_chain_required: false,
      },
      {
        id: "run-closed", title: "Yesterday's run", market_name: "Githurai",
        run_date: "2026-12-01", status: "open", order_deadline: "2020-01-01T12:00:00",
        funding_model: "mixed_open", buyer_handle: "buyer_boss", cold_chain_required: false,
      },
      {
        id: "run-buying", title: "Daraja Mbili — buying now", market_name: "Daraja Mbili",
        run_date: "2026-12-24", status: "buying", order_deadline: "2026-12-23T06:00:00",
        funding_model: "mixed_open", buyer_handle: "buyer_boss", cold_chain_required: false,
      },
    ],
  })),
  runLedger: vi.fn((id) => Promise.resolve({
    data: id === "run-closed" ? {
      id: "run-closed", title: "Yesterday's run", market_name: "Githurai",
      run_date: "2026-12-01", status: "open", order_deadline: "2020-01-01T12:00:00",
      funding_model: "mixed_open", buyer_handle: "buyer_boss", cold_chain_required: false,
      orders: [],
      ledger: { products: [], totals: null, fulfilment: null, money_note: "" },
    } : {
      id: "run-open", title: "Githurai Sukari — morning run", market_name: "Githurai",
      run_date: "2027-01-16", status: "open", order_deadline: "2027-01-15T12:00:00",
      funding_model: "mixed_open", buyer_handle: "buyer_boss", cold_chain_required: false,
      orders: [
        {
          id: "o-req", product_name: "Sugar", quantity: 2, quantity_allocated: null, unit_of_measure: "kg",
          vendor_handle: "family_wanjiku", participant_type: "family",
          status: "requested", payment_method: "cash_on_delivery", money_responsibility: "customer",
          final_amount_kes: 360, amount_paid_kes: 0, balance_due_kes: 360, payment_status: "unpaid",
        },
        {
          id: "o-alloc", product_name: "Rice", quantity: 5, quantity_allocated: 5, unit_of_measure: "kg",
          vendor_handle: "shop_mama", participant_type: "shop",
          status: "allocated", payment_method: "advance_mpesa", money_responsibility: "customer",
          final_amount_kes: 900, amount_paid_kes: 900, balance_due_kes: 0, payment_status: "paid",
        },
        {
          id: "o-picked", product_name: "Beans", quantity: 1, quantity_allocated: 1, unit_of_measure: "kg",
          vendor_handle: "shop_mama", participant_type: "shop",
          status: "picked", payment_method: "advance_mpesa", money_responsibility: "customer",
          final_amount_kes: 200, amount_paid_kes: 200, balance_due_kes: 0, payment_status: "paid",
        },
      ],
      ledger: { products: [], totals: null, fulfilment: null, money_note: "" },
    },
  })),
  createRun: vi.fn(), createRunOrder: vi.fn(), confirmRunOrder: vi.fn(),
  allocateRunOrder: vi.fn(), recordRunPayment: vi.fn(), handoverRunOrder: vi.fn(),
  advanceRunParcel: vi.fn(() => Promise.resolve({ data: {} })),
  recordRunPurchase: vi.fn(), recordRunExpense: vi.fn(), setRunStatus: vi.fn(),
  myRunOrders: vi.fn(() => Promise.resolve({
    data: [{
      id: "m-1", product_name: "Maize flour", quantity: 3, unit_of_measure: "kg",
      status: "in_transit", picked_at: "2026-12-20T08:00:00", in_transit_at: "2026-12-21T06:00:00",
    }],
  })),
}));

vi.mock("@/lib/api", () => {
  const ok = (data) => vi.fn(() => Promise.resolve({ data }));
  // The DesktopHome render tree reaches a dozen API namespaces from
  // descendants (pulse, digest, editions, statuses, social…). One missing
  // export blanks the render at import time (the import-time trap), so the
  // whole module is a Proxy: anything except the locked-down locksAPI answers
  // any method with an empty, valid payload.
  const anyApi = new Proxy({}, { get: () => ok({}) });
  const known = {
    apiError: (e, f = "Error") => e?.message || f,
    locksAPI: apiMocks,
  };
  return new Proxy(known, {
    get: (target, prop) => (prop in target ? target[prop] : anyApi),
    has: () => true,
  });
});

import MarketRunsSection from "@/components/locks/MarketRunsSection";
import DesktopHome from "@/components/desktop/DesktopHome";
import { rankFor } from "@/config/identity";
import { REGION_BY_SLUG } from "@/config/regions";

beforeEach(() => { vi.clearAllMocks(); });

function renderRuns(handle = "buyer_boss") {
  return render(
    <MemoryRouter>
      <MarketRunsSection currentHandle={handle} />
    </MemoryRouter>,
  );
}

describe("Runs wear words, not codes — and take orders before the trip", () => {
  it("labels open runs 'Taking orders · closes …', past-deadline runs 'Orders closed', and buying runs 'Buying day'", async () => {
    renderRuns();
    expect((await screen.findAllByText(/Taking orders · closes/)).length).toBeGreaterThan(0);
    expect(screen.getByText(/Orders closed/)).toBeInTheDocument();
    expect(screen.getByText(/Buying day/)).toBeInTheDocument();
    // No raw status codes on the runs themselves.
    expect(screen.queryByText(/ · open · funds/)).not.toBeInTheDocument();
  });

  it("shows the order form only while orders are open, and says so when they have closed", async () => {
    renderRuns();
    expect(await screen.findByLabelText(/How will you pay/i)).toBeInTheDocument();
    // Switch to the run whose deadline has passed.
    fireEvent.click(screen.getByRole("tab", { name: /Yesterday's run/ }));
    expect(await screen.findByText(/Orders for this run have closed/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/How will you pay/i)).not.toBeInTheDocument();
  });

  it("speaks the order ladder in words — 'Requested', never the raw code", async () => {
    renderRuns();
    expect((await screen.findAllByText(/ · Requested · /)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/ · Allocated · /).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/ · Picked & packed · /).length).toBeGreaterThan(0);
    expect(screen.queryByText(/ · requested · /)).not.toBeInTheDocument();
  });
});

describe("The carrying leg: picked, then in transit", () => {
  it("lets the runner mark an allocated order picked, and a picked order in transit", async () => {
    renderRuns();
    const pick = await screen.findByRole("button", { name: "Mark picked" });
    fireEvent.click(pick);
    expect(apiMocks.advanceRunParcel).toHaveBeenCalledWith("o-alloc", "picked");
    const transit = await screen.findByRole("button", { name: "Mark in transit" });
    fireEvent.click(transit);
    expect(apiMocks.advanceRunParcel).toHaveBeenCalledWith("o-picked", "in_transit");
  });

  it("shows the buyer their own journey — picked, in transit, delivered — and stays silent with nothing on any run", async () => {
    renderRuns("someone_else");
    const mine = await screen.findByTestId("my-run-orders");
    expect(within(mine).getByText("Maize flour")).toBeInTheDocument();
    expect(within(mine).getByText(/On the way/)).toBeInTheDocument();
    expect(within(mine).getByText("Picked")).toBeInTheDocument();
    expect(within(mine).getByText("In transit")).toBeInTheDocument();
    expect(within(mine).getByText("Delivered")).toBeInTheDocument();
  });

  it("stays silent when the account has no orders on any run", async () => {
    apiMocks.myRunOrders.mockResolvedValue({ data: [] });
    renderRuns("someone_else");
    await screen.findByRole("tab", { name: /Githurai Sukari/ });
    expect(screen.queryByTestId("my-run-orders")).not.toBeInTheDocument();
    apiMocks.myRunOrders.mockResolvedValue({
      data: [{
        id: "m-1", product_name: "Maize flour", quantity: 3, unit_of_measure: "kg",
        status: "in_transit", picked_at: "2026-12-20T08:00:00", in_transit_at: "2026-12-21T06:00:00",
      }],
    });
  });
});

describe("Runs taking orders live on the discovery page, not on Home", () => {
  const region = REGION_BY_SLUG.nyanza;
  const listing = {
    id: "l-1", kind: "listing", to: "/listing/l-1", title: "Maize flour 2kg",
    category: "bulk groceries", location: "Kisumu central", price_kes: 500, distance_km: 2.1,
    owner: { id: "v-1", name: "Milimani Cereals", movements_completed: 3 },
  };
  const run = {
    id: "run-9", kind: "run", to: "/locks", title: "Githurai Sukari — morning run",
    summary: "Githurai · Nairobi · buying on 2027-01-16", category: "consolidated_supply",
    location: "Nairobi", meta: { taking_orders: true, order_deadline: "2027-01-15T12:00:00", market_name: "Githurai" },
  };

  function renderHome(overrides = {}) {
    const rank = rankFor({
      vendor: { business_name: "Ogallo", vendor_handle: "ogallo", movements_completed: 1 },
      identity: { contact: { phone: "0712000111" } },
    });
    return render(
      <MemoryRouter>
        <DesktopHome
          name="Ogallo"
          firstName="Ogallo"
          rank={rank}
          identity={{ intent: "offer" }}
          region={region}
          happening={[]}
          page={{ published: true, url: "/p/ogallo", href: "/p/ogallo", counts: { offers: 1, trades: 2 } }}
          {...overrides}
        />
      </MemoryRouter>,
    );
  }

  it("keeps runs and listings off Home — the Near-you doors carry the trade", async () => {
    renderHome({ nearby: [run, listing] });
    // 2027-01-01: merch and runs taking orders live permanently on the
    // discovery page. Home shows neither the run strip nor the listing —
    // only the door, with the real nearby count behind it.
    expect(await screen.findByTestId("nearby-door-goods")).toHaveAttribute("href", "/discover/goods");
    expect(screen.queryByTestId("feed-runs")).not.toBeInTheDocument();
    expect(screen.queryByText("Githurai Sukari — morning run")).not.toBeInTheDocument();
    expect(screen.queryByText("Maize flour 2kg")).not.toBeInTheDocument();
    expect(screen.getByTestId("nearby-door-goods")).toHaveTextContent(/1 nearby/);
  });

  it("stays silent when no run is taking orders — no strip, no listing, doors only", async () => {
    renderHome({ nearby: [listing] });
    expect(await screen.findByTestId("nearby-door-goods")).toBeInTheDocument();
    expect(screen.queryByTestId("feed-runs")).not.toBeInTheDocument();
    expect(screen.queryByText("Maize flour 2kg")).not.toBeInTheDocument();
  });

  it("keeps the empty state honest when only a run is near", async () => {
    renderHome({ nearby: [run] });
    // A run nearby is real trade, so the "nothing listed" line stays
    // silent — but the run itself renders on the discovery page, not here.
    expect(await screen.findByTestId("nearby-door-goods")).toBeInTheDocument();
    expect(screen.queryByTestId("feed-runs")).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing is listed/)).not.toBeInTheDocument();
  });
});
