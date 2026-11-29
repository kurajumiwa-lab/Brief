import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import GrabHubPage from "@/pages/grabhub/GrabHubPage";
import CounterCard from "@/pages/grabhub/CounterCard";
import { grabHubAPI as api } from "@/lib/grabHubApi";

vi.mock("@/lib/grabHubApi", () => ({
  grabHubAPI: {
    offers: vi.fn(),
    publish: vi.fn(),
    share: vi.fn(),
    publicCard: vi.fn(),
    ledger: vi.fn(),
    record: vi.fn(),
    reverse: vi.fn(),
    retire: vi.fn(),
    close: vi.fn(),
  },
}));
const offer = {
  id: "o1",
  merchant: "Umoja Salon",
  title: "Wash and style",
  area: "Umoja, Nairobi",
  instructions: "Visit our counter next to the market.",
  goal: "new_customer",
  price_kes: 800,
  reward_kes: 80,
  places: 10,
  used: 0,
  status: "open",
  expires_at: "2026-12-12T15:00:00Z",
};
const ref = { code: "ABCDE23456", path: "/grabhub/r/ABCDE23456", retired: false };
const totals = { paid_orders: 0, new_customers: 0, sales_kes: 0, referral_cost_kes: 0 };
const ledger = { offer, totals, partners: [], records: [], next_offset: null };
const reply = (data) => ({ data });
const go = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/grabhub" element={<GrabHubPage />} />
        <Route path="/grabhub/r/:code" element={<CounterCard />} />
      </Routes>
    </MemoryRouter>,
  );
const field = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name) => fireEvent.click(screen.getByRole("button", { name }));
beforeEach(() => {
  vi.resetAllMocks();
  api.offers.mockResolvedValue(reply({ items: [offer], next_offset: null }));
  api.ledger.mockResolvedValue(reply(ledger));
});

it("offers editable retail and service examples without publishing anything on selection", async () => {
  go("/grabhub?tab=publish");
  click("Retail · paid sale");
  expect(screen.getByLabelText(/What earns a referral/)).toHaveValue("sale");
  click("Salon · first customer");
  expect(screen.getByText(/Referral budget ceiling: KES 800/)).toBeVisible();
  expect(api.publish).not.toHaveBeenCalled();
  field(/Town and area/, offer.area);
  field(/Where and how to buy/, offer.instructions);
  api.publish.mockResolvedValue(reply({ id: "o1" }));
  click("Publish public offer");
  await waitFor(() =>
    expect(api.publish).toHaveBeenCalledWith({
      goal: "new_customer",
      title: "Wash and style",
      area: offer.area,
      instructions: offer.instructions,
      price_kes: 800,
      reward_kes: 80,
      places: 10,
      days: 14,
    }),
  );
  expect(await screen.findByText("Merchant-reported results")).toBeVisible();
});

it("issues a code only on request and never records an outcome from viewing or sharing", async () => {
  api.share.mockResolvedValue(reply(ref));
  go("/grabhub");
  expect(await screen.findByText(offer.title)).toBeVisible();
  expect(api.share).not.toHaveBeenCalled();
  click("Get my referral code");
  expect(await screen.findByText(ref.code)).toBeVisible();
  expect(screen.getByRole("link", { name: /Share on WhatsApp/ }).href).toContain(
    encodeURIComponent(ref.path),
  );
  expect(api.record).not.toHaveBeenCalled();
});

it("doesn't count a failed checkout, and requires separate first-customer attestation", async () => {
  go("/grabhub?offer=o1");
  await screen.findByText("Record a paid purchase");
  field(/Buyer’s referral code/, ref.code);
  field(/Amount paid/, "800");
  field(/Shop order number/, "180");
  field(/Shop customer number/, "28");
  fireEvent.click(screen.getByLabelText(/I checked the completed payment/));
  click("Record paid result");
  expect(api.record).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText(/I checked my shop records/));
  api.record.mockRejectedValue({
    response: { status: 409, data: { detail: "Customer already has a purchase" } },
  });
  click("Record paid result");
  expect(await screen.findByRole("alert")).toHaveTextContent("Customer already has a purchase");
  expect(api.record).toHaveBeenCalledWith("o1", {
    code: ref.code,
    order_no: 180,
    customer_no: 28,
    paid_kes: 800,
    checked_payment: true,
    first_purchase: true,
  });
  expect(screen.getByText(/No paid result recorded/)).toBeVisible();
  expect(screen.queryByText(/Order #180/)).toBeNull();
});

it("removes a refunded order only on confirmation and labels historical records", async () => {
  const record = {
    id: "r1",
    order_no: 180,
    recorded_at: offer.expires_at,
    referrer: "beauty",
    reversed: false,
  };
  api.ledger
    .mockResolvedValueOnce(reply({ ...ledger, records: [record] }))
    .mockResolvedValue(reply({ ...ledger, records: [{ ...record, reason: "refund", reversed: true }] }));
  api.reverse.mockResolvedValue(reply({}));
  go("/grabhub?offer=o1");
  await screen.findByText("Order #180 · @beauty");
  click("Reverse order #180");
  expect(api.reverse).not.toHaveBeenCalled();
  click("Confirm reversal");
  expect(await screen.findByText(/Reversed: refund/)).toBeVisible();
  expect(api.reverse).toHaveBeenCalledWith("o1", "r1", "refund");
  expect(screen.queryByRole("button", { name: /Reverse order/ })).toBeNull();
});

it("shows only counter terms and beneficiary on the signed-out card, not an in-app checkout", async () => {
  api.publicCard.mockResolvedValue(reply({ ...offer, referrer: "beauty", code: ref.code }));
  go(ref.path);
  expect(await screen.findByRole("heading", { name: "Show this code before paying" })).toBeVisible();
  expect(screen.getByText(ref.code)).toBeVisible();
  expect(screen.getByText(/No Wasta account needed/)).toBeVisible();
  expect(screen.getByText(/@beauty can earn KES 80/)).toBeVisible();
  expect(api.record).not.toHaveBeenCalled();
  expect(api.ledger).not.toHaveBeenCalled();
});

it("does not leave an apparent usable code on an unavailable link", async () => {
  api.publicCard.mockRejectedValue({ response: { status: 404, data: { detail: "Offer closed" } } });
  go(ref.path);
  expect(await screen.findByRole("alert")).toHaveTextContent("Offer closed");
  expect(screen.queryByText(ref.code)).toBeNull();
});

it("accepts a retail walk-in sale without requiring a customer identifier", async () => {
  api.ledger.mockResolvedValue(reply({ ...ledger, offer: { ...offer, goal: "sale" } }));
  api.record.mockResolvedValue(reply({ order_no: 9, reversed: false }));
  go("/grabhub?offer=o1");
  await screen.findByText("Record a paid purchase");
  expect(screen.getByLabelText(/Shop customer number/)).not.toBeRequired();
  field(/Buyer’s referral code/, ref.code);
  field(/Amount paid/, "800");
  field(/Shop order number/, "9");
  fireEvent.click(screen.getByLabelText(/I checked the completed payment/));
  click("Record paid result");
  await waitFor(() =>
    expect(api.record).toHaveBeenCalledWith(
      "o1",
      expect.objectContaining({ customer_no: null, first_purchase: false, paid_kes: 800 }),
    ),
  );
});
