import { useCallback, useEffect, useState } from "react";
import { Check, ShieldCheck, X } from "lucide-react";
import { Link } from "react-router-dom";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, magazineAPI } from "@/lib/api";
import { formatLabel, magazineHref } from "@/lib/magazine";

/** Editorial review, featuring and moderation use the same server-enforced roles. */
export default function EditorialDesk() {
  const [role, setRole] = useState(null);
  const [items, setItems] = useState(null);
  const [published, setPublished] = useState([]);
  const [reports, setReports] = useState([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [notes, setNotes] = useState({});
  const [grant, setGrant] = useState({ vendor_handle: "", role: "editor" });
  const [revisions, setRevisions] = useState({});

  const load = useCallback(async () => {
    setError("");
    try {
      const roleResponse = await magazineAPI.myRole();
      const currentRole = roleResponse.data;
      setRole(currentRole);
      if (currentRole.can_review) {
        const [queue, reportQueue] = await Promise.all([
          magazineAPI.queue(), magazineAPI.reports(),
        ]);
        setItems(queue.data.items || []);
        setReports(reportQueue.data.items || []);
      } else {
        setItems([]); setReports([]);
      }
      if (currentRole.can_admin) {
        const feed = await magazineAPI.feed({ limit: 48 });
        setPublished(feed.data.items || []);
      } else setPublished([]);
    } catch (err) { setError(apiError(err, "The editorial desk could not be loaded.")); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const run = async (key, action, success) => {
    setBusy(key); setError(""); setMessage("");
    try { await action(); await load(); if (success) setMessage(success); }
    catch (err) { setError(apiError(err, "The editorial action could not be saved.")); }
    finally { setBusy(""); }
  };

  const review = (item, decision, publish = false) => run(item.id, async () => {
    await magazineAPI.review(item.id, {
      decision,
      note: notes[item.id] || (decision === "approved" ? "Approved for Wasta Magazine" : "Returned with editorial notes"),
      publish,
    });
  }, decision === "approved" && publish ? "Approved and published." : "Review state saved.");

  const feature = (item, featured) => run(item.id, () => magazineAPI.feature(item.id, featured), featured ? "Publication featured." : "Publication unfeatured.");
  const takedown = (item) => run(item.id, () => magazineAPI.takedown(item.id, notes[item.id] || "Removed by editorial administration"), "Publication taken down; the audit entry was recorded.");
  const resolveReport = (report, decision) => run(report.id, () => magazineAPI.resolveReport(report.id, {
    decision, note: notes[report.id] || "Report reviewed by editorial administration",
  }), "Report resolution saved.");

  const showRevisions = async (item) => {
    try {
      const { data } = await magazineAPI.revisions(item.id);
      setRevisions((current) => ({ ...current, [item.id]: data.items || [] }));
    } catch (err) { setError(apiError(err, "Revision history could not be loaded.")); }
  };

  const grantRole = async (event) => {
    event.preventDefault();
    await run("grant", () => magazineAPI.grantRole(grant), "Editorial role saved.");
    setGrant({ vendor_handle: "", role: "editor" });
  };

  const noteField = (item) => <label className="mt-3 block text-2xs font-bold text-ink-2">Editorial note<textarea value={notes[item.id] || ""} onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))} rows={2} maxLength={4000} className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-0 p-2.5 text-sm font-normal" placeholder="Attribution, rights, revision or moderation note" /></label>;

  return <div className="magazine-editorial mx-auto max-w-5xl px-4 py-6 sm:px-6" data-testid="editorial-desk">
    <div className="flex items-center gap-2 text-magazine-forest"><ShieldCheck size={20} /><div><p className="text-micro font-bold uppercase tracking-[0.16em]">Wasta Magazine</p><h1 className="font-display text-3xl font-semibold">Editorial desk</h1></div></div>
    <p className="mt-2 text-sm text-ink-3">Review submissions, record editorial notes, feature approved work and keep a moderation trail.</p>
    {error && <p role="alert" className="mt-4 rounded-xl bg-danger-soft p-3 text-sm text-danger">{error}</p>}
    {message && <p role="status" className="mt-4 rounded-xl bg-ok-soft p-3 text-sm text-ok">{message}</p>}
    {!role && !error && <div className="py-12"><PageSpinner label="Checking editorial permissions…" /></div>}
    {role && !role.can_review && <div className="mt-6 rounded-2xl border border-edge-1 bg-surface-0 p-5"><h2 className="font-display text-2xl">This desk is restricted.</h2><p className="mt-2 text-sm text-ink-3">Your account role is <strong>{role.role}</strong>. An editorial administrator must grant editor or administrator access; no browser setting can bypass that check.</p><Link to="/magazine" className="ds-cta-secondary mt-4 inline-flex">Return to the magazine</Link></div>}

    {role?.can_review && <>
      <section className="mt-6" data-testid="submission-queue"><div className="flex items-end justify-between gap-3"><div><h2 className="font-display text-2xl font-semibold">Submission queue</h2><p className="mt-1 text-2xs text-ink-4">Pending review and editorial drafts, oldest first.</p></div><Button type="button" size="sm" variant="secondary" onClick={load}>Refresh</Button></div>
        {items === null && <div className="py-10"><PageSpinner label="Opening the queue…" /></div>}
        {items?.length === 0 && <p className="mt-4 rounded-2xl border border-dashed border-edge-2 p-5 text-sm text-ink-3">The queue is clear. No submissions are waiting.</p>}
        <div className="mt-4 space-y-3">{items?.map((item) => <article key={item.id} className="rounded-2xl border border-edge-1 bg-surface-0 p-4" data-testid="submission-item">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-2xs font-bold uppercase tracking-[0.12em] text-brand-700">{formatLabel(item.format)} · {item.department_label}</p><h3 className="mt-1 font-display text-xl font-semibold">{item.title}</h3><p className="mt-1 text-2xs text-ink-4">By {item.publisher?.name} · {item.review_status} · {item.status}</p></div><Link to={magazineHref(item.slug)} className="text-2xs font-bold text-brand-700">Preview reader</Link></div>
          <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-ink-3">{item.summary || (item.slides || []).map((slide) => slide.body).filter(Boolean).join(" ")}</p>
          {noteField(item)}
          <div className="mt-4 flex flex-wrap gap-2"><Button type="button" size="sm" variant="secondary" disabled={busy === item.id} onClick={() => review(item, "in_review")}>Start review</Button><Button type="button" size="sm" icon={Check} disabled={busy === item.id} onClick={() => review(item, "approved", true)}>Approve & publish</Button><Button type="button" size="sm" variant="secondary" icon={X} disabled={busy === item.id} onClick={() => review(item, "rejected")}>Reject</Button>{role.can_admin && <Button type="button" size="sm" variant="ghost" disabled={busy === item.id} onClick={() => takedown(item)}>Takedown</Button>}<Button type="button" size="sm" variant="ghost" onClick={() => showRevisions(item)}>Revision history</Button></div>
          {revisions[item.id] && <details className="mt-3 rounded-xl bg-surface-1 p-3"><summary className="cursor-pointer text-2xs font-bold">Moderation log · {revisions[item.id].length} entries</summary><ul className="mt-2 space-y-2">{revisions[item.id].map((entry) => <li key={entry.id} className="text-2xs text-ink-3"><strong>{entry.action}</strong> · {entry.note || "No note"} · {entry.created_at}</li>)}</ul></details>}
        </article>)}</div>
      </section>

      <section className="mt-7" data-testid="reports-queue"><div className="flex items-end justify-between gap-3"><div><h2 className="font-display text-2xl font-semibold">Reader reports</h2><p className="mt-1 text-2xs text-ink-4">Copyright, plagiarism, defamation, harassment, hate speech, impersonation and image-permission reports.</p></div><span className="text-2xs text-ink-4">{reports.filter((report) => report.status === "open").length} open</span></div>
        {reports.length === 0 ? <p className="mt-4 rounded-2xl border border-dashed border-edge-2 p-5 text-sm text-ink-3">No reader reports are in the moderation queue.</p> : <div className="mt-4 space-y-3">{reports.map((report) => <article key={report.id} className="rounded-2xl border border-edge-1 bg-surface-0 p-4"><div className="flex flex-wrap justify-between gap-2"><div><p className="text-2xs font-bold uppercase text-danger">{report.reason.replaceAll("_", " ")} · {report.status}</p><h3 className="mt-1 font-display text-lg font-semibold">{report.publication.title}</h3><p className="mt-1 text-2xs text-ink-4">Reported by @{report.reporter.handle} · {report.created_at}</p></div><Link to={magazineHref(report.publication.slug)} className="text-2xs font-bold text-brand-700">Open publication</Link></div><p className="mt-3 text-sm text-ink-3">{report.details || "No additional details supplied."}</p>{report.resolution_note && <p className="mt-2 text-2xs text-ink-4">Resolution: {report.resolution_note}</p>}{role.can_admin && report.status === "open" && <><label className="mt-3 block text-2xs font-bold text-ink-2">Resolution note<textarea value={notes[report.id] || ""} onChange={(event) => setNotes((current) => ({ ...current, [report.id]: event.target.value }))} rows={2} className="mt-1 w-full rounded-xl border border-edge-2 p-2 text-sm font-normal" /></label><div className="mt-3 flex gap-2"><Button type="button" size="sm" icon={Check} disabled={busy === report.id} onClick={() => resolveReport(report, "resolved")}>Resolve</Button><Button type="button" size="sm" variant="secondary" disabled={busy === report.id} onClick={() => resolveReport(report, "dismissed")}>Dismiss</Button></div></>}</article>)}</div>}
      </section>

      {role.can_admin && <section className="mt-7" data-testid="featured-publishing"><h2 className="font-display text-2xl font-semibold">Featured publishing</h2><p className="mt-1 text-2xs text-ink-4">Only administrators can feature a published record. Featuring never changes authorship or payment terms.</p><div className="mt-4 grid gap-3 sm:grid-cols-2">{published.map((item) => <article key={item.id} className="rounded-2xl border border-edge-1 bg-surface-0 p-4"><div className="flex items-start justify-between gap-2"><div><p className="text-2xs font-bold text-brand-700">{formatLabel(item.format)}</p><h3 className="mt-1 font-display text-lg font-semibold">{item.title}</h3></div>{item.featured && <span className="rounded-full bg-magazine-gold px-2 py-1 text-2xs font-bold">Featured</span>}</div><Button type="button" size="sm" variant={item.featured ? "secondary" : "primary"} className="mt-3" disabled={busy === item.id} onClick={() => feature(item, !item.featured)}>{item.featured ? "Remove feature" : "Feature publication"}</Button></article>)}</div></section>}

      {role.can_admin && <section className="mt-7 rounded-2xl border border-edge-1 bg-surface-0 p-4"><h2 className="font-display text-2xl font-semibold">Grant an editorial role</h2><p className="mt-1 text-2xs text-ink-4">Roles are durable server-side grants. Reader and contributor remain the default member roles.</p><form onSubmit={grantRole} className="mt-4 grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end"><Input label="Member handle" value={grant.vendor_handle} onChange={(event) => setGrant({ ...grant, vendor_handle: event.target.value })} placeholder="handle" required /><label className="text-2xs font-bold text-ink-2">Role<select value={grant.role} onChange={(event) => setGrant({ ...grant, role: event.target.value })} className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-0 p-2.5 text-sm font-normal">{["contributor", "verified_creator", "editor", ...(role.role === "platform_admin" ? ["editorial_admin", "platform_admin"] : [])].map((roleName) => <option key={roleName} value={roleName}>{roleName}</option>)}</select></label><Button type="submit" disabled={busy === "grant" || !grant.vendor_handle.trim()}>Grant role</Button></form></section>}
    </>}
  </div>;
}
