import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * SOKO — the rules a screen must not lose.
 *
 *   · a kind implies its engine; a country fixes its currency
 *   · a stranger reads the list and a listing, and is told what needs an account
 *   · a contact detail is sent only with consent
 *   · a dead link says why, in words
 *   · a licence offers the buttons of the viewer's own side, and no others
 */

const mocks = vi.hoisted(() => ({
  auth: { token: "member-token", vendor: { id: "v1", country: "KE", business_name: "Soko One" } },
  confirm: vi.fn(async () => true),
  soko: {
    browse: vi.fn(),
    mine: vi.fn(),
    detail: vi.fn(),
    openShare: vi.fn(),
    track: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    publish: vi.fn(),
    pause: vi.fn(),
    withdraw: vi.fn(),
    soldOut: vi.fn(),
    exportAll: vi.fn(),
    exportListing: vi.fn(),
    share: vi.fn(),
    withdrawShare: vi.fn(),
    enquire: vi.fn(),
    myEnquiries: vi.fn(),
    respond: vi.fn(),
    convert: vi.fn(),
    close: vi.fn(),
    report: vi.fn(),
    proposeLicence: vi.fn(),
    myLicences: vi.fn(),
    licence: vi.fn(),
    acceptLicence: vi.fn(),
    declineLicence: vi.fn(),
    withdrawProposal: vi.fn(),
    requestWithdrawal: vi.fn(),
    confirmWithdrawal: vi.fn(),
    recordPayment: vi.fn(),
    recordResults: vi.fn(),
    intelligence: vi.fn(),
  },
  saveCsv: vi.fn(),
}));

vi.mock("@/stores/authStore", () => ({ useAuthStore: (selector) => selector(mocks.auth) }));
vi.mock("@/stores/uiStore", () => ({ useUIStore: (selector) => selector({ askConfirm: mocks.confirm }) }));
vi.mock("@/stores/outsideStore", () => ({ useOutsideStore: (selector) => selector({ location: null }) }));
vi.mock("@/lib/api", () => ({
  apiError: (err, fallback) => err?.response?.data?.detail || fallback,
  failureReason: (err, fallback) => err?.response?.data?.detail || fallback,
  stockAPI: { mine: vi.fn(async () => ({ data: [] })) },
}));
vi.mock("@/lib/sokoApi", () => ({ sokoAPI: mocks.soko, saveCsv: mocks.saveCsv }));

import LicenceCard from "@/components/soko/LicenceCard";
import EnquiryList from "@/components/soko/EnquiryList";
import { engineOf, money, priceText, quantityText, timeLeft } from "@/config/soko";
import { PRIMARY_NAV, SALES_TOOLS, isPrimaryActive } from "@/config/navigation";
import EnquiriesPage from "@/pages/soko/EnquiriesPage";
import ListingPage from "@/pages/soko/ListingPage";
import MyListingsPage from "@/pages/soko/MyListingsPage";
import NewListingPage from "@/pages/soko/NewListingPage";
import ShareLandingPage from "@/pages/soko/ShareLandingPage";
import SokoPage from "@/pages/soko/SokoPage";
import TrackedLandingPage from "@/pages/soko/TrackedLandingPage";

const DAY = 86_400_000;

const listing = (over = {}) => ({
  id: "l1",
  reference: "WST-ABC234",
  engine: "advert",
  kind: "offer",
  status: "active",
  title: "Fresh tilapia, wholesale",
  description: "Lake fish, iced.",
  category: "food",
  country: "KE",
  country_name: "Kenya",
  currency: "KES",
  price_amount: 450,
  price_unit: "per_kg",
  price_basis: "submitted",
  quantity_available: 120,
  quantity_unit: "kg",
  min_order_quantity: 1,
  town: "Kisumu",
  county: "Kisumu",
  estate: null,
  latitude: -0.09,
  longitude: 34.77,
  approximate: true,
  contact_phone: null,
  photos: [],
  audience: {},
  sponsored: false,
  price_verified_at: null,
  owner: { id: "v1", name: "Soko One", handle: "soko_one" },
  expires_at: new Date(Date.now() + 3 * DAY).toISOString(),
  created_at: new Date().toISOString(),
  path: "/l/WST-ABC234",
  ...over,
});

const licence = (over = {}) => ({
  id: "lic1",
  status: "proposed",
  payment_status: "pending",
  duration_start: new Date(Date.now() + DAY).toISOString(),
  duration_end: new Date(Date.now() + 8 * DAY).toISOString(),
  fee_amount: 32000,
  currency: "KES",
  terms: "Two sets, sound included.",
  listing: { id: "a1", reference: "WST-ADVERT", title: "Launch night", status: "active", kind: "offer" },
  rate_card_listing: { id: "r1", reference: "WST-RATES1", title: "Live sets for hire", status: "active", kind: "rate_card" },
  artist: { id: "v2", name: "The Band", handle: "the_band" },
  advertiser: { id: "v1", name: "Soko One", handle: "soko_one" },
  withdrawal_requested_by: null,
  results: {},
  results_recorded_at: null,
  accepted_at: null,
  viewer_role: "advertiser",
  ...over,
});

const ok = (data) => Promise.resolve({ data });
// Rejected now, handled later by the page under test. Without the no-op
// catch Node reports it as unhandled before the component ever calls in.
const fail = (status, detail) => {
  const p = Promise.reject({ response: { status, data: { detail } } });
  p.catch(() => {});
  return p;
};

const route = (pathname, pattern, element, extra = []) =>
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <Routes>
        <Route path={pattern} element={element} />
        <Route path="/l/:reference" element={<p>Listing page</p>} />
        <Route path="/soko" element={<p>Soko list</p>} />
        {extra}
      </Routes>
    </MemoryRouter>
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth = { token: "member-token", vendor: { id: "v1", country: "KE", business_name: "Soko One" } };
  mocks.confirm.mockResolvedValue(true);
  mocks.soko.browse.mockReturnValue(ok({ items: [listing()], next_offset: null }));
  mocks.soko.mine.mockReturnValue(ok({ items: [] }));
  mocks.soko.detail.mockReturnValue(ok(listing()));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the words and numbers", () => {
  it("puts every kind in its engine and none in two", () => {
    expect(engineOf("stock_clearance")).toBe("clearance");
    expect(engineOf("supplier_offer")).toBe("clearance");
    expect(engineOf("wanted")).toBe("advert");
    expect(engineOf("rate_card")).toBe("artist");
    expect(engineOf("bargain")).toBeNull();
  });

  it("states a price in its own currency, and never converts one", () => {
    expect(priceText(listing())).toBe("KES 450 per kg");
    expect(priceText(listing({ price_unit: "per_item" }))).toBe("KES 450");
    expect(priceText(listing({ price_amount: null }))).toBe("Price on request");
    expect(priceText(listing({ country: "UG", currency: "UGX", price_amount: 18000 }))).toBe("UGX 18,000 per kg");
    expect(money(1400.5, "TZS")).toBe("TZS 1,400.50");
    expect(money(null)).toBeNull();
  });

  it("says how much there is only when there is a quantity", () => {
    expect(quantityText(listing())).toBe("120 kg");
    expect(quantityText(listing({ quantity_available: null, quantity_unit: null }))).toBeNull();
  });

  it("says how long is left, and that an end date has passed", () => {
    expect(timeLeft(listing())).toBe("Ends in 3 days");
    expect(timeLeft(listing({ expires_at: new Date(Date.now() + 5 * 3_600_000).toISOString() }))).toBe("Ends in 5 hours");
    expect(timeLeft(listing({ expires_at: new Date(Date.now() - DAY).toISOString() }))).toBe("Ended");
  });
});

describe("the open list", () => {
  it("shows what is listed, with the facts a person decides on", async () => {
    render(<MemoryRouter><SokoPage /></MemoryRouter>);
    expect(await screen.findByText("Fresh tilapia, wholesale")).toBeInTheDocument();
    expect(screen.getByText("KES 450 per kg")).toBeInTheDocument();
    expect(screen.getByText(/120 kg available · Kisumu, Kenya/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Fresh tilapia/ })).toHaveAttribute("href", "/l/WST-ABC234");
  });

  it("narrows the same list by engine instead of opening another screen", async () => {
    render(<MemoryRouter><SokoPage /></MemoryRouter>);
    await screen.findByText("Fresh tilapia, wholesale");
    fireEvent.click(screen.getByRole("button", { name: "Adverts" }));
    await waitFor(() => expect(mocks.soko.browse).toHaveBeenLastCalledWith(expect.objectContaining({ engine: "advert" })));
    fireEvent.click(screen.getByRole("button", { name: "Everything" }));
    await waitFor(() => expect(mocks.soko.browse).toHaveBeenLastCalledWith(expect.objectContaining({ engine: undefined })));
  });

  it("tells a stranger what needs an account, and hides the desk", async () => {
    mocks.auth = { token: null, vendor: null };
    render(<MemoryRouter><SokoPage /></MemoryRouter>);
    await screen.findByText("Fresh tilapia, wholesale");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/auth");
    expect(screen.queryByRole("link", { name: "My listings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Enquiries" })).not.toBeInTheDocument();
  });

  it("says so when nothing matches, and offers the first listing", async () => {
    mocks.soko.browse.mockReturnValue(ok({ items: [], next_offset: null }));
    render(<MemoryRouter><SokoPage /></MemoryRouter>);
    expect(await screen.findByText("Nothing here yet")).toBeInTheDocument();
    // The section's own door and the empty state's button both lead there.
    for (const link of screen.getAllByRole("link", { name: /List something/ })) {
      expect(link).toHaveAttribute("href", "/soko/new");
    }
  });

  it("loads the next page in place rather than replacing the first", async () => {
    const second = listing({ id: "l2", reference: "WST-DEF567", title: "Second lot" });
    mocks.soko.browse
      .mockReturnValueOnce(ok({ items: [listing()], next_offset: 1 }))
      .mockReturnValueOnce(ok({ items: [second], next_offset: null }));
    render(<MemoryRouter><SokoPage /></MemoryRouter>);
    await screen.findByText("Fresh tilapia, wholesale");
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Second lot")).toBeInTheDocument();
    expect(screen.getByText("Fresh tilapia, wholesale")).toBeInTheDocument();
    expect(mocks.soko.browse).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 1 }));
  });
});

describe("one listing", () => {
  it("opens for a stranger and says that acting on it needs an account", async () => {
    mocks.auth = { token: null, vendor: null };
    route("/l/WST-ABC234", "/l/:reference", <ListingPage />);
    expect(await screen.findByRole("heading", { name: "Fresh tilapia, wholesale" })).toBeInTheDocument();
    expect(screen.getByText("KES 450 per kg")).toBeInTheDocument();
    expect(screen.getByText(/the point shown is the area, not the door/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in to continue" })).toHaveAttribute("href", "/auth");
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pause" })).not.toBeInTheDocument();
  });

  it("does not exist for a stranger when it is a draft", async () => {
    mocks.soko.detail.mockReturnValue(fail(404, "That listing does not exist."));
    route("/l/WST-ABC234", "/l/:reference", <ListingPage />);
    expect(await screen.findByRole("heading", { name: "That listing does not exist" })).toBeInTheDocument();
  });

  it("says an ended listing has ended, and what its state is", async () => {
    mocks.soko.detail.mockReturnValue(ok({ reference: "WST-ABC234", status: "withdrawn" }));
    route("/l/WST-ABC234", "/l/:reference", <ListingPage />);
    expect(await screen.findByRole("heading", { name: "This listing has ended" })).toBeInTheDocument();
    expect(screen.getByText(/It is withdrawn/)).toBeInTheDocument();
    expect(screen.queryByText("Fresh tilapia, wholesale")).not.toBeInTheDocument();
  });

  it("refuses to send a contact detail without consent, before anything is sent", async () => {
    mocks.auth.vendor.id = "v2";
    route("/l/WST-ABC234", "/l/:reference", <ListingPage />);
    await screen.findByRole("heading", { name: "Fresh tilapia, wholesale" });
    fireEvent.change(screen.getByLabelText(/Your question/), { target: { value: "Is it fresh?" } });
    fireEvent.change(screen.getByLabelText(/Phone/), { target: { value: "+254700000001" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Tick the box/);
    expect(mocks.soko.enquire).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("checkbox"));
    mocks.soko.enquire.mockReturnValue(ok({ enquiry: { id: "e1", status: "open" } }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(mocks.soko.enquire).toHaveBeenCalledTimes(1));
    expect(mocks.soko.enquire).toHaveBeenCalledWith("WST-ABC234", expect.objectContaining({
      message: "Is it fresh?",
      contact_phone: "+254700000001",
      contact_consent: true,
    }));
  });

  it("gives the owner the controls, and pausing takes the shares down", async () => {
    mocks.soko.detail
      .mockReturnValueOnce(ok(listing({ distributions: [{ id: "s1", code: "ABCD2345", channel: "whatsapp", status: "active", material_title: "Friday fish", tracked_visits: 3 }], enquiries: [] })))
      .mockReturnValueOnce(ok(listing({ status: "paused", distributions: [{ id: "s1", code: "ABCD2345", channel: "whatsapp", status: "unavailable", material_title: "Friday fish", tracked_visits: 3 }], enquiries: [] })));
    mocks.soko.pause.mockReturnValue(ok({}));
    route("/l/WST-ABC234", "/l/:reference", <ListingPage />);
    await screen.findByRole("heading", { name: "Fresh tilapia, wholesale" });
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(screen.getByText(/3 visits/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(mocks.soko.pause).toHaveBeenCalledWith("WST-ABC234"));
    expect(await screen.findByText("Down while the listing is")).toBeInTheDocument();
  });

  it("says the place once, and hands the point it was given to Maps", async () => {
    mocks.soko.detail.mockReturnValue(ok(listing({ distributions: [], enquiries: [] })));
    route("/l/WST-ABC234", "/l/:reference", <ListingPage />);
    await screen.findByRole("heading", { name: "Fresh tilapia, wholesale" });
    expect(screen.getByText("120 kg available · Kisumu, Kenya")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open in Maps" })).toHaveAttribute(
      "href", "https://www.google.com/maps/search/?api=1&query=-0.09,34.77",
    );
  });

  it("offers no map link for a listing with no point", async () => {
    mocks.soko.detail.mockReturnValue(ok(listing({ distributions: [], enquiries: [], latitude: null, longitude: null })));
    route("/l/WST-ABC234", "/l/:reference", <ListingPage />);
    await screen.findByRole("heading", { name: "Fresh tilapia, wholesale" });
    expect(screen.queryByRole("link", { name: "Open in Maps" })).not.toBeInTheDocument();
  });

  it("writes the share text with a link to this site, not to the API", async () => {
    mocks.soko.detail.mockReturnValue(ok(listing({ distributions: [], enquiries: [] })));
    mocks.soko.share.mockReturnValue(ok({
      share: { id: "s1", code: "ABCD2345", channel: "whatsapp", status: "active", material_title: "Friday fish", tracked_visits: 0 },
      text: "Fresh tilapia, wholesale — KES 450 — 120 kg available — Kisumu, Kenya.\nhttps://api.example.test/l/WST-ABC234 (/s/ABCD2345)",
      link: "https://api.example.test/l/WST-ABC234",
      share_path: "/s/ABCD2345",
    }));
    route("/l/WST-ABC234", "/l/:reference", <ListingPage />);
    await screen.findByRole("heading", { name: "Fresh tilapia, wholesale" });
    fireEvent.click(screen.getByRole("button", { name: "Make a link" }));
    expect(await screen.findByLabelText("Share text")).toHaveValue(
      `Fresh tilapia, wholesale — KES 450 — 120 kg available — Kisumu, Kenya.\n${window.location.origin}/l/WST-ABC234 (/s/ABCD2345)`,
    );
    expect(screen.getByRole("link", { name: "Open WhatsApp" })).toHaveAttribute(
      "href",
      expect.stringContaining(encodeURIComponent(`${window.location.origin}/l/WST-ABC234`)),
    );
  });

  it("asks before withdrawing, because a withdrawn listing cannot come back", async () => {
    mocks.soko.detail.mockReturnValue(ok(listing({ distributions: [], enquiries: [] })));
    mocks.soko.withdraw.mockReturnValue(ok({}));
    route("/l/WST-ABC234", "/l/:reference", <ListingPage />);
    await screen.findByRole("heading", { name: "Fresh tilapia, wholesale" });
    fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ danger: true })));
    await waitFor(() => expect(mocks.soko.withdraw).toHaveBeenCalledWith("WST-ABC234"));
  });
});

describe("a shared link", () => {
  it("sends a working link straight to the listing", async () => {
    mocks.soko.openShare.mockReturnValue(ok({
      share: { code: "ABCD2345", available: true, reason: null },
      listing: listing(),
      destination_path: "/l/WST-ABC234",
    }));
    route("/s/ABCD2345", "/s/:code", <ShareLandingPage />);
    expect(await screen.findByText("Listing page")).toBeInTheDocument();
    expect(mocks.soko.openShare).toHaveBeenCalledWith("ABCD2345");
  });

  it("says why a link is not working, in words", async () => {
    mocks.soko.openShare.mockReturnValue(ok({
      share: { code: "ABCD2345", available: false, reason: "listing_paused" },
      listing: listing({ status: "paused" }),
      destination_path: "/l/WST-ABC234",
    }));
    route("/s/ABCD2345", "/s/:code", <ShareLandingPage />);
    expect(await screen.findByText("That listing is paused by its owner right now.")).toBeInTheDocument();
    expect(screen.getByText("Fresh tilapia, wholesale")).toBeInTheDocument();
  });

  it("counts a tap on a tracked link and follows it", async () => {
    mocks.soko.track.mockReturnValue(ok({
      available: true, reason: null, material_title: "Friday fish", destination: "/l/WST-ABC234", tracked_visits: 1,
    }));
    route("/t/ABCD2345", "/t/:code", <TrackedLandingPage />);
    expect(await screen.findByText("Listing page")).toBeInTheDocument();
  });

  it("does not follow a link that was withdrawn on its own", async () => {
    mocks.soko.track.mockReturnValue(ok({
      available: false, reason: "share_unavailable", material_title: "Friday fish", destination: "/l/WST-ABC234", tracked_visits: 4,
    }));
    route("/t/ABCD2345", "/t/:code", <TrackedLandingPage />);
    expect(await screen.findByText(/This link was taken down/)).toBeInTheDocument();
    expect(screen.getByText(/It was a link to “Friday fish”/)).toBeInTheDocument();
    expect(screen.queryByText("Listing page")).not.toBeInTheDocument();
  });
});

describe("a licence", () => {
  const wrap = (row) => render(<MemoryRouter><LicenceCard licence={row} viewerId={mocks.auth.vendor.id} /></MemoryRouter>);

  it("lets only the advertiser accept a proposal", () => {
    wrap(licence({ viewer_role: "advertiser" }));
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Decline" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Withdraw my proposal/ })).not.toBeInTheDocument();

    mocks.soko.acceptLicence.mockReturnValue(ok({}));
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(mocks.soko.acceptLicence).toHaveBeenCalledWith("lic1");
  });

  it("lets only the artist take an unaccepted proposal back", () => {
    wrap(licence({ viewer_role: "artist" }));
    expect(screen.getByRole("button", { name: "Withdraw my proposal" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
  });

  it("lets only the artist say they were paid, and either side dispute it", () => {
    wrap(licence({ status: "active", accepted_at: new Date().toISOString(), viewer_role: "artist" }));
    expect(screen.getByRole("button", { name: "I was paid" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Payment is in dispute" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask to end it" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record what it produced" })).not.toBeInTheDocument();

    mocks.soko.recordPayment.mockReturnValue(ok({}));
    fireEvent.click(screen.getByRole("button", { name: "I was paid" }));
    expect(mocks.soko.recordPayment).toHaveBeenCalledWith("lic1", "paid");
  });

  it("lets only the advertiser record what a campaign produced", async () => {
    wrap(licence({ status: "active", accepted_at: new Date().toISOString(), viewer_role: "advertiser" }));
    expect(screen.queryByRole("button", { name: "I was paid" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Record what it produced" }));
    fireEvent.change(screen.getByLabelText("Reach"), { target: { value: "12,000 views" } });
    mocks.soko.recordResults.mockReturnValue(ok({}));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocks.soko.recordResults).toHaveBeenCalledWith("lic1", expect.objectContaining({ reach: "12,000 views" })));
  });

  it("ends only when the side that did not ask confirms", () => {
    wrap(licence({ status: "withdrawal_requested", accepted_at: new Date().toISOString(), viewer_role: "advertiser", withdrawal_requested_by: "v2" }));
    expect(screen.getByRole("button", { name: "Confirm the end" })).toBeInTheDocument();
    expect(screen.getByText(/The other side asked to end this/)).toBeInTheDocument();

    mocks.soko.confirmWithdrawal.mockReturnValue(ok({}));
    fireEvent.click(screen.getByRole("button", { name: "Confirm the end" }));
    expect(mocks.soko.confirmWithdrawal).toHaveBeenCalledWith("lic1");
  });

  it("tells the side that asked that it is waiting on the other", () => {
    render(
      <MemoryRouter>
        <LicenceCard
          licence={licence({ status: "withdrawal_requested", accepted_at: new Date().toISOString(), viewer_role: "artist", withdrawal_requested_by: "v2" })}
          viewerId="v2"
        />
      </MemoryRouter>
    );
    expect(screen.queryByRole("button", { name: "Confirm the end" })).not.toBeInTheDocument();
    expect(screen.getByText(/You asked to end this/)).toBeInTheDocument();
  });
});

describe("the member's desk", () => {
  it("answers a question, marks it a sale, or closes it", async () => {
    const onChanged = vi.fn();
    mocks.soko.respond.mockReturnValue(ok({}));
    mocks.soko.convert.mockReturnValue(ok({}));
    mocks.soko.close.mockReturnValue(ok({}));
    render(
      <MemoryRouter>
        <EnquiryList
          owner
          onChanged={onChanged}
          enquiries={[{
            id: "e1", status: "open", message: "Can I get 20 kg?", quantity_requested: 20,
            contact_phone: "+254700000001", member: { name: "Buyer", handle: "buyer" }, created_at: new Date().toISOString(),
          }]}
        />
      </MemoryRouter>
    );
    expect(screen.getByText(/Buyer · @buyer/)).toBeInTheDocument();
    expect(screen.getByText(/Contact, with consent: \+254700000001/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "Yes, Friday." } });
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    await waitFor(() => expect(mocks.soko.respond).toHaveBeenCalledWith("e1", "Yes, Friday."));
    fireEvent.click(screen.getByRole("button", { name: "Mark as a sale" }));
    await waitFor(() => expect(mocks.soko.convert).toHaveBeenCalledWith("e1"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(mocks.soko.close).toHaveBeenCalledWith("e1"));
    expect(onChanged).toHaveBeenCalledTimes(3);
  });

  it("shows both sides of a member's questions", async () => {
    mocks.soko.myEnquiries.mockReturnValue(ok({
      received: [{ id: "e1", status: "open", message: "Asked of me", created_at: new Date().toISOString(), listing_reference: "WST-ABC234" }],
      sent: [{ id: "e2", status: "answered", message: "I asked", owner_reply: "Yes.", created_at: new Date().toISOString(), listing_reference: "WST-DEF567" }],
    }));
    render(<MemoryRouter><EnquiriesPage /></MemoryRouter>);
    expect(await screen.findByText("Asked of me")).toBeInTheDocument();
    expect(screen.getByText("I asked")).toBeInTheDocument();
    expect(screen.getByText(/Answer:/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send answer" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close this question" })).toBeInTheDocument();
  });

  it("keeps ended listings in the owner's book and can download it", async () => {
    mocks.soko.mine.mockReturnValue(ok({
      items: [
        listing({ status: "active", open_enquiries: 2, active_shares: 1, tracked_visits: 7 }),
        listing({ id: "l2", reference: "WST-OLD111", title: "An old lot", status: "expired", open_enquiries: 0, active_shares: 0, tracked_visits: 0 }),
      ],
    }));
    mocks.soko.exportAll.mockReturnValue(ok({}));
    render(<MemoryRouter><MyListingsPage /></MemoryRouter>);
    expect(await screen.findByText("An old lot")).toBeInTheDocument();
    expect(screen.getByText("Expired")).toBeInTheDocument();
    expect(screen.getByText(/2 open questions · 1 working link · 7 visits/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(mocks.saveCsv).toHaveBeenCalled());
  });

  it("will not send clearance further out than thirty days", async () => {
    render(<MemoryRouter><NewListingPage /></MemoryRouter>);
    await screen.findByRole("heading", { name: "List something" });
    fireEvent.change(screen.getByLabelText("What are you listing?"), { target: { value: "stock_clearance" } });
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Clearing speakers" } });
    fireEvent.change(screen.getByLabelText("Price in KES"), { target: { value: "2500" } });
    fireEvent.change(screen.getByLabelText("Quantity available"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText(/^Ends on/), { target: { value: new Date(Date.now() + 45 * DAY).toISOString().slice(0, 10) } });
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Clearance runs for at most 30 days");
    expect(mocks.soko.create).not.toHaveBeenCalled();
  });

  it("publishes, and lands on the listing it made", async () => {
    mocks.soko.create.mockReturnValue(ok({ listing: listing({ reference: "WST-NEW999" }) }));
    render(
      <MemoryRouter initialEntries={["/soko/new"]}>
        <Routes>
          <Route path="/soko/new" element={<NewListingPage />} />
          <Route path="/l/:reference" element={<p>Listing page</p>} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByRole("heading", { name: "List something" });
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Fresh tilapia, wholesale" } });
    fireEvent.change(screen.getByLabelText("Price in KES"), { target: { value: "450" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(mocks.soko.create).toHaveBeenCalledTimes(1));
    expect(mocks.soko.create).toHaveBeenCalledWith(expect.objectContaining({
      kind: "offer", title: "Fresh tilapia, wholesale", country: "KE", price_amount: 450, publish: true,
    }));
    expect(await screen.findByText("Listing page")).toBeInTheDocument();
  });

  it("offers to list a duplicate anyway, and never does it silently", async () => {
    mocks.soko.create
      .mockReturnValueOnce(fail(409, "This looks like WST-ABC234, which you already have open. Send force=true to list it anyway."))
      .mockReturnValueOnce(ok({ listing: listing({ reference: "WST-NEW999" }) }));
    render(
      <MemoryRouter initialEntries={["/soko/new"]}>
        <Routes>
          <Route path="/soko/new" element={<NewListingPage />} />
          <Route path="/l/:reference" element={<p>Listing page</p>} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByRole("heading", { name: "List something" });
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Fresh tilapia, wholesale" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByText(/which you already have open/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "List it anyway" }));
    await waitFor(() => expect(mocks.soko.create).toHaveBeenLastCalledWith(expect.objectContaining({ force: true })));
  });

  it("edits a listing without claiming a price the card or the stock record owns", async () => {
    mocks.soko.detail.mockReturnValue(ok(listing({
      kind: "rate_card", engine: "artist", reference: "WST-RATES1", title: "Live sets for hire",
      price_amount: 32000, price_unit: "per_event", quantity_available: null, quantity_unit: null,
    })));
    mocks.soko.update.mockReturnValue(ok({ listing: listing({ reference: "WST-RATES1" }) }));
    render(
      <MemoryRouter initialEntries={["/soko/new?edit=WST-RATES1"]}>
        <Routes>
          <Route path="/soko/new" element={<NewListingPage />} />
          <Route path="/l/:reference" element={<p>Listing page</p>} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByRole("heading", { name: "Edit WST-RATES1" })).toBeInTheDocument();
    expect(screen.getByLabelText("What are you listing?")).toBeDisabled();
    expect(screen.getByLabelText("Price in KES")).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Live sets, updated" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.soko.update).toHaveBeenCalledTimes(1));
    const body = mocks.soko.update.mock.calls[0][1];
    expect(body.title).toBe("Live sets, updated");
    expect(body).not.toHaveProperty("price_amount");
    expect(body).not.toHaveProperty("price_unit");
    expect(body).not.toHaveProperty("quantity_available");
    expect(await screen.findByText("Listing page")).toBeInTheDocument();
  });

  it("takes a rate card's price from the card, so it does not ask for one", async () => {
    render(<MemoryRouter><NewListingPage /></MemoryRouter>);
    await screen.findByRole("heading", { name: "List something" });
    fireEvent.change(screen.getByLabelText("What are you listing?"), { target: { value: "rate_card" } });
    expect(screen.getByLabelText("Price in KES")).toBeDisabled();
    expect(screen.getByText("Taken from your rate card.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Quantity available")).not.toBeInTheDocument();
  });
});

describe("where Soko sits in the app", () => {
  it("is a sales tool, and its desk is under Profile", () => {
    expect(SALES_TOOLS.map((tool) => tool.to)).toContain("/soko");
    expect(isPrimaryActive(PRIMARY_NAV[4], "/soko")).toBe(true);
    expect(isPrimaryActive(PRIMARY_NAV[4], "/soko/mine")).toBe(true);
    expect(isPrimaryActive(PRIMARY_NAV[1], "/soko")).toBe(false);
    // Never two tabs at once.
    for (const pathname of ["/soko", "/soko/mine", "/soko/new", "/soko/licences", "/soko/market"]) {
      expect(PRIMARY_NAV.filter((item) => isPrimaryActive(item, pathname, "someone"))).toHaveLength(1);
    }
  });

  it("declares the public addresses a shared link uses", () => {
    const app = fs.readFileSync(path.resolve("src/App.jsx"), "utf8");
    for (const route of ['path="/soko"', 'path="/l/:reference"', 'path="/s/:code"', 'path="/t/:code"']) {
      expect(app, route).toContain(route);
    }
  });
});
