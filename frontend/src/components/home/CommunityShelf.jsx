import { Link } from "react-router-dom";
import { ArrowUpRight, MessageSquare, Users } from "lucide-react";
import { relativeTime } from "@/lib/formatters";

/**
 * COMMUNITY ACTIVITY — the neighbourhood talking to itself.
 *
 * The review wanted community to be a *distinct section* on Home, not a
 * footnote under the market and not a second copy of the trade feed. The
 * difference is what is in it:
 *
 *   nearby trade   things you can buy, hire or join (listing, service,
 *                  rental, available)
 *   dated rounds   things that happen at a time (scheduled, event)
 *   COMMUNITY      things people say and ask (post, community, wanted,
 *                  opportunity) — a notice, a question, a request for a
 *                  hand, a neighbourhood group
 *
 * Every card is a real record from the same feed Home already loaded, so
 * this section costs no extra request. A card shows what was said, who
 * said it and when — never a number the record does not carry.
 *
 * The shelf is wrapped in a horizontal snap carousel (2027-01-01): the
 * notices sit side by side with the next one peeking, in the same rhythm
 * as the events shelf and the condensed reads, instead of a vertical
 * stack of rows.
 *
 * When the neighbourhood has said nothing, the section does not ship. An
 * empty rail is furniture; a silence with a heading on it is worse.
 */

const KIND_LABEL = {
  post: "Notice",
  community: "Group",
  wanted: "Request",
  opportunity: "Opportunity",
  collection: "Collection",
};

/**
 * `embedded` drops the heading and the surrounding section: the "Around you"
 * shelf owns one heading for everything inside it, which is the review's rule
 * against several titles competing on one screen.
 */
export default function CommunityShelf({
  items = [],
  to = "/regions?filter=rounds",
  embedded = false,
  limit = null,
}) {
  if (!items.length) return null;
  const rows = limit ? items.slice(0, limit) : items;

  const list = (
    <ul className="-mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 pb-2 no-scrollbar sm:-mx-1 sm:px-1">
      {rows.map((item) => {
        const label = KIND_LABEL[item.kind] || "From the neighbourhood";
        const time = item.created_at ? relativeTime(item.created_at) : null;
        const replies = item.counts?.reply ?? item.counts?.responses ?? null;
        return (
          <li key={`${item.kind}:${item.id}`} className="w-56 shrink-0 snap-start sm:w-64">
            <Link
              to={item.to || "#"}
              data-testid="community-row"
              className="ds-focus flex h-full flex-col gap-2 rounded-2xl border border-edge-1 bg-surface-1 p-3.5 shadow-sm transition-colors hover:border-brand-500"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-3">
                {item.kind === "community" ? (
                  <Users size={15} aria-hidden="true" />
                ) : (
                  <MessageSquare size={15} aria-hidden="true" />
                )}
              </span>
              <span className="line-clamp-2 text-sm font-semibold leading-snug text-ink-1">
                {item.title || item.summary || label}
              </span>
              <span className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1 text-2xs text-ink-4">
                <span className="font-semibold text-ink-3">{label}</span>
                {item.location && <span className="truncate">{item.location}</span>}
                {time && <span>{time}</span>}
                {replies != null && (
                  <span className="tabular-nums">
                    {replies} {replies === 1 ? "reply" : "replies"}
                  </span>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  if (embedded) {
    return <div data-testid="community-shelf" aria-label="Around the neighbourhood">{list}</div>;
  }

  return (
    <section aria-labelledby="community-heading" data-testid="community-shelf" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="community-heading" className="ds-title">
          Around the neighbourhood
        </h2>
        <Link to={to} className="ds-action">
          See all
          <ArrowUpRight size={13} aria-hidden="true" />
        </Link>
      </div>

      {list}
    </section>
  );
}
