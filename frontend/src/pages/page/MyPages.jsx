import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, MapPin, Plus } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Media from "@/components/ui/Media";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import { apiError, businessPagesAPI } from "@/lib/api";
import { categoryIcon } from "@/config/businessCategories";

/**
 * MY BUSINESS PAGES — /you/pages.
 *
 * One account can run more than one business, so the first question here is
 * not "what do I edit?" but "which one?". Every page says where it is and
 * whether anyone can see it, in that order, because those are the two things
 * an owner checks before opening the editor.
 *
 * A draft is not a lesser page: it is a page that has not been shown to
 * anyone yet, and it says so.
 */

const STATUS_BADGE = {
  published: { label: "Published", variant: "brand" },
  draft: { label: "Draft", variant: "gray" },
  unpublished: { label: "Unpublished", variant: "amber" },
};

export default function MyPages() {
  const [state, setState] = useState({ status: "loading", pages: [] });

  useEffect(() => {
    let live = true;
    businessPagesAPI.list()
      .then(({ data }) => {
        if (live) setState({ status: "ready", pages: Array.isArray(data?.pages) ? data.pages : [] });
      })
      .catch((error) => {
        if (!live) return;
        setState({ status: "error", pages: [] });
        toast.error(apiError(error, "Could not load your business pages."));
      });
    return () => { live = false; };
  }, []);

  if (state.status === "loading") return <PageSpinner />;

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 pb-28 pt-6" data-testid="my-pages">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">My business pages</h1>
          <p className="mt-1 text-sm text-ink-3">
            Every business you run on Wasta. Open one to change its photographs, details, hours or who can see it.
          </p>
        </div>
        <Button as={Link} to="/you/page?new=1" icon={Plus}>Create another page</Button>
      </header>

      {state.status === "error" ? (
        <Card><p className="text-sm text-ink-2">Your pages could not be loaded. Refresh the page to try again.</p></Card>
      ) : state.pages.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-2">You have no business page yet. Create one to be found in the directory.</p>
          <Button as={Link} to="/you/page?new=1" icon={Plus} className="mt-3">Create your first page</Button>
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {state.pages.map((page) => {
            const badge = STATUS_BADGE[page.status] || STATUS_BADGE.published;
            const place = page.place || page.location || page.town || null;
            const Icon = categoryIcon(page.category || (page.categories || [])[0]);
            return (
              <li key={page.id} data-testid="my-page-card">
                <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-edge-1 bg-surface-1 shadow-xs">
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-surface-2">
                    <Media
                      src={page.cover_url || page.gallery_items?.[0]?.image_url}
                      alt=""
                      className="h-full w-full object-cover"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand-700 via-brand-600 to-accent-700 text-white/90">
                          <Icon size={40} aria-hidden="true" />
                        </div>
                      }
                    />
                    {page.logo_url && (
                      <Media
                        src={page.logo_url}
                        alt=""
                        className="absolute bottom-3 left-3 h-12 w-12 rounded-xl border-2 border-surface-1 bg-surface-1 object-cover shadow-sm"
                        fallback={null}
                      />
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                      {page.is_primary && <Badge variant="gray">Primary</Badge>}
                      {page.status === "published" && page.listed === false && (
                        <Badge variant="outline" title="It needs a category, a description and a photograph.">Not listed yet</Badge>
                      )}
                    </div>
                    <h2 className="text-base font-extrabold leading-snug text-ink-1">{page.name}</h2>
                    {place && (
                      <p className="flex items-center gap-1 text-2xs text-ink-3">
                        <MapPin size={12} aria-hidden="true" className="shrink-0" />
                        <span className="truncate">{place}</span>
                      </p>
                    )}
                    {page.tagline && <p className="line-clamp-2 text-xs text-ink-3">{page.tagline}</p>}
                    <div className="mt-auto flex flex-wrap items-center gap-3 pt-2">
                      <Link
                        to={`/you/page?page=${encodeURIComponent(page.id)}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-700"
                      >
                        Edit page
                      </Link>
                      {page.status !== "draft" && (
                        <Link
                          to={`/page/${page.handle}`}
                          className="inline-flex items-center gap-1 text-xs font-bold text-brand-700 dark:text-brand-300"
                        >
                          View page <ArrowRight size={12} aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
