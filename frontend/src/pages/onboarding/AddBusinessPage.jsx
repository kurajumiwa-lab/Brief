import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, BadgeCheck, Check, Copy, MapPin, Search, Share2, Store, UserPlus,
} from "lucide-react";
import Logo from "@/components/layout/Logo";
import Button from "@/components/ui/Button";
import { presenceAPI, apiError } from "@/lib/api";
import { BUSINESS_CATEGORIES } from "@/config/businessCategories";
import { useAuthStore } from "@/stores/authStore";

/**
 * ADD A BUSINESS — assisted onboarding (docs/assisted-onboarding.md).
 *
 * Five facts and a consent line. No account, no catalogue, no digital
 * expertise — "a trader should not need digital expertise to become
 * digitally visible". A signed-in helper (a patron, an organiser, a verified
 * member) is attributed by record, and sees the businesses they have helped.
 *
 * The first experience leaves something tangible immediately: a pending
 * business page that can be shared right now, and a one-time claim link to
 * hand the owner. Duplicates are a door, not a wall — "is this your
 * business? claim it instead".
 */
export default function AddBusinessPage() {
  const vendor = useAuthStore((s) => s.vendor);
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  const [form, setForm] = useState({
    trading_name: "", contact_name: "", contact_phone: "",
    area: "", category: "", description: "",
  });
  const [photo, setPhoto] = useState(null);
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [duplicates, setDuplicates] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(null);
  const [mine, setMine] = useState(null);

  useEffect(() => {
    if (!vendor?.id) return;
    presenceAPI.assistedMine()
      .then((r) => setMine(r.data || null))
      .catch(() => setMine(null));
  }, [vendor?.id, result]);

  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  const consentSentence = useMemo(() => (
    "The person named above has agreed to be listed on Wasta and to be contacted about this business page. Their contact details are never shown publicly."
  ), []);

  async function submit(confirmNew = false) {
    setSubmitting(true);
    setError(null);
    setDuplicates(null);
    try {
      let photoUrl = null;
      if (photo) {
        const uploaded = await presenceAPI.uploadPhoto(photo);
        photoUrl = uploaded.data?.url || null;
      }
      const res = await presenceAPI.submit({
        ...form,
        area: form.area || null,
        category: form.category || null,
        description: form.description || null,
        photo_url: photoUrl,
        consent,
        confirm_new: confirmNew,
      });
      setResult(res.data);
    } catch (e) {
      const detail = e?.response?.data?.detail;
      if (e?.response?.status === 409 && detail?.duplicates) {
        setDuplicates(detail.duplicates);
      } else {
        setError(typeof detail === "string" ? detail : apiError(e, "The business could not be added just now."));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const copy = (text, which) => {
    try { navigator.clipboard?.writeText(text); } catch { /* private mode */ }
    setCopied(which);
    setTimeout(() => setCopied(null), 2000);
  };

  if (result) {
    const shareUrl = `${origin}${result.share_url}`;
    const claimUrl = `${origin}${result.claim_url}`;
    const whatsappShare = `https://wa.me/?text=${encodeURIComponent(`${result.presence.name} is on Wasta — see the page: ${shareUrl}`)}`;
    const whatsappClaim = `https://wa.me/?text=${encodeURIComponent(`Your business page on Wasta is ready. Open this link to claim it as yours, free: ${claimUrl}`)}`;
    return (
      <div className="min-h-screen bg-surface-0" data-testid="add-business-done">
        <div className="mx-auto max-w-2xl px-4 py-10">
          <Logo />
          <div className="mt-8 rounded-2xl border border-brand-200 bg-surface-1 p-5 dark:border-brand-500/30">
            <p className="flex items-center gap-2 text-sm font-bold text-brand-700 dark:text-brand-300">
              <BadgeCheck size={17} aria-hidden="true" /> The business has a place — right now.
            </p>
            <h1 className="mt-2 text-xl font-bold text-ink-1" data-testid="presence-name">{result.presence.name}</h1>
            {result.presence.area && (
              <p className="mt-1 flex items-center gap-1 text-xs text-ink-3">
                <MapPin size={12} aria-hidden="true" /> {result.presence.area}
              </p>
            )}
            <p className="mt-3 text-xs leading-5 text-ink-2">
              The page below is live and shareable immediately. It says plainly that it is
              pending, and the moment the owner claims it, the same link becomes their real
              business page — nothing to reprint, nothing to reshare.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <a href={shareUrl} target="_blank" rel="noreferrer" className="inline-flex">
                <Button variant="secondary" icon={Share2} data-testid="presence-open-page">Open the page</Button>
              </a>
              <a href={whatsappShare} target="_blank" rel="noreferrer" className="inline-flex">
                <Button variant="secondary" icon={Share2}>Share the page</Button>
              </a>
            </div>
          </div>

          {/* The claim link: shown exactly once, to hand to the owner. */}
          <div className="mt-4 rounded-2xl border border-edge-1 bg-surface-1 p-5" data-testid="claim-link-card">
            <p className="text-sm font-bold text-ink-1">Hand this to the owner — once.</p>
            <p className="mt-1 text-xs leading-5 text-ink-3">
              This is the claim link. Whoever holds it can take ownership of the page with
              their ordinary account. We do not show it again — send it now.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-surface-2 px-3 py-2 text-2xs text-ink-2" data-testid="claim-url">{claimUrl}</code>
              <Button variant="secondary" icon={copied === "claim" ? Check : Copy} onClick={() => copy(claimUrl, "claim")}>
                {copied === "claim" ? "Copied" : "Copy"}
              </Button>
            </div>
            <a href={whatsappClaim} target="_blank" rel="noreferrer" className="mt-3 inline-flex">
              <Button icon={Share2}>Send the claim link on WhatsApp</Button>
            </a>
          </div>

          {/* The journey, visible from the first minute. */}
          <ol className="mt-4 space-y-1.5" data-testid="journey-steps">
            {result.presence.journey.steps.map((step) => (
              <li key={step.key} className="flex items-center gap-2 text-xs">
                <span className={step.at
                  ? "flex h-5 w-5 items-center justify-center rounded-full bg-brand-600 text-white"
                  : "flex h-5 w-5 items-center justify-center rounded-full border border-edge-2 text-ink-4"}>
                  {step.at ? <Check size={11} aria-hidden="true" /> : <span className="text-2xs">·</span>}
                </span>
                <span className={step.at ? "font-semibold text-ink-1" : "text-ink-3"}>{step.label}</span>
              </li>
            ))}
          </ol>

          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="secondary" icon={UserPlus} onClick={() => { setResult(null); setDuplicates(null); setForm({ trading_name: "", contact_name: "", contact_phone: "", area: "", category: "", description: "" }); setConsent(false); setPhoto(null); }}>
              Add another business
            </Button>
            <Link to="/for-business"><Button variant="secondary">Back</Button></Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface-0">
      <div className="mx-auto max-w-2xl px-4 py-10">
        <Logo />
        <h1 className="mt-8 text-2xl font-bold tracking-tight text-ink-1 sm:text-3xl">Add a business</h1>
        <p className="mt-3 text-sm leading-6 text-ink-2">
          Five plain facts, and the business has a page it can share today. No account is
          needed to add one — and nothing here costs anything, ever.
        </p>
        {vendor?.id && (
          <p className="mt-2 rounded-xl bg-surface-2 px-3 py-2 text-xs text-ink-2" data-testid="helper-note">
            You are signed in, so this will be recorded as assisted by your account
            {mine?.helper_role && mine.helper_role !== "member" ? ` — recognised as a ${mine.helper_role.replace("_", " ")}` : ""}.
          </p>
        )}

        <form className="mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); submit(false); }}>
          <div>
            <label htmlFor="ab-name" className="text-xs font-bold text-ink-2">Business or trading name *</label>
            <input id="ab-name" required minLength={2} value={form.trading_name} onChange={set("trading_name")}
              placeholder="Mama Njeri Groceries"
              className="mt-1 w-full rounded-xl border border-edge-1 bg-surface-1 px-3 py-2.5 text-sm text-ink-1" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ab-contact" className="text-xs font-bold text-ink-2">Owner or representative *</label>
              <input id="ab-contact" required minLength={2} value={form.contact_name} onChange={set("contact_name")}
                placeholder="Who should we ask for?"
                className="mt-1 w-full rounded-xl border border-edge-1 bg-surface-1 px-3 py-2.5 text-sm text-ink-1" />
            </div>
            <div>
              <label htmlFor="ab-phone" className="text-xs font-bold text-ink-2">Their phone *</label>
              <input id="ab-phone" required minLength={7} value={form.contact_phone} onChange={set("contact_phone")}
                placeholder="07…" inputMode="tel"
                className="mt-1 w-full rounded-xl border border-edge-1 bg-surface-1 px-3 py-2.5 text-sm text-ink-1" />
              <p className="mt-1 text-2xs text-ink-4">Private. Only used to get the claim link to the right person — never shown on the page.</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ab-area" className="text-xs font-bold text-ink-2">Location</label>
              <input id="ab-area" value={form.area} onChange={set("area")}
                placeholder="Kondele, Kisumu"
                className="mt-1 w-full rounded-xl border border-edge-1 bg-surface-1 px-3 py-2.5 text-sm text-ink-1" />
            </div>
            <div>
              <label htmlFor="ab-category" className="text-xs font-bold text-ink-2">Category</label>
              <select id="ab-category" value={form.category} onChange={set("category")}
                className="mt-1 w-full rounded-xl border border-edge-1 bg-surface-1 px-3 py-2.5 text-sm text-ink-1">
                <option value="">Not sure yet</option>
                {BUSINESS_CATEGORIES.map((c) => {
                  const name = typeof c === "string" ? c : c.name;
                  return <option key={name} value={name}>{name}</option>;
                })}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="ab-description" className="text-xs font-bold text-ink-2">A line about the business</label>
            <textarea id="ab-description" rows={2} value={form.description} onChange={set("description")}
              placeholder="What do they sell or do?"
              className="mt-1 w-full rounded-xl border border-edge-1 bg-surface-1 px-3 py-2.5 text-sm text-ink-1" />
          </div>
          <div>
            <label htmlFor="ab-photo" className="text-xs font-bold text-ink-2">A photograph of the shop or goods</label>
            <input id="ab-photo" type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] || null)}
              className="mt-1 w-full text-xs text-ink-3 file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:text-xs file:font-bold file:text-ink-2" />
            <p className="mt-1 text-2xs text-ink-4">Optional. It can be added any time — tomorrow's work is never required today.</p>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl bg-surface-2 p-3">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4" data-testid="consent-checkbox" />
            <span className="text-xs leading-5 text-ink-2">{consentSentence}</span>
          </label>

          {duplicates && (
            <div className="rounded-xl border border-edge-1 bg-surface-1 p-3" data-testid="duplicate-door">
              <p className="text-xs font-bold text-ink-1">This business may already be here.</p>
              <ul className="mt-2 space-y-1.5">
                {duplicates.map((d) => (
                  <li key={d.handle} className="flex items-center justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate text-ink-2">{d.name}{d.area ? ` · ${d.area}` : ""}</span>
                    <Link to={d.url} className="shrink-0 font-bold text-brand-700 dark:text-brand-300">
                      <Search size={11} className="mr-1 inline" aria-hidden="true" />Is this it?
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-2xs text-ink-3">
                If one of these is the same business, open it and claim it instead — one
                business, one page. If this is truly a different one:
              </p>
              <Button type="button" variant="secondary" className="mt-2" onClick={() => submit(true)} disabled={submitting} data-testid="confirm-new">
                It is a different business — add it
              </Button>
            </div>
          )}

          {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}

          <Button type="submit" size="lg" iconRight={ArrowRight} disabled={submitting || !consent}>
            {submitting ? "Adding…" : "Give this business its place — free"}
          </Button>
        </form>

        {/* The helper's own record: participation, visible, not gamified. */}
        {mine?.businesses?.length > 0 && (
          <div className="mt-8 rounded-2xl border border-edge-1 bg-surface-1 p-4" data-testid="assisted-list">
            <p className="flex items-center gap-2 text-sm font-bold text-ink-1">
              <Store size={15} aria-hidden="true" /> Businesses you have helped bring in
            </p>
            <ul className="mt-3 space-y-2">
              {mine.businesses.map((b) => (
                <li key={b.handle} className="flex items-center justify-between gap-2 text-xs">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-ink-1">{b.name}</span>
                    <span className="block text-ink-4">
                      {b.status === "claimed" ? "claimed by its owner" : "waiting to be claimed"}
                    </span>
                  </span>
                  <a href={b.share_url} target="_blank" rel="noreferrer" className="shrink-0 font-bold text-brand-700 dark:text-brand-300">Page</a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
