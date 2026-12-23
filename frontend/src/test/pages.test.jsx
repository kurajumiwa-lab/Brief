import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

// ── API + socket doubles ────────────────────────────────────────────────────
const ok = (data) => Promise.resolve({ data });
const ME = {
  id: "v-me", business_name: "Mama Mboga Fresh", vendor_handle: "mama_mboga", current_role: "selling",
  business_categories: ["vegetables"], network_score: 5, parasitism_index: 42, total_sourced: 0, total_supplied: 1,
  total_stock_moved: 40, has_pos_connected: true, is_patron: true, is_verified: false, connected: false,
};
const OTHER = { ...ME, id: "v-2", business_name: "Kibanda Kitchen", vendor_handle: "kibanda_kitchen", current_role: "sourcing", connected: false, is_patron: false };
const MOVEMENTS = [
  { id: "m1", stock_name: "Tomatoes", sku: "TOM-C", from_handle: "mama_mboga", to_handle: "kibanda_kitchen", quantity: 2, unit_price: 2700, total_value: 5400, status: "pending", direction: "outgoing", notes: "Pickup Saturday", created_at: "2026-09-29T10:00:00" },
  { id: "m2", stock_name: "Sukuma wiki", sku: "SUK-1", from_handle: "mama_mboga", to_handle: "kibanda_kitchen", quantity: 40, unit_price: 20, total_value: 800, status: "received", direction: "outgoing", created_at: "2026-09-28T10:00:00" },
];
const STOCK = [
  { id: "s1", name: "Sukuma wiki", sku: "SUK-1", category: "vegetables", quantity_in_stock: 280, quantity_reserved: 0, quantity_available: 280, unit_of_measure: "bunches", unit_price: 20, min_order_quantity: 20, visible_to_network: true, tags: ["fresh"], vendor_handle: "mama_mboga", vendor_business: "Mama Mboga Fresh" },
];
const NETWORK_STOCK = [{ ...STOCK[0], id: "s9", name: "Kitenge 6-yard", vendor_handle: "gikomba_textiles", vendor_business: "Gikomba Textiles", unit_price: 1200, min_order_quantity: 5, quantity_available: 60 }];
const ROOMS = [
  { id: "r1", name: "Wakulima Sourcing Collective Chat", room_type: "group", topic: null, topic_tags: [], participant_count: 3, message_count: 5, joined: true },
  { id: "r2", name: "Import regulations", room_type: "niche", topic: "KEBS and KRA", topic_tags: ["imports"], participant_count: 1, message_count: 0, joined: false },
];
const MESSAGES = [
  { id: "x1", room_id: "r1", sender_id: "v-2", sender_handle: "kibanda_kitchen", sender_business: "Kibanda Kitchen", content: "Count me in for 60 bunches", message_type: "text", sent_at: "2026-09-29T09:00:00" },
  { id: "x2", room_id: "r1", sender_id: "v-me", sender_handle: "mama_mboga", sender_business: "Mama Mboga Fresh", content: "Fresh this morning", message_type: "stock_share", shared_stock: { id: "s1", name: "Sukuma wiki", quantity_available: 280, unit_of_measure: "bunches", unit_price: 20, min_order_quantity: 20 }, sent_at: "2026-09-29T09:05:00" },
];

vi.mock("@/lib/api", () => {
  const apiError = (e, f = "Something went wrong") => e?.response?.data?.detail || f;
  return {
  routineAPI: { today: () => new Promise(() => {}), catalogue: () => new Promise(() => {}) },
  credentialsAPI: { mine: () => new Promise(() => {}), forMember: () => new Promise(() => {}) },
  professionalAPI: { card: () => new Promise(() => {}), page: vi.fn(() => ok({ handle: "mama_mboga", preset: "shop", payment_tag: { type: "till", number: "123456" }, preset_content: { shops: [], catalog: [], offers: [], rounds: [] } })) },
    socialTrustAPI: { publicCard: vi.fn(() => Promise.reject(new Error("no trust card in this fixture"))) },
    // 0083: the page's trust ticker. No record in this fixture, so it renders nothing.
    meritAPI: { card: vi.fn(() => Promise.reject(new Error("no merit card in this fixture"))), ticker: vi.fn(() => Promise.reject(new Error("no ticker"))) },
    default: {},
    apiError,
    authAPI: { login: vi.fn(() => ok({ access_token: "tok" })), register: vi.fn(() => ok({})) },
    vendorAPI: {
      me: vi.fn(() => ok(ME)), stats: vi.fn(() => ok({ vendors: 4, by_role: { selling: 1, sourcing: 1, both: 2 }, connections: 3 })),
      suggested: vi.fn(() => ok([{ vendor_id: "v-3", vendor_handle: "boda_express", business_name: "Boda Express", business_categories: ["logistics"], current_role: "both", network_score: 1, reasons: ["They source what you stock"] }])),
      connections: vi.fn(() => ok([{ vendor_id: "v-2", vendor_handle: "kibanda_kitchen", business_name: "Kibanda Kitchen", business_categories: [], current_role: "sourcing", connection_type: "trade", parasitism_score: 35 }])),
      network: vi.fn(() => ok([ME, OTHER])), connect: vi.fn(() => ok({ message: "Connected" })), disconnect: vi.fn(() => ok({})),
      switchRole: vi.fn((role) => ok({ role })),
      dormantConfirmation: vi.fn(() => ok({ current_role: "selling", confirmation_token: "server-token", confirm_dormant: true })),
      byHandle: vi.fn(() => ok(OTHER)), publicPortfolio: vi.fn(() => ok(OTHER)), profile: vi.fn(() => ok({})), patronStatus: vi.fn(() => ok({ is_patron: true, tier: "starter", max_lists: 1, max_vendors_per_list: 20 })),
      becomePatron: vi.fn(() => ok({})), update: vi.fn(() => ok(ME)), updateProfile: vi.fn(() => ok({})), graph: vi.fn(() => ok({})),
    },
    // The drawer reads this to decide whether the business is reachable.
    identityAPI: {
      me: vi.fn(() => ok({ contact: { phone: "", email: "", show_phone: false, show_email: false }, capabilities: [] })),
      save: vi.fn(() => ok({})),
    },
  bodyAPI: {
    pulse: vi.fn(() => Promise.resolve({ data: { circulating: { opportunities: 0, requests: 0 }, last_24h: {} } })),
    lymph: vi.fn(() => Promise.resolve({ data: [] })),
    resolveLymph: vi.fn(() => Promise.resolve({ data: {} })),
    reviewDuty: vi.fn(() => Promise.resolve({ data: { duty: "open", reason: "No great review came back from the customer yet.", draft_optional: false } })),
    raiseAlarm: vi.fn(() => Promise.resolve({ data: { id: "a-1", status: "open" } })),
  },
    stockAPI: {
      mine: vi.fn(() => ok(STOCK)), network: vi.fn(() => ok(NETWORK_STOCK)), movements: vi.fn(() => ok(MOVEMENTS)), categories: vi.fn(() => ok(["vegetables", "textiles"])),
      add: vi.fn(() => ok({ message: "Stock added", stock_id: "s-new" })), get: vi.fn(() => ok({ ...STOCK[0], id: "s-new", name: "Spinach" })),
      update: vi.fn(() => ok(STOCK[0])), remove: vi.fn(() => ok({})), source: vi.fn(() => ok({ movement_id: "m9", total_value: 6000 })),
      advance: vi.fn((id, action) => ok({ message: `Movement ${action}ed`, status: action === "confirm" ? "confirmed" : action, movement_id: id })), bulkImport: vi.fn(() => ok({ added: 1, updated: 0, errors: [] })),
    },
    groupAPI: { browse: vi.fn(() => ok([])), mine: vi.fn(() => ok([])), get: vi.fn(() => ok({})), members: vi.fn(() => ok([])), create: vi.fn(), join: vi.fn(), leave: vi.fn(), approve: vi.fn(), createList: vi.fn() },
    listAPI: { browse: vi.fn(() => ok([])), mine: vi.fn(() => ok([])), members: vi.fn(() => ok([])), create: vi.fn(), register: vi.fn(), approve: vi.fn(), reject: vi.fn(), setOpen: vi.fn() },
    marketOpportunitiesAPI: { conversation: vi.fn(() => Promise.reject({ response: { status: 404 } })) },
    chatAPI: {
      rooms: vi.fn(() => ok(ROOMS)), room: vi.fn(() => ok(ROOMS[0])), messages: vi.fn(() => ok(MESSAGES)),
      send: vi.fn((room, body) => ok({ message: "Sent", message_id: "x3", sent: { id: "x3", room_id: room, sender_id: "v-me", sender_handle: "mama_mboga", sender_business: "Mama Mboga Fresh", content: body.content, message_type: body.message_type, sent_at: "2026-09-29T09:10:00" } })),
      join: vi.fn(() => ok({})), createTopic: vi.fn(() => ok({ message: "created", room_id: "r3" })), directRoom: vi.fn(() => ok({ room_id: "d1" })), dealRoom: vi.fn(() => ok({ room_id: "deal1" })),
    },
    toolAPI: { browse: vi.fn(() => ok([])), mine: vi.fn(() => ok([])), couriers: vi.fn(() => ok([])), create: vi.fn(), registerCourier: vi.fn(), setAvailability: vi.fn(), bookWarehouse: vi.fn() },
    eventAPI: { browse: vi.fn(() => ok([])), mine: vi.fn(() => ok([])), get: vi.fn(), registrations: vi.fn(() => ok([])), create: vi.fn(), register: vi.fn(), cancelRegistration: vi.fn(), setStatus: vi.fn() },
    posAPI: { connections: vi.fn(() => ok([])), connect: vi.fn(), disconnect: vi.fn(), sync: vi.fn(), push: vi.fn(), pushCsv: vi.fn(), syncLogs: vi.fn(() => ok([])) },
    // v2.1
    notificationAPI: { list: vi.fn(() => ok({ unread_count: 0, notifications: [] })), unreadCount: vi.fn(() => ok({ unread_count: 0 })), markRead: vi.fn(() => ok({})), markAllRead: vi.fn(() => ok({})) },
    collectiveAPI: { list: vi.fn(() => ok([])), get: vi.fn(), create: vi.fn(), pledge: vi.fn(), withdraw: vi.fn(), setStatus: vi.fn() },
    fileAPI: {
      upload: vi.fn((file) => ok({ url: `/api/files/test/${file?.name || "photo.jpg"}` })),
      uploadMany: vi.fn((files = []) => ok({ files: files.map((f) => ({ url: `/api/files/test/${f.name}`, filename: f.name })), count: files.length })),
      limits: vi.fn(() => ok({ max_mb: 10, allowed: [".pdf", ".jpg", ".png"] })),
    },
    passportAPI: { publicView: vi.fn(() => ok({ score: { trust_score: 75, tier: "established" }, public_claims: [] })), catalog: vi.fn(() => ok({ claims: [], checklists: [] })), of: vi.fn(() => ok({ score: { trust_score: 75, tier: "established" }, public_claims: [] })) },
    growthAPI: { blueprint: vi.fn(() => ok({})), pulse: vi.fn(() => ok({ tasks: { done_count: 2, total_count: 5 } })) },
    requestsAPI: { list: vi.fn(() => ok([])) },
    invoicingAPI: { sellerBadge: vi.fn(() => ok({ invoicing: false })) },
    offeringsAPI: { mine: vi.fn(() => ok({ items: [], counts: {} })), of: vi.fn(() => ok({ items: [], counts: {} })) },
    onboardingAPI: { get: vi.fn(() => ok({ completion: 1, steps: [] })) },
    // the home hub reads four live counts
    newsAPI: { feed: vi.fn(() => ok({ window_days: 7, new_today: 2, generated_at: new Date().toISOString(), items: [], counts: {} })) },
    squadAPI: { calls: vi.fn(() => ok({ calls: [] })) },
    marketsAPI: { mine: vi.fn(() => ok({ markets: [] })) },
    mapAPI: { counts: vi.fn(() => ok({ markets: 0, vendors: 0, places: 0 })) },
    // v2.13 enterprise workspaces, reachable at /enterprise through App
    enterpriseAPI: {
      plans: vi.fn(() => ok({ plans: [] })), myWorkspaces: vi.fn(() => ok([])), discover: vi.fn(() => ok([])),
      dashboard: vi.fn(() => ok({})), members: vi.fn(() => ok([])), devices: vi.fn(() => ok([])),
      commands: vi.fn(() => ok([])), workspace: vi.fn(() => ok({})),
    },
  };
});

const wsSubscribe = vi.fn(() => () => {});
vi.mock("@/lib/ws", () => ({ ws: { subscribe: (...a) => wsSubscribe(...a), disconnect: vi.fn(), disconnectAll: vi.fn(), isOpen: () => true }, default: {} }));

import * as api from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { useChatStore } from "@/stores/chatStore";
import { useStockStore } from "@/stores/stockStore";
import App from "@/App";
import StockRoom from "@/pages/stock/StockRoom";
import ChatPage from "@/pages/chat/ChatPage";
import Network from "@/pages/network/Network";
import Sidebar from "@/components/layout/Sidebar";
import AccountMenu from "@/components/layout/AccountMenu";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { useIdentityStore } from "@/stores/identityStore";
import MePage from "@/pages/me/MePage";
import { SidebarContent } from "@/components/layout/Sidebar";

const mount = (ui, path = "/") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={ui} />
      </Routes>
    </MemoryRouter>
  );

// eslint-disable-next-line no-unused-vars -- kept as the probe component for location tests
function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="current-location">{pathname}{search}</output>;
}

beforeEach(async () => {
  window.scrollTo = vi.fn();
  window.localStorage.clear();
  useAuthStore.setState({ token: "tok", vendor: ME, ready: true, loading: false });
  useChatStore.setState({ rooms: [], activeRoom: null, messages: [], live: false });
  useStockStore.setState({ mine: [], network: [], movements: [], categories: [] });
  vi.clearAllMocks();
});

describe("routing & auth gate", () => {
  it("sends signed-out visitors to /auth, and joining asks no category at all", async () => {
    useAuthStore.setState({ token: null, vendor: null, ready: false });
    mount(<App />, "/stock");
    expect(await screen.findByRole("heading", { name: /enter the network/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /join/i }));
    expect(await screen.findByRole("heading", { name: /join the network/i })).toBeInTheDocument();
    // The redesign removed the account-kind grid and the handle field from
    // sign-up: a person joins as a person, and the page address is derived.
    expect(screen.queryByRole("radiogroup", { name: /account kind/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^handle/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/your name/i)).toBeInTheDocument();
    expect(screen.getByText(/nothing is selected for you/i)).toBeInTheDocument();
  });

  it("keeps the workspace drawer free of duplicate primary tabs", async () => {
    const { DRAWER_ITEMS } = await import("@/config/navigation");
    useAuthStore.setState({ token: "tok", vendor: ME, ready: true, loading: false });
    mount(<Sidebar />, "/");
    const nav = await screen.findByRole("navigation", { name: /workspace/i });
    for (const { label } of DRAWER_ITEMS) expect(within(nav).getByText(label)).toBeInTheDocument();
    // The five daily destinations own the bottom bar. Only "Markets & regions"
    // shares a *route* with Explore, and it is labelled as that tab.
    for (const label of [/^home$/i, /^explore$/i, /^inbox$/i, /^profile$/i]) {
      expect(within(nav).queryByRole("link", { name: label })).not.toBeInTheDocument();
    }
    expect(within(nav).queryByRole("link", { name: /^create$/i })).not.toBeInTheDocument();
    // The five tabs are never repeated by route.
    const hrefs = within(nav).getAllByRole("link").map((a) => a.getAttribute("href"));
    for (const route of ["/", "/create", "/inbox", "/you"]) {
      expect(hrefs, `drawer repeats ${route}`).not.toContain(route);
    }
  });
});

describe("Account menu", () => {
  it("offers the page, the identity, the theme and the way out — no mode switch", async () => {
    mount(<><AccountMenu /><Sidebar /></>);
    fireEvent.click(screen.getByRole("button", { name: /^account$/i }));
    const menu = screen.getByRole("menu");
    // The "I am currently sourcing / selling / both" switch was the vendor
    // model in miniature. Capabilities on You replace it.
    expect(within(menu).queryByRole("radiogroup", { name: /current role/i })).not.toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: /your page & identity/i })).toBeInTheDocument();
    expect(within(menu).getByText(/level \d of 5/i)).toBeInTheDocument();
    expect(within(menu).getByRole("link", { name: /settings & records/i })).toHaveAttribute("href", "/more");
    expect(within(menu).getByRole("menuitem", { name: /sign out/i })).toBeInTheDocument();
    expect(api.vendorAPI.switchRole).not.toHaveBeenCalled();
  });
});

describe("Me workspace", () => {
  it("shows business tools, a consistent operating mode and real destinations", async () => {
    mount(<MePage />, "/me");
    expect(await screen.findByRole("heading", { name: "Mama Mboga Fresh" }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText(/your business workspace/i)).toBeInTheDocument();
    expect(screen.getByText(/currently selling/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /shop front/i })).toHaveAttribute("href", "/@mama_mboga");
    expect(screen.getByRole("link", { name: /my shelf/i })).toHaveAttribute("href", "/stock");
    expect(screen.getByRole("link", { name: /analytics/i })).toHaveAttribute("href", "/analytics");
    expect(screen.getByRole("link", { name: /pos bridge/i })).toHaveAttribute("href", "/pos");
    expect(screen.getByRole("link", { name: /^tasks\b/i })).toHaveAttribute("href", "/tasks");
    expect(screen.getByRole("link", { name: /business lists/i })).toHaveAttribute("href", "/lists");
    expect(screen.getByRole("link", { name: /market locks/i })).toHaveAttribute("href", "/locks");
    expect(screen.getByRole("link", { name: /our network/i })).toHaveAttribute("href", "/governance");
    expect(screen.getByRole("link", { name: /surfaces/i })).toHaveAttribute("href", "/feed");
    expect(screen.queryByRole("link", { name: /groups & collectives|events/i })).not.toBeInTheDocument();
  });
});

/* The "Onboarding handoff" spec tested `components/onboarding/SetupChecklist`,
 * which was an earlier onboarding pass: nothing linked to it, and the live start
 * flow is `pages/start/StartView`. The product requirement it protected — the
 * four things that make a shop presentable stay visible until they are done —
 * is still enforced, on the counter shelf (see `counterShelf.test.jsx`). */

describe("Stock Room", () => {
  it("lists my shelf with owner controls", async () => {
    mount(<StockRoom />, "/stock");
    expect(await screen.findByText("Sukuma wiki")).toBeInTheDocument();
    expect(screen.getByLabelText("Edit")).toBeInTheDocument();
    expect(screen.getByLabelText("Remove")).toBeInTheDocument();
  });

  it("refuses a listing with no photo, then saves once one is picked", async () => {
    mount(<StockRoom />, "/stock");
    fireEvent.click(await screen.findByRole("button", { name: /add stock/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/item name/i), { target: { value: "Spinach" } });
    fireEvent.change(within(dialog).getByLabelText(/^quantity$/i), { target: { value: "120" } });
    fireEvent.change(within(dialog).getByLabelText(/price/i), { target: { value: "30" } });   // a price is required to go on the shelf

    // A listing without a picture is a card that looks broken. The form says so
    // instead of saving it and leaving the buyer with a blank tile.
    fireEvent.click(within(dialog).getByRole("button", { name: /add to my stock/i }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/add a photo/i);
    expect(api.stockAPI.add).not.toHaveBeenCalled();

    // Two photos in one selection — the batch endpoint handles the whole pick,
    // and the first is the picture the card shows.
    const picker = within(dialog).getByLabelText(/choose photos for this listing/i);
    fireEvent.change(picker, {
      target: {
        files: [
          new File(["x"], "spinach.jpg", { type: "image/jpeg" }),
          new File(["y"], "spinach-2.jpg", { type: "image/jpeg" }),
        ],
      },
    });
    await waitFor(() => expect(api.fileAPI.uploadMany).toHaveBeenCalled());
    expect(api.fileAPI.uploadMany.mock.calls[0][0]).toHaveLength(2);

    fireEvent.click(within(dialog).getByRole("button", { name: /add to my stock/i }));
    await waitFor(() => expect(api.stockAPI.add).toHaveBeenCalled());
    expect(api.stockAPI.add.mock.calls[0][0]).toMatchObject({
      name: "Spinach",
      quantity_in_stock: 120,
      unit_price: 30,
      images: ["/api/files/test/spinach.jpg", "/api/files/test/spinach-2.jpg"],
    });
    await waitFor(() => expect(api.stockAPI.get).toHaveBeenCalledWith("s-new"));
    expect(await screen.findByText("Spinach")).toBeInTheDocument();
  });

  it("sources network stock through the dialog", async () => {
    mount(<StockRoom />, "/stock?tab=network");
    expect(await screen.findByText("Kitenge 6-yard")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^source$/i }));
    const dialog = await screen.findByRole("dialog");
    const qty = within(dialog).getByLabelText(/quantity/i);
    expect(qty).toHaveValue(5); // defaults to min order
    fireEvent.change(qty, { target: { value: "10" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /send request/i }));
    await waitFor(() => expect(api.stockAPI.source).toHaveBeenCalledWith("s9", { quantity: 10, proposed_price: null, notes: null }));
  });

  it("shows movements with the right actions per side", async () => {
    mount(<StockRoom />, "/stock?tab=movements");
    expect(await screen.findByText("Tomatoes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /confirm/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /received/i })).not.toBeInTheDocument(); // buyer-only action
    expect(screen.getByText(/1 needs your action/i)).toBeInTheDocument();
  });
});

describe("Network", () => {
  it("hides me from discover and connects to a vendor", async () => {
    mount(<Network />, "/network");
    expect(await screen.findByText("Kibanda Kitchen")).toBeInTheDocument();
    expect(screen.queryByText("Mama Mboga Fresh")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^connect$/i }));
    await waitFor(() => expect(api.vendorAPI.connect).toHaveBeenCalledWith("v-2"));
    expect(await screen.findByRole("button", { name: /connected/i })).toBeInTheDocument();
  });
});

describe("Chat", () => {
  it("opens a deep-linked room, subscribes with the token socket, renders shares and sends", async () => {
    mount(<ChatPage />, "/chat?room=r1");
    expect(await screen.findByText("Count me in for 60 bunches")).toBeInTheDocument();
    expect(screen.getByText(/source it in the stock room|Sukuma wiki/i)).toBeInTheDocument();
    expect(wsSubscribe).toHaveBeenCalledWith("r1", expect.any(Function));
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "On my way" } });
    fireEvent.click(screen.getByLabelText("Send"));
    await waitFor(() => expect(api.chatAPI.send).toHaveBeenCalledWith("r1", { message_type: "text", content: "On my way" }));
    expect(await screen.findByText("On my way")).toBeInTheDocument();
    // a socket echo of the same id must not duplicate
    const listener = wsSubscribe.mock.calls[0][1];
    listener({ type: "message", message: { id: "x3", room_id: "r1", sender_id: "v-me", sender_handle: "mama_mboga", content: "On my way", message_type: "text", sent_at: "2026-09-29T09:10:00" } });
    await waitFor(() => expect(screen.getAllByText("On my way")).toHaveLength(1));
  });

  it("asks to join an open topic before posting", async () => {
    mount(<ChatPage />, "/chat?room=r2");
    expect(await screen.findByRole("button", { name: /join topic/i })).toBeInTheDocument();
    expect(screen.queryByLabelText("Send")).not.toBeInTheDocument();
  });
});

describe("Business Control Centre, Stock Visibility, Shop Front & Gallery Photos", () => {
  it("renders the Business Control Centre quick actions, Add stock CTA, and grouped secondary sections", async () => {
    useStockStore.setState({ mine: STOCK, movements: MOVEMENTS });
    mount(<MePage />, "/me");

    expect(await screen.findByRole("heading", { name: "Mama Mboga Fresh" }, { timeout: 5000 })).toBeInTheDocument();
    // Prominent Add stock CTA in the header card
    const addStockLink = screen.getByRole("link", { name: /add stock/i });
    expect(addStockLink).toHaveAttribute("href", "/stock?new=1");

    // Quick actions grid
    const quickActions = screen.getByRole("region", { name: /quick actions/i });
    expect(within(quickActions).getByRole("link", { name: /my shelf/i })).toHaveAttribute("href", "/stock");
    expect(within(quickActions).getByRole("link", { name: /shop front/i })).toHaveAttribute("href", "/@mama_mboga");
    expect(within(quickActions).getByRole("link", { name: /orders & trades/i })).toHaveAttribute("href", "/orders");
    expect(within(quickActions).getByRole("link", { name: /find suppliers/i })).toHaveAttribute("href", "/network");
    expect(within(quickActions).getByRole("link", { name: /analytics/i })).toHaveAttribute("href", "/analytics");
    expect(within(quickActions).getByRole("link", { name: /business passport/i })).toHaveAttribute("href", "/passport");

    // Reorganized secondary groups
    expect(screen.getByRole("heading", { name: /stock & integrations/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /work & sourcing/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^network$/i })).toBeInTheDocument();
  });

  it("displays stock visibility status badges (Published, Draft, Hidden, Unavailable) and 3-step shelf check in StockRoom", async () => {
    const mixedShelf = [
      { id: "s-pub", name: "Published Tomatoes", sku: "TOM-1", category: "vegetables", quantity_in_stock: 50, quantity_available: 50, unit_of_measure: "crates", unit_price: 2500, min_order_quantity: 1, visible_to_network: true },
      { id: "s-draft", name: "Draft Onions", sku: "ONI-1", category: "vegetables", quantity_in_stock: 30, quantity_available: 30, unit_of_measure: "bags", unit_price: 0, min_order_quantity: 1, visible_to_network: true },
      { id: "s-hidden", name: "Hidden Garlic", sku: "GAR-1", category: "vegetables", quantity_in_stock: 20, quantity_available: 20, unit_of_measure: "kg", unit_price: 300, min_order_quantity: 1, visible_to_network: false },
      { id: "s-unavail", name: "Out of Stock Potatoes", sku: "POT-1", category: "vegetables", quantity_in_stock: 0, quantity_available: 0, unit_of_measure: "bags", unit_price: 1800, min_order_quantity: 1, visible_to_network: true },
    ];
    api.stockAPI.mine.mockResolvedValueOnce(ok(mixedShelf));
    mount(<StockRoom />, "/stock");

    expect(await screen.findByText("Published Tomatoes")).toBeInTheDocument();
    expect(screen.getByText("Draft Onions")).toBeInTheDocument();
    expect(screen.getByText("Hidden Garlic")).toBeInTheDocument();
    expect(screen.getByText("Out of Stock Potatoes")).toBeInTheDocument();

    // 3-step shelf visibility check
    expect(screen.getByTestId("shelf-visibility-summary")).toBeInTheDocument();
    expect(screen.getByText(/Step 1 — Check each listing/i)).toBeInTheDocument();
    expect(screen.getByText(/Step 2 — Preview your public shop/i)).toBeInTheDocument();
    expect(screen.getByText(/Step 3 — Test discovery/i)).toBeInTheDocument();

    // Filter by Draft status
    fireEvent.click(screen.getByRole("button", { name: /^Draft/i }));
    expect(screen.getByText("Draft Onions")).toBeInTheDocument();
    expect(screen.queryByText("Published Tomatoes")).not.toBeInTheDocument();
  });

  it("renders VendorProfile as a real Shop front with Products/Verification/Contact, own-shelf diagnostics, and gallery photo pickers instead of URL inputs", async () => {
    const { default: VendorProfile } = await import("@/pages/vendor/VendorProfile");
    const ownShelf = [
      { id: "s-pub", name: "Fresh Sukuma", sku: "SUK-1", category: "vegetables", quantity_in_stock: 100, quantity_available: 100, unit_of_measure: "bunches", unit_price: 25, min_order_quantity: 10, visible_to_network: true, vendor_handle: "mama_mboga" },
      { id: "s-draft", name: "Unpriced Cabbage", sku: "CAB-1", category: "vegetables", quantity_in_stock: 40, quantity_available: 40, unit_of_measure: "heads", unit_price: 0, min_order_quantity: 5, visible_to_network: true, vendor_handle: "mama_mboga" },
    ];
    api.vendorAPI.byHandle.mockResolvedValueOnce(ok({ ...ME, portfolio_images: ["/api/files/test/stall.jpg"] }));
    api.stockAPI.network.mockResolvedValueOnce(ok([ownShelf[0]]));
    api.stockAPI.mine.mockResolvedValueOnce(ok(ownShelf));

    render(
      <MemoryRouter initialEntries={["/@mama_mboga"]}>
        <Routes>
          <Route path="/:rawHandle" element={<VendorProfile />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "Mama Mboga Fresh" }, { timeout: 5000 })).toBeInTheDocument();
    // Direct shop navigation tiles: Products, Verification, Contact
    const shopNav = screen.getByRole("navigation", { name: /shop navigation/i });
    expect(within(shopNav).getByText(/Products/i)).toBeInTheDocument();
    expect(within(shopNav).getByText("Verification")).toBeInTheDocument();
    expect(within(shopNav).getByText("Contact")).toBeInTheDocument();

    // Published product shown on shop front
    expect(await screen.findByText("Fresh Sukuma")).toBeInTheDocument();
    // Owner diagnostic explaining why 1 of 2 items is not visible
    const diag = screen.getByTestId("shop-visibility-diagnostic");
    expect(diag).toHaveTextContent(/1 published · 1 item on your shelf not shown to buyers/i);

    // Shop & product gallery
    expect(screen.getByTestId("shop-photo-gallery")).toBeInTheDocument();

    // Open Edit profile drawer and verify Gallery Photo Addition (no URL text inputs!)
    fireEvent.click(screen.getByRole("button", { name: /edit profile/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Business logo")).toHaveAttribute("type", "file");
    expect(within(dialog).getByLabelText("Personal profile photo")).toHaveAttribute("type", "file");
    expect(within(dialog).getByLabelText("Upload shop gallery photos")).toHaveAttribute("type", "file");
    expect(within(dialog).queryByPlaceholderText(/https:\/\//i)).not.toBeInTheDocument();
  });

  it("routes /browse?search=... to GoodsResults and displays the On your own shelf diagnostic", async () => {
    const { default: BrowsePage } = await import("@/pages/browse/BrowsePage");
    useStockStore.setState({ mine: STOCK, network: NETWORK_STOCK, categories: ["vegetables"] });
    api.stockAPI.mine.mockResolvedValueOnce(ok(STOCK));
    api.stockAPI.network.mockResolvedValueOnce(ok(NETWORK_STOCK));
    mount(<BrowsePage />, "/browse?search=Sukuma");

    const ownShelfDiag = await screen.findByTestId("browse-own-shelf-matches");
    expect(within(ownShelfDiag).getByText(/On your own shelf/i)).toBeInTheDocument();
    expect(within(ownShelfDiag).getByText("Sukuma wiki")).toBeInTheDocument();
  });

  it("routes the enterprise workspaces to their own screen", async () => {
    // The page was lazy-imported and named in ME_ROOTS, but no route was ever
    // registered — /enterprise fell through to the catch-all and bounced home.
    mount(<App />, "/enterprise");
    expect(await screen.findByRole("heading", { name: /enterprise workspaces/i })).toBeInTheDocument();
    expect(await screen.findByText("Start a workspace")).toBeInTheDocument();
  });

  it("routes /@handle through App to the page, not a shop front", async () => {
    api.vendorAPI.byHandle.mockResolvedValueOnce(ok(ME));
    mount(<App />, "/@mama_mboga");

    expect(await screen.findByRole("heading", { name: "Mama Mboga Fresh" }, { timeout: 5000 })).toBeInTheDocument();
    // A handle is an address. The page shows it as a subdomain a person can
    // say out loud, and never makes the handle the identity.
    // `BRAND.domain` is empty (vendorworld.ke was never registered), so
    // `pageAddress()` falls back to the /p/ route — an address that answers.
    expect(screen.getByTestId("page-address")).toHaveTextContent("/p/mama_mboga");
    // The owner's own Till is published on the canonical /p/ Page too, not
    // only on the legacy /page/ route.
    expect(screen.getByTestId("page-payment-tag")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /shop navigation/i })).not.toBeInTheDocument();
  });

  it("shows the read-only portfolio and gallery to a stranger", async () => {
    useAuthStore.setState({ token: null, vendor: null, ready: false });
    api.professionalAPI.page.mockResolvedValueOnce(ok({ handle: "kibanda_kitchen", preset: "service", preset_content: null }));
    api.vendorAPI.publicPortfolio.mockResolvedValueOnce(ok({
      ...OTHER, gallery_items: [{ image_url: "/static/uploads/a.jpg", caption: "The stall", tag: "premises" }],
      gallery_tags: { work: 0, "before-after": 0, premises: 1, team: 0, product: 0, event: 0, other: 0 },
    }));
    api.offeringsAPI.of.mockResolvedValueOnce(ok({ items: [{ kind: "goods", id: "g1", title: "Kitenge 6-yard", price: 1200, price_unit: "per piece", price_mode: "fixed", available: true, photos: [] }] }));
    mount(<App />, "/p/kibanda_kitchen");
    expect(await screen.findByRole("heading", { name: "Kibanda Kitchen" })).toBeInTheDocument();
    expect(await screen.findByTestId("page-gallery")).toBeInTheDocument();
    expect(await screen.findByText("Kitenge 6-yard")).toBeInTheDocument();
    expect(screen.queryByTestId("gallery-add")).not.toBeInTheDocument();
  });

  /* ── v2.16 · the portfolio became a capability, not a page ──────────────── */

  it("shows a vendor's published work to a visitor on the shop front", async () => {
    const { default: VendorProfile } = await import("@/pages/vendor/VendorProfile");
    api.vendorAPI.byHandle.mockResolvedValueOnce(
      ok({
        ...OTHER,
        work_items: [
          {
            title: "Kibo Botanicals — identity system",
            summary: "Wordmark, label architecture and a guideline book for a skincare house.",
            outcome: "Twelve label formats at launch",
            discipline: "Branding",
            year: "2026",
            image_url: "/api/files/test/kibo.jpg",
          },
        ],
      })
    );
    api.stockAPI.network.mockResolvedValueOnce(ok([]));

    render(
      <MemoryRouter initialEntries={["/@kibanda_kitchen"]}>
        <Routes>
          <Route path="/:rawHandle" element={<VendorProfile />} />
        </Routes>
      </MemoryRouter>
    );

    const section = await screen.findByTestId("selected-work");
    expect(within(section).getByRole("heading", { name: "Selected work" })).toBeInTheDocument();
    expect(within(section).getByText("Kibo Botanicals — identity system")).toBeInTheDocument();
    expect(within(section).getByText("Twelve label formats at launch")).toBeInTheDocument();
    expect(within(section).getByText("Branding")).toBeInTheDocument();
    // A visitor never gets an "add work" control.
    expect(within(section).queryByRole("button", { name: /add work/i })).not.toBeInTheDocument();
  });

  it("shows a visitor nothing at all when the vendor has published no work", async () => {
    const { default: VendorProfile } = await import("@/pages/vendor/VendorProfile");
    api.vendorAPI.byHandle.mockResolvedValueOnce(ok({ ...OTHER, work_items: [] }));
    api.stockAPI.network.mockResolvedValueOnce(ok([]));

    render(
      <MemoryRouter initialEntries={["/@kibanda_kitchen"]}>
        <Routes>
          <Route path="/:rawHandle" element={<VendorProfile />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "Kibanda Kitchen" })).toBeInTheDocument();
    // No empty box, no dashed placeholder, no heading with nothing under it.
    expect(screen.queryByTestId("selected-work")).not.toBeInTheDocument();
  });

  it("lets the owner add a piece of work and take it down again", async () => {
    const { default: VendorProfile } = await import("@/pages/vendor/VendorProfile");
    api.vendorAPI.byHandle.mockResolvedValueOnce(ok({ ...ME, work_items: [] }));
    api.stockAPI.network.mockResolvedValueOnce(ok([]));
    api.vendorAPI.profile.mockResolvedValueOnce(ok({ work_items: [] }));
    api.vendorAPI.updateProfile.mockResolvedValue(ok({}));

    render(
      <MemoryRouter initialEntries={["/@mama_mboga"]}>
        <Routes>
          <Route path="/:rawHandle" element={<VendorProfile />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole("button", { name: /add work/i }));

    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Title/i), {
      target: { value: "Solstice Roasters — digital flagship" },
    });
    fireEvent.change(within(dialog).getByLabelText(/What came of it/i), {
      target: { value: "Subscriptions doubled in the first quarter" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /add to shop front/i }));

    await waitFor(() =>
      expect(api.vendorAPI.updateProfile).toHaveBeenCalledWith({
        work_items: [
          expect.objectContaining({
            title: "Solstice Roasters — digital flagship",
            outcome: "Subscriptions doubled in the first quarter",
          }),
        ],
      })
    );
    expect(await screen.findByText("Solstice Roasters — digital flagship")).toBeInTheDocument();

    // And down again — the capability is upkeep, not a one-off upload.
    fireEvent.click(screen.getByRole("button", { name: /remove Solstice Roasters/i }));
    await waitFor(() =>
      expect(api.vendorAPI.updateProfile).toHaveBeenLastCalledWith({ work_items: [] })
    );
  });

  it("no longer sends people to a separate creative portfolio shelf", async () => {
    const { default: MePage } = await import("@/pages/me/MePage");
    mount(<MePage />, "/me");

    await screen.findByTestId("business-identity");
    expect(screen.queryByRole("link", { name: /creative portfolio/i })).not.toBeInTheDocument();
    // The capability is still discoverable — from the shelf it now lives on.
    expect(screen.getByRole("link", { name: /shop front/i })).toHaveTextContent(/selected work/i);
  });
});

/* ── v4.1 · the profile as a compact business dashboard ───────────────────── */

describe("Compact business dashboard", () => {
  it("fits identity, three numbers and the actions into one short panel", async () => {
    useStockStore.setState({ mine: STOCK, movements: MOVEMENTS });
    mount(<MePage />, "/me");

    const panel = await screen.findByTestId("business-identity");
    // Identity is still the first thing, said once.
    expect(within(panel).getByRole("heading", { name: "Mama Mboga Fresh" })).toBeInTheDocument();
    expect(within(panel).getByText(/your business workspace/i)).toBeInTheDocument();
    // The operating mode appears ONCE — the old panel said it twice, 40px apart.
    expect(screen.getAllByText(/currently selling/i)).toHaveLength(1);
    // Settings did not move out with the size.
    expect(within(panel).getByRole("link", { name: /edit business profile/i }))
      .toHaveAttribute("href", "/@mama_mboga?edit=1");
  });

  it("puts the three counts in a single row instead of three boxes", async () => {
    useStockStore.setState({ mine: STOCK, movements: MOVEMENTS });
    mount(<MePage />, "/me");

    const panel = await screen.findByTestId("business-identity");
    const lists = panel.querySelectorAll("dl");
    expect(lists).toHaveLength(1);
    const labels = [...lists[0].querySelectorAll("dt")].map((n) => n.textContent);
    expect(labels).toEqual(["Stock items", "Listings", "Open trades"]);
    expect(lists[0].querySelectorAll("dd")).toHaveLength(3);
  });

  it("makes Add stock the one primary action, with local activity as the second", async () => {
    useStockStore.setState({ mine: STOCK, movements: MOVEMENTS });
    mount(<MePage />, "/me");

    const panel = await screen.findByTestId("business-identity");
    const add = within(panel).getByRole("link", { name: /add stock/i });
    const local = within(panel).getByRole("link", { name: /local activity/i });
    expect(add).toHaveAttribute("href", "/stock?new=1");
    expect(local).toHaveAttribute("href", "/create?type=available");

    // Primary comes first in reading order, and the old equal-weight twin card
    // ("Post a local activity" with the same visual weight) is gone.
    expect(add.compareDocumentPosition(local) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(panel).queryByRole("link", { name: /post a local activity/i })).not.toBeInTheDocument();
  });
});

describe("Drawer navigation", () => {
  // `ConfirmDialog` is mounted once in the Shell. A drawer-only harness has to
  // mount it too, or the dormancy warning is invisible to the test and a
  // regression there would pass silently.
  const mountDrawer = () =>
    render(
      <MemoryRouter initialEntries={["/"]}>
        <SidebarContent onNavigate={() => {}} />
        <ConfirmDialog />
      </MemoryRouter>,
    );

  beforeEach(() => {
    useAuthStore.setState({ token: "tok", vendor: ME, ready: true, loading: false });
  });

  it("is three sections: the business, the network, the account", async () => {
    mountDrawer();

    for (const title of ["My workspace", "Network", "Account"]) {
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    }
    // The old headings described a drawer of leftovers. There is no "More"
    // heading and no fourth group.
    for (const gone of ["Your office", "Learn & meet", "Everything else", "More"]) {
      expect(screen.queryByRole("heading", { name: gone })).not.toBeInTheDocument();
    }
  });

  it("carries the six workspace rows the brief names, each on a real page", async () => {
    mountDrawer();

    const expected = [
      ["Business overview", "/workspace"],
      ["My business page", "/you/page"],
      ["Offers & inventory", "/stock"],
      ["Orders & trades", "/orders"],
      ["Calendar", "/calendar"],
      ["Records & receipts", "/orders/records"],
    ];
    for (const [label, href] of expected) {
      expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
    }
  });

  it("keeps Orders & trades, Records & receipts and Offers & inventory apart", async () => {
    mountDrawer();

    // Three different questions, three different modules. Collapsing them was
    // the thing the brief forbade, so the routes are pinned rather than trusted
    // to stay distinct.
    const href = (name) => screen.getByRole("link", { name }).getAttribute("href");
    expect(href("Orders & trades")).toBe("/orders");
    expect(href("Records & receipts")).toBe("/orders/records");
    expect(href("Offers & inventory")).toBe("/stock");
  });

  it("lists the Network rows and the two Account doors", async () => {
    mountDrawer();

    expect(screen.getByRole("link", { name: /markets & regions/i })).toHaveAttribute("href", "/regions");
    expect(screen.getByRole("link", { name: /groups & community/i })).toHaveAttribute("href", "/groups");
    expect(screen.getByRole("link", { name: /^learn$/i })).toHaveAttribute("href", "/learn");
    expect(screen.getByRole("link", { name: /^events$/i })).toHaveAttribute("href", "/events");
    // `/more` is the settings page. The old `/you/settings` was a redirect, so
    // the row could never report itself as the current destination.
    expect(screen.getByRole("link", { name: /^settings$/i })).toHaveAttribute("href", "/more");
    // Both legal rows are the same page, opened at the section they name —
    // those sections exist, so the label is not a promise the app breaks.
    expect(screen.getByRole("link", { name: /privacy & security/i })).toHaveAttribute("href", "/legal#privacy");
    expect(screen.getByRole("link", { name: /help & support/i })).toHaveAttribute("href", "/legal#support");
  });

  it("names the business and says whether it is reachable", async () => {
    mountDrawer();

    expect(screen.getByText("Mama Mboga Fresh")).toBeInTheDocument();
    expect(screen.getByText("/p/mama_mboga")).toBeInTheDocument();
    // ME has a live page (handle + name) and no published contact route.
    expect(screen.getByText(/page live, no reply route/i)).toBeInTheDocument();
  });

  it("offers Sign out in the footer and signs the person out", async () => {
    mountDrawer();

    const out = screen.getByRole("button", { name: /sign out/i });
    fireEvent.click(out);
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().vendor).toBeNull();
  });

  it("writes no explanation under a row and no subtitle under the mark", async () => {
    mountDrawer();

    // A drawer is a list of labels. The reviewed copy — a sentence per row, a
    // tagline under the wordmark, a paragraph at the bottom — is gone.
    expect(screen.queryByText(/everything else, in one place/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/the five daily destinations/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/standing start/i)).not.toBeInTheDocument();
  });

  it("switches how the business operates from the identity row", async () => {
    mountDrawer();

    const trigger = screen.getByRole("button", { name: /operating as selling/i });
    fireEvent.click(trigger);
    const menu = screen.getByRole("menu", { name: /how you operate/i });
    expect(within(menu).getByRole("menuitemradio", { name: /^sourcing\b/i })).toBeInTheDocument();
    // The current mode is checked, not merely present.
    expect(within(menu).getByRole("menuitemradio", { name: /^selling\b/i })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(within(menu).getByRole("menuitemradio", { name: /^both\b/i }));
    await waitFor(() => expect(api.vendorAPI.switchRole).toHaveBeenCalledWith("both"));
  });

  it("asks before going dormant, because dormant is a delisting", async () => {
    mountDrawer();

    fireEvent.click(screen.getByRole("button", { name: /operating as selling/i }));
    const menu = screen.getByRole("menu", { name: /how you operate/i });

    // `dormant` removes a business from every discovery surface. One tap must
    // not silently do that: the drawer asks, then the server issues its own
    // short-lived confirmation token before the write.
    fireEvent.click(within(menu).getByRole("menuitemradio", { name: /^dormant\b/i }));
    expect(await screen.findByText(/stop appearing in discovery/i)).toBeInTheDocument();
    // Nothing has been sent yet.
    expect(api.vendorAPI.switchRole).not.toHaveBeenCalled();
    expect(api.vendorAPI.dormantConfirmation).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /^go dormant$/i }));
    await waitFor(() => expect(api.vendorAPI.dormantConfirmation).toHaveBeenCalled());
    await waitFor(() => expect(api.vendorAPI.switchRole).toHaveBeenCalledWith(
      "dormant",
      expect.objectContaining({
        expected_current_role: "selling",
        confirm_dormant: true,
        confirmation_token: "server-token",
      }),
    ));
  });

  it("does not send the role change when the dormancy warning is dismissed", async () => {
    mountDrawer();

    fireEvent.click(screen.getByRole("button", { name: /operating as selling/i }));
    fireEvent.click(
      within(screen.getByRole("menu", { name: /how you operate/i }))
        .getByRole("menuitemradio", { name: /^dormant\b/i }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /cancel/i }));
    expect(api.vendorAPI.switchRole).not.toHaveBeenCalled();
    expect(api.vendorAPI.dormantConfirmation).not.toHaveBeenCalled();
  });

  it("reads the contact record instead of assuming there is no reply route", async () => {
    // The bug: `exposure()` counts a published phone/email as a reply route,
    // and those live in the identity store — which the drawer never loaded. A
    // business whose only route was a published email therefore showed "Not
    // published" until the person happened to visit Profile, then silently
    // became "Reachable". Seed the store the way a real load would, and the
    // drawer must report it without a detour through Profile.
    useIdentityStore.setState({
      contact: { phone: "", email: "mama@example.ke", show_phone: false, show_email: true },
      loaded: true,
      status: "ready",
    });
    mountDrawer();

    // The label and its detail are separate spans, so match across them.
    const line = screen.getByText(/^Reachable/);
    expect(line).toBeInTheDocument();
  });

  it("asks the server for the identity record when it has not been loaded", async () => {
    useIdentityStore.setState({ loaded: false, status: "idle" });
    mountDrawer();

    // Not a guess and not a permanent "unknown": the drawer is the surface
    // making the claim, so it fetches the fact itself (once per session).
    await waitFor(() => expect(api.identityAPI.me).toHaveBeenCalled());
  });
});
