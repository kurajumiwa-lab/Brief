import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Pencil, Plus, Search } from "lucide-react";
import Logo from "@/components/layout/Logo";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Badge from "@/components/ui/Badge";
import EditionCard from "@/components/editions/EditionCard";
import EditionCover from "@/components/editions/EditionCover";
import { PageSpinner } from "@/components/ui/Spinner";
import { apiError, editionsAPI } from "@/lib/api";
import { CATEGORIES, CATEGORY_BY_KEY, publishedLabel } from "@/lib/editions";
import { useAuthStore } from "@/stores/authStore";

/**
 * EDITIONS DISCOVERY — the public creative space.
 *
 * No account is needed to stand here. The feed is what people on Wasta have
 * published about things that already exist on Wasta: an event, a co-buy, a
 * seller, a service, a group — and the stories that stand on their own.
 *
 * The screen has three jobs and no more: say what this place is, let a reader
 * narrow it by category or by words, and make the next thing obvious — open
 * one, or publish one. A signed-in publisher also sees their own editions
 * here, drafts included, because the feed is where they will look for them.
 */
const STATUS_BADGE = { draft: ["gray", "Draft"], published: ["brand", "Published"], removed: ["red", "Removed"] };

export default function EditionsPage() {
  const [params, setParams] = useSearchParams();
  const category = params.get("category") || "";
  const [term, setTerm] = useState(params.get("q") || "");
  const [query, setQuery] = useState(params.get("q") || "");
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const vendor = useAuthStore((s) => s.vendor);
  const token = useAuthStore((s) => s.token);
  const [mine, setMine] = useState([]);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(term.trim()), 300);
    return () => clearTimeout(timer);
  }, [term]);

  useEffect(() => {
    let live = true;
    setItems(null);
    setError("");
    editionsAPI
      .feed({ category: category || undefined, q: query || undefined, limit: 48 })
      .then(({ data }) => { if (live) setItems(data.items); })
      .catch((err) => { if (live) setError(apiError(err, "The editions could not be loaded.")); });
    return () => { live = false; };
  }, [category, query]);

  useEffect(() => {
    if (!token) { setMine([]); return undefined; }
    let live = true;
    editionsAPI.mine()
      .then(({ data }) => { if (live) setMine(data.items); })
      .catch(() => { if (live) setMine([]); });
    return () => { live = false; };
  }, [token]);

  const choose = (key) => {
    const next = new URLSearchParams(params);
    if (key) next.set("category", key); else next.delete("category");
    setParams(next, { replace: true });
  };

  const filtered = Boolean(category || query);

  return (
    <div className="min-h-screen bg-surface-0">
      <header className="sticky top-0 z-30 border-b border-edge-1 bg-surface-0/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <Logo />
          <div className="flex items-center gap-2">
            {vendor ? (
              <Button as={Link} to="/" size="sm" variant="secondary">Open Wasta</Button>
            ) : (
              <Button as={Link} to="/auth" size="sm" variant="secondary">Sign in</Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-20 pt-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="ds-eyebrow">Wasta Editions</p>
            <h1 className="ds-display mt-1">Stories, events and offers from the network</h1>
            <p className="ds-lede mt-2 max-w-2xl">
              Anyone on Wasta can publish an edition about something they already have — an event,
              a co-buy, a service, a group — or simply tell a story.
            </p>
          </div>
          <Button as={Link} to={vendor ? "/editions/new" : "/auth"} icon={Plus} className="shrink-0">
            Publish an edition
          </Button>
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Input
            icon={Search}
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="Search editions"
            aria-label="Search editions"
            wrapperClassName="sm:w-72"
          />
          <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-1.5">
            {[{ key: "", label: "All" }, ...CATEGORIES].map((item) => (
              <button
                key={item.key || "all"}
                type="button"
                aria-pressed={category === item.key}
                onClick={() => choose(item.key)}
                className="ds-focus min-h-9 rounded-full border border-edge-2 px-3 text-2xs font-bold text-ink-3 transition-colors hover:bg-surface-2 aria-pressed:border-brand-600 aria-pressed:bg-brand-600 aria-pressed:text-white"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {error && <p role="alert" className="mt-6 text-sm text-danger">{error}</p>}
        {!items && !error && <div className="mt-8"><PageSpinner label="Opening the shelf…" /></div>}

        {items && items.length > 0 && (
          <ul className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
            {items.map((edition) => (
              <li key={edition.id}><EditionCard edition={edition} /></li>
            ))}
          </ul>
        )}

        {items && items.length === 0 && !filtered && <FirstEdition />}

        {items && items.length === 0 && filtered && (
          <div className="ds-panel mt-6 p-6 text-center">
            <p className="text-sm font-bold text-ink-1">Nothing matches that yet.</p>
            <p className="ds-meta mt-1">Try another category, or clear the search.</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={() => { setTerm(""); choose(""); }}
            >
              Show everything
            </Button>
          </div>
        )}

        {mine.length > 0 && <YourEditions items={mine} />}
      </main>
    </div>
  );
}

/** The empty feed is an invitation, not a blank page: the doors are the product. */
function FirstEdition() {
  return (
    <section className="mt-8" aria-labelledby="first-edition">
      <h2 id="first-edition" className="ds-title">Be the first to publish here</h2>
      <p className="ds-lede mt-1 max-w-xl">
        Pick a template, attach it to something you already have on Wasta, and the facts come
        with it. A story needs nothing at all.
      </p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {CATEGORIES.map(({ key, one, icon: Icon, blurb }) => (
          <li key={key}>
            <Link to={`/editions/new?template=${key}`} className="ds-category-card ds-focus p-4">
              <span className="ds-category-icon bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                <Icon size={18} aria-hidden="true" />
              </span>
              <span className="mt-3 block text-sm font-bold text-ink-1">{one}</span>
              <span className="mt-1 block text-xs leading-relaxed text-ink-3">{blurb}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function YourEditions({ items }) {
  return (
    <section className="mt-12" aria-labelledby="your-editions">
      <div className="ds-section-head">
        <h2 id="your-editions">Your editions</h2>
        <Link to="/editions/new" className="ds-action">
          New edition <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
      <ul className="mt-3 space-y-2">
        {items.map((edition) => {
          const [variant, label] = STATUS_BADGE[edition.status] || STATUS_BADGE.draft;
          const Icon = CATEGORY_BY_KEY[edition.category]?.icon;
          return (
            <li key={edition.id} className="ds-card flex items-center gap-3 p-3">
              <EditionCover
                title={edition.title}
                coverUrl={edition.cover_url}
                tone={edition.cover_tone}
                category={edition.category}
                compact
                className="h-16 w-12 shrink-0 rounded-xl"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-ink-1">{edition.title}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-ink-4">
                  <Badge variant={variant} size="xs">{label}</Badge>
                  {Icon && <span className="inline-flex items-center gap-1"><Icon size={11} aria-hidden="true" /> {CATEGORY_BY_KEY[edition.category].one}</span>}
                  {publishedLabel(edition.published_at) && <span>{publishedLabel(edition.published_at)}</span>}
                  {edition.status === "published" && (
                    <span>
                      {edition.opens} {edition.opens === 1 ? "open" : "opens"} · {edition.taps} {edition.taps === 1 ? "tap" : "taps"}
                    </span>
                  )}
                </p>
              </div>
              <Link
                to={`/editions/${edition.slug}/edit`}
                aria-label={`Edit ${edition.title}`}
                className="ds-tap-icon ds-focus text-ink-3 hover:bg-surface-2"
              >
                <Pencil size={16} aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
