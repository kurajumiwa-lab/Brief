import { useState } from "react";
import { Link } from "react-router-dom";
import { Banknote, Check, ClipboardCheck, ShieldAlert, Undo2, X } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { toast } from "@/components/ui/Toast";
import { LICENCE_STATUS, PAYMENT_STATUS, money } from "@/config/soko";
import { apiError } from "@/lib/api";
import { shortDate } from "@/lib/formatters";
import { sokoAPI } from "@/lib/sokoApi";

/**
 * ONE LICENCE, and the actions the viewer's own side may take on it.
 *
 * A licence is an agreement, so neither side can rewrite the other's part:
 * only the advertiser accepts or declines; only the artist says they were
 * paid; only the advertiser records what a campaign produced; and a licence
 * in force ends only when one side asks and the other confirms. The buttons
 * offered here are exactly the ones the server allows — there are no others
 * to hide.
 */
export default function LicenceCard({ licence, viewerId, onChanged }) {
  const [busy, setBusy] = useState("");
  const [reach, setReach] = useState(licence.results?.reach || "");
  const [summary, setSummary] = useState(licence.results?.summary || "");
  const [showResults, setShowResults] = useState(false);

  const role = licence.viewer_role;
  const status = LICENCE_STATUS[licence.status] || { label: licence.status, tone: "gray" };
  const payment = PAYMENT_STATUS[licence.payment_status] || { label: licence.payment_status, tone: "gray" };
  const askedByMe = licence.withdrawal_requested_by && licence.withdrawal_requested_by === viewerId;

  const run = async (what, action, done) => {
    setBusy(what);
    try {
      await action();
      toast.success(done);
      onChanged?.();
    } catch (err) {
      toast.error(apiError(err, "That could not be done."));
    } finally {
      setBusy("");
    }
  };

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={status.tone}>{status.label}</Badge>
        <Badge variant={payment.tone}>{payment.label}</Badge>
        {role && <span className="ds-meta">You are the {role}</span>}
      </div>

      <div className="space-y-1">
        <p className="text-sm font-semibold text-ink-1">
          {licence.listing ? (
            <Link to={`/l/${licence.listing.reference}`} className="underline">{licence.listing.title}</Link>
          ) : (
            "An advert that no longer exists"
          )}
        </p>
        <p className="ds-meta">
          Rate card:{" "}
          {licence.rate_card_listing ? (
            <Link to={`/l/${licence.rate_card_listing.reference}`} className="underline">
              {licence.rate_card_listing.title}
            </Link>
          ) : (
            "removed"
          )}
          {" · "}Artist: {licence.artist?.name} · Advertiser: {licence.advertiser?.name}
        </p>
        <p className="ds-meta">
          {shortDate(licence.duration_start)} to {shortDate(licence.duration_end)}
          {licence.fee_amount !== null && licence.fee_amount !== undefined
            ? ` · ${money(licence.fee_amount, licence.currency)}`
            : ""}
        </p>
        {licence.terms && <p className="text-xs text-ink-2">{licence.terms}</p>}
      </div>

      {licence.status === "withdrawal_requested" && (
        <p className="rounded-xl bg-surface-2 p-2 text-xs text-ink-2">
          {askedByMe
            ? "You asked to end this. It stays in force until the other side confirms."
            : "The other side asked to end this. It stays in force until you confirm."}
        </p>
      )}

      {licence.results && Object.keys(licence.results).length > 0 && (
        <p className="rounded-xl bg-surface-2 p-2 text-xs text-ink-2">
          <span className="font-semibold">What the advertiser says it produced: </span>
          {[licence.results.reach, licence.results.summary].filter(Boolean).join(" — ")}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {licence.status === "proposed" && role === "advertiser" && (
          <>
            <Button
              size="sm"
              icon={Check}
              loading={busy === "accept"}
              onClick={() => run("accept", () => sokoAPI.acceptLicence(licence.id), "The licence is in force.")}
            >
              Accept
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={X}
              loading={busy === "decline"}
              onClick={() => run("decline", () => sokoAPI.declineLicence(licence.id), "Declined.")}
            >
              Decline
            </Button>
          </>
        )}
        {licence.status === "proposed" && role === "artist" && (
          <Button
            size="sm"
            variant="secondary"
            icon={Undo2}
            loading={busy === "withdraw"}
            onClick={() => run("withdraw", () => sokoAPI.withdrawProposal(licence.id), "Proposal withdrawn.")}
          >
            Withdraw my proposal
          </Button>
        )}

        {licence.status === "active" && role === "artist" && licence.payment_status !== "paid" && (
          <Button
            size="sm"
            icon={Banknote}
            loading={busy === "paid"}
            onClick={() => run("paid", () => sokoAPI.recordPayment(licence.id, "paid"), "Marked paid.")}
          >
            I was paid
          </Button>
        )}
        {licence.status === "active" && licence.payment_status !== "disputed" && (
          <Button
            size="sm"
            variant="secondary"
            icon={ShieldAlert}
            loading={busy === "disputed"}
            onClick={() => run("disputed", () => sokoAPI.recordPayment(licence.id, "disputed"), "Marked in dispute.")}
          >
            Payment is in dispute
          </Button>
        )}
        {licence.status === "active" && (
          <Button
            size="sm"
            variant="ghost"
            icon={Undo2}
            loading={busy === "ask"}
            onClick={() => run("ask", () => sokoAPI.requestWithdrawal(licence.id), "The other side has been asked.")}
          >
            Ask to end it
          </Button>
        )}
        {licence.status === "withdrawal_requested" && !askedByMe && (
          <Button
            size="sm"
            icon={Check}
            loading={busy === "confirm"}
            onClick={() => run("confirm", () => sokoAPI.confirmWithdrawal(licence.id), "The licence has ended.")}
          >
            Confirm the end
          </Button>
        )}
        {licence.accepted_at && role === "advertiser" && (
          <Button size="sm" variant="ghost" icon={ClipboardCheck} onClick={() => setShowResults((v) => !v)}>
            {licence.results_recorded_at ? "Edit what it produced" : "Record what it produced"}
          </Button>
        )}
      </div>

      {showResults && role === "advertiser" && (
        <div className="ds-panel space-y-2 p-3">
          <Input
            label="Reach"
            value={reach}
            maxLength={120}
            placeholder="12,000 views on the band's post"
            onChange={(e) => setReach(e.target.value)}
          />
          <Textarea
            label="What happened"
            rows={2}
            maxLength={1000}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
          <Button
            size="sm"
            loading={busy === "results"}
            onClick={() =>
              run(
                "results",
                () => sokoAPI.recordResults(licence.id, { reach: reach.trim(), summary: summary.trim() }),
                "Recorded."
              )
            }
          >
            Save
          </Button>
        </div>
      )}
    </Card>
  );
}
