import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { campaignsAPI } from "@/lib/api";
import { formatKes } from "@/lib/receipts";
import { useChatStore } from "@/stores/chatStore";
import { PLATFORMS } from "@/pages/creators/profileFields";

export const statusLabel = (s) => s?.replaceAll("_", " ");
const pending = (s) => s === "submitted" || s === "needs_revision";

function QuoteForm({ campaign, original, enabled, busy, run }) {
  const [message, setMessage] = useState(original?.message || "");
  const [price, setPrice] = useState(original?.price_kes ?? "");
  const [attach, setAttach] = useState(!!original?.rate_card_url);
  const bookable = Boolean(enabled && campaign.deadline && campaign.requirements?.deliverables);
  return <form className="space-y-3" onSubmit={(e) => {
    e.preventDefault();
    const body = { message, price_kes: Number(price), ...(enabled ? { booking_consent: bookable, attach_rate_card: attach } : {}) };
    run(() => original ? campaignsAPI.revise(campaign.id, original.id, { ...body, version: original.version }) : campaignsAPI.offer(campaign.id, body));
  }}><h3 className="font-semibold">{original ? "Revise your proposal" : "Send a private offer"}</h3>
    <Textarea label="Proposal and deliverables" placeholder="Why are you a fit? Include the scope, usage rights and timing you can commit to." required maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
    <Input label="Your price (KES)" type="number" min="1" max="100000000" step="1" required value={price} onChange={(e) => setPrice(e.target.value)} />
    {enabled && <><label className="flex gap-2 text-sm"><input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />Attach my published rate card</label>
      <p className="text-xs text-ink-3">{bookable ? "By submitting, you offer this scope and quote for the campaign’s deliverables and deadline. The brand can confirm a booking at these terms. No payment is collected." : "This legacy brief has no agreed delivery deadline. Selecting an offer will not create a booking."}</p></>}
    <Button type="submit" disabled={busy}>{original ? "Submit revised proposal" : "Send offer"}</Button></form>;
}

function Review({ item, campaign, busy, run }) {
  const [feedback, setFeedback] = useState("");
  const book = () => {
    if (window.confirm(`Book ${item.vendor.name} for ${formatKes(item.price_kes)} on the displayed terms? This closes the campaign. No payment will be made.`)) {
      run(() => campaignsAPI.review(campaign.id, item.id, "book", { version: item.version }));
    }
  };
  return <div className="space-y-2">
    {item.status === "submitted" && (item.booking_consent ? <>
      <Button size="sm" disabled={busy} onClick={book}>Accept &amp; confirm booking</Button>
      <details><summary className="text-xs font-semibold cursor-pointer">Request a revised proposal</summary>
        <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); run(() => campaignsAPI.review(campaign.id, item.id, "request-revision", { version: item.version, note: feedback })); }}>
          <Textarea label="What should change?" required maxLength={2000} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          <Button size="sm" type="submit" disabled={busy} variant="secondary">Send revision request</Button></form></details>
    </> : <Button size="sm" disabled={busy} onClick={() => { if (window.confirm("Select this offer and close the campaign? This offer is selection only, not a booking.")) run(() => campaignsAPI.action(campaign.id, item.id, "accept")); }}>Select offer</Button>)}
    {campaign.open_for_proposals && pending(item.status) && <Button variant="ghost" size="sm" disabled={busy} onClick={() => {
      if (window.confirm("Reject this proposal?")) run(() => campaignsAPI.action(campaign.id, item.id, "reject"));
    }}>Reject proposal</Button>}
  </div>;
}

export default function CampaignDetail({ data, enabled, target, run, busy }) {
  const { campaign: c, offers, booking, invited_handles: invited = [] } = data;
  const r = c.requirements || {};
  const open = c.open_for_proposals ?? c.status === "open";
  const navigate = useNavigate();
  const openDirect = useChatStore((s) => s.openDirect);
  const filters = new URLSearchParams({ campaign: c.id, max_price: String(c.budget_kes) });
  return <Card className="space-y-4" aria-label="Campaign details">
    <header><p className="text-xs font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-300">{c.is_owner ? "Your campaign" : "Campaign brief"} · {c.status}</p>
      <h2 className="text-xl font-bold">{c.title}</h2><p className="text-sm text-ink-3">{c.location} · Budget {formatKes(c.budget_kes)}{c.deadline ? ` · Due ${c.deadline}` : ""}</p>
      <p className="text-xs mt-1">Posted by <Link className="underline" to={`/p/${encodeURIComponent(c.owner.handle)}`}>{c.owner.name}</Link></p></header>
    <p className="whitespace-pre-line text-sm">{c.brief}</p>
    {r.product && <dl className="grid gap-2 text-sm sm:grid-cols-2">{[["Objective", r.objective], ["Product or service", r.product], ["Target audience", r.audience], ["Deliverables", r.deliverables], ["Platforms", r.platforms?.map((p) => PLATFORMS[p]).join(", ")], ["Creator niches", r.niches?.join(", ")]].map(([label, value]) => value && <div key={label}><dt className="font-semibold">{label}</dt><dd className="whitespace-pre-line">{value}</dd></div>)}</dl>}
    {c.status === "open" && !open && <p className="text-sm">The campaign deadline has passed.</p>}
    {enabled && c.is_owner && open && <div className="space-y-2 rounded-xl border border-edge-1 p-3"><h3 className="font-bold">Direct invitations</h3>
      <Link className="text-sm underline" to={`/creators?${filters}`}>Find creators for this brief</Link>
      {invited.length > 0 && <p className="text-xs text-ink-3">Invited: {invited.map((v) => `@${v}`).join(", ")}</p>}
      {target && !invited.includes(target) && <div><Button size="sm" disabled={busy} onClick={() => run(() => campaignsAPI.invite(c.id, target))}>Invite @{target} to this campaign</Button></div>}
    </div>}
    {!c.is_owner && invited.length > 0 && <p className="text-sm font-semibold text-brand-700 dark:text-brand-300">The brand invited you to apply.</p>}
    {c.is_owner && <h3 className="font-bold">Private proposals</h3>}
    {c.is_owner && !offers.length && <p className="text-sm text-ink-3">No proposals yet.</p>}
    {offers.map((item) => <div key={item.id} className="rounded-xl border border-edge-1 p-3 space-y-2 text-sm">
      <p className="font-semibold">{c.is_owner ? item.vendor.name : "Your proposal"} · {formatKes(item.price_kes)} · {statusLabel(item.status)}</p>
      {(item.rate_card_url || !enabled) && <Link className="underline" to={item.rate_card_url || `/rate-card/${encodeURIComponent(item.vendor.handle)}`}>View rate card</Link>}
      <p className="whitespace-pre-line">{item.message}</p>
      {item.revision_note && <p className="whitespace-pre-line"><strong>Brand feedback:</strong> {item.revision_note}</p>}
      <Button size="xs" variant="secondary" disabled={busy} onClick={() => run(async () => navigate(`/chat?room=${await openDirect(c.is_owner ? item.vendor.id : c.owner.id)}`), false)}>Message {c.is_owner ? "creator" : "brand"}</Button>
      {open && c.is_owner && pending(item.status) && <Review item={item} campaign={c} busy={busy} run={run} />}
      {open && !c.is_owner && pending(item.status) && <Button size="xs" variant="ghost" disabled={busy} onClick={() => run(() => campaignsAPI.action(c.id, item.id, "withdraw"))}>Withdraw offer</Button>}
      {open && !c.is_owner && item.status === "needs_revision" && <QuoteForm campaign={c} original={item} enabled={enabled} busy={busy} run={run} />}
    </div>)}
    {open && !c.is_owner && !offers.length && <QuoteForm campaign={c} enabled={enabled} busy={busy} run={run} />}
    {booking && <section className="rounded-xl bg-surface-2 p-4 space-y-1 text-sm"><h3 className="font-bold">Booking confirmed · {formatKes(booking.price_kes)}</h3>
      <p className="whitespace-pre-line">Agreed scope: {booking.scope}</p><p className="whitespace-pre-line">Deliverables: {booking.deliverables}</p>
      {booking.deadline && <p>Deadline: {booking.deadline}</p>}<p className="text-xs text-ink-3 break-all">Booking {booking.id} · {booking.confirmed_at.slice(0, 10)} · Payment arranged directly.</p></section>}
    {c.is_owner && c.status === "open" && <Button variant="secondary" size="sm" disabled={busy} onClick={() => { if (window.confirm("Close this campaign without selecting a proposal?")) run(() => campaignsAPI.close(c.id)); }}>Close campaign</Button>}
  </Card>;
}
