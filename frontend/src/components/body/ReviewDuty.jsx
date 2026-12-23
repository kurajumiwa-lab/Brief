import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select";
import Input from "@/components/ui/Input";
import { toast } from "@/components/ui/Toast";
import { bodyAPI, apiError } from "@/lib/api";

const REASONS = [
  { value: "non_payment", label: "Did not pay" },
  { value: "no_show", label: "Never showed up" },
  { value: "abuse", label: "Abuse" },
  { value: "fraud_concern", label: "Fraud concern" },
  { value: "other", label: "Something else" },
];

/**
 * THE DNA REVIEW-DUTY PROMPT INSIDE THE TRADE COMPLETION FLOW
 * (docs/physiology-map.md, "what grows next"). The helix answers who writes
 * next: a great customer review relieves the vendor's reciprocal strand —
 * no duty, no nagging, at most one optional draft. The vendor keeps exactly
 * one loud button instead: raise an alarm about a customer. An alarm is an
 * immune record for the trust desk — append-only, reasoned — and never
 * touches a public score.
 */
export default function ReviewDuty({ customerVendorId }) {
  const [duty, setDuty] = useState(null);
  const [failed, setFailed] = useState(false);
  const [alarming, setAlarming] = useState(false);
  const [reason, setReason] = useState("non_payment");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [raised, setRaised] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await bodyAPI?.reviewDuty?.();
        if (live) setDuty(res?.data || null);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
  }, []);

  const raise = async (event) => {
    event.preventDefault();
    if (!customerVendorId) return;
    setBusy(true);
    try {
      await bodyAPI.raiseAlarm({
        subject_vendor_id: customerVendorId,
        reason_key: reason,
        detail: detail || undefined,
      });
      setRaised(true);
      setAlarming(false);
      toast.success("Recorded with the trust desk — it never touches a public score");
    } catch (err) {
      toast.error(apiError(err, "The alarm was not recorded"));
    } finally {
      setBusy(false);
    }
  };

  if (failed || !duty) return null;

  return (
    <section data-testid="review-duty" aria-labelledby="review-duty-heading" className="rounded-2xl border border-edge-1 bg-surface-1 p-4 sm:p-5">
      <h2 id="review-duty-heading" className="text-sm font-bold text-ink-1">The review helix</h2>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-2" data-testid="review-duty-reason">{duty.reason}</p>
      {duty.duty === "relieved" && (
        <p className="mt-1 text-2xs font-semibold text-brand-700 dark:text-brand-300">No duty on you here — the choice is yours.</p>
      )}

      {raised ? (
        <p className="mt-3 flex items-start gap-1.5 text-2xs text-ink-3" data-testid="review-duty-raised">
          <ShieldAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
          The alarm is on the immune record. The trust desk reads it; no public score moves.
        </p>
      ) : alarming ? (
        <form onSubmit={raise} className="mt-3 space-y-2">
          <Select label="What happened?" value={reason} onChange={(e) => setReason(e.target.value)} options={REASONS} />
          <Input label="Detail (optional)" value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="What the trust desk should know" />
          <div className="flex gap-2">
            <Button size="xs" type="submit" loading={busy}>Record the alarm</Button>
            <Button size="xs" variant="ghost" type="button" onClick={() => setAlarming(false)}>Never mind</Button>
          </div>
        </form>
      ) : (
        <Button size="xs" variant="outline" className="mt-3" icon={ShieldAlert} onClick={() => setAlarming(true)}>
          Raise an alarm about this customer
        </Button>
      )}
    </section>
  );
}
