import { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, Bell, Briefcase, Coins, MapPin, MessageCircle, Receipt, ShoppingBag,
} from "lucide-react";
import { RankMark } from "@/components/identity/Rank";
import { useReceiptStore } from "@/stores/receiptStore";
import { useAuthStore } from "@/stores/authStore";
import { receiptsAPI } from "@/lib/receiptsApi";

/**
 * LIVE ACTIVITY — what is moving right now, in one compact grid.
 *
 * The old home answered "what is happening?" with whole shelves. The desktop
 * answers it with status rows: real counts from real endpoints, one per thing
 * that can be waiting on you — nearby, messages, notifications, work, trades
 * and rewards. Every row is a link to the window or inbox that owns it; a row
 * with nothing behind it says 0 rather than hiding, because a desktop that
 * silently drops a category is a desktop you cannot trust.
 *
 * Nothing here invents a number. The vouchers figure is the wallet's own
 * state — fetched when there is a session to fetch it for, exactly as the old
 * receipt card did, and honest zero when there is nothing.
 *
 * The rank next-step banner sits above the grid: it is still the one thing to
 * do next, and it is live activity of the most personal kind.
 */
export default function LiveActivity({
  nearby = [],
  attention = null,
  taskData = null,
  deals = [],
  rank = null,
  waiting = 0,
}) {
  const counts = attention || { chats: 0, notifications: 0, waiting: 0 };
  const workCount = (taskData?.days || []).reduce(
    (sum, day) => sum + (day.available || 0),
    0,
  );

  // The wallet is the reward a scanned receipt buys. Read the store — and,
  // when there is a session, refresh it so Home can say "2 vouchers ready"
  // instead of describing a future feature.
  const token = useAuthStore((s) => s.token);
  const vouchers = useReceiptStore((s) => s.vouchers);
  const setVouchers = useReceiptStore((s) => s.setVouchers);
  useEffect(() => {
    if (!token) return;
    receiptsAPI
      .vouchers()
      .then(({ data }) => setVouchers(data.vouchers || []))
      .catch(() => {});
  }, [token, setVouchers]);
  const vouchersReady = (vouchers || []).filter((voucher) => voucher.status === "issued").length;

  const rows = [
    {
      key: "nearby",
      label: "Nearby right now",
      value: nearby.length,
      blurb: nearby[0]?.title || "Goods, services and events within reach",
      to: "/nearby",
      icon: MapPin,
      tint: "bg-tech-50 text-tech-700",
    },
    {
      key: "chats",
      label: "Messages",
      value: counts.chats || 0,
      blurb: counts.chats ? "Waiting for a reply from you" : "No conversations waiting",
      to: "/inbox",
      icon: MessageCircle,
      tint: "bg-electric-50 text-electric-700",
    },
    {
      key: "notifications",
      label: "Notifications",
      value: counts.notifications || 0,
      blurb: counts.notifications ? "What happened while you were away" : "All caught up",
      to: "/inbox/notifications",
      icon: Bell,
      tint: "bg-surface-2 text-ink-2",
    },
    {
      key: "work",
      label: "Work opportunities",
      value: workCount,
      blurb: workCount ? "Open tasks on the board" : "Nothing on the board right now",
      to: "/tasks",
      icon: Briefcase,
      tint: "bg-gold-50 text-gold-700",
    },
    {
      key: "trades",
      label: "Trades waiting",
      value: waiting || counts.waiting || 0,
      blurb: (waiting || counts.waiting)
        ? "Waiting on your confirmation"
        : "Nothing waiting on you",
      to: "/orders",
      icon: ShoppingBag,
      tint: "bg-brand-50 text-brand-800",
    },
    {
      key: "deals",
      label: "Live offers",
      value: deals.length,
      blurb: deals[0]?.title || deals[0]?.name || "Featured deals near you",
      to: "/offers",
      icon: Coins,
      tint: "bg-accent-50 text-accent-700",
    },
    {
      key: "rewards",
      label: "Vouchers ready",
      value: vouchersReady,
      blurb: vouchersReady
        ? "Show the six-character code at the counter"
        : "Points earned from scanned receipts",
      to: "/receipts#voucher-wallet",
      icon: Receipt,
      tint: "bg-gold-50 text-gold-700",
    },
  ];

  return (
    <section aria-labelledby="live-activity-heading" data-testid="live-activity" className="space-y-3">
      {/* The one thing to do next — same card the old home kept above the
          books, now in the activity band where "what is happening" lives. */}
      {rank && rank.level < 5 && rank.nextAction ? (
        <div className="relative overflow-hidden rounded-2xl bg-brand-600 p-4 text-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-micro font-bold uppercase tracking-[0.14em] text-white/75">
                Next step · level {rank.level} of 5
                <RankMark level={rank.level} className="[&>span]:bg-white/80" />
              </p>
              <p className="mt-1.5 text-sm font-extrabold leading-snug">{rank.nextAction.label}</p>
              <p className="mt-0.5 text-2xs leading-relaxed text-white/85">{rank.nextAction.detail}</p>
            </div>
            <Link
              to={rank.nextAction.to}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-2xs font-bold text-brand-800 transition-colors hover:bg-brand-50"
            >
              {rank.nextAction.label}
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : null}

      <div className="flex items-baseline justify-between gap-2">
        <h2
          id="live-activity-heading"
          className="text-micro font-bold uppercase tracking-[0.14em] text-ink-4"
        >
          Live activity
        </h2>
        <span className="text-2xs text-ink-4">Nearest first. Nothing here is paid placement.</span>
      </div>

      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {rows.map(({ key, label, value, blurb, to, icon: Icon, tint }) => (
          <li key={key}>
            <Link to={to} className="live-row h-full w-full" data-testid={`live-${key}`}>
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${tint}`}>
                <Icon size={16} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="text-xs font-extrabold text-ink-1">{label}</span>
                  <span
                    className={
                      value
                        ? "text-xs font-extrabold text-accent-700"
                        : "text-xs font-bold text-ink-4"
                    }
                  >
                    {value}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-2xs text-ink-3">{blurb}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
