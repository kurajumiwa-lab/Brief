import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "@/components/ui/Toast";
import { Printer, Send, Undo2 } from "lucide-react";

import { invoicingAPI } from "@/lib/api";

export const PRE_FISCAL_NOTE =
  "Commercial invoice — pre-fiscalisation. It becomes a KRA tax invoice only when it carries a KRA control number and QR code.";

function money(cents) {
  return `KES ${((cents || 0) / 100).toLocaleString()}`;
}

export default function InvoiceDetailPage() {
  const { id } = useParams();
  const [invoice, setInvoice] = useState(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await invoicingAPI.get(id);
      setInvoice(res.data.invoice);
    } catch {
      toast.error("That invoice could not be loaded.");
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  if (!invoice) return <div className="min-h-dvh bg-[#F8F7FF] p-4 text-sm text-neutral-500">Loading…</div>;

  const seller = invoice.seller || {};
  const fiscalised = Boolean(invoice.control_number);

  const share = () => {
    const text =
      `${fiscalised ? "Tax invoice" : "Invoice"} ${invoice.number || "(draft)"} — ` +
      `${seller.registered_name || "Wasta seller"}\nBuyer: ${invoice.buyer_name}\n` +
      `Total: ${money(invoice.totals?.gross_cents)}\n` +
      `${window.location.origin}/invoices/${invoice.id}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };

  const act = async (fn, ok) => {
    try {
      await fn();
      toast.success(ok);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "That action could not be completed.");
    }
  };

  return (
    <div className="min-h-dvh bg-[#F8F7FF] pb-24">
      <header className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-black/[.08] px-4 py-3 flex items-center justify-between print:hidden">
        <Link to="/invoices" className="text-sm text-[#4A3486] font-medium">
          ← Invoices
        </Link>
        <div className="flex gap-2">
          <button
            onClick={() => window.print()}
            className="h-10 px-3 rounded-xl border border-black/[.12] text-sm font-medium flex items-center gap-1"
            data-testid="print"
          >
            <Printer size={15} /> Print
          </button>
          <button
            onClick={share}
            className="h-10 px-3 rounded-xl bg-[#25D366] text-white text-sm font-semibold flex items-center gap-1"
            data-testid="share"
          >
            <Send size={15} /> WhatsApp
          </button>
        </div>
      </header>

      <main className="px-4 pt-4 max-w-2xl mx-auto">
        {/* The document — what prints */}
        <article className="bg-white rounded-2xl border border-black/[.08] p-5" data-testid="invoice-doc">
          {!fiscalised && (
            <p
              className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 text-center"
              data-testid="pre-fiscal-note"
            >
              {PRE_FISCAL_NOTE}
            </p>
          )}

          <div className="flex justify-between items-start gap-3 mt-3">
            <div>
              <p className="text-lg font-bold text-neutral-900">{seller.registered_name || "Seller"}</p>
              <p className="text-xs text-neutral-600">PIN: {seller.kra_pin || "—"}</p>
              {seller.address ? <p className="text-xs text-neutral-600">{seller.address}</p> : null}
              {seller.phone ? <p className="text-xs text-neutral-600">{seller.phone}</p> : null}
            </div>
            <div className="text-right">
              <p className="text-sm font-semibold text-neutral-900" data-testid="doc-title">
                {fiscalised ? "TAX INVOICE" : "COMMERCIAL INVOICE"}
              </p>
              <p className="text-sm tabular-nums" data-testid="doc-number">
                {invoice.number || "Draft — not numbered"}
              </p>
              <p className="text-xs text-neutral-500">
                {invoice.issued_at ? new Date(invoice.issued_at).toLocaleString() : "Not issued"}
              </p>
              {invoice.kind === "credit" && (
                <p className="text-xs text-neutral-600 mt-1">
                  Credit note for{" "}
                  <Link to={`/invoices/${invoice.original_invoice_id}`} className="underline">
                    the original invoice
                  </Link>
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 border-t border-black/[.08] pt-3">
            <p className="text-xs text-neutral-500">Bill to</p>
            <p className="text-sm font-semibold text-neutral-900">{invoice.buyer_name}</p>
            {invoice.buyer_pin ? (
              <p className="text-xs text-neutral-600" data-testid="buyer-pin-shown">
                Buyer PIN: {invoice.buyer_pin}
              </p>
            ) : null}
            {invoice.buyer_contact ? <p className="text-xs text-neutral-600">{invoice.buyer_contact}</p> : null}
          </div>

          <table className="w-full mt-4 text-sm">
            <thead>
              <tr className="text-left text-xs text-neutral-500 border-b border-black/[.08]">
                <th className="py-2">Description</th>
                <th className="py-2 text-right">Qty</th>
                <th className="py-2 text-right">Price</th>
                <th className="py-2 text-right">Rate</th>
                <th className="py-2 text-right">Tax</th>
              </tr>
            </thead>
            <tbody>
              {(invoice.lines || []).map((line, i) => (
                <tr key={i} className="border-b border-black/[.05]">
                  <td className="py-2 pr-2">{line.description}</td>
                  <td className="py-2 text-right tabular-nums">{line.quantity}</td>
                  <td className="py-2 text-right tabular-nums">{money(line.unit_price_cents)}</td>
                  <td className="py-2 text-right text-xs">{line.rate_code.replace("_", " ")}</td>
                  <td className="py-2 text-right tabular-nums">{money(line.tax_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-3 text-sm space-y-1">
            <div className="flex justify-between text-neutral-600">
              <span>Taxable amount</span>
              <span className="tabular-nums">{money(invoice.totals?.taxable_cents)}</span>
            </div>
            <div className="flex justify-between text-neutral-600">
              <span>VAT</span>
              <span className="tabular-nums">{money(invoice.totals?.tax_cents)}</span>
            </div>
            <div className="flex justify-between font-semibold text-neutral-900 text-base">
              <span>Total</span>
              <span className="tabular-nums" data-testid="doc-total">
                {money(invoice.totals?.gross_cents)}
              </span>
            </div>
          </div>

          {invoice.control_number ? (
            <p className="mt-4 text-xs text-neutral-600">KRA control number: {invoice.control_number}</p>
          ) : null}
        </article>

        {/* Actions — never printed */}
        <section className="print:hidden mt-4 space-y-3">
          {invoice.status === "draft" && (
            <div className="flex gap-3">
              <button
                onClick={() => act(() => invoicingAPI.issue(invoice.id), "Invoice issued.")}
                className="flex-1 h-11 rounded-xl bg-[#4A3486] text-white text-sm font-semibold"
                data-testid="issue"
              >
                Issue — give it its number
              </button>
              <button
                onClick={() => act(() => invoicingAPI.void(invoice.id), "Draft voided.")}
                className="h-11 px-4 rounded-xl border border-black/[.12] text-sm font-medium text-neutral-600"
                data-testid="void"
              >
                Void draft
              </button>
            </div>
          )}
          {invoice.status === "issued" && invoice.kind === "sale" && (
            <div className="bg-white rounded-2xl border border-black/[.08] p-4">
              <h2 className="text-sm font-semibold text-neutral-900 flex items-center gap-2">
                <Undo2 size={15} /> Something wrong?
              </h2>
              <p className="text-xs text-neutral-500 mt-1">
                An issued invoice never changes. Raise a credit note that names this invoice — that is the compliant correction.
              </p>
              <div className="flex gap-2 mt-2">
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Reason (optional)"
                  className="flex-1 h-10 rounded-xl border border-black/[.12] px-3 text-sm"
                />
                <button
                  onClick={() =>
                    act(
                      () => invoicingAPI.credit(invoice.id, { reason }),
                      "Credit note issued.",
                    )
                  }
                  className="h-10 px-4 rounded-xl border border-[#4A3486]/30 text-[#4A3486] text-sm font-semibold"
                  data-testid="credit"
                >
                  Create credit note
                </button>
              </div>
            </div>
          )}
          {(invoice.events || []).length > 0 && (
            <div className="bg-white rounded-2xl border border-black/[.08] p-4">
              <h2 className="text-xs text-neutral-500">History</h2>
              <ul className="mt-2 space-y-1">
                {invoice.events.map((ev, i) => (
                  <li key={i} className="text-xs text-neutral-600">
                    {ev.event} · {new Date(ev.at).toLocaleString()}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
