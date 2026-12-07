import { useState } from "react";
import { Flag } from "lucide-react";
import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { toast } from "@/components/ui/Toast";
import { REPORT_REASONS } from "@/config/soko";
import { apiError } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";

/**
 * FLAG A LISTING.
 *
 * A flag is a request for a person to look, not a verdict: the listing stays
 * up until operations decide. One member may flag a listing once, and the
 * server says so rather than accepting a second flag.
 */
export default function ReportForm({ listing }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("misleading");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  if (sent) {
    return <p className="ds-meta">Thank you. Operations will look at this listing.</p>;
  }

  if (!open) {
    return (
      <Button size="sm" variant="ghost" icon={Flag} onClick={() => setOpen(true)}>
        Report this listing
      </Button>
    );
  }

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await sokoAPI.report(listing.reference, { reason, detail: detail.trim() });
      toast.success("Reported. Operations will look at it.");
      setSent(true);
    } catch (err) {
      setError(apiError(err, "The report could not be sent."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="ds-panel space-y-3 p-3">
      <Select
        label="Why?"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        options={REPORT_REASONS}
      />
      <Textarea
        label="Anything that helps (optional)"
        rows={2}
        maxLength={1000}
        value={detail}
        onChange={(e) => setDetail(e.target.value)}
      />
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="submit" loading={busy}>Send report</Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}
