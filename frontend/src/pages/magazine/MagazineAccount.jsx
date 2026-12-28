import { useEffect, useState } from "react";
import { ArrowRight, PenLine } from "lucide-react";
import { Link } from "react-router-dom";
import MagazineMasthead from "@/components/magazine/MagazineMasthead";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, digestAPI, earningsAPI, magazineAPI } from "@/lib/api";
import { magazineHref } from "@/lib/magazine";
import { useAuthStore } from "@/stores/authStore";

/** My Magazine uses the existing Wasta identity and economic evidence. */
export default function MagazineAccount() {
  const token = useAuthStore((state) => state.token);
  const vendor = useAuthStore((state) => state.vendor);
  const [mine, setMine] = useState(null);
  const [role, setRole] = useState(null);
  const [earnings, setEarnings] = useState(null);
  const [submissions, setSubmissions] = useState(null);
  const [rewardsError, setRewardsError] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setError("");
    if (!token) { setMine(null); setRole(null); setEarnings(null); setSubmissions(null); setRewardsError(""); return () => { alive = false; }; }
    setMine(null); setRole(null); setEarnings(null); setSubmissions(null); setRewardsError("");
    magazineAPI.mine().then(({ data }) => { if (alive) setMine(data.items || []); }).catch((err) => { if (alive) setError(apiError(err, "Your magazine work could not be loaded.")); });
    magazineAPI.myRole().then(({ data }) => { if (alive) setRole(data); }).catch(() => {});
    earningsAPI.me().then(({ data }) => { if (alive) setEarnings(data); }).catch((err) => {
      if (alive) setRewardsError(apiError(err, "Reward evidence could not be loaded."));
    });
    digestAPI.mySubmissions().then(({ data }) => {
      if (alive) setSubmissions((data.submissions || []).filter((item) => item.published_edition_id));
    }).catch((err) => {
      if (alive) setRewardsError(apiError(err, "Contribution history could not be loaded."));
    });
    return () => { alive = false; };
  }, [token, reload]);

  const published = (mine || []).filter((item) => item.status === "published");
  const drafts = (mine || []).filter((item) => item.status !== "published");
  const magazineSubmissions = (submissions || []).filter((item) => ["accepted", "published"].includes(item.status));

  return (
    <div className="magazine-editorial min-h-screen pb-20" data-testid="magazine-account">
      <MagazineMasthead compact />
      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <header className="py-7 sm:py-9"><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-earth-ink">One Wasta account</p><h1 className="mt-2 font-display text-4xl font-semibold tracking-tight sm:text-5xl">My Magazine.</h1><p className="mt-3 max-w-2xl text-sm leading-relaxed text-magazine-ink/80">Your identity, drafts, saved readings and real Wasta rewards — connected, not duplicated.</p></header>
        {!token ? <section className="rounded-3xl bg-magazine-forest p-6 text-white sm:p-8"><h2 className="font-display text-3xl">Sign in with your Wasta account.</h2><p className="mt-3 max-w-xl text-sm leading-relaxed text-white/75">Magazine does not create a second login. Your existing account keeps your drafts, follows and rewards together.</p><Link to="/auth" state={{ from: "/magazine/account" }} className="ds-cta mt-5 !bg-magazine-gold !text-magazine-ink">Sign in with Wasta</Link></section> : <>
          {error && <div role="alert" className="mb-5 rounded-2xl bg-magazine-paper p-4 text-sm text-danger"><p>{error}</p><button type="button" onClick={() => setReload((value) => value + 1)} className="mt-2 min-h-11 font-bold text-magazine-forest underline">Try again</button></div>}
          {mine === null ? (!error ? <div className="py-16"><PageSpinner label="Opening your magazine account…" /></div> : null) : <>
            <section className="grid gap-4 sm:grid-cols-3" aria-label="Your magazine facts"><div className="rounded-3xl bg-magazine-forest p-5 text-white"><p className="text-2xs font-bold uppercase tracking-[0.16em] text-magazine-gold">Signed in as</p><p className="mt-2 truncate font-display text-2xl">{vendor?.business_name || vendor?.vendor_handle || "Wasta member"}</p><p className="mt-1 text-2xs text-white/75">@{vendor?.vendor_handle}</p></div><div className="rounded-3xl border border-magazine-forest/15 bg-magazine-paper/70 p-5"><p className="text-2xs font-bold uppercase tracking-[0.16em] text-magazine-earth-ink">Published work</p><p className="mt-2 font-display text-4xl">{published.length}</p><p className="text-2xs text-magazine-ink/80">real magazine records</p></div><div className="rounded-3xl border border-magazine-forest/15 bg-magazine-paper/70 p-5"><p className="text-2xs font-bold uppercase tracking-[0.16em] text-magazine-earth-ink">Drafts & review</p><p className="mt-2 font-display text-4xl">{drafts.length}</p><p className="text-2xs text-magazine-ink/80">private to you and editors</p></div></section>

            <section className="mt-6 grid gap-4 md:grid-cols-2" aria-label="Account destinations"><div className="rounded-3xl border border-magazine-forest/15 bg-magazine-paper/70 p-5"><h2 className="font-display text-2xl">Your publishing desk</h2><p className="mt-2 text-sm text-magazine-ink/80">Continue a draft, preview your work or submit it for editorial review.</p><Link to="/magazine/publish" className="ds-cta mt-4 !bg-magazine-forest"><PenLine size={15} /> Open publishing studio</Link></div><div className="rounded-3xl border border-magazine-forest/15 bg-magazine-paper/70 p-5"><h2 className="font-display text-2xl">Your reader library</h2><p className="mt-2 text-sm text-magazine-ink/80">Saved stories, favorite comics, local history and followed writers.</p><Link to="/magazine/saved" className="ds-cta-secondary mt-4 !border-magazine-forest/30 !text-magazine-forest">Open my library</Link></div></section>

            <section className="mt-6 rounded-3xl bg-magazine-forest p-5 text-white sm:p-6" aria-labelledby="rewards-heading">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-gold">Wasta rewards</p><h2 id="rewards-heading" className="mt-1 font-display text-2xl">Accepted contributions, not clicks.</h2></div>
                <Link to="/you/earnings" className="inline-flex min-h-11 items-center gap-1 text-2xs font-bold text-magazine-gold">View earnings <ArrowRight size={13} /></Link>
              </div>
              {rewardsError ? (
                <div role="alert" className="mt-4 rounded-2xl bg-white/10 p-4 text-sm"><p>{rewardsError}</p><button type="button" onClick={() => setReload((value) => value + 1)} className="mt-2 min-h-11 font-bold underline">Try again</button></div>
              ) : earnings === null || submissions === null ? (
                <p className="mt-4 text-sm text-white/70">Loading reward evidence… No balance is estimated.</p>
              ) : (
                <>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl bg-white/10 p-4"><p className="text-2xs text-white/75">Wasta reward points</p><p className="mt-1 font-display text-3xl">{earnings.commissions?.reward_points || 0}</p><p className="text-2xs text-white/75">Points are not money.</p></div>
                    <div className="rounded-2xl bg-white/10 p-4"><p className="text-2xs text-white/75">Accepted magazine contributions</p><p className="mt-1 font-display text-3xl">{earnings.commissions?.accepted_magazine_contributions || 0}</p><p className="text-2xs text-white/75">{earnings.commissions?.magazine_reward_points || 0} magazine points in the current total</p></div>
                  </div>
                  {magazineSubmissions.length > 0 ? <ul className="mt-4 space-y-2">{magazineSubmissions.map((submission) => <li key={submission.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/10 p-3 text-2xs"><span>{submission.title} · {submission.status}</span><span className="font-bold text-magazine-gold">{submission.reward_points} points</span></li>)}</ul> : <p className="mt-4 text-2xs leading-relaxed text-white/75">No accepted magazine contributions yet. Likes, opens, bookmarks and reading time never earn points.</p>}
                </>
              )}
            </section>

            <section className="mt-6" aria-labelledby="work-heading"><div className="flex items-end justify-between gap-3"><h2 id="work-heading" className="font-display text-2xl font-semibold">Your recent magazine work</h2>{role?.can_review && <Link to="/magazine/editorial" className="min-h-11 text-2xs font-bold text-magazine-forest">Editorial desk</Link>}</div>{(mine || []).length > 0 ? <div className="mt-4 space-y-2">{(mine || []).slice(0, 8).map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-magazine-forest/15 bg-magazine-paper/70 p-4"><div><Link to={item.status === "published" ? magazineHref(item.slug) : `/magazine/publish?edit=${item.id}`} className="text-sm font-bold text-magazine-forest">{item.title}</Link><p className="mt-1 text-2xs capitalize text-magazine-ink/80">{item.status}{item.review_status ? ` · ${item.review_status.replaceAll("_", " ")}` : ""}</p></div><Link to={item.status === "published" ? magazineHref(item.slug) : `/magazine/publish?edit=${item.id}`} className="min-h-11 text-2xs font-bold text-magazine-forest underline">{item.status === "published" ? "Read" : "Continue"}</Link></div>)}</div> : <p className="mt-4 text-sm text-magazine-ink/80">Your drafts and published work will appear here.</p>}</section>

            <nav aria-label="Existing Wasta account surfaces" className="mt-6 flex flex-wrap gap-2 border-t border-magazine-forest/15 pt-5">{[["/you", "My Wasta"], ["/workspace", "Workspace"], ["/you/earnings", "Earnings"], ["/you/rank", "Rank"]].map(([to, label]) => <Link key={to} to={to} className="min-h-11 rounded-full border border-magazine-forest/25 px-3 py-2 text-2xs font-bold text-magazine-forest">{label}</Link>)}</nav>
          </>}
        </>}
      </main>
    </div>
  );
}
