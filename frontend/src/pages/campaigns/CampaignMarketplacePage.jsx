import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Search } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { campaignsAPI, apiError } from "@/lib/api";
import { formatKes } from "@/lib/receipts";
import CampaignForm from "./CampaignForm";
import CampaignDetail, { statusLabel } from "./CampaignDetail";

export default function CampaignMarketplacePage() {
  const [params, setParams] = useSearchParams();
  const currentId = params.get("campaign");
  const target = params.get("invite");
  const [campaigns, setCampaigns] = useState([]);
  const [mine, setMine] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [offset, setOffset] = useState(null);
  const [selected, setSelected] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const detailRef = useRef(null);
  useEffect(() => {
    let live = true;
    async function load() {
      const [browse, sent] = await Promise.all([campaignsAPI.browse(), campaignsAPI.myOffers()]);
      if (!live) return;
      const ready = browse.data.creator_services === true;
      setCampaigns(browse.data.items); setOffset(browse.data.next_offset); setMine(sent.data.items); setEnabled(ready); setLoaded(true);
      if (ready) {
        const response = await campaignsAPI.myInvitations();
        if (live) setInvitations(response.data.items);
      }
    }
    load().catch((e) => live && setError(apiError(e, "Could not load campaigns"))).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [refresh]);
  useEffect(() => {
    let live = true; setSelected(null);
    if (currentId) campaignsAPI.detail(currentId).then(({ data }) => { if (live) setSelected(data); })
      .catch((e) => live && setError(apiError(e, "Could not load this campaign")));
    return () => { live = false; };
  }, [currentId, refresh]);
  useEffect(() => { if (selected) detailRef.current?.focus(); }, [selected]);
  function show(id) { setError(""); const next = new URLSearchParams(params); next.set("campaign", id); setParams(next); }
  async function run(action, reload = true) {
    if (busy) return false;
    setBusy(true); setError("");
    try { await action(); if (reload) setRefresh((v) => v + 1); return true; }
    catch (e) { setError(apiError(e, "Action could not be confirmed. Reload to check the latest state.")); return false; }
    finally { setBusy(false); }
  }
  return <main className="mx-auto max-w-3xl space-y-4">
    <header className="space-y-2"><Link className="text-xs font-semibold text-brand-700 underline dark:text-brand-300" to="/creator-hub">Creator Hub · my rate card</Link>
      <h1 className="text-2xl font-bold tracking-tight">Brand Campaigns</h1>
      <p className="text-sm text-ink-3">Hire a creator for a campaign, or propose your services. No event or stock listing needed. Payments are agreed directly.</p>
      {enabled && <Button as={Link} to="/creators" size="sm" icon={Search} variant="secondary">Discover creators</Button>}</header>
    {target && enabled && <p className="rounded-xl bg-surface-2 p-3 text-sm">To invite <strong>@{target}</strong>, open one of your campaigns or post a new one. Nothing is sent until you choose Invite.</p>}
    {error && <p role="alert" className="text-sm text-ink-1 rounded-lg border border-edge-2 p-3">{error} <Button size="xs" variant="secondary" onClick={() => { setError(""); setRefresh((v) => v + 1); }}>Refresh</Button></p>}
    {invitations.length > 0 && <Card><h2 className="font-bold">Your campaign invitations</h2><ul>{invitations.map((c) => <li key={c.id}><button className="text-sm underline" onClick={() => show(c.id)}>{c.title}</button> · {c.owner.name}</li>)}</ul></Card>}
    {selected && selected.campaign.id === currentId && <div ref={detailRef} tabIndex={-1}><CampaignDetail key={currentId} data={selected} enabled={enabled} target={target} busy={busy} run={run} /></div>}
    <Card className="space-y-3"><h2 className="text-lg font-bold">Campaign board</h2>{loading ? <p role="status">Loading campaigns…</p> : campaigns.length === 0 ? <p className="text-sm">No campaigns to show.</p> :
      <ul className="divide-y divide-edge-1">{campaigns.map((c) => <li key={c.id} className="py-2"><button className="text-left font-semibold underline" onClick={() => show(c.id)}>{c.title}</button>
        <p className="text-xs text-ink-3">{c.location} · {formatKes(c.budget_kes)} · {c.status}{c.is_owner ? " · Yours" : ` · ${c.owner.name}`}</p></li>)}</ul>}
      {offset != null && <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(async () => { const { data } = await campaignsAPI.browse(offset); setCampaigns((old) => [...old, ...data.items]); setOffset(data.next_offset); }, false)}>Load more</Button>}
    </Card>
    {mine.length > 0 && <Card><h2 className="font-bold">My proposals</h2><ul>{mine.map(({ campaign, offer }) => <li key={offer.id} className="mt-1 text-sm"><button className="underline" onClick={() => show(campaign.id)}>{campaign.title}</button> · {statusLabel(offer.status)} · {formatKes(offer.price_kes)}</li>)}</ul></Card>}
    {loaded && <CampaignForm enabled={enabled} busy={busy} onCreate={(body) => run(async () => { const { data } = await campaignsAPI.create(body); show(data.id); })} />}
    <Link className="block text-sm font-semibold underline" to="/grabhub?tab=mine">Pay for sales instead of content: open GrabHub</Link>
    <Link className="inline-flex items-center gap-1 text-xs underline" to="/events/desk">Looking for event requests? Open the event desk <ArrowRight size={12} /></Link>
  </main>;
}
