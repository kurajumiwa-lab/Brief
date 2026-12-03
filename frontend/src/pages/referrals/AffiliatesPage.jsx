import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, BadgeCheck, Check, Copy, Link2, Share2, ShieldCheck, Users,
} from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import { referralAPI, apiError } from "@/lib/api";

/**
 * AFFILIATES — everyone can earn, and nobody is paid out of the seller's pocket.
 *
 * The owner's rule, stated on the page exactly as it is enforced on the server:
 *
 *   "Anyone can become an affiliate. An affiliate earns a share of WASTA'S OWN
 *    FEE — never a cut of the seller's price — and that share is always under
 *    50%."
 *
 * Two numbers make that concrete, because a percentage of an unnamed base is
 * how affiliate schemes usually hide their real economics:
 *
 *   the platform fee on a trade, and the affiliate's slice of *that*.
 *
 * There is no wallet here. The page shows what has been earned, what is
 * payable, and a reference box for each transfer the affiliate received —
 * because the platform never holds the money.
 */
function kes(value) {
  return `KSh ${new Intl.NumberFormat("en-KE").format(Number(value || 0))}`;
}

const STATUS = {
  payable: { label: "Payable", tone: "bg-gold-100 text-gold-800 dark:bg-gold-500/20 dark:text-gold-200" },
  paid: { label: "Paid", tone: "bg-brand-50 text-brand-800 dark:bg-brand-500/20 dark:text-brand-200" },
  void: { label: "Void", tone: "bg-surface-2 text-ink-3" },
};

export default function AffiliatesPage() {
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const [payoutNote, setPayoutNote] = useState("");
  const [payTarget, setPayTarget] = useState(null);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    try {
      const { data } = await referralAPI.affiliate();
      setState(data);
      setError("");
    } catch (err) {
      setError(apiError(err, "Your affiliate account could not be opened."));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const join = async () => {
    setBusy("join");
    try {
      await referralAPI.joinAffiliate({ payout_note: payoutNote || undefined });
      toast.success("You are an affiliate. Share your link.");
      setJoining(false);
      await load();
    } catch (err) {
      toast.error(apiError(err, "Could not join just now."));
    } finally {
      setBusy("");
    }
  };

  const leave = async () => {
    setBusy("leave");
    try {
      await referralAPI.leaveAffiliate();
      toast.success("New introductions stop. Nothing you earned is forfeited.");
      await load();
    } catch (err) {
      toast.error(apiError(err, "Could not stop just now."));
    } finally {
      setBusy("");
    }
  };

  const markPaid = async () => {
    setBusy("pay");
    try {
      await referralAPI.affiliateEarningPaid(payTarget.id, reference);
      toast.success("Transfer recorded.");
      setPayTarget(null);
      setReference("");
      await load();
    } catch (err) {
      toast.error(apiError(err, "Add the reference for the transfer."));
    } finally {
      setBusy("");
    }
  };

  const copy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1800);
    } catch {
      toast.error("Copy failed — select the link and copy it by hand.");
    }
  };

  if (!state && !error) return <PageSpinner label="Opening your affiliate account…" />;
  if (error) {
    return (
      <div className="mx-auto max-w-2xl p-4">
        <p role="alert" className="text-sm font-medium text-red-600">{error}</p>
        <Button className="mt-3" variant="secondary" onClick={load}>Try again</Button>
      </div>
    );
  }

  const shareUrl = state.path && typeof window !== "undefined"
    ? `${window.location.origin}${state.path}`
    : state.path;
  const shareBps = state.share_bps || 0;
  const exampleFee = 500;
  const exampleShare = Math.floor((exampleFee * shareBps) / 10_000);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-5 sm:px-6">
      <header className="space-y-2">
        <p className="text-micro font-bold uppercase tracking-[0.14em] text-ink-4">Affiliates</p>
        <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight text-ink-1 sm:text-3xl">
          {state.joined ? "Your affiliate link" : "Earn by introducing people"}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-ink-2">
          Anyone with an account can be an affiliate. You earn a share of{" "}
          <strong className="font-bold text-ink-1">Wasta&rsquo;s own fee</strong> — never a cut of
          the seller&rsquo;s price — and that share is capped below 50%.
        </p>
      </header>

      {/* The rule, with the arithmetic shown rather than described. */}
      <section
        className="rounded-2xl border border-edge-1 bg-surface-1 p-4 sm:p-5"
        data-testid="affiliate-terms"
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <p className="text-2xs font-bold uppercase tracking-wide text-ink-4">Your share</p>
            <p className="mt-1 font-mono text-2xl font-bold text-ink-1">{(shareBps / 100).toFixed(2)}%</p>
            <p className="text-2xs text-ink-3">of Wasta&rsquo;s fee · ceiling {state.max_share_bps / 100}%</p>
          </div>
          <div>
            <p className="text-2xs font-bold uppercase tracking-wide text-ink-4">On a {kes(exampleFee)} fee</p>
            <p className="mt-1 font-mono text-2xl font-bold text-brand-700 dark:text-brand-300">
              {kes(exampleShare)}
            </p>
            <p className="text-2xs text-ink-3">to you · Wasta keeps {kes(exampleFee - exampleShare)}</p>
          </div>
          <div>
            <p className="text-2xs font-bold uppercase tracking-wide text-ink-4">Seller receives</p>
            <p className="mt-1 font-mono text-2xl font-bold text-ink-1">The same</p>
            <p className="text-2xs text-ink-3">with or without you</p>
          </div>
        </div>
        <p className="mt-3 flex items-start gap-1.5 text-2xs leading-relaxed text-ink-3">
          <ShieldCheck size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          A share only exists once a verified receipt arrives. A code, a click or a screenshot earns nothing.
        </p>
      </section>

      {!state.joined ? (
        <section className="rounded-2xl border border-edge-1 bg-surface-1 p-4 sm:p-5">
          <h2 className="text-sm font-extrabold text-ink-1">Join</h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-3">
            No application, no audience needed. If you have an account, you can earn.
          </p>
          <Button className="mt-3" onClick={() => setJoining(true)}>Become an affiliate</Button>
        </section>
      ) : (
        <>
          <section
            className="rounded-2xl border border-edge-1 bg-surface-1 p-4 sm:p-5"
            data-testid="affiliate-share"
          >
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-ink-1">
              <Link2 size={15} aria-hidden="true" />
              Your link
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-xl bg-surface-2 px-3 py-2 text-xs font-semibold text-ink-1">
                {shareUrl}
              </code>
              <Button size="sm" variant="secondary" icon={copied === "link" ? Check : Copy}
                      onClick={() => copy(shareUrl, "link")}>
                {copied === "link" ? "Copied" : "Copy"}
              </Button>
              <a
                className="ds-cta-secondary ds-focus inline-flex min-h-9 items-center gap-1 px-3 text-xs"
                href={`https://wa.me/?text=${encodeURIComponent(`Join me on Wasta: ${shareUrl}`)}`}
                target="_blank"
                rel="noreferrer"
              >
                <Share2 size={13} aria-hidden="true" />
                WhatsApp
              </a>
            </div>
            <p className="mt-2 text-2xs text-ink-4">
              Code <span className="font-mono font-bold text-ink-2">{state.code}</span> · anyone can use it,
              including people outside Wasta.
            </p>
          </section>

          <section className="grid grid-cols-3 gap-3" data-testid="affiliate-summary">
            {[
              ["Earned", state.summary.earned_kes],
              ["Payable", state.summary.payable_kes],
              ["Paid", state.summary.paid_kes],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-edge-1 bg-surface-1 p-3">
                <p className="text-2xs font-bold uppercase tracking-wide text-ink-4">{label}</p>
                <p className="mt-1 font-mono text-lg font-bold text-ink-1">{kes(value)}</p>
              </div>
            ))}
          </section>

          <section className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-extrabold text-ink-1">Earnings</h2>
              <span className="text-2xs text-ink-4">
                {state.summary.converted} converted · {state.summary.pending} waiting on a receipt
              </span>
            </div>
            {state.earnings.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-edge-2 bg-surface-0 px-4 py-4">
                <p className="text-sm font-bold text-ink-1">Nothing earned yet</p>
                <p className="mt-1 max-w-md text-2xs leading-relaxed text-ink-3">
                  Share your link with someone who has not shopped here before. When their receipt is
                  verified, your share appears here with both halves of the split.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-edge-1 rounded-2xl border border-edge-1 bg-surface-1">
                {state.earnings.map((row) => {
                  const tone = STATUS[row.status] || STATUS.payable;
                  return (
                    <li key={row.id} className="flex flex-wrap items-center gap-3 p-3" data-testid="affiliate-earning">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-ink-1">{row.buyer.name}</p>
                        <p className="mt-0.5 text-2xs text-ink-4">
                          {kes(row.affiliate_kes)} of a {kes(row.platform_fee_kes)} fee ·{" "}
                          {(row.share_bps / 100).toFixed(2)}% · Wasta kept {kes(row.platform_kes)}
                        </p>
                        {row.paid_reference && (
                          <p className="mt-0.5 font-mono text-2xs text-ink-3">ref {row.paid_reference}</p>
                        )}
                      </div>
                      <span className={`rounded-full px-2 py-0.5 text-2xs font-bold ${tone.tone}`}>
                        {tone.label}
                      </span>
                      {row.status === "payable" && (
                        <Button size="xs" variant="secondary" onClick={() => setPayTarget(row)}>
                          Record transfer
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-edge-1 bg-surface-1 p-4">
            <h2 className="text-sm font-extrabold text-ink-1">How you are paid</h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-3">
              Wasta holds no money for you. When a share becomes payable, it is sent directly and you
              record the reference here — that is the record, not a request to withdraw.
            </p>
            {state.payout_note && (
              <p className="mt-2 text-2xs text-ink-4">Paid to: <span className="font-semibold text-ink-2">{state.payout_note}</span></p>
            )}
            <details className="mt-3">
              <summary className="cursor-pointer text-2xs font-bold text-ink-3">The four rules</summary>
              <ul className="mt-2 space-y-1 text-2xs leading-relaxed text-ink-3">
                {state.rules.map((rule) => <li key={rule}>· {rule}</li>)}
              </ul>
            </details>
            <button
              type="button"
              onClick={leave}
              disabled={busy === "leave"}
              className="mt-3 text-2xs font-semibold text-ink-4 underline hover:text-ink-2"
            >
              Stop being an affiliate
            </button>
          </section>
        </>
      )}

      <p className="flex items-center gap-1.5 text-2xs text-ink-4">
        <Users size={12} aria-hidden="true" />
        Looking for the merchant-funded bounty instead?{" "}
        <Link to="/referrals" className="font-bold text-brand-700 hover:underline dark:text-brand-300">
          Referral campaigns
          <ArrowRight size={11} className="ml-0.5 inline" aria-hidden="true" />
        </Link>
      </p>

      {joining && (
        <Modal
          open
          title="Become an affiliate"
          onClose={() => setJoining(false)}
          footer={
            <div className="flex w-full justify-end gap-2">
              <Button variant="secondary" onClick={() => setJoining(false)}>Cancel</Button>
              <Button onClick={join} disabled={busy === "join"}>
                {busy === "join" ? "Joining…" : "Join the programme"}
              </Button>
            </div>
          }
        >
          <p className="text-sm leading-relaxed text-ink-2">
            You will get a link and a code. Your share applies to Wasta&rsquo;s fee on the first
            verified purchase made by someone who has not shopped at that shop before.
          </p>
          <div className="mt-3">
            <Input
              label="Where should a transfer reach you? (optional)"
              value={payoutNote}
              onChange={(e) => setPayoutNote(e.target.value)}
              placeholder="M-Pesa 0712 000 111 or a till number"
              maxLength={120}
            />
          </div>
          <p className="mt-2 flex items-start gap-1.5 text-2xs leading-relaxed text-ink-3">
            <BadgeCheck size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
            This is a note for the record. Wasta never holds your money and cannot move it for you.
          </p>
        </Modal>
      )}

      {payTarget && (
        <Modal
          open
          title="Record the transfer"
          onClose={() => setPayTarget(null)}
          footer={
            <div className="flex w-full justify-end gap-2">
              <Button variant="secondary" onClick={() => setPayTarget(null)}>Cancel</Button>
              <Button onClick={markPaid} disabled={busy === "pay"}>
                {busy === "pay" ? "Saving…" : "Save reference"}
              </Button>
            </div>
          }
        >
          <p className="text-sm leading-relaxed text-ink-2">
            {kes(payTarget.affiliate_kes)} was sent to you. Enter the M-Pesa or bank reference so this
            row is auditable — a bare tick is a claim, not a record.
          </p>
          <div className="mt-3">
            <Input
              label="Transfer reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. SJK4LM9XYZ"
              maxLength={120}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
