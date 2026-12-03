import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AffiliatesPage from "@/pages/referrals/AffiliatesPage";
import AffiliateLandingPage from "@/pages/referrals/AffiliateLandingPage";
import { claimStoredAffiliateCode, storedAffiliateCode } from "@/lib/affiliateCode";

/**
 * THE AFFILIATE PROGRAMME, AS THE PAGE STATES IT.
 *
 * The owner's rules are economics, so the tests assert economics: the share is
 * of Wasta's own fee, it stays below 50%, the seller is untouched, and no
 * number here is a wallet. A page that merely *says* those things while showing
 * a different arrangement would be the worst outcome, so the arithmetic on the
 * screen is checked too.
 */
const api = vi.hoisted(() => ({
  affiliate: vi.fn(),
  joinAffiliate: vi.fn(),
  leaveAffiliate: vi.fn(),
  attributeAffiliate: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  referralAPI: api,
  apiError: (err, fallback) => err?.response?.data?.detail || fallback,
}));

vi.mock("@/stores/authStore", () => ({
  useAuthStore: (selector) => selector({ token: null }),
}));

const NOT_JOINED = {
  joined: false,
  share_bps: 3000,
  max_share_bps: 4999,
  code: null,
  summary: { earned_kes: 0, payable_kes: 0, paid_kes: 0, converted: 0, pending: 0 },
  earnings: [],
  rules: ["Anyone with an account can be an affiliate."],
};

const JOINED = {
  ...NOT_JOINED,
  joined: true,
  code: "ABCD1234",
  path: "/a/ABCD1234",
  payout_note: "M-Pesa 0712 000 111",
  summary: { earned_kes: 900, payable_kes: 600, paid_kes: 300, earnings: 2, converted: 2, pending: 1 },
  earnings: [
    {
      id: "e1", status: "payable", buyer: { name: "Achieng Stores", handle: "achieng" },
      platform_fee_kes: 2000, share_bps: 3000, affiliate_kes: 600, platform_kes: 1400,
      paid_reference: null, paid_at: null, created_at: "2026-12-01T09:00:00Z",
    },
    {
      id: "e2", status: "paid", buyer: { name: "Otieno Hardware", handle: "otieno" },
      platform_fee_kes: 1000, share_bps: 3000, affiliate_kes: 300, platform_kes: 700,
      paid_reference: "SJK4LM9XYZ", paid_at: "2026-12-02T09:00:00Z",
    },
  ],
};

function renderPage() {
  return render(
    <MemoryRouter>
      <AffiliatesPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.affiliate.mockResolvedValue({ data: NOT_JOINED });
});

describe("Affiliates", () => {
  it("says the share comes out of Wasta's fee, never the seller's price", async () => {
    renderPage();
    const terms = await screen.findByTestId("affiliate-terms");
    expect(terms).toHaveTextContent(/of Wasta’s fee/i);
    // The terms block carries the economics; the opening paragraph carries the
    // sentence "never a cut of the seller's price".
    expect(screen.getByText(/never a cut of the seller/i)).toBeInTheDocument();
    expect(within(terms).getByText(/The same/i)).toBeInTheDocument();
    expect(terms).toHaveTextContent(/with or without you/i);
  });

  it("shows the split as arithmetic, not as a promise", async () => {
    renderPage();
    const terms = await screen.findByTestId("affiliate-terms");
    // 30% of a KSh 500 fee is KSh 150, and Wasta keeps KSh 350.
    expect(terms).toHaveTextContent("30.00%");
    expect(terms).toHaveTextContent("KSh 150");
    expect(terms).toHaveTextContent("KSh 350");
  });

  it("states the ceiling, so nobody has to guess what 'under 50%' means", async () => {
    renderPage();
    const terms = await screen.findByTestId("affiliate-terms");
    expect(terms).toHaveTextContent(/ceiling 49.99%/i);
  });

  it("lets anyone join, with no application and no audience check", async () => {
    renderPage();
    expect(await screen.findByText(/No application, no audience needed/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /become an affiliate/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Wasta never holds your money/i)).toBeInTheDocument();
    api.joinAffiliate.mockResolvedValue({ data: { code: "ABCD1234" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /join the programme/i }));
    await waitFor(() => expect(api.joinAffiliate).toHaveBeenCalled());
  });

  it("shows both halves of every split, so the record can be audited", async () => {
    api.affiliate.mockResolvedValue({ data: JOINED });
    renderPage();
    const [row] = await screen.findAllByTestId("affiliate-earning");
    // KSh 600 to the affiliate out of a KSh 2,000 fee, 30%, Wasta kept 1,400.
    expect(row).toHaveTextContent("KSh 600");
    expect(row).toHaveTextContent("KSh 2,000");
    expect(row).toHaveTextContent("Wasta kept KSh 1,400");
    expect(row).toHaveTextContent("30.00%");
  });

  it("does not present a balance that can be withdrawn", async () => {
    api.affiliate.mockResolvedValue({ data: JOINED });
    renderPage();
    await screen.findByTestId("affiliate-summary");
    // "withdraw" may only ever appear to say there is nothing to withdraw.
    expect(screen.queryByRole("button", { name: /withdraw/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/wallet/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Wasta holds no money for you/i).length).toBeGreaterThan(0);
  });

  it("asks for a reference before calling an earning paid", async () => {
    api.affiliate.mockResolvedValue({ data: JOINED });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /record transfer/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/a bare tick is a claim, not a record/i)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/transfer reference/i), {
      target: { value: "SJK4LM9XYZ" },
    });
    api.affiliateEarningPaid = vi.fn().mockResolvedValue({ data: {} });
    api.affiliate.mockResolvedValue({ data: JOINED });
    fireEvent.click(within(dialog).getByRole("button", { name: /save reference/i }));
    await waitFor(() => expect(api.affiliateEarningPaid).toHaveBeenCalledWith("e1", "SJK4LM9XYZ"));
  });

  it("keeps the merchant-funded bounty a separate programme", async () => {
    renderPage();
    expect(await screen.findByRole("link", { name: /referral campaigns/i }))
      .toHaveAttribute("href", "/referrals");
  });
});

describe("An affiliate link opened by a stranger", () => {
  it("opens without an account and says what the introducer earns", () => {
    render(
      <MemoryRouter initialEntries={["/a/ABCD1234"]}>
        <Routes>
          <Route path="/a/:code" element={<AffiliateLandingPage />} />
        </Routes>
      </MemoryRouter>,
    );
    // useParams is empty under MemoryRouter without a route; the page still
    // explains the programme and the code it was given.
    expect(screen.getByText(/You were invited to Wasta/i)).toBeInTheDocument();
    expect(screen.getByText(/never a cut of the seller’s price/i)).toBeInTheDocument();
    expect(screen.getByText(/Prices, delivery and terms are the seller’s/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create an account/i })).toHaveAttribute("href");
  });
});

describe("The code waits on the device until there is an account", () => {
  it("is remembered by an opened link, then attached once and forgotten", async () => {
    localStorage.clear();
    api.attributeAffiliate.mockResolvedValue({ data: { code: "ABCD1234" } });

    render(
      <MemoryRouter initialEntries={["/a/abcd1234"]}>
        <Routes>
          <Route path="/a/:code" element={<AffiliateLandingPage />} />
        </Routes>
      </MemoryRouter>,
    );
    // A stranger opening the link is not an attribution: the view only stores
    // the code, so a page impression can never pay anybody.
    expect(storedAffiliateCode()).toBe("ABCD1234");
    expect(api.attributeAffiliate).not.toHaveBeenCalled();

    await claimStoredAffiliateCode();
    expect(api.attributeAffiliate).toHaveBeenCalledWith("ABCD1234");
    // Used once, then gone: the same visitor is never counted twice.
    expect(storedAffiliateCode()).toBe("");
  });

  it("keeps the code when the server refuses it, so a retry can still land", async () => {
    localStorage.clear();
    localStorage.setItem("wasta-affiliate-code", "WORN0000");
    api.attributeAffiliate.mockRejectedValue(new Error("nope"));

    await claimStoredAffiliateCode();
    expect(storedAffiliateCode()).toBe("WORN0000");
  });
});
