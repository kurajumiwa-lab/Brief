import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Sparkles } from "lucide-react";
import OpportunityCard from "@/components/market/OpportunityCard";
import { marketOpportunitiesAPI } from "@/lib/api";

/**
 * TODAY'S BRIEFING — the market, personalised by why the person is here.
 *
 * The records are the same live seller quotes as before; what changes is the
 * framing. A shopper, a shop owner and an institution do not need the same
 * sentence above the same three cards. The data is never re-ranked or padded:
 * if the market has nothing, the empty state says so and offers the real next
 * action.
 */
const INTRO = {
  explore: "A short read of what is moving across the network right now.",
  offer: "Live quotes and buyer activity from the market you trade in.",
  represent: "Opportunities for your institution, your members and your area.",
};

const CAPABILITY_LINE = {
  sell_goods: "You sell goods",
  offer_services: "You offer services",
  rent_assets: "You rent out assets",
  licensed: "You hold a professional licence",
};

export default function MarketBriefing({ intent = null, capabilities = [] }) {
  const [state, setState] = useState({ status: "loading", items: [] });
  useEffect(() => {
    let active = true;
    marketOpportunitiesAPI.list({ limit: 3 }).then(({ data }) => {
      // A rewriting proxy can answer a JSON request with a 200 HTML page.
      // Report an unavailable feed, not an empty market or a broken Home.
      if (!active) return;
      const items = data?.items;
      setState(Array.isArray(items) && items.every((item) => item?.seller?.handle)
        ? { status: "ready", items } : { status: "error", items: [] });
    }).catch(() => { if (active) setState({ status: "error", items: [] }); });
    return () => { active = false; };
  }, []);

  const intro = INTRO[intent] || INTRO.explore;
  const because = capabilities
    .map((value) => CAPABILITY_LINE[value])
    .filter(Boolean)
    .slice(0, 2);

  return (
    <section className="space-y-3" aria-labelledby="market-brief-heading" data-testid="market-briefing">
      <div className="ds-section-head">
        <div>
          <p className="ds-eyebrow flex items-center gap-1.5">
            <Sparkles size={12} aria-hidden="true" />
            Your business world, updated
          </p>
          <h2 id="market-brief-heading" className="mt-1">Today&rsquo;s briefing</h2>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-ink-3">
            {intro}
            {because.length > 0 && (
              <span className="text-ink-4"> · {because.join(" · ")}</span>
            )}
          </p>
        </div>
        <Link to="/market-opportunities" className="ds-action shrink-0">
          Market watch
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </div>
      {state.status === "loading" && (
        <p className="rounded-2xl border border-edge-1 bg-surface-1 px-4 py-5 text-sm text-ink-3">
          Loading market watch…
        </p>
      )}
      {state.status === "error" && (
        <p className="rounded-2xl border border-edge-1 bg-surface-1 px-4 py-5 text-sm text-ink-3">
          Market watch is unavailable.{" "}
          <Link className="font-bold text-brand-700 underline" to="/market-opportunities">Try again</Link>.
        </p>
      )}
      {state.status === "ready" && !state.items.length && (
        <div className="rounded-2xl border border-dashed border-edge-2 bg-surface-1 p-4 text-sm text-ink-3">
          No recent opportunities yet.{" "}
          <Link className="font-bold text-brand-700" to="/market-opportunities">Publish a seller quote →</Link>
        </div>
      )}
      {state.items.map((item) => <OpportunityCard key={item.id} item={item} />)}
    </section>
  );
}