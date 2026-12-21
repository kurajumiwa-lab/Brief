import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ListingTerms, { warrantyLabel } from "@/components/listings/ListingTerms";
import { invoicingAPI } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  invoicingAPI: { sellerBadge: vi.fn() },
}));

const base = {
  vendor_id: "v-1",
  warranty_days: 365,
  returns_days: 7,
  delivery_note: "Free delivery in Nairobi over KSh 5,000",
};

describe("what comes with it (docs/market-read-sharkninja.md)", () => {
  beforeEach(() => {
    invoicingAPI.sellerBadge.mockReset();
    invoicingAPI.sellerBadge.mockResolvedValue({ data: { invoicing: false } });
  });

  it("turns declared numbers into honest labels", () => {
    expect(warrantyLabel(365)).toBe("1-year seller warranty");
    expect(warrantyLabel(180)).toBe("6-month seller warranty");
    expect(warrantyLabel(45)).toBe("45-day seller warranty");
    expect(warrantyLabel(0)).toBe(null);
    expect(warrantyLabel(undefined)).toBe(null);
  });

  it("shows only what the seller put on file", async () => {
    render(<ListingTerms item={base} />);
    expect(screen.getByTestId("term-warranty").textContent).toContain("1-year seller warranty");
    expect(screen.getByTestId("term-returns").textContent).toContain("7-day returns");
    expect(screen.getByTestId("term-delivery").textContent).toContain("Free delivery in Nairobi");
    expect(screen.queryByTestId("term-invoice-chip")).toBe(null);
  });

  it("says so when nothing is on file — an empty promise is worse than none", async () => {
    render(
      <ListingTerms item={{ vendor_id: "v-1" }} />,
    );
    await waitFor(() => expect(invoicingAPI.sellerBadge).toHaveBeenCalled());
    expect(screen.getByText(/No warranty, returns or delivery terms on file/)).toBeTruthy();
    expect(screen.queryByTestId("term-warranty")).toBe(null);
    expect(screen.queryByTestId("term-invoice-chip")).toBe(null);
  });

  it("offers the tax-invoice request only from the invoicing registry", async () => {
    invoicingAPI.sellerBadge.mockResolvedValue({ data: { invoicing: true } });
    const onAskInvoice = vi.fn();
    render(<ListingTerms item={base} onAskInvoice={onAskInvoice} />);
    await waitFor(() => expect(screen.getByTestId("term-invoice-chip")).toBeTruthy());
    fireEvent.click(screen.getByTestId("ask-invoice"));
    expect(onAskInvoice).toHaveBeenCalled();
  });

  it("keeps the chip but no button on one's own listing", async () => {
    invoicingAPI.sellerBadge.mockResolvedValue({ data: { invoicing: true } });
    render(<ListingTerms item={base} />);
    await waitFor(() => expect(screen.getByTestId("term-invoice-chip")).toBeTruthy());
    expect(screen.queryByTestId("ask-invoice")).toBe(null);
  });

  it("shows ticked payment promises with the pay-direct truth", () => {
    render(
      <ListingTerms
        item={{ ...base, payment_methods: ["mpesa_paybill", "pay_in_3"] }}
      />,
    );
    expect(screen.getByTestId("term-payment-mpesa_paybill").textContent).toContain("M-Pesa Paybill");
    expect(screen.getByTestId("term-payment-pay_in_3").textContent).toContain("Pay in 3 — ask the seller");
    expect(screen.getByText(/Payment runs directly between you and the seller/)).toBeTruthy();
  });

  it("shows no payment chips when nothing was promised", () => {
    render(<ListingTerms item={base} />);
    expect(screen.queryByTestId("term-payments")).toBe(null);
  });

  it("shows the bundle and gift declarations exactly as promised", () => {
    render(
      <ListingTerms
        item={{
          ...base,
          is_bundle: true,
          bundle_contents: "1 air fryer + 2 accessories",
          diaspora_gift: true,
        }}
      />,
    );
    expect(screen.getByTestId("term-bundle").textContent).toContain("Bundle · 1 air fryer + 2 accessories");
    expect(screen.getByTestId("term-gift").textContent).toContain("Gift from abroad");
    expect(screen.getByTestId("term-gift").textContent).toContain("they deliver in Kenya");
  });

  it("shows neither chip when nothing was declared", () => {
    render(<ListingTerms item={base} />);
    expect(screen.queryByTestId("term-bundle")).toBe(null);
    expect(screen.queryByTestId("term-gift")).toBe(null);
  });
});
