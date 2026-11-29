import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import Card from "@/components/ui/Card";
import { campaignsAPI, apiError } from "@/lib/api";

/** This inbox is about directed invitations, not the broadcast event desk. */
export default function CreatorOpportunities() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    campaignsAPI.myInvitations().then(({ data }) => live && setItems(data.items))
      .catch((e) => live && setError(apiError(e, "Could not load invitations")));
    return () => { live = false; };
  }, []);
  return <Card className="space-y-2"><h2 className="text-sm font-bold">Collaboration opportunities</h2>
    {error ? <p className="text-xs" role="alert">{error}</p> : items === null ? <p role="status" className="text-xs">Loading invitations…</p> :
      items.length ? <ul>{items.map((c) => <li key={c.id} className="text-sm"><Link className="underline" to={`/campaigns?campaign=${encodeURIComponent(c.id)}`}>{c.title}</Link> · invitation from {c.owner.name}</li>)}</ul>
        : <p className="text-xs text-ink-3">No open invitations. You can also apply to a published campaign without an invitation.</p>}
    <Link className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 dark:text-brand-300" to="/campaigns">Browse briefs and track proposals <ArrowRight size={12} /></Link>
    <Link className="block text-xs font-semibold underline" to="/grabhub">GrabHub · earn on referred purchases</Link>
  </Card>;
}
