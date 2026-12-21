import { useEffect, useState } from "react";
import { FileText, Gift, Package, RotateCcw, ShieldCheck, Truck, Wallet } from "lucide-react";
import { invoicingAPI } from "@/lib/api";
import { paymentLabel } from "@/config/paymentMethods";

/**
 * WHAT COMES WITH IT — the trust block at the point of sale (P0 of
 * docs/market-read-sharkninja.md).
 *
 * Their product pages carry a premium-benefits block (warranty, returns,
 * delivery). Ours carries only what is ON FILE, labelled honestly:
 *
 *   · warranty and returns are seller-declared numbers, shown exactly as
 *     written — "seller warranty", never a network guarantee;
 *   · the delivery line is the seller's own words, not an ETA we cannot prove;
 *   · the tax-invoice offer comes from the invoicing registry — the one claim
 *     the network does vouch for — and the button opens the seller's room
 *     with the request already written.
 *
 * With nothing on file it says so. An empty promise is worse than no promise.
 */

export function warrantyLabel(days) {
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 365 && n % 365 === 0) {
    const years = n / 365;
    return `${years}-year seller warranty`;
  }
  if (n >= 30 && n % 30 === 0) {
    const months = n / 30;
    return `${months}-month seller warranty`;
  }
  return `${n}-day seller warranty`;
}

const chip =
  "inline-flex items-center gap-1.5 rounded-full border border-edge-1 bg-surface-0 px-2.5 py-1 text-2xs font-semibold text-ink-2";

export default function ListingTerms({ item, onAskInvoice }) {
  const [canInvoice, setCanInvoice] = useState(false);
  useEffect(() => {
    if (!item?.vendor_id) return undefined;
    let alive = true;
    // An unreachable invoicing registry degrades to "no chip" — it must never
    // take the listing page down with it.
    Promise.resolve(invoicingAPI?.sellerBadge?.(item.vendor_id))
      .then((res) => alive && setCanInvoice(Boolean(res?.data?.invoicing)))
      .catch(() => alive && setCanInvoice(false));
    return () => {
      alive = false;
    };
  }, [item?.vendor_id]);

  const warranty = warrantyLabel(item?.warranty_days);
  const returns = Number(item?.returns_days) > 0 ? `${Number(item.returns_days)}-day returns` : null;
  const delivery = item?.delivery_note || null;
  const payments = Array.isArray(item?.payment_methods) ? item.payment_methods : [];
  const isBundle = item?.is_bundle === true;
  const gift = item?.diaspora_gift === true;
  const nothing =
    !warranty && !returns && !delivery && !canInvoice && payments.length === 0 && !isBundle && !gift;

  return (
    <section
      data-testid="listing-terms"
      aria-label="What comes with it"
      className="rounded-2xl border border-edge-1 bg-surface-1 p-4"
    >
      <h2 className="text-2xs font-bold text-ink-1">What comes with it</h2>
      <p className="mt-0.5 text-micro text-ink-4">
        Seller-declared terms, shown exactly as on file. The invoice line is registry-backed.
      </p>

      {nothing ? (
        <p className="mt-2 text-micro text-ink-4">
          No warranty, returns or delivery terms on file for this line — ask the supplier before you order.
        </p>
      ) : (
        <div className="mt-2.5 space-y-2">
          {(warranty || returns) && (
            <div className="flex flex-wrap gap-1.5">
              {warranty && (
                <span data-testid="term-warranty" className={chip}>
                  <ShieldCheck size={13} aria-hidden="true" /> {warranty}
                </span>
              )}
              {returns && (
                <span data-testid="term-returns" className={chip}>
                  <RotateCcw size={13} aria-hidden="true" /> {returns}
                </span>
              )}
            </div>
          )}
          {delivery && (
            <p data-testid="term-delivery" className="flex items-start gap-1.5 text-2xs text-ink-2">
              <Truck size={13} className="mt-0.5 shrink-0 text-ink-4" aria-hidden="true" />
              <span>{delivery}</span>
            </p>
          )}
          {(isBundle || gift) && (
            <div className="flex flex-wrap gap-1.5">
              {isBundle && (
                <span data-testid="term-bundle" className={chip}>
                  <Package size={13} aria-hidden="true" /> Bundle
                  {item?.bundle_contents ? ` · ${item.bundle_contents}` : ""}
                </span>
              )}
              {gift && (
                <span data-testid="term-gift" className={chip}>
                  <Gift size={13} aria-hidden="true" /> Gift from abroad — you pay the seller direct;
                  they deliver in Kenya
                </span>
              )}
            </div>
          )}
          {payments.length > 0 && (
            <div data-testid="term-payments">
              <div className="flex flex-wrap gap-1.5">
                {payments.map((code) => (
                  <span key={code} data-testid={`term-payment-${code}`} className={chip}>
                    <Wallet size={13} aria-hidden="true" /> {paymentLabel(code)}
                  </span>
                ))}
              </div>
              <p className="mt-1 text-micro text-ink-4">
                Payment runs directly between you and the seller — the platform never holds money.
                Pay in 3 is the seller&apos;s own plan, not platform credit.
              </p>
            </div>
          )}
          {canInvoice && (
            <div className="flex flex-wrap items-center gap-2">
              <span data-testid="term-invoice-chip" className={chip}>
                <FileText size={13} aria-hidden="true" /> Tax invoices available
              </span>
              {onAskInvoice && (
                <button
                  type="button"
                  data-testid="ask-invoice"
                  onClick={onAskInvoice}
                  className="text-2xs font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-600"
                >
                  Ask for a tax invoice
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
