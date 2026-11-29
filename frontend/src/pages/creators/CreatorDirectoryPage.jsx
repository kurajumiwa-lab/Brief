import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, MapPin, Search } from "lucide-react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { apiError, creatorsAPI } from "@/lib/api";
import { formatKes } from "@/lib/receipts";
import { PLATFORMS } from "./profileFields";

const fields = ["city", "niche", "platform", "min_price", "max_price", "language", "audience", "min_followers", "min_engagement"];
const readFilters = (params) => Object.fromEntries(fields.map((key) => [key, params.get(key) || ""]));

export default function CreatorDirectoryPage() {
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState(() => readFilters(params));
  const [items, setItems] = useState([]);
  const [next, setNext] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true); setError("");
    const values = readFilters(params);
    setFilters(values);
    creatorsAPI.discover({ ...values, offset: page, campaign_id: params.get("campaign") })
      .then(({ data }) => { if (live) { setItems(data.items); setNext(data.next_offset); } })
      .catch((e) => { if (live) { setItems([]); setNext(null); setError(apiError(e, "Could not load the creator directory")); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [params, page]);
  const bind = (key) => ({ value: filters[key], onChange: (e) => setFilters({ ...filters, [key]: e.target.value }) });
  return <main className="mx-auto max-w-4xl space-y-4">
    <header className="space-y-1"><Link className="text-xs font-semibold text-brand-700 underline dark:text-brand-300" to="/campaigns">Brand Campaigns</Link>
      <h1 className="text-2xl font-bold tracking-tight">Find a creator</h1>
      <p className="text-sm text-ink-3">Start with your audience, location and budget. Compare published services, not just follower counts.</p></header>
    <Card><form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setPage(0); setParams({ ...(params.has("campaign") ? { campaign: params.get("campaign") } : {}), ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== "")) }); }}>
      <div className="grid gap-3 sm:grid-cols-3"><Input label="City" placeholder="Nairobi" {...bind("city")} /><Input label="Niche" placeholder="Food" {...bind("niche")} />
        <Select label="Platform" placeholder="Any platform" options={Object.entries(PLATFORMS).map(([value, label]) => ({ value, label }))} {...bind("platform")} />
        <Input label="Minimum price (KES)" type="number" min="0" max="100000000" {...bind("min_price")} />
        <Input label="Maximum price (KES)" type="number" min={filters.min_price || 0} max="100000000" {...bind("max_price")} />
        <Input label="Language" placeholder="Kiswahili" {...bind("language")} /></div>
      <details><summary className="text-sm font-semibold cursor-pointer">Audience filters · self-reported</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-3"><Input label="Audience description contains" {...bind("audience")} />
          <Input label="Minimum followers" type="number" min="0" max="10000000000" {...bind("min_followers")} />
          <Input label="Minimum engagement (%)" type="number" min="0" max="100" step="any" {...bind("min_engagement")} /></div>
        <p className="text-xs text-ink-3 mt-2">Only dated numeric claims labelled “followers” or “engagement %” qualify. They are not platform-verified.</p></details>
      <Button type="submit" icon={Search}>Find creators</Button></form></Card>
    {params.has("campaign") && <p className="text-xs text-ink-3">Sorted by fit to your brief: matching niches, platforms, location and budget. Follower count does not affect this order.</p>}
    {error && <p role="alert">{error}</p>}
    {loading ? <p role="status">Loading creators…</p> : !error && !items.length ? <Card>No matching creators. Try a broader niche, city or budget.</Card> :
      <div className="grid gap-3 sm:grid-cols-2">{items.map((c) => <Card key={c.handle} className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-700 dark:text-brand-300">{c.niches.join(" · ")}</p>
        <h2 className="text-lg font-bold">{c.name}</h2><p className="flex items-center gap-1 text-xs text-ink-3"><MapPin size={13} />{c.city} · @{c.handle}</p>
        <p className="text-sm">{c.headline}</p><p className="text-xs text-ink-3">{c.platforms.map((p) => PLATFORMS[p]).join(" · ")}</p>
        <p className="text-sm font-semibold">Matching packages from {formatKes(c.from_kes)}</p>
        <div className="flex flex-wrap gap-2"><Button as={Link} to={c.public_url} size="sm" variant="secondary">View rate card</Button>
          <Button as={Link} to={`/campaigns?${new URLSearchParams({ invite: c.handle, ...(params.has("campaign") ? { campaign: params.get("campaign") } : {}) })}`} size="sm" iconRight={ArrowRight}>Invite to campaign</Button></div>
      </Card>)}</div>}
    <div className="flex gap-2">{page > 0 && <Button variant="secondary" disabled={loading} onClick={() => setPage(Math.max(0, page - 20))}>Previous creators</Button>}
      {next !== null && <Button variant="secondary" disabled={loading} onClick={() => setPage(next)}>Next creators</Button>}</div>
  </main>;
}
