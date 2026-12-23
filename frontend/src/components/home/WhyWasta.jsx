/**
 * WHY WASTA — the network's guarantees, in the "unlock premium benefits"
 * pattern (docs/market-read-sharkninja.md). Their block sells the official
 * channel (genuine goods, returns, warranty). Ours sells what this network
 * actually proves: trade-proven sellers, tax-ready invoices, pay-direct
 * honesty, and free reading. Real claims, plain lines — no numbers invented.
 *
 * The four guarantees are numbered like a manifesto and hang over the
 * card's edge — the frameless house's badge language
 * (docs/frameless-home.md, reference 4): numbers live in circles that hang
 * half-off the card, never inside a box. This is editorial numbering of
 * principles, not a fake sequence of steps.
 */

const GUARANTEES = [
  {
    title: "Trade-proven sellers",
    body: "Ratings and confirmed trades from real deals, not paid badges.",
  },
  {
    title: "Tax-ready invoices",
    body: "Professional counters issue real invoices — PINs stay private.",
  },
  {
    title: "You pay direct. The proof stays.",
    body: "No one holds your money; every trade leaves a record you can show.",
  },
  {
    title: "Free to read, free to publish",
    body: "No paywalls on the network's knowledge. Ever.",
  },
];

export default function WhyWasta() {
  return (
    <section data-testid="why-wasta" aria-label="Why Wasta">
      <div className="rounded-card bg-surface-1 p-5 sm:p-6 shadow-sm">
        <p className="text-micro font-semibold uppercase tracking-[0.22em] text-ink-4">
          Why Wasta
        </p>
        <h2 className="mt-1.5 font-serif text-2xl leading-none text-ink-1">
          Shop the network, unlock the real benefits.
        </h2>
        <ol className="mt-3">
          {GUARANTEES.map(({ title, body }, index) => (
            <li
              key={title}
              className={`flex items-start gap-3 py-3 ${
                index > 0 ? "border-t border-edge-2/60" : ""
              }`}
            >
              {/* The hanging badge: half-off the card's edge on wide screens. */}
              <span
                aria-hidden="true"
                className="-ml-7 flex size-7 shrink-0 items-center justify-center rounded-full bg-ink-1 text-2xs font-bold tabular-nums text-white sm:-ml-10 sm:size-9 sm:text-xs"
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <div>
                <p className="text-sm font-semibold leading-4 text-ink-1">{title}</p>
                <p className="mt-1 text-xs leading-5 text-ink-3">{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
