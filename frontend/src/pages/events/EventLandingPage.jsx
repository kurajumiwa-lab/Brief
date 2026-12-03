import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft, ArrowRight, CalendarDays, Check, Clock, MapPin, Share2, ShieldCheck,
  Ticket, Users,
} from "lucide-react";
import Media from "@/components/ui/Media";
import Skeleton from "@/components/ui/Skeleton";
import { eventAPI, apiError } from "@/lib/api";
import { toast } from "@/components/ui/Toast";
import { shortDateTime } from "@/lib/formatters";

/**
 * THE EVENT LANDING PAGE.
 *
 * The owner asked that an event's page "feels like an event landing site with a
 * portfolio gallery heading", and that events themselves be unique rather than
 * one template with a swapped title.
 *
 * Uniqueness comes from the event's own material, not a random theme:
 *
 *   · THE IDENTITY. Each activity carries its own tint and accent — tennis is a
 *     green court, a dinner date is warm and dark, a trade fair stays forest.
 *     They are derived from what the event IS, so two tennis mornings match
 *     each other and a dinner never looks like a market.
 *   · THE HERO. The host's own photograph fills the top, with the title over a
 *     scrim. When there is no photograph the tinted ground carries it, which is
 *     a designed state rather than a stranger's stock image.
 *   · THE PORTFOLIO. A real "Portfolio" heading with the host's photographs and
 *     their past events, because that is the section that answers "what are
 *     these people like?"
 *   · THE FACTS. When, where, what it costs, how many places are left, what to
 *     bring, what is included — set out like a listing for a thing you are
 *     deciding to attend, not a card in a feed.
 *
 * Public by design: this page is what a shared WhatsApp link opens.
 */
function kes(value) {
  return `KSh ${new Intl.NumberFormat("en-KE").format(Number(value || 0))}`;
}

export default function EventLandingPage() {
  const { slug } = useParams();
  const [page, setPage] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setPage(null);
    setError("");
    eventAPI.landing(slug)
      .then(({ data }) => { if (live) setPage(data); })
      .catch((err) => { if (live) setError(apiError(err, "This event could not be opened.")); });
    return () => { live = false; };
  }, [slug]);

  const share = async () => {
    const url = typeof window !== "undefined" ? window.location.href : page?.actions?.share;
    try {
      if (navigator.share) await navigator.share({ title: page.title, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied.");
      }
    } catch {
      toast.error("Could not share. Copy the address bar instead.");
    }
  };

  if (error) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <p role="alert" className="text-sm font-semibold text-ink-1">{error}</p>
        <Link to="/events" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-brand-700 hover:underline dark:text-brand-300">
          <ArrowLeft size={13} aria-hidden="true" /> All events
        </Link>
      </div>
    );
  }
  if (!page) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-3 px-4 py-6">
        <Skeleton className="h-56 w-full rounded-2xl" />
        <Skeleton className="h-6 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    );
  }

  const theme = page.theme || {};
  const hero = page.portfolio?.[0]?.url;
  const gallery = (page.portfolio || []).slice(1);
  const paid = page.price?.entry_fee > 0;

  return (
    <div className="min-h-dvh bg-surface-0 pb-16">
      {/* ── The hero: the event's own photograph, or its tinted ground ───── */}
      <header
        className="relative isolate overflow-hidden"
        style={{ backgroundColor: theme.tint || "#104E40" }}
        data-testid="event-landing-hero"
        data-theme-label={theme.label}
      >
        {hero && (
          <Media
            src={hero}
            alt=""
            className="absolute inset-0 -z-10 h-full w-full object-cover opacity-45"
          />
        )}
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/35 to-black/10" aria-hidden="true" />

        <div className="mx-auto w-full max-w-3xl px-4 pb-7 pt-4 sm:px-6 sm:pb-9">
          <div className="flex items-center justify-between gap-2">
            <Link
              to="/events"
              className="inline-flex min-h-9 items-center gap-1 rounded-full bg-white/15 px-3 text-2xs font-bold text-white backdrop-blur hover:bg-white/25"
            >
              <ArrowLeft size={12} aria-hidden="true" /> Events
            </Link>
            <button
              type="button"
              onClick={share}
              aria-label="Share this event"
              className="inline-flex min-h-9 items-center gap-1 rounded-full bg-white/15 px-3 text-2xs font-bold text-white backdrop-blur hover:bg-white/25"
            >
              <Share2 size={12} aria-hidden="true" /> Share
            </button>
          </div>

          <p
            className="mt-12 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-micro font-bold uppercase tracking-[0.16em]"
            style={{ backgroundColor: `${theme.accent || "#C9DFD3"}26`, color: theme.accent || "#C9DFD3" }}
          >
            {theme.label}
            {page.kind === "activity" && <span className="font-medium normal-case tracking-normal">· activity</span>}
          </p>
          <h1 className="mt-2 max-w-2xl font-display text-3xl font-semibold leading-[1.1] tracking-tight text-white sm:text-4xl">
            {page.title}
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/85">{page.summary || theme.line}</p>

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold text-white/90">
            <span className="inline-flex items-center gap-1">
              <CalendarDays size={13} aria-hidden="true" />
              {shortDateTime(page.when.starts_at)}
            </span>
            {page.where.label && (
              <span className="inline-flex items-center gap-1">
                <MapPin size={13} aria-hidden="true" /> {page.where.label}
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Users size={13} aria-hidden="true" />
              {page.capacity.going}
              {page.capacity.seats ? ` / ${page.capacity.seats}` : ""} going
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-ink-1">
              {paid ? kes(page.price.entry_fee) : "Free"}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:px-6">
        {/* ── The one action ─────────────────────────────────────────────── */}
        <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-edge-1 bg-surface-1 p-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-ink-1">
              {page.capacity.full ? "This one is full" : `${page.capacity.seats_left ?? "Places"} places left`}
            </p>
            <p className="mt-0.5 text-2xs text-ink-4">
              {page.capacity.invited > 0
                ? `${page.capacity.invited} people were invited from the host's network.`
                : "The host invites people from their network first."}
            </p>
          </div>
          <Link
            to={page.actions.rsvp}
            className="ds-cta ds-focus inline-flex min-h-11 items-center gap-1.5 px-4 text-xs"
          >
            {page.capacity.full ? "Join the waitlist" : paid ? "Get a place" : "Count me in"}
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </section>

        {page.description && (
          <section aria-labelledby="event-about">
            <h2 id="event-about" className="text-base font-extrabold text-ink-1">About this one</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{page.description}</p>
          </section>
        )}

        {/* ── The facts, in the order a person asks them ──────────────────── */}
        <section aria-labelledby="event-facts" className="rounded-2xl border border-edge-1 bg-surface-1">
          <h2 id="event-facts" className="border-b border-edge-1 px-4 py-3 text-base font-extrabold text-ink-1">
            The details
          </h2>
          <dl className="divide-y divide-edge-1">
            <div className="flex items-start gap-3 px-4 py-3">
              <Clock size={15} className="mt-0.5 shrink-0 text-ink-4" aria-hidden="true" />
              <div className="min-w-0">
                <dt className="text-2xs font-bold uppercase tracking-wide text-ink-4">When</dt>
                <dd className="text-sm text-ink-1">
                  {shortDateTime(page.when.starts_at)}
                  {page.when.departure_time && ` · ${page.when.departure_time}`}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-3 px-4 py-3">
              <MapPin size={15} className="mt-0.5 shrink-0 text-ink-4" aria-hidden="true" />
              <div className="min-w-0">
                <dt className="text-2xs font-bold uppercase tracking-wide text-ink-4">Where</dt>
                <dd className="text-sm text-ink-1">{page.where.label || "Shared with confirmed guests"}</dd>
                <dd className="mt-0.5 text-2xs text-ink-3">{page.where.note}</dd>
              </div>
            </div>
            <div className="flex items-start gap-3 px-4 py-3">
              <Ticket size={15} className="mt-0.5 shrink-0 text-ink-4" aria-hidden="true" />
              <div className="min-w-0">
                <dt className="text-2xs font-bold uppercase tracking-wide text-ink-4">Price</dt>
                <dd className="text-sm text-ink-1">
                  {paid ? `${kes(page.price.entry_fee)} · paid to the host directly` : "Free"}
                </dd>
                {paid && !page.price.payment_ready && (
                  <dd className="mt-0.5 text-2xs font-semibold text-accent-700 dark:text-accent-400">
                    The host still has to finish setting up how guests pay.
                  </dd>
                )}
              </div>
            </div>
            {page.included?.length > 0 && (
              <div className="px-4 py-3">
                <dt className="text-2xs font-bold uppercase tracking-wide text-ink-4">Included</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {page.included.map((item) => (
                    <span key={item} className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-2xs font-bold text-brand-800 dark:bg-brand-500/15 dark:text-brand-200">
                      <Check size={11} aria-hidden="true" /> {item}
                    </span>
                  ))}
                </dd>
              </div>
            )}
            {page.bring?.length > 0 && (
              <div className="px-4 py-3">
                <dt className="text-2xs font-bold uppercase tracking-wide text-ink-4">Bring</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {page.bring.map((item) => (
                    <span key={item} className="rounded-full bg-surface-2 px-2.5 py-1 text-2xs font-semibold text-ink-2">
                      {item}
                    </span>
                  ))}
                </dd>
              </div>
            )}
          </dl>
        </section>

        {/* ── THE PORTFOLIO ──────────────────────────────────────────────── */}
        <section aria-labelledby="event-portfolio" data-testid="event-portfolio">
          <div className="flex items-end justify-between gap-2">
            <h2 id="event-portfolio" className="text-base font-extrabold text-ink-1">
              {page.portfolio_heading || "Portfolio"}
            </h2>
            {gallery.length > 0 && (
              <span className="text-2xs text-ink-4">{gallery.length + (hero ? 1 : 0)} photographs</span>
            )}
          </div>

          {page.portfolio?.length ? (
            <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {page.portfolio.map((item, index) => (
                <li
                  key={`${item.url}-${index}`}
                  className={index === 0 ? "col-span-2 row-span-2" : ""}
                  data-testid="portfolio-item"
                >
                  <figure className="overflow-hidden rounded-xl bg-surface-2">
                    <Media
                      src={item.url}
                      alt={item.caption || ""}
                      className={`w-full object-cover ${index === 0 ? "aspect-[4/3]" : "aspect-square"}`}
                    />
                    {item.caption && (
                      <figcaption className="bg-surface-1 px-2 py-1.5 text-2xs text-ink-3">
                        {item.caption}
                        {item.stage === "past" && <span className="text-ink-4"> · from a past one</span>}
                      </figcaption>
                    )}
                  </figure>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 rounded-xl border border-dashed border-edge-2 bg-surface-1 px-3 py-4 text-2xs leading-relaxed text-ink-3">
              {page.portfolio_empty}
            </p>
          )}
        </section>

        {/* ── The host ──────────────────────────────────────────────────── */}
        <section className="flex items-center gap-3 rounded-2xl border border-edge-1 bg-surface-1 p-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-sm font-extrabold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
            {(page.host.name || "W")[0].toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-ink-1">{page.host.name}</p>
            <p className="text-2xs text-ink-4">
              Hosted by @{page.host.handle}
              {page.host.verified && <span className="font-bold text-brand-700 dark:text-brand-300"> · verified</span>}
            </p>
          </div>
          <Link
            to={page.host.page}
            className="shrink-0 text-2xs font-bold text-brand-700 hover:underline dark:text-brand-300"
          >
            Their Page
          </Link>
        </section>

        <p className="flex items-start gap-1.5 text-2xs leading-relaxed text-ink-4">
          <ShieldCheck size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
          Only upcoming and active events have a page. A cancelled one says so rather than pretending.
        </p>
      </main>
    </div>
  );
}
