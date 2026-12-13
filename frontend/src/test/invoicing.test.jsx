import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { invoicingAPI } from "@/lib/api";
import InvoicesPage from "@/pages/invoicing/InvoicesPage";
import InvoiceComposerPage from "@/pages/invoicing/InvoiceComposerPage";
import InvoiceDetailPage from "@/pages/invoicing/InvoiceDetailPage";

vi.mock("@/lib/api", () => ({
  invoicingAPI: {
    profile: vi.fn(),
    saveProfile: vi.fn(),
    prefill: vi.fn(),
    create: vi.fn(),
    list: vi.fn(),
    get: vi.fn(),
    update: vi.fn(),
    issue: vi.fn(),
    void: vi.fn(),
    credit: vi.fn(),
  },
}));

vi.mock("@/components/ui/Toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const PROFILE = {
  kra_pin: "P051234567K",
  registered_name: "Acme Pharmacy Ltd",
  address: "Kenyatta Avenue, Nairobi",
  phone: "+254700000001",
  vat_status: "vat_16",
  account_map: {},
};

const INVOICE = {
  id: "inv-1",
  number: "A-000001",
  series: "A",
  serial: 1,
  kind: "sale",
  status: "issued",
  issued_at: "2026-12-13T10:00:00",
  buyer_name: "City Clinic",
  buyer_pin: "A051234567K",
  buyer_contact: "",
  currency: "KES",
  totals: {
    taxable_cents: 100000,
    tax_cents: 16000,
    gross_cents: 116000,
    rates: { standard_16: { taxable_cents: 100000, tax_cents: 16000 } },
  },
  lines: [
    {
      item_code: "MED-1", description: "Panado 500mg", quantity: "2", unit: "packs",
      unit_price_cents: 50000, rate_code: "standard_16",
      taxable_cents: 100000, tax_cents: 16000,
    },
  ],
  control_number: null,
  qr_payload: null,
  fiscalised: false,
  seller: PROFILE,
  events: [{ event: "issued", at: "2026-12-13T10:00:00", detail: {} }],
};

function renderAt(element, path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/invoices" element={<InvoicesPage />} />
        <Route path="/invoices/new" element={<InvoiceComposerPage />} />
        <Route path="/invoices/:id" element={<InvoiceDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  invoicingAPI.profile.mockResolvedValue({ data: { profile: PROFILE } });
  invoicingAPI.list.mockResolvedValue({ data: { items: [] } });
  invoicingAPI.get.mockResolvedValue({ data: { invoice: INVOICE } });
});

describe("the invoice desk", () => {
  it("opens with the tax profile — the seller identity every invoice shows", async () => {
    renderAt(<InvoicesPage />, "/invoices");
    await waitFor(() => expect(invoicingAPI.profile).toHaveBeenCalled());
    expect(await screen.findByText("Tax profile")).toBeInTheDocument();
    expect(screen.getByTestId("profile-pin")).toHaveValue("P051234567K");
    expect(screen.getByText(/KRA PIN is 11 characters/)).toBeInTheDocument();
  });

  it("saves the profile with the KRA PIN the document will carry", async () => {
    invoicingAPI.saveProfile.mockResolvedValue({ data: { profile: PROFILE } });
    renderAt(<InvoicesPage />, "/invoices");
    await screen.findByText("Tax profile");
    fireEvent.click(screen.getByTestId("profile-save"));
    await waitFor(() =>
      expect(invoicingAPI.saveProfile).toHaveBeenCalledWith(
        expect.objectContaining({ kra_pin: "P051234567K", vat_status: "vat_16" }),
      ),
    );
  });

  it("lists issued invoices with their serial and total", async () => {
    invoicingAPI.list.mockResolvedValue({ data: { items: [INVOICE] } });
    renderAt(<InvoicesPage />, "/invoices");
    expect(await screen.findByText(/A-000001 · City Clinic/)).toBeInTheDocument();
    expect(screen.getByText(/1,160/)).toBeInTheDocument();
  });
});

describe("the composer", () => {
  it("starts from an order — the line arrives pre-filled", async () => {
    invoicingAPI.prefill.mockResolvedValue({
      data: {
        movement_id: "m-1", item_code: "MED-1", description: "Panado 500mg",
        quantity: "6", unit: "packs", unit_price_cents: 50000,
      },
    });
    renderAt(<InvoiceComposerPage />, "/invoices/new?movement=m-1");
    await waitFor(() => expect(invoicingAPI.prefill).toHaveBeenCalledWith("m-1"));
    expect(await screen.findByTestId("line-desc-0")).toHaveValue("Panado 500mg");
    expect(screen.getByTestId("line-price-0")).toHaveValue("500.00");
    expect(screen.getByText(/Invoice this order/)).toBeInTheDocument();
  });

  it("prompts for the buyer's PIN the way a business buyer needs it", async () => {
    renderAt(<InvoiceComposerPage />, "/invoices/new");
    expect(await screen.findByTestId("buyer-pin-hint")).toHaveTextContent(
      /when they ask for a tax invoice/i,
    );
  });

  it("issues in one tap: create, then the number is allocated", async () => {
    invoicingAPI.create.mockResolvedValue({ data: { invoice: { id: "inv-9" } } });
    invoicingAPI.issue.mockResolvedValue({ data: { invoice: { ...INVOICE, id: "inv-9" } } });
    renderAt(<InvoiceComposerPage />, "/invoices/new");
    await screen.findByTestId("buyer-name");
    fireEvent.change(screen.getByTestId("line-desc-0"), { target: { value: "Bread loaf" } });
    fireEvent.click(screen.getByTestId("save-issue"));
    await waitFor(() =>
      expect(invoicingAPI.create).toHaveBeenCalledWith(
        expect.objectContaining({
          buyer_name: "Walk-in customer",
          lines: [expect.objectContaining({ description: "Bread loaf" })],
        }),
      ),
    );
    await waitFor(() => expect(invoicingAPI.issue).toHaveBeenCalledWith("inv-9"));
  });
});

describe("the document", () => {
  it("is labelled pre-fiscalisation until KRA hands back a control number", async () => {
    renderAt(<InvoiceDetailPage />, "/invoices/inv-1");
    expect(await screen.findByTestId("pre-fiscal-note")).toHaveTextContent(
      /pre-fiscalisation/i,
    );
    expect(screen.getByTestId("doc-title")).toHaveTextContent("COMMERCIAL INVOICE");
    expect(screen.getByText(/Commercial invoice — pre-fiscalisation/)).toBeInTheDocument();
  });

  it("says TAX INVOICE only when the control number exists", async () => {
    invoicingAPI.get.mockResolvedValue({
      data: {
        invoice: {
          ...INVOICE,
          control_number: "KRA-CTRL-77",
          fiscalised: true,
        },
      },
    });
    renderAt(<InvoiceDetailPage />, "/invoices/inv-1");
    expect(await screen.findByTestId("doc-title")).toHaveTextContent("TAX INVOICE");
    expect(screen.queryByTestId("pre-fiscal-note")).not.toBeInTheDocument();
    expect(screen.getByText(/KRA-CTRL-77/)).toBeInTheDocument();
  });

  it("shows every field a print-out needs: seller PIN, number, lines, totals", async () => {
    renderAt(<InvoiceDetailPage />, "/invoices/inv-1");
    await screen.findByTestId("invoice-doc");
    const doc = screen.getByTestId("invoice-doc");
    expect(within(doc).getByText(/PIN: P051234567K/)).toBeInTheDocument();
    expect(within(doc).getByTestId("doc-number")).toHaveTextContent("A-000001");
    expect(within(doc).getByText("Panado 500mg")).toBeInTheDocument();
    expect(within(doc).getByTestId("doc-total")).toHaveTextContent("KES 1,160");
    expect(within(doc).getByTestId("buyer-pin-shown")).toHaveTextContent("A051234567K");
  });

  it("shares by WhatsApp with the number and total in the message", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    renderAt(<InvoiceDetailPage />, "/invoices/inv-1");
    await screen.findByTestId("share");
    fireEvent.click(screen.getByTestId("share"));
    expect(open).toHaveBeenCalled();
    const url = open.mock.calls[0][0];
    expect(url).toContain("https://wa.me/");
    expect(decodeURIComponent(url)).toContain("A-000001");
    expect(decodeURIComponent(url)).toContain("1,160");
    open.mockRestore();
  });

  it("corrects an issued invoice with a credit note that names it", async () => {
    invoicingAPI.credit.mockResolvedValue({ data: { invoice: INVOICE } });
    renderAt(<InvoiceDetailPage />, "/invoices/inv-1");
    await screen.findByTestId("credit");
    expect(screen.getByText(/An issued invoice never changes/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("credit"));
    await waitFor(() =>
      expect(invoicingAPI.credit).toHaveBeenCalledWith("inv-1", { reason: "" }),
    );
  });

  it("gives a draft its number on demand — and only then", async () => {
    invoicingAPI.get.mockResolvedValue({
      data: { invoice: { ...INVOICE, status: "draft", serial: null, number: null, issued_at: null } },
    });
    invoicingAPI.issue.mockResolvedValue({ data: { invoice: INVOICE } });
    renderAt(<InvoiceDetailPage />, "/invoices/inv-1");
    expect(await screen.findByTestId("doc-number")).toHaveTextContent(/Draft — not numbered/);
    fireEvent.click(screen.getByTestId("issue"));
    await waitFor(() => expect(invoicingAPI.issue).toHaveBeenCalledWith("inv-1"));
    expect(screen.getByTestId("void")).toBeInTheDocument();
  });
});
