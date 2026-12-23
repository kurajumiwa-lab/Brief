import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useLocation, useSearchParams } from "react-router-dom";
import {
  ArrowRight, AtSign, Home, Lock, Mail, Phone, Receipt, Shield, UserRound,
} from "lucide-react";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";
import { LogoMark } from "@/components/layout/Logo";
import { BRAND } from "@/config/brand";
import { useAuthStore } from "@/stores/authStore";
import { claimStoredAffiliateCode } from "@/lib/affiliateCode";
import { COLD_START_LABEL } from "@/lib/coldStart";
import { describeAuthFailure } from "@/lib/failure";
import { SALES_TOOLS } from "@/config/navigation";
import { slugify, cn } from "@/lib/utils";

/* ═══════════════════════════════════════════════════════════════════════════
   AUTH — Inclusive participation for people, households, artisans,
          institutions, and optional businesses.
   ---------------------------------------------------------------------------
   Non-vendor participation is the default (`account_kind = "person"`):
   residents, households, travelling fundis, and community groups can join,
   publish Available / Wanted / Scheduled / Opportunity activities, and book
   directly without creating a shop or storefront. Full business tools remain
   optional and backward-compatible.
   ═══════════════════════════════════════════════════════════════════════════ */

const LOOP = [
  {
    icon: Home,
    title: "Post as a person, household, artisan, or business",
    body: "Offer a skill, ask for a fence repair, schedule a cobbler round, or pool a fodder order — no storefront required.",
  },
  {
    icon: Shield,
    title: "Approximate neighbourhood by default",
    body: "Exact gate or homestead directions stay private and unlock only for the agreed booking window, then re-lock after completion.",
  },
  {
    icon: Receipt,
    title: "Book safely, and keep a record of every deal",
    body: "Settle directly in cash, M-Pesa, or in-kind. Mutual completion creates a private reusable record while keeping local alternatives visible.",
  },
];

export default function AuthPage() {
  const [params, setParams] = useSearchParams();
  const mode = params.get("mode") === "register" ? "register" : "login";
  const navigate = useNavigate();
  const location = useLocation();
  const { login, register, loading, slow, token, endedReason, lastIdentifier } = useAuthStore();
  // Why the last attempt failed, in words that stay on the form until the next
  // one. A toast is gone in four seconds, and "why can't I get in" is not a
  // four-second question.
  const [failure, setFailure] = useState(null);
  const [form, setForm] = useState({
    // Start from whoever signed in last on this device. People do not forget
    // their password so much as which of their identities they used.
    identifier: lastIdentifier || "",
    password: "",
    business_name: "",
    email: "",
    phone: "",
    hide_exact_location: true,
  });
  const target = location.state?.from;
  const from = typeof target === "string" && target.startsWith("/") && !target.startsWith("//") && !target.includes("\\")
    ? target : "/";
  // Only show a known feature name, never the raw query (it can be private).
  const [returnPath] = from.split(/[?#]/, 1);
  const destination = SALES_TOOLS.find(({ to }) => to === returnPath)?.label;
  // After a join we go to the one question, not straight to the app. The
  // redirect below would otherwise race us there.
  const justJoined = useRef(false);

  useEffect(() => {
    if (token && !justJoined.current) navigate(from, { replace: true });
  }, [token, from, navigate]);

  const set = (k) => (e) => {
    const v = e.target.value;
    setForm((f) => ({ ...f, [k]: v }));
  };

  const submit = async (e) => {
    e.preventDefault();
    setFailure(null);
    try {
      if (mode === "login") {
        await login(form.identifier.trim(), form.password);
        toast.success("Welcome back");
      } else {
        if (form.password.length < 8) return toast.error("Password needs at least 8 characters");
        if (!/[A-Z]/.test(form.password) || !/[0-9]/.test(form.password))
          return toast.error("Password needs one uppercase letter and one number");
        const cleanName = form.business_name.trim();
        if (!cleanName) return toast.error("Tell us what to call you");
        // The page address is derived, not asked for. A handle is a URL; the
        // person is not made to invent one before they have seen the product.
        const base = slugify(cleanName).slice(0, 22) || "page";
        const suffix = Math.random().toString(36).slice(2, 5);
        const handle = `${base}_${suffix}`.slice(0, 30);
        justJoined.current = true; // the token arrives before the profile read finishes
        await register({
          account_kind: "person",
          display_name: cleanName,
          business_name: cleanName,
          vendor_handle: handle,
          email: form.email.trim(),
          password: form.password,
          phone: form.phone.trim() || null,
          business_categories: [],
          physical_location: null,
          business_description: null,
          hide_exact_location: Boolean(form.hide_exact_location),
        });
        // Carry a referral link through onboarding. StartPage normally sends
        // people to their page or home; with `from` it returns to the invite.
        // An affiliate link can be opened by somebody with no account, so the
        // code waited on the device until now. Attaching it is best effort and
        // must never hold up a sign-up.
        claimStoredAffiliateCode();
        navigate("/start", { replace: true, state: from && from !== "/" ? { from } : undefined });
        toast.success("You're in. One question next.");
      }
    } catch (err) {
      justJoined.current = false;
      setFailure(describeAuthFailure(err, mode));
    }
  };

  const switchMode = (m) => {
    setFailure(null);
    setParams(m === "register" ? { mode: "register" } : {}, {
      replace: true, state: from === "/" ? undefined : { from },
    });
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.05fr_1fr] bg-surface-0">
      {/* ══ the pitch: local activity ledger for everyone ══════════════ */}
      <section className="hidden lg:flex flex-col justify-between p-12 relative overflow-hidden bg-surface-1 border-r border-edge-1">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(720px 320px at 0% -10%, rgb(var(--brand-500) / 0.12), transparent 60%), radial-gradient(520px 280px at 100% 100%, rgb(var(--accent-500) / 0.10), transparent 60%)",
          }}
          aria-hidden="true"
        />
        <div className="relative flex items-center gap-2.5">
          <LogoMark size={36} />
          <span className="text-base font-extrabold tracking-tight text-ink-1">{BRAND.wordmark}</span>
          <span className="text-2xs text-ink-4 border-l border-edge-2 pl-2.5">neighbourhood activity & local trade</span>
        </div>

        <div className="relative max-w-lg">
          <h1 className="text-4xl font-extrabold tracking-tight text-ink-1 leading-[1.1] text-balance">
            Find trusted local help, repairs & trade. <span className="text-brand-600 dark:text-brand-400">Keep a record</span> of every deal.
          </h1>
          <p className="mt-4 text-sm text-ink-3 leading-relaxed text-pretty">
            For neighbours, households, fundis, community groups, and local businesses alike. Post what is Available, Wanted, Scheduled, or an Opportunity — without needing a shopfront to participate.
          </p>
          <ol className="mt-9 space-y-5">
            {LOOP.map(({ icon: Icon, title, body }, i) => (
              <li key={title} className="flex gap-3.5">
                <span className="mt-0.5 w-9 h-9 rounded-xl bg-surface-0 border border-edge-1 grid place-items-center text-brand-600 dark:text-brand-400 shrink-0">
                  <Icon size={17} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink-1">
                    <span className="text-ink-4 font-mono mr-1.5">{i + 1}</span>
                    {title}
                  </p>
                  <p className="text-2xs text-ink-3 leading-relaxed mt-0.5">{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="relative text-micro text-ink-4">
          People · institutions · regions · {new Date().getFullYear()}
        </p>
      </section>

      {/* ══ the form ══════════════════════════════════════════════════ */}
      <section className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md animate-fade-in">
          <div className="lg:hidden mb-8 flex items-center gap-2.5">
            <LogoMark size={34} />
            <span className="text-base font-extrabold tracking-tight text-ink-1">{BRAND.wordmark}</span>
            <span className="text-micro text-ink-4 border-l border-edge-2 pl-2.5">neighbourhood activity & trade</span>
          </div>

          <div className="rounded-2xl border border-edge-1 bg-surface-0 shadow-sm p-6 sm:p-7">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-surface-2 w-fit mb-6" role="tablist">
              {["login", "register"].map((m) => (
                <button
                  key={m}
                  role="tab"
                  type="button"
                  aria-selected={mode === m}
                  onClick={() => switchMode(m)}
                  className={cn(
                    "px-4 h-8 rounded-lg text-xs font-semibold transition-colors duration-1",
                    "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50",
                    mode === m ? "bg-surface-0 text-ink-1 shadow-xs" : "text-ink-4 hover:text-ink-2"
                  )}
                >
                  {m === "login" ? "Enter" : "Join"}
                </button>
              ))}
            </div>

            {endedReason && mode === "login" && (
              <p
                role="status"
                data-testid="session-ended"
                className="mb-4 rounded-xl border border-accent-200 bg-accent-50 px-3 py-2 text-2xs leading-snug text-ink-2 dark:border-accent-500/30 dark:bg-accent-600/10"
              >
                {endedReason}
              </p>
            )}

            {failure && (
              <div
                role="alert"
                data-testid="auth-failure"
                className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 dark:border-red-800 dark:bg-red-500/10"
              >
                <p className="text-xs font-bold text-ink-1">{failure.title}</p>
                <p className="mt-0.5 text-2xs leading-relaxed text-ink-2">{failure.description}</p>
                {failure.technical && (
                  <details className="mt-1.5">
                    <summary className="cursor-pointer text-micro font-semibold text-ink-3 hover:text-ink-2">
                      What the server said
                    </summary>
                    <p className="mt-1 rounded-lg bg-surface-0 px-2.5 py-2 font-mono text-micro leading-relaxed text-ink-3 break-words">
                      {failure.technical}
                    </p>
                  </details>
                )}
              </div>
            )}

            {destination && <p className="mb-1 text-xs font-semibold text-brand-700 dark:text-brand-300">Continue to {destination}</p>}
            <h2 className="text-xl font-bold text-ink-1 tracking-tight">
              {mode === "login"
                ? "Enter the network"
                : "Join the network"}
            </h2>
            <p className="text-2xs text-ink-3 mt-1 mb-6">
              {mode === "login"
                ? "Use your email or @handle."
                : "One account, open to everyone. No category to pick and no shop to open."}
            </p>
            {/* The onboarding edge (docs/onboarding-edge.md): the door says
                what is free before it asks for anything. */}
            {mode === "register" && (
              <p className="-mt-4 mb-6 text-2xs leading-5 text-ink-3" data-testid="register-free-line">
                A business page, a shelf, an expo stand, your records and your reach — free.{" "}
                <Link to="/for-business" className="font-semibold text-brand-700 dark:text-brand-400 hover:underline underline-offset-2">
                  See what is free and why
                </Link>
              </p>
            )}

            <form onSubmit={submit} className="space-y-4">
              {mode === "login" ? (
                <>
                  <Input label="Email or handle" icon={AtSign} required autoFocus autoComplete="username" value={form.identifier} onChange={set("identifier")} placeholder="mama_mboga" />
                  <Input label="Password" icon={Lock} type="password" required autoComplete="current-password" value={form.password} onChange={set("password")} />
                </>
              ) : (
                <>
                  {/* No category, no role, no shop. A person joins as a person;
                      why they are here is the next screen and can change. */}
                  <Input
                    label="Your name"
                    icon={UserRound}
                    required
                    autoFocus
                    value={form.business_name}
                    onChange={set("business_name")}
                    placeholder="e.g. Wanjiku Mwangi"
                    autoComplete="name"
                  />
                  <Input label="Email" icon={Mail} type="email" required autoComplete="email" value={form.email} onChange={set("email")} />
                  <Input label="Phone (optional)" icon={Phone} type="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} placeholder="+2547…" />
                  <Input label="Password" icon={Lock} type="password" required autoComplete="new-password" minLength={8} value={form.password} onChange={set("password")} hint="At least 8 characters, with one uppercase letter and one number" />

                  <label className="flex items-start gap-2.5 rounded-xl border border-edge-1 bg-surface-1 p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.hide_exact_location)}
                      onChange={(e) => setForm((f) => ({ ...f, hide_exact_location: e.target.checked }))}
                      data-testid="auth-hide-exact-location"
                      className="mt-0.5 h-4 w-4 rounded border-edge-2 text-brand-600 focus:ring-brand-500"
                    />
                    <span className="text-2xs leading-relaxed text-ink-3">
                      <strong className="font-semibold text-ink-1">Keep my exact location private</strong> — show only my region publicly, and share directions only during an agreed booking.
                    </span>
                  </label>

                  <p className="rounded-xl bg-surface-2 px-3 py-2 text-micro leading-relaxed text-ink-3">
                    Nothing is selected for you. After this you tell us why you
                    joined — looking, offering, or representing an institution —
                    and you can change it any month.
                  </p>
                </>
              )}

              <Button type="submit" size="lg" fullWidth loading={loading} iconRight={ArrowRight}>
                {mode === "login" ? "Sign in to your network" : "Create my free account"}
              </Button>
              {slow && (
                <p role="status" className="text-center text-2xs text-ink-3">
                  {COLD_START_LABEL}
                </p>
              )}
            </form>

          </div>

          <p className="mt-6 text-2xs text-ink-4 text-center">
            {mode === "login" ? "New here? " : "Already registered? "}
            <button
              type="button"
              onClick={() => switchMode(mode === "login" ? "register" : "login")}
              className="text-brand-700 dark:text-brand-400 font-semibold hover:underline underline-offset-2 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
            >
              {mode === "login" ? "Create a free account" : "Sign in"}
            </button>
          </p>
        </div>
      </section>
    </div>
  );
}
