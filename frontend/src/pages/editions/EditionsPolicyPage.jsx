import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

/**
 * THE EDITORIAL & SPONSORSHIP POLICY.
 *
 * The binding trust distinction of the network, written where a reader can
 * find it and a publisher must accept it. This page is not decoration: it is
 * the rule the product enforces — every sponsored edition is labelled where
 * it is read, editorial is never for sale, and affiliate relationships are
 * disclosed. If a promise here changes, the product changes with it.
 */
export default function EditionsPolicyPage() {
  return (
    <div className="min-h-screen bg-surface-0 pb-16">
      <header className="border-b border-edge-1 bg-surface-1">
        <div className="mx-auto max-w-3xl px-4 pb-6 pt-6 sm:px-6">
          <Link to="/editions" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
            <ArrowLeft size={14} aria-hidden="true" /> Wasta Editions
          </Link>
          <h1 className="ds-display mt-3 text-2xl">Editorial &amp; sponsorship policy</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-3">
            Wasta Editions accepts sponsorship. Sponsorship helps pay for publishing,
            distribution and creator earnings, but it does not buy editorial conclusions.
          </p>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <section aria-label="The three-way distinction" className="py-6">
          <h2 className="ds-title text-lg">The distinction we hold</h2>
          <div className="mt-3 space-y-4">
            <div className="rounded-2xl border border-edge-1 p-4">
              <p className="text-micro font-bold uppercase tracking-[0.12em] text-brand-700 dark:text-brand-300">Editorial</p>
              <p className="mt-1 text-sm leading-relaxed text-ink-2">
                Independent voices and informed writing. Advertisers cannot purchase
                favourable conclusions. Where paid content appears alongside editorial
                material, both are clearly labelled.
              </p>
            </div>
            <div className="rounded-2xl border border-edge-1 p-4">
              <p className="text-micro font-bold uppercase tracking-[0.12em] text-gold-700 dark:text-gold-300">Sponsored content</p>
              <p className="mt-1 text-sm leading-relaxed text-ink-2">
                Paid partnerships. Every paid placement is clearly disclosed — labelled
                &ldquo;Sponsored · Paid partnership&rdquo; on the card, on the story and
                everywhere it is shared.
              </p>
            </div>
            <div className="rounded-2xl border border-edge-1 p-4">
              <p className="text-micro font-bold uppercase tracking-[0.12em] text-accent-700 dark:text-accent-300">Commercial recommendations</p>
              <p className="mt-1 text-sm leading-relaxed text-ink-2">
                Useful products, services and businesses we can stand behind. Where a
                recommendation carries an affiliate relationship or a commercial tie,
                that relationship is disclosed with the recommendation.
              </p>
            </div>
          </div>
        </section>

        <section aria-label="Free to read, free to publish" className="border-t border-edge-1 py-6">
          <h2 className="ds-title text-lg">Free to read. Free to publish.</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            Reading Wasta Editions is free and stays free. Publishing is free for writers,
            journalists, experts, entrepreneurs and local editors. The network earns from
            sponsored stories, disclosed product placement, brand partnerships, affiliate
            commerce, events, business leads and institutional advertising — not from
            putting readers outside the door.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            A publisher may choose to charge for a single piece of work — a special report,
            a piece of premium research — and keep most of what it earns. What Wasta will
            never do is become a platform where reading depends on a paywall.
          </p>
        </section>

        <section aria-label="Who publishes" className="border-t border-edge-1 py-6">
          <h2 className="ds-title text-lg">Who publishes here</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            Anybody can publish. Local editors build trusted publications and select
            contributors for them — the byline is never bought and the door is never
            closed to a new voice. A publication earns its trust by editing well and
            disclosing clearly, and by nothing else.
          </p>
        </section>

        <section aria-label="Discovery" className="border-t border-edge-1 py-6">
          <h2 className="ds-title text-lg">How stories are found</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            Editorial recommendations are never sold. The editor&rsquo;s pick is chosen by
            what readers actually read, not by what an advertiser paid for. Paid
            placement reaches audiences through labelled sponsorship — never through
            the editorial shelf.
          </p>
        </section>

        <section aria-label="Contact" className="border-t border-edge-1 py-6">
          <h2 className="ds-title text-lg">Questions</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            If something on Wasta Editions looks like editorial but has been paid for,
            tell us — that is a breach of this policy, and we will label it or remove it.
          </p>
          <Link to="/editions" className="ds-cta mt-4 inline-flex">
            Back to Wasta Editions
          </Link>
        </section>
      </div>
    </div>
  );
}
