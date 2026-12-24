/**
 * Assisted onboarding — the journey, walked in the browser
 * (docs/assisted-onboarding.md).
 *
 * The promises pinned here are the person's own: a trader becomes visible
 * with five facts and no account; the first experience leaves something
 * tangible (a shareable page, a one-time claim link); duplicates are a
 * door, not a wall; the pending page says what it honestly is and carries
 * the report door; and the claim opens the three layers.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

vi.setConfig({ testTimeout: 20000 });

const mocks = vi.hoisted(() => ({
  submit: vi.fn(),
  uploadPhoto: vi.fn(),
  assistedMine: vi.fn(),
  previewClaim: vi.fn(),
  claim: vi.fn(),
  dispute: vi.fn(),
  page: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  presenceAPI: {
    submit: mocks.submit,
    uploadPhoto: mocks.uploadPhoto,
    assistedMine: mocks.assistedMine,
    previewClaim: mocks.previewClaim,
    claim: mocks.claim,
    dispute: mocks.dispute,
    journey: vi.fn(),
  },
  professionalAPI: { page: mocks.page },
  socialTrustAPI: { publicCard: vi.fn(() => Promise.resolve({ data: null })) },
  vendorAPI: { networkPulse: vi.fn(() => Promise.resolve({ data: {} })) },
  apiError: (_e, fallback) => fallback,
}));

let authState = { vendor: null };
vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) => selector(authState),
}));

import AddBusinessPage from "@/pages/onboarding/AddBusinessPage";
import ClaimBusinessPage from "@/pages/onboarding/ClaimBusinessPage";
import { PendingPresenceView } from "@/pages/page/PublicPage";
import ForBusinessPage from "@/pages/onboarding/ForBusinessPage";

const PRESENCE = {
  pending: true,
  handle: "mama-njeri-kisumu",
  name: "Mama Njeri Groceries",
  area: "Kondele, Kisumu",
  category: "Restaurants",
  description: "Fresh produce daily.",
  cover_url: null,
  status: "submitted",
  disputed: false,
  claim_available: true,
  journey: {
    steps: [
      { key: "submitted", label: "Presence created", at: "2026-12-24T09:00:00Z" },
      { key: "claimed", label: "Claimed by its owner", at: null },
      { key: "verified", label: "Ownership verified", at: null },
      { key: "published", label: "Page listed", at: null },
    ],
    status: "submitted",
    claim_paused: false,
  },
  phone: null,
};

beforeEach(() => {
  authState = { vendor: null };
  mocks.submit.mockReset();
  mocks.uploadPhoto.mockReset();
  mocks.assistedMine.mockReset().mockResolvedValue({ data: null });
  mocks.previewClaim.mockReset();
  mocks.claim.mockReset();
  mocks.dispute.mockReset();
  try { localStorage.clear(); } catch { /* private mode */ }
});

const wrap = (ui, path = "/") => render(
  <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>,
);

describe("1 · adding a business takes five facts and nothing else", () => {
  it("submits with consent and leaves a shareable page plus a one-time claim link", async () => {
    mocks.submit.mockResolvedValue({
      data: {
        presence: PRESENCE,
        share_url: "/page/mama-njeri-kisumu",
        claim_token: "tok123",
        claim_url: "/claim/tok123",
        helper_role: "self",
        consent_text: "…",
      },
    });
    wrap(<AddBusinessPage />);

    fireEvent.change(screen.getByLabelText(/business or trading name/i), { target: { value: "Mama Njeri Groceries" } });
    fireEvent.change(screen.getByLabelText(/owner or representative/i), { target: { value: "Njeri" } });
    fireEvent.change(screen.getByLabelText(/their phone/i), { target: { value: "+254712345678" } });

    // The consent line is the price of admission — the button stays shut without it.
    const submit = screen.getByRole("button", { name: /give this business its place/i });
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByTestId("consent-checkbox"));
    fireEvent.click(submit);

    // Something tangible, immediately: the page, the claim link, the journey.
    expect(await screen.findByTestId("add-business-done")).toBeInTheDocument();
    expect(screen.getByTestId("presence-name")).toHaveTextContent("Mama Njeri Groceries");
    expect(screen.getByTestId("claim-url")).toHaveTextContent("/claim/tok123");
    expect(screen.getByTestId("journey-steps")).toHaveTextContent("Presence created");
    const body = mocks.submit.mock.calls[0][0];
    expect(body.consent).toBe(true);
  });

  it("turns a duplicate into a door: claim instead of adding twice", async () => {
    mocks.submit.mockRejectedValueOnce({
      response: { status: 409, data: { detail: { message: "…", duplicates: [
        { kind: "presence", handle: "mama-njeri-kisumu", name: "Mama Njeri Groceries", area: "Kondele, Kisumu", url: "/page/mama-njeri-kisumu" },
      ] } } },
    });
    mocks.submit.mockResolvedValueOnce({
      data: { presence: { ...PRESENCE, handle: "mama-njeri-kisumu-2" }, share_url: "/page/mama-njeri-kisumu-2",
              claim_token: "t2", claim_url: "/claim/t2", helper_role: "self", consent_text: "…" },
    });
    wrap(<AddBusinessPage />);
    fireEvent.change(screen.getByLabelText(/business or trading name/i), { target: { value: "Mama Njeri Groceries" } });
    fireEvent.change(screen.getByLabelText(/owner or representative/i), { target: { value: "Njeri" } });
    fireEvent.change(screen.getByLabelText(/their phone/i), { target: { value: "+254712345678" } });
    fireEvent.click(screen.getByTestId("consent-checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /give this business its place/i }));

    const door = await screen.findByTestId("duplicate-door");
    expect(door).toHaveTextContent("This business may already be here");
    fireEvent.click(screen.getByTestId("confirm-new"));
    await waitFor(() => expect(mocks.submit).toHaveBeenLastCalledWith(expect.objectContaining({ confirm_new: true })));
    expect(await screen.findByTestId("add-business-done")).toBeInTheDocument();
  });

  it("attributes a signed-in helper by record and shows who they have helped", async () => {
    authState = { vendor: { id: "v1", business_name: "Patron Shop" } };
    mocks.assistedMine.mockResolvedValue({
      data: { helper_role: "patron", businesses: [
        { handle: "mama-njeri-kisumu", name: "Mama Njeri Groceries", area: "Kisumu",
          share_url: "/page/mama-njeri-kisumu", status: "submitted", journey: PRESENCE.journey },
      ] },
    });
    wrap(<AddBusinessPage />);
    expect(await screen.findByTestId("helper-note")).toHaveTextContent(/recognised as a patron/i);
    expect(await screen.findByTestId("assisted-list")).toHaveTextContent("Mama Njeri Groceries");
    expect(screen.getByTestId("assisted-list")).toHaveTextContent(/waiting to be claimed/i);
  });
});

describe("2 · the pending page is honest and carries the report door", () => {
  it("says it is pending, shows the journey, and never invents a claim token", () => {
    wrap(<PendingPresenceView card={PRESENCE} />);
    expect(screen.getByTestId("pending-presence")).toHaveTextContent(/a pending business page/i);
    expect(screen.getByTestId("presence-claim-hint")).toHaveTextContent(/the claim link is\s+with them/i);
    expect(screen.getByTestId("presence-journey")).toHaveTextContent("Presence created");
    expect(screen.getByTestId("report-door")).toBeInTheDocument();
    // Private by construction: no contact fields exist on the card to render.
    expect(screen.getByTestId("pending-presence")).not.toHaveTextContent(/\+254/);
  });

  it("records 'this is my business' and says so", async () => {
    mocks.dispute.mockResolvedValue({ data: { recorded: true } });
    wrap(<PendingPresenceView card={PRESENCE} />);
    fireEvent.click(screen.getByTestId("report-door"));
    fireEvent.change(screen.getByPlaceholderText(/your name/i), { target: { value: "The Owner" } });
    fireEvent.change(screen.getByPlaceholderText(/how to reach you/i), { target: { value: "+254700000001" } });
    fireEvent.change(screen.getByPlaceholderText(/what should we know/i), { target: { value: "This is my shop." } });
    fireEvent.click(screen.getByRole("button", { name: /send the report/i }));
    expect(await screen.findByTestId("report-recorded")).toBeInTheDocument();
    expect(mocks.dispute).toHaveBeenCalledWith("mama-njeri-kisumu", expect.objectContaining({ reporter_name: "The Owner" }));
  });

  it("tells the truth when ownership is under review", () => {
    wrap(<PendingPresenceView card={{ ...PRESENCE, disputed: true, claim_available: false }} />);
    expect(screen.getByTestId("presence-disputed")).toHaveTextContent(/ownership of this business is being reviewed/i);
    expect(screen.queryByTestId("presence-claim-hint")).not.toBeInTheDocument();
  });
});

describe("3 · the claim opens the three layers", () => {
  it("shows the trader their own shop before asking for anything, then the doors", async () => {
    mocks.previewClaim.mockResolvedValue({ data: { presence: PRESENCE, claimable: true, reason: null } });
    mocks.claim.mockResolvedValue({
      data: {
        claimed: true, handle: PRESENCE.handle, share_url: `/page/${PRESENCE.handle}`,
        journey: PRESENCE.journey, verification_basis: "claim_link",
        next_steps: [
          { key: "share", label: "Share your page", to: `/page/${PRESENCE.handle}`, layer: "presence" },
          { key: "shelf", label: "Add what you sell", to: "/stock-room", layer: "participation" },
          { key: "network", label: "See what businesses near you are trading", to: "/explore", layer: "relationships" },
        ],
        note: "Your contact details stay private until you choose to show them.",
      },
    });
    authState = { vendor: { id: "v9" } };
    wrap(
      <Routes><Route path="/claim/:token" element={<ClaimBusinessPage />} /></Routes>,
      "/claim/tok123",
    );
    expect(await screen.findByTestId("claim-preview")).toHaveTextContent("Mama Njeri Groceries");
    fireEvent.click(screen.getByTestId("claim-now"));

    expect(await screen.findByTestId("claim-done")).toBeInTheDocument();
    expect(screen.getByTestId("claim-basis")).toHaveTextContent(/the claim link you were handed/i);
    const steps = screen.getByTestId("claim-next-steps");
    expect(steps).toHaveTextContent("presence");
    expect(steps).toHaveTextContent("participation");
    expect(steps).toHaveTextContent("relationships");
    expect(mocks.claim).toHaveBeenCalledWith("tok123");
  });

  it("asks a signed-out trader to sign in and come straight back", async () => {
    mocks.previewClaim.mockResolvedValue({ data: { presence: PRESENCE, claimable: true, reason: null } });
    wrap(
      <Routes><Route path="/claim/:token" element={<ClaimBusinessPage />} /></Routes>,
      "/claim/tok123",
    );
    expect(await screen.findByTestId("claim-signin")).toBeInTheDocument();
    expect(screen.queryByTestId("claim-now")).not.toBeInTheDocument();
  });

  it("says plainly when the link is not valid", async () => {
    mocks.previewClaim.mockRejectedValue({ response: { status: 404 } });
    wrap(
      <Routes><Route path="/claim/:token" element={<ClaimBusinessPage />} /></Routes>,
      "/claim/bad",
    );
    expect(await screen.findByTestId("claim-error")).toBeInTheDocument();
  });
});

describe("4 · the front door names the assisted path", () => {
  it("offers Add or claim a business, free, from /for-business", async () => {
    wrap(<ForBusinessPage />);
    const door = await screen.findByTestId("for-business-assisted");
    expect(door).toHaveTextContent(/someone can start it for you/i);
    const link = screen.getByRole("link", { name: /add or claim a business/i });
    expect(link).toHaveAttribute("href", "/add-business");
  });
});
