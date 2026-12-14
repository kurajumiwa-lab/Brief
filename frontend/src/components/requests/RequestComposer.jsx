import { useEffect, useState } from "react";
import {
  Package, Users, Truck, Wrench, Footprints, HeartHandshake, CheckCircle2, X,
} from "lucide-react";
import Button from "@/components/ui/Button";
import Spinner from "@/components/ui/Spinner";
import { passportAPI, requestsAPI, apiError } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";

// ─────────────────────────────────────────────────────────────────────────────
// RequestComposer — THE reusable business request.
//
// Whenever a business needs something the directory cannot answer, this is the
// one form. The type changes the wording, never the flow: post → relevant
// businesses see it → offers arrive → accept one → fulfilled. It is opened
// from Browse's action center, from Work, and from every empty state that
// would otherwise dead-end.
// ─────────────────────────────────────────────────────────────────────────────

export const REQUEST_TYPES = [
  { value: "stock", label: "Stock", icon: Package, example: "20 bags of maize flour…" },
  { value: "worker", label: "Worker", icon: Users, example: "3 loaders, tomorrow morning…" },
  { value: "delivery", label: "Delivery", icon: Truck, example: "Pick up at Kibuye, drop at Kondele…" },
  { value: "rental", label: "Rental", icon: Wrench, example: "Concrete mixer for two days…" },
  { value: "errand", label: "Errand", icon: Footprints, example: "Buy packaging at the wholesale…" },
  { value: "service", label: "Other service", icon: HeartHandshake, example: "Fix the shop shutter…" },
];

const URGENCIES = [
  { value: "today", label: "Today" },
  { value: "tomorrow", label: "Tomorrow" },
  { value: "this_week", label: "This week" },
  { value: "flexible", label: "Flexible" },
];

export default function RequestComposer({ open, onClose, defaultType = "stock", onPosted }) {
  const vendor = useAuthStore((s) => s.vendor);
  const [requestType, setRequestType] = useState(defaultType);
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [neededBy, setNeededBy] = useState("flexible");
  const [budget, setBudget] = useState("");
  const [catalog, setCatalog] = useState(null);
  const [requirements, setRequirements] = useState([]);
  const [pick, setPick] = useState("");
  const [stated, setStated] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Every open starts from the type that launched it and the trader's own
  // location words — typing your town for the hundredth time is the tax this
  // form exists to remove. Reset fires on the OPEN TRANSITION only: identity
  // of the other deps must never wipe what the trader is typing.
  useEffect(() => {
    if (!open) return;
    setRequestType(defaultType);
    setDescription("");
    setLocation(vendor?.physical_location || "");
    setNeededBy("flexible");
    setBudget("");
    setRequirements([]);
    setPick("");
    setStated("");
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || catalog) return;
    passportAPI.catalog().then((r) => setCatalog(r.data)).catch(() => {});
  }, [open, catalog]);

  if (!open) return null;

  const example = REQUEST_TYPES.find((t) => t.value === requestType)?.example;

  const addClaimRequirement = () => {
    if (!pick) return;
    const spec = (catalog?.claims || []).find((c) => c.key === pick);
    if (!spec) return;
    setRequirements((prev) =>
      prev.some((r) => r.key === pick)
        ? prev
        : [...prev, { key: spec.key, label: spec.label, must_have: true }]);
    setPick("");
  };

  const addStatedRequirement = () => {
    const words = stated.trim();
    if (words.length < 3) return;
    setRequirements((prev) => [...prev.filter((r) => r.key !== "stated"),
                                 { key: "stated", label: words.slice(0, 160), must_have: false }]);
    setStated("");
  };

  const toggleMust = (key) =>
    setRequirements((prev) => prev.map((r) => (r.key === key ? { ...r, must_have: !r.must_have } : r)));

  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await requestsAPI.create({
        request_type: requestType,
        description,
        location,
        needed_by: neededBy,
        budget_kes: budget ? Number(budget.replace(/[^\d]/g, "")) || null : null,
        requirements: requirements.map((r) => ({
          key: r.key, label: r.key === "stated" ? r.label : undefined, must_have: r.must_have,
        })),
      });
      toast.success("Request posted — nearby businesses can respond now");
      onPosted?.(data);
      onClose?.();
    } catch (err) {
      setError(apiError(err, "The request could not be posted"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[700] flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Post a business request">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink-1/50 cursor-default" onClick={onClose} />
      <form
        onSubmit={submit}
        className="relative w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-surface-0 rounded-t-3xl sm:rounded-2xl border border-edge-1 shadow-2xl p-4 sm:p-5 space-y-4 animate-slide-up"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-ink-1">Ask for a price</h2>
            <p className="text-2xs text-ink-3 mt-0.5">
              Tap your answers. Nearby businesses reply with a rate — and you can negotiate before you commit.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-ink-4 hover:text-ink-1 cursor-pointer">
            <X size={16} />
          </button>
        </div>

        <fieldset>
          <legend className="text-xs font-semibold text-ink-2 mb-1.5">What do you need?</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {REQUEST_TYPES.map(({ value, label, icon: Icon }) => {
              const active = requestType === value;
              return (
                <button key={value} type="button" onClick={() => setRequestType(value)}
                  aria-pressed={active}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-semibold cursor-pointer transition-colors text-left",
                    active
                      ? "border-brand-600/70 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-300"
                      : "border-edge-2 text-ink-2 hover:border-edge-3",
                  )}>
                  <Icon size={14} className={active ? "text-brand-700 dark:text-brand-300" : "text-ink-4"} />
                  <span className="flex-1 truncate">{label}</span>
                  {active && <CheckCircle2 size={13} className="text-brand-700 dark:text-brand-300 shrink-0" />}
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className="block">
          <span className="text-xs font-semibold text-ink-2">Describe what you need</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            required
            minLength={8}
            placeholder={example ? `E.g. ${example}` : "Be specific — quantity, quality, timing…"}
            className="mt-1 w-full rounded-xl border border-edge-2 bg-surface-1 px-3 py-2 text-sm text-ink-1 placeholder:text-ink-4 focus:outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-ink-2">Location</span>
          <input
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            required
            placeholder="Town, market or neighbourhood"
            className="mt-1 w-full h-10 rounded-xl border border-edge-2 bg-surface-1 px-3 text-sm text-ink-1 placeholder:text-ink-4 focus:outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
          />
        </label>

        <fieldset>
          <legend className="text-xs font-semibold text-ink-2 mb-1.5">Needed by</legend>
          <div className="flex flex-wrap gap-1.5">
            {URGENCIES.map(({ value, label }) => (
              <button key={value} type="button" onClick={() => setNeededBy(value)}
                aria-pressed={neededBy === value}
                className={cn(
                  "h-8 px-3 rounded-full text-xs font-semibold cursor-pointer border transition-colors",
                  neededBy === value
                    ? "border-brand-600/70 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-300"
                    : "border-edge-2 text-ink-3 hover:text-ink-1",
                )}>
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="block">
          <span className="text-xs font-semibold text-ink-2">Budget <span className="font-normal text-ink-4">(optional — KSh)</span></span>
          <input
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            inputMode="numeric"
            placeholder="e.g. 2,000 — leave empty for open quotes"
            className="mt-1 w-full h-10 rounded-xl border border-edge-2 bg-surface-1 px-3 text-sm text-ink-1 placeholder:text-ink-4 focus:outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
          />
        </label>

        {/* ── ask for documents (optional) ────────────────────────────────
            A claim requirement is checked against a supplier's verified
            facts, so both sides can see what is met before anyone talks. A
            stated requirement is the buyer's own words — the platform says
            plainly that it cannot check those. */}
        <fieldset className="rounded-xl border border-edge-2 p-3 space-y-2">
          <legend className="text-xs font-semibold text-ink-2 px-1">Ask for documents (optional)</legend>
          <p className="text-2xs text-ink-4">
            Suppliers see how they measure up: "you meet 3 of 4; one still needs confirmation".
          </p>

          {requirements.length > 0 && (
            <ul className="space-y-1">
              {requirements.map((r) => (
                <li key={r.key} className="flex items-center gap-2 rounded-lg bg-surface-1 border border-edge-1 px-2.5 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-2xs text-ink-1">
                    {r.label}
                    {r.key === "stated" && <span className="text-ink-4"> · your words, unchecked</span>}
                  </span>
                  {r.key !== "stated" && (
                    <label className="inline-flex items-center gap-1 text-2xs text-ink-3 cursor-pointer">
                      <input type="checkbox" checked={r.must_have} onChange={() => toggleMust(r.key)}
                             className="accent-brand-600" />
                      required
                    </label>
                  )}
                  <button type="button" aria-label={`Remove ${r.label}`}
                          className="text-ink-4 hover:text-ink-1 cursor-pointer"
                          onClick={() => setRequirements((prev) => prev.filter((x) => x.key !== r.key))}>
                    <X size={12} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex gap-1.5">
            <select value={pick} onChange={(e) => setPick(e.target.value)}
                    aria-label="Add a document requirement"
                    className="min-w-0 flex-1 h-9 rounded-lg border border-edge-2 bg-surface-1 px-2 text-2xs text-ink-1 focus:outline-none focus:border-brand-500">
              <option value="">Choose a document…</option>
              {(catalog?.claims || []).map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
            <Button type="button" size="sm" variant="secondary" disabled={!pick} onClick={addClaimRequirement}>
              Add
            </Button>
          </div>

          <div className="flex gap-1.5">
            <input value={stated} onChange={(e) => setStated(e.target.value)} maxLength={160}
                   placeholder="Or your own words: e.g. own transport for the last mile"
                   aria-label="Add a requirement in your own words"
                   className="min-w-0 flex-1 h-9 rounded-lg border border-edge-2 bg-surface-1 px-2.5 text-2xs text-ink-1 placeholder:text-ink-4 focus:outline-none focus:border-brand-500" />
            <Button type="button" size="sm" variant="ghost" disabled={stated.trim().length < 3}
                    onClick={addStatedRequirement}>
              Add
            </Button>
          </div>
        </fieldset>

        {error && (
          <p className="text-2xs text-red-600 dark:text-red-400 bg-red-500/10 rounded-xl px-3 py-2">{error}</p>
        )}

        <div className="flex items-center gap-2">
          <Button type="submit" block loading={busy} disabled={busy}>
            {busy ? "Sending…" : "Ask for a price"}
          </Button>
        </div>
        <p className="text-2xs text-ink-4 text-center">
          Your request, the offers and the accepted deal stay in Wasta — records and invoices live in your books, not in a chat that scrolls away.
        </p>
        {busy && <Spinner size={12} className="sr-only" />}
      </form>
    </div>
  );
}
