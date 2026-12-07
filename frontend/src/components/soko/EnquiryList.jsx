import { useState } from "react";
import { CheckCircle2, Reply, XCircle } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Textarea from "@/components/ui/Textarea";
import { toast } from "@/components/ui/Toast";
import { ENQUIRY_STATUS } from "@/config/soko";
import { apiError } from "@/lib/api";
import { relativeTime } from "@/lib/formatters";
import { sokoAPI } from "@/lib/sokoApi";

function EnquiryRow({ enquiry, owner, onChanged }) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState("");
  const state = ENQUIRY_STATUS[enquiry.status] || ENQUIRY_STATUS.open;

  const run = async (what, action) => {
    setBusy(what);
    try {
      await action();
      onChanged?.();
    } catch (err) {
      toast.error(apiError(err, "That could not be done."));
    } finally {
      setBusy("");
    }
  };

  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={state.tone}>{state.label}</Badge>
        <span className="ds-meta">
          {enquiry.member?.name || "A member"}
          {enquiry.member?.handle ? ` · @${enquiry.member.handle}` : ""} · {relativeTime(enquiry.created_at)}
        </span>
      </div>
      <p className="text-sm text-ink-1">{enquiry.message}</p>
      {enquiry.quantity_requested ? (
        <p className="ds-meta">Asked for {enquiry.quantity_requested}</p>
      ) : null}
      {(enquiry.contact_phone || enquiry.contact_email) && (
        <p className="ds-meta">
          Contact, with consent: {[enquiry.contact_phone, enquiry.contact_email].filter(Boolean).join(" · ")}
        </p>
      )}
      {enquiry.owner_reply && (
        <p className="rounded-xl bg-surface-2 p-2 text-xs text-ink-2">
          <span className="font-semibold">Answer: </span>
          {enquiry.owner_reply}
        </p>
      )}

      {owner && enquiry.status !== "closed" && enquiry.status !== "converted" && (
        <div className="space-y-2">
          <Textarea
            label="Answer"
            rows={2}
            maxLength={2000}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              icon={Reply}
              loading={busy === "respond"}
              disabled={!reply.trim()}
              onClick={() => run("respond", () => sokoAPI.respond(enquiry.id, reply.trim()))}
            >
              Send answer
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={CheckCircle2}
              loading={busy === "convert"}
              onClick={() => run("convert", () => sokoAPI.convert(enquiry.id))}
            >
              Mark as a sale
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={XCircle}
              loading={busy === "close"}
              onClick={() => run("close", () => sokoAPI.close(enquiry.id))}
            >
              Close
            </Button>
          </div>
        </div>
      )}
      {!owner && enquiry.status !== "closed" && (
        <Button
          size="sm"
          variant="ghost"
          icon={XCircle}
          loading={busy === "close"}
          onClick={() => run("close", () => sokoAPI.close(enquiry.id))}
        >
          Close this question
        </Button>
      )}
    </li>
  );
}

/**
 * The questions on a listing, or a member's own questions.
 *
 * The owner answers and says when a question became a sale. Either side can
 * close one. Contact details are shown only because the server sends them
 * only to these two people.
 */
export default function EnquiryList({ enquiries = [], owner = false, onChanged, emptyText }) {
  if (!enquiries.length) {
    return <p className="ds-meta">{emptyText || "No questions yet."}</p>;
  }
  return (
    <Card padding="px-4 py-1">
      <ul className="divide-y divide-edge-1">
        {enquiries.map((enquiry) => (
          <EnquiryRow key={enquiry.id} enquiry={enquiry} owner={owner} onChanged={onChanged} />
        ))}
      </ul>
    </Card>
  );
}
