import { BookOpen, FileText, ShieldCheck, Wallet } from "lucide-react";

/**
 * WHY WASTA — the network's guarantees, in the "unlock premium benefits"
 * pattern (docs/market-read-sharkninja.md). Their block sells the official
 * channel (genuine goods, returns, warranty). Ours sells what this network
 * actually proves: trade-proven sellers, tax-ready invoices, pay-direct
 * honesty, and free reading. Real claims, plain lines — no numbers invented.
 */

const GUARANTEES = [
  {
    icon: ShieldCheck,
    title: "Trade-proven sellers",
    body: "Ratings and confirmed trades from real deals, not paid badges.",
  },
  {
    icon: FileText,
    title: "Tax-ready invoices",
    body: "Professional counters issue real invoices — PINs stay private.",
  },
  {
    icon: Wallet,
    title: "You pay direct. The proof stays.",
    body: "No one holds your money; every trade leaves a record you can show.",
  },
  {
    icon: BookOpen,
    title: "Free to read, free to publish",
    body: "No paywalls on the network's knowledge. Ever.",
  },
];

export default function WhyWasta() {
  return (
    <section data-testid="why-wasta" aria-label="Why Wasta">
      <div className="rounded-card border border-ink-100 bg-white p-5">
        <p className="text-micro font-semibold uppercase tracking-[0.22em] text-ink-400">
          Why Wasta
        </p>
        <h2 className="mt-1.5 font-serif text-2xl leading-none text-ink-900">
          Shop the network, unlock the real benefits.
        </h2>
        <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-4">
          {GUARANTEES.map(({ icon: Icon, title, body }) => (
            <div key={title} className="flex gap-3">
              <Icon className="mt-0.5 size-5 shrink-0 text-ink-900" aria-hidden="true" strokeWidth={1.75} />
              <div>
                <p className="text-sm font-semibold leading-4 text-ink-900">{title}</p>
                <p className="mt-1 text-xs leading-5 text-ink-500">{body}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
