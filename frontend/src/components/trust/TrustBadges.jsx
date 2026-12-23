import {
  BadgeCheck, Clock3, MessageCircle, ShieldCheck, Star, TrendingUp,
} from "lucide-react";
import { rankByKey } from "@/config/identity";
import { ownerRank } from "@/lib/standing";
import { cn } from "@/lib/utils";

/**
 * TRUST THAT IS A RECORD, NOT A DECORATION.
 *
 * The design review asked for verified sellers, ratings, response rate, member
 * since and verified businesses on a listing. Five badges that appear on
 * everything are five badges that mean nothing — and when this was written,
 * two of them (a rating and a response rate) did not exist in this product.
 * The rating graduated: published shop reviews now feed the owner record, so
 * it is shown below. The response rate still does not exist, so it is still
 * only a declared gap.
 *
 * So this module does two things:
 *
 *   1. It names which signals WASTA CAN HONESTLY SHOW TODAY. Each one is read
 *      off the record the feed already carries:
 *
 *        verified business  owner.claim_status === "verified"
 *        verified standing  owner.is_verified === true
 *        contact confirmed  owner.phone_verified_at / owner.email_verified_at
 *                           (the feed collapses these into contact_exposed,
 *                           which is a boolean — see `contactConfirmed`)
 *        trades on record    owner.movements_completed +
 *                           owner.confirmed_trade_proofs
 *        rating              owner.rating_avg + owner.rating_count, from
 *                           published shop reviews (members and till-code
 *                           customers alike) — silent when the count is zero
 *        member since        owner.created_at
 *
 *   2. It keeps the ones that DO NOT EXIST as declared gaps (`TRUST_GAPS`),
 *      so a screen cannot quietly invent a response rate. The rating did not
 *      stay a gap: the backend now returns `owner.rating_avg` /
 *      `owner.rating_count` from published reviews, and it is declared below —
 *      here and nowhere else. The listing page's review breakdown shows the
 *      same published rows as a histogram; bars and average can never
 *      disagree.
 *
 * The level a shop has is always `ownerRank()` — the real ladder — so a Level 1
 * trader is never painted like a Level 5 one.
 */

/** Signals a card may show, in the order they earn attention. */
export const TRUST_SIGNALS = ["verified_business", "verified_standing", "contact_confirmed"];

/** Signals the product does not have yet. Listed so no screen invents them. */
export const TRUST_GAPS = {
  response_rate: "No reply-time is recorded per seller, so no response rate is shown.",
  reviews: "Reviews are kept per shop, not per listing — the listing page shows the shop's own breakdown, never a listing-level count.",
};

const iconFor = (key) => ({
  verified_business: ShieldCheck,
  verified_standing: BadgeCheck,
  contact_confirmed: MessageCircle,
  trades: TrendingUp,
  rating_average: Star,
  member_since: Clock3,
}[key]);

/** Has this owner confirmed at least one way for a buyer to reach them? */
export const contactConfirmed = (owner) =>
  Boolean(owner?.contact_exposed || owner?.phone_verified_at || owner?.email_verified_at);

/**
 * Is this owner a business whose claim an institution has actually confirmed?
 *
 * `claim_status` is the institutional claim, and only "verified" counts —
 * "pending" and "rejected" are not verdicts a card may paint. `is_verified` is
 * a different fact (the account's own verified standing), so it is a separate
 * signal rather than a second route to this one.
 */
export const verifiedBusiness = (owner) => owner?.claim_status === "verified";

/**
 * Everything true about this owner, as a list. `[]` is a valid answer and is
 * what a brand-new seller gets — never a placeholder badge.
 */
export function trustFacts(owner) {
  if (!owner) return [];
  const trades = Number(owner.movements_completed || 0) + Number(owner.confirmed_trade_proofs || 0);
  const facts = [];
  if (verifiedBusiness(owner)) {
    facts.push({ key: "verified_business", label: "Verified business" });
  } else if (owner.is_verified === true) {
    // One verification line, not two: the strongest true one.
    facts.push({ key: "verified_standing", label: "Verified seller" });
  }
  if (trades > 0) facts.push({ key: "trades", label: `${trades} trade${trades === 1 ? "" : "s"} on record`, value: trades });
  // The rating is a record too: published reviews, counted, never inflated.
  // A shop with none says nothing rather than "0 reviews".
  const ratingCount = Number(owner.rating_count || 0);
  if (ratingCount > 0 && owner.rating_avg != null) {
    facts.push({
      key: "rating_average",
      label: `${Number(owner.rating_avg).toFixed(1)} · ${ratingCount} review${ratingCount === 1 ? "" : "s"}`,
      value: Number(owner.rating_avg),
    });
  }
  if (contactConfirmed(owner)) facts.push({ key: "contact_confirmed", label: "Contact confirmed" });
  // `created_at` is a date the account actually has; "member since" is derived
  // from it and never guessed when it is missing.
  const joined = memberSince(owner);
  if (joined) facts.push({ key: "member_since", label: `On Wasta since ${joined}` });
  return facts;
}

/** "Feb 2024", from the account's own creation date, or null. */
export function memberSince(owner) {
  const raw = owner?.created_at || owner?.joined_at;
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}

/**
 * The one badge a card shows, and it is the strongest true one.
 *
 * A card is a scan, not a dossier: three chips in a row are read as texture.
 * The full list belongs on the listing page (see `TrustFacts`).
 */
export function TrustSignal({ owner, className }) {
  const rank = ownerRank(owner);
  const business = verifiedBusiness(owner);
  const standing = owner?.is_verified === true;
  const confirmed = contactConfirmed(owner);
  const trades = Number(owner?.movements_completed || 0) + Number(owner?.confirmed_trade_proofs || 0);

  let key = null;
  let label = "";
  if (business) {
    key = "verified_business";
    label = "Verified business";
  } else if (standing) {
    key = "verified_standing";
    label = "Verified seller";
  } else if (trades > 0) {
    key = "trades";
    label = `${rank.label} · ${trades} trade${trades === 1 ? "" : "s"}`;
  } else if (confirmed) {
    key = "contact_confirmed";
    label = `${rank.label} · contact confirmed`;
  }

  if (!key) {
    // A seller with a page but nothing proven yet says exactly that. Silence
    // would read as an omission; a green tick would read as a lie.
    return (
      <span
        data-testid="trust-signal"
        data-signal="none"
        className={cn("inline-flex min-w-0 items-center gap-1 text-2xs font-semibold text-ink-4", className)}
      >
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-4" aria-hidden="true" />
        <span className="truncate">New on Wasta</span>
      </span>
    );
  }

  const Icon = iconFor(key);
  return (
    <span
      data-testid="trust-signal"
      data-signal={key}
      title={label}
      className={cn(
        "inline-flex min-w-0 items-center gap-1 text-2xs font-semibold",
        key === "verified_business" || key === "verified_standing"
          ? "text-brand-700 dark:text-brand-300"
          : "text-ink-3",
        className,
      )}
    >
      <Icon size={11} aria-hidden="true" className="shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  );
}

/**
 * The full, honest list — for a listing page or a seller panel, where there is
 * room to explain each line. Renders nothing at all when there is nothing true
 * to say, and never a rating it cannot back.
 */
export function TrustFacts({ owner, className }) {
  const facts = trustFacts(owner);
  if (!facts.length) return null;
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5", className)} aria-label="Trust signals">
      {facts.map((fact) => {
        const Icon = iconFor(fact.key) || Star;
        return (
          <li
            key={fact.key}
            data-testid="trust-fact"
            data-signal={fact.key}
            className="inline-flex items-center gap-1 text-2xs font-semibold text-ink-3"
          >
            <Icon size={12} aria-hidden="true" className="text-brand-700 dark:text-brand-300" />
            {fact.label}
          </li>
        );
      })}
    </ul>
  );
}

/** The level, as the ladder names it — "Trading", not "Lvl 3". */
export const rankLabel = (owner) => {
  const rank = ownerRank(owner);
  return rankByKey(rank.key).label;
};
