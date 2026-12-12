import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, PenLine, ShieldCheck } from "lucide-react";
import EditionCard from "@/components/editions/EditionCard";
import EditionCover from "@/components/editions/EditionCover";
import { Skeleton } from "@/components/ui";
import { apiError, editionsAPI } from "@/lib/api";
import { disclosureFor, PUBLICATIONS, readingMinutes } from "@/lib/editions";
import { photoUrl } from "@/lib/photos";
import { useAuthStore } from "@/stores/authStore";

/**
 * WASTA EDITIONS — THE AFRICAN STORIES NETWORK.
 *
 * Not a window into the platform: the destination. This page is the public
 * front of an independent publishing network where writers, journalists,
 * experts, entrepreneurs and local editors publish directly to readers —
 * free to read, free to publish, earning from influence, expertise and
 * audience rather than from readers' pockets.
 *
 * The sections follow the way trust is earned: the identity promises, the
 * disclosure strip states the three-way distinction (editorial, sponsored,
 * commercial recommendations) before a single story is pitched, the pick is
 * one story told properly, the publications grid is the map of the network,
 * and the rest is the shelf. Every link here is a real filter on real
 * editions — the pages below never sell a conclusion.
 */
export default function EditionsHome() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const vendor = useAuthStore((s) => s.vendor);

  useEffect(() => {
    let live = true;
    editionsAPI
      .feed({ limit: 24 })
      .then(({ data }) => { if (live) setItems(data.items || []); })
      .catch((err) => { if (live) setError(apiError(err, "The stories could not be loaded.")); });
    return () => { live = false; };
  }, []);

  // The pick is the story readers opened most — earned, never purchased. A
  // sponsored edition can never be the editorial pick, whatever it pays.
  // Ties go to the newest, so the pick moves as the network does.
  const pick = useMemo(() => {
    const editorial = (items || []).filter((item) => item.category !== "sponsored");
    if (!editorial.length) return null;
    return [...editorial].sort((a, b) => (b.opens || 0) - (a.opens || 0))[0] || null;
  }, [items]);

  const latest = useMemo(
    () => (items || []).filter((item) => item.slug !== pick?.slug).slice(0, 8),
    [items, pick]
  );

  return (
    <div className="min-h-screen bg-surface-0 pb-16">
      {/* THE IDENTITY — what this place is, in the network's own words. */}
      <header className="relative overflow-hidden bg-ink-1 text-surface-0">
        <span aria-hidden="true" className="wasta-weave absolute inset-0 opacity-70" />
        <div className="relative mx-auto max-w-5xl px-4 pb-10 pt-10 sm:px-6">
          <p className="text-micro font-bold uppercase tracking-[0.22em] text-gold-300">Wasta Editions</p>
          <h1 className="ds-display mt-2 text-3xl sm:text-4xl">The African Stories Network</h1>
          <p className="mt-1 text-2xs font-bold uppercase tracking-[0.16em] text-surface-0/70">
            Stories. People. Ideas. Business. Opportunity.
          </p>
          <p className="mt-4 max-w-2xl font-display text-xl font-semibold leading-snug sm:text-2xl">
            The stories shaping Africa.
          </p>
          <p className="mt-1.5 max-w-2xl text-base text-surface-0/85">
            Independent voices. Local knowledge. African perspectives.
          </p>
          <p className="mt-4 max-w-2xl text-sm text-surface-0/75">
            Read freely. Publish freely. Discover locally. Build commercially.
            Where independent voices meet opportunity.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link to={vendor ? "/editions/new" : "/auth"} className="ds-cta">
              <PenLine size={16} aria-hidden="true" /> Start publishing
            </Link>
            <a href="#latest" className="ds-cta-secondary !border-surface-0/30 !text-surface-0">
              Browse stories <ArrowRight size={16} aria-hidden="true" />
            </a>
          </div>
        </div>
      </header>

      {/* THE PROMISE — the trust distinction, before anything is pitched. */}
      <section aria-label="How Wasta Editions is funded" className="border-b border-edge-1 bg-surface-1">
        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
          <p className="text-sm font-bold text-ink-1">
            Free to read. Free to publish. Earn from your influence, expertise and audience.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <p className="text-micro font-bold uppercase tracking-[0.12em] text-brand-700 dark:text-brand-300">Editorial</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-3">
                Independent voices, written by the people who know. Advertisers can never
                buy a favourable editorial conclusion.
              </p>
            </div>
            <div>
              <p className="text-micro font-bold uppercase tracking-[0.12em] text-gold-700 dark:text-gold-300">Sponsored content</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-3">
                Paid partnerships, always labelled. Every sponsored story is disclosed
                where you read it, never mixed into editorial.
              </p>
            </div>
            <div>
              <p className="text-micro font-bold uppercase tracking-[0.12em] text-accent-700 dark:text-accent-300">Commercial recommendations</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-3">
                Where a recommendation carries an affiliate relationship, we say so.
              </p>
            </div>
          </div>
          <Link to="/editions/policies" className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 underline-offset-2 hover:underline dark:text-brand-300">
            <ShieldCheck size={14} aria-hidden="true" /> Our editorial &amp; sponsorship policy
          </Link>
        </div>
      </section>

      {error && (
        <p className="mx-auto max-w-5xl px-4 pt-6 text-sm text-red-600 dark:text-red-300" role="alert">{error}</p>
      )}

      {/* EDITOR'S PICK — one story, told properly. */}
      <section aria-label="Editor's pick" className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {items === null && <Skeleton className="h-72 rounded-3xl" />}
        {pick && (
          <>
            <p className="text-micro font-bold uppercase tracking-[0.18em] text-ink-4">Editor&rsquo;s pick</p>
            <div className="mt-3 grid gap-5 sm:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
              <Link to={`/editions/${pick.slug}`} className="ds-focus block">
                <EditionCover
                  title={pick.title}
                  coverUrl={pick.cover_url}
                  tone={pick.cover_tone}
                  category={pick.category}
                  className="aspect-[16/10] rounded-3xl"
                />
              </Link>
              <div className="flex flex-col justify-center">
                {disclosureFor(pick).sponsored && (
                  <p className="text-2xs font-bold uppercase tracking-[0.12em] text-ink-4">
                    Sponsored · Paid partnership
                  </p>
                )}
                <h2 className="ds-title mt-1 text-2xl leading-tight">
                  <Link to={`/editions/${pick.slug}`} className="ds-focus">{pick.title}</Link>
                </h2>
                {pick.summary && <p className="mt-2 text-sm leading-relaxed text-ink-3">{pick.summary}</p>}
                <p className="mt-3 text-xs text-ink-4">
                  By {pick.publisher?.name} · {readingMinutes(pick)} min read
                </p>
                <Link to={`/editions/${pick.slug}`} className="ds-cta mt-4 self-start">
                  Read the story <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </>
        )}
      </section>

      {/* EXPLORE THE PUBLICATIONS — the map of the network. */}
      <section aria-label="Explore the publications" className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <p className="text-micro font-bold uppercase tracking-[0.18em] text-ink-4">Explore the publications</p>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {PUBLICATIONS.map((desk) => (
            <Link
              key={desk.key}
              to={`/editions/feed?section=${desk.key}`}
              className="ds-focus group relative overflow-hidden rounded-2xl"
            >
              <img
                src={photoUrl(desk.photo)}
                alt=""
                loading="lazy"
                className="aspect-[4/5] w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
              />
              <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-ink-1/85 via-ink-1/25 to-transparent" />
              <span className="absolute inset-x-0 bottom-0 p-3">
                <span className="block font-display text-base font-semibold leading-tight text-white">{desk.name}</span>
                <span className="mt-0.5 block text-2xs leading-snug text-white/85">{desk.blurb}</span>
              </span>
            </Link>
          ))}
        </div>
        <p className="mt-2.5 text-2xs text-ink-4">
          The four desks of the network — real publications grow from them as local editors join.
        </p>
      </section>

      {/* THE LATEST — the shelf, and the way to the whole thing. */}
      <section id="latest" aria-label="The latest stories" className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-micro font-bold uppercase tracking-[0.18em] text-ink-4">The latest</p>
          <Link to="/editions/feed" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
            All stories <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>
        {items === null && (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="aspect-[4/5] rounded-2xl" />)}
          </div>
        )}
        {latest.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-4">
            {latest.map((edition) => <EditionCard key={edition.slug} edition={edition} />)}
          </div>
        )}
        {items?.length === 0 && (
          <p className="mt-3 text-sm text-ink-3">No stories are out yet. Be the first to publish.</p>
        )}
      </section>

      {/* PUBLISH — the three-sided economy, said plainly. */}
      <section aria-label="Publish on Wasta Editions" className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="rounded-3xl border border-edge-1 bg-brand-50 p-6 dark:bg-brand-900/20">
          <h2 className="ds-title text-2xl">Free to read. Free to publish.</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-2">
            Readers read free. Writers, journalists, experts, entrepreneurs and local editors
            publish free and earn from sponsored stories, partnerships and their own audience.
            Businesses pay to reach those audiences — never to buy conclusions.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to={vendor ? "/editions/new" : "/auth"} className="ds-cta">
              <PenLine size={16} aria-hidden="true" /> Start publishing
            </Link>
            <Link to="/editions/policies" className="ds-cta-secondary">
              Editorial &amp; sponsorship policy
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
