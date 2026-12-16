import { ClipboardList, Receipt, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * THE TRADE-PROTECTION PANEL — "why businesses trade here", in B2B words.
 *
 * The consumer apps sell "pay in the app, your booking stays protected". We
 * sell something stronger and true: a request, its offers and the accepted
 * deal stay on the record; money moves on rails the trader already trusts and
 * Wasta holds none of it; and the paperwork — records, receipts, tax-ready
 * invoices — lives in the books this product already keeps. Every line here
 * describes machinery that exists. Nothing is promised that the product does
 * not do.
 */
const ROWS = [
  {
    icon: ClipboardList,
    title: "Every trade is on the record",
    body: "Your request, the offers and the accepted deal stay in Wasta — orders and records, not a chat that scrolls away.",
  },
  {
    icon: Wallet,
    title: "Money moves on rails you know",
    body: "M-Pesa or card, through the payment record. Wasta holds no money for you and lends you none.",
  },
  {
    icon: Receipt,
    title: "The paperwork follows the trade",
    body: "Records, receipts and tax-ready invoices from the businesses that issue them — your books stay yours.",
  },
];

export default function TradeProtectionPanel({ className, compact = false }) {
  return (
    <section
      className={cn("rounded-2xl border border-edge-1 bg-surface-1 p-4", className)}
      data-testid="trade-protection"
    >
      <h2 className="text-micro font-bold uppercase tracking-[0.12em] text-ink-4">
        Why businesses trade here
      </h2>
      <ul className={cn("space-y-3", compact ? "mt-2" : "mt-3")}>
        {ROWS.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex items-start gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-edge-2 bg-surface-0 text-brand-700 dark:text-brand-300">
              <Icon size={15} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ink-1">{title}</p>
              {!compact && <p className="mt-0.5 text-2xs leading-relaxed text-ink-3">{body}</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
