import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

// ─────────────────────────────────────────────────────────────────────────────
// A moved point must not read as a door.
//
// The server generalises a coordinate it will not publish exactly and says so
// with `approximate: true`. These are the screens that draw or describe such a
// point: the courier's run as a customer sees it, and the league's call-ups
// and matches. Each one has to keep the distinction visible — a label, a
// wording, a control that is not offered — rather than present an area as if
// it were an address.
// ─────────────────────────────────────────────────────────────────────────────

const ok = (data) => Promise.resolve({ status: 200, data });

const ME = { id: "v-me", business_name: "Mama Mboga Fresh", vendor_handle: "mama_mboga" };

// A run as a customer on it receives it: their own stop exactly, every other
// stop as an area with no address, and the courier's start as an area.
const PLAN = {
  id: "rt1", name: "Eastlands loop", status: "dispatched", algorithm: "nearest-neighbour",
  average_speed_kmh: 25, total_stops: 2, total_distance_km: 18.4, baseline_distance_km: 23.1,
  saved_km: 4.7, saved_pct: 20.3, estimated_minutes: 44, return_to_start: true,
  start_label: null, start: { lat: -1.29, lng: 36.82, approximate: true },
  created_at: "2026-10-13T08:00:00Z", planned_for: null, mine: false,
  courier: { id: "cr1", courier_name: "Boda Express", vendor_handle: "boda" },
  stops: [
    {
      id: "s1", sequence: 1, label: "Kibanda Kitchen", address: "Plot 12, Kondele",
      contact_phone: "+254700000001", lat: -1.30037, lng: 36.80041, approximate: false,
      weight_kg: 5, priority: 0, distance_from_prev_km: 3.2, cumulative_km: 3.2,
      eta_minutes: 8, solved: false, shipment_id: "sh1", mine: true,
    },
    {
      id: "s2", sequence: 2, label: "Stop 2", address: null, contact_phone: null,
      lat: -1.31, lng: 36.81, approximate: true, weight_kg: 2, priority: 0,
      distance_from_prev_km: 1.4, cumulative_km: 4.6, eta_minutes: 12, solved: false,
      shipment_id: null, mine: false,
    },
  ],
};

const SNAPSHOT = {
  name: "Mama Mboga", handle: "mama_mboga", level: "Rookie", division: "Bronze",
  xp: 120, gold: 3, streak: 1, level_progress: { next: 200, pct: 60 },
  energy: { used: 0, limit: 3 },
  cards: [{ skill: "cleaner", label: "Cleaner", tier: "common", completions: 1, avg_rating: 5 }],
  active_contract: {
    id: "ct1", job_call_id: "jc1", title: "Deep clean a two-room flat", skill: "cleaner",
    location: "Kilimani", geo_lat: -1.2867, geo_lng: 36.8172, approximate: false,
    pay_kes: 1500, status: "accepted", i_am_player: true, i_am_client: false,
    client_name: "Wanjiku", player_name: "Mama Mboga", payout: null,
  },
};

const CALLS = [{
  id: "jc2", title: "Offload and grade morning crates", skill: "mover", required_tier: "common",
  pay_kes: 600, client: "Kibanda Kitchen", location: "Gikomba", squad_id: null,
  expires_at: new Date(Date.now() + 6 * 3600 * 1000).toISOString(),
  distance_km: 2.3, approximate: true,
}];

vi.mock("@/lib/ws", () => ({
  ws: { subscribe: vi.fn(() => () => {}), disconnect: vi.fn(), disconnectAll: vi.fn(), isOpen: () => true },
  default: {},
}));

vi.mock("@/lib/api", () => ({
  apiError: (e, f = "Something went wrong") => e?.message || f,
  toolAPI: {
    couriers: vi.fn(() => ok([{ id: "cr1", courier_name: "Boda Express", vendor_handle: "mama_mboga" }])),
    routes: vi.fn(() => ok([PLAN])),
    route: vi.fn(() => ok(PLAN)),
    solveStop: vi.fn(() => ok({ solved: true })),
    setRouteStatus: vi.fn(() => ok({ message: "ok", plan: PLAN })),
    planRouteFromShipments: vi.fn(() => ok(PLAN)),
  },
  squadAPI: {
    me: vi.fn(() => ok(SNAPSHOT)),
    calls: vi.fn(() => ok({ calls: CALLS })),
    accept: vi.fn(() => ok({})),
    start: vi.fn(), complete: vi.fn(), confirm: vi.fn(), rateClient: vi.fn(), cancel: vi.fn(),
    league: vi.fn(() => ok({ month: "2026-12", standings: [] })),
    squads: vi.fn(() => ok({ squads: [] })),
    createSquad: vi.fn(), invite: vi.fn(), leave: vi.fn(),
  },
  fileAPI: { upload: vi.fn() },
  geoAPI: { geocode: vi.fn() },
  mapAPI: {}, marketsAPI: {},
}));

import * as api from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import RoutePlanner from "@/components/tools/RoutePlanner";
import SquadPage from "@/pages/squad/SquadPage";

beforeEach(() => {
  window.localStorage.clear();
  useAuthStore.setState({ token: "tok", vendor: ME, ready: true, loading: false });
  vi.clearAllMocks();
});

describe("a run, as a customer on it sees it", () => {
  it("keeps their own stop and calls every other stop an area", async () => {
    render(<MemoryRouter><RoutePlanner /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("tab", { name: /Carrying my parcels/ }));
    fireEvent.click(await screen.findByText("Eastlands loop"));

    // Their own stop: the address, as the courier has it.
    expect(await screen.findByTestId("stop-facts")).toHaveTextContent("Plot 12, Kondele");
    // Somebody else's: an area, and the words say why there is no address.
    expect(screen.getByTestId("stop-hidden")).toHaveTextContent("another customer's stop · area only");
    expect(screen.queryByText("no address on file")).not.toBeInTheDocument();
    // The courier's start is an area too, and carries no label.
    expect(screen.getByText(/from the courier's start \(area\)/)).toBeInTheDocument();
    // Ticking a stop off is the courier's job, so a customer is not offered it.
    expect(screen.queryAllByTitle(/mark as/i)).toHaveLength(0);
    expect(api.toolAPI.solveStop).not.toHaveBeenCalled();
  });
});

describe("the league", () => {
  it("calls a browsing distance an 'about', because the call-up is an area", async () => {
    render(<MemoryRouter><SquadPage /></MemoryRouter>);
    expect(await screen.findByText("Offload and grade morning crates")).toBeInTheDocument();
    expect(screen.getByText(/about 2\.3 km away/)).toBeInTheDocument();
  });

  it("gives the worker who accepted the job the real point, and a way there", async () => {
    render(<MemoryRouter><SquadPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("tab", { name: /My matches/ }));
    const where = await screen.findByTestId("match-where");
    expect(where).toHaveTextContent("Exact location shared with you");
    const link = screen.getByRole("link", { name: "Directions" });
    // Navigation is handed to the map the person already uses: Wasta found
    // the job, Google Maps takes the worker there.
    expect(link).toHaveAttribute("href", expect.stringContaining("https://www.google.com/maps/dir/"));
    expect(link).toHaveAttribute("href", expect.stringContaining("destination=-1.2867,36.8172"));
  });

  it("offers no directions when even the worker only has an area", async () => {
    api.squadAPI.me.mockResolvedValueOnce(ok({
      ...SNAPSHOT,
      active_contract: { ...SNAPSHOT.active_contract, geo_lat: -1.29, geo_lng: 36.82, approximate: true },
    }));
    render(<MemoryRouter><SquadPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("tab", { name: /My matches/ }));
    expect(await screen.findByTestId("match-where")).toHaveTextContent("Approximate area");
    expect(screen.queryByRole("link", { name: "Directions" })).not.toBeInTheDocument();
  });
});
