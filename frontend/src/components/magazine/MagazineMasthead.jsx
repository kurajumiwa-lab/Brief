import { useEffect } from "react";
import { ArrowLeft, PenLine } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import EditorialNav from "@/components/magazine/EditorialNav";
import { departmentLabel, MAGAZINE_DEPARTMENTS } from "@/lib/magazine";

const DEFAULT_DESCRIPTION = "Ideas, stories, laughter and perspectives — from the people and places that make Wasta.";

function metadataFor(pathname) {
  if (pathname === "/magazine") return { title: "Wasta Magazine — The African Stories Network", description: DEFAULT_DESCRIPTION };
  if (pathname === "/magazine/discover") return { title: "Discover Wasta Magazine", description: "Search real African stories, comics and perspectives by department and format." };
  if (pathname === "/magazine/saved") return { title: "Your Wasta Magazine Library", description: "Saved magazine stories, favourite comics and device-local reading history." };
  if (pathname === "/magazine/writers") return { title: "Wasta Magazine Writers", description: "Meet the real contributors behind Wasta Magazine." };
  if (pathname === "/magazine/account") return { title: "My Wasta Magazine Account", description: "Your magazine publishing, library and Wasta reward destinations." };
  if (pathname === "/magazine/mine") return { title: "My Wasta Magazine Work", description: "Your published magazine work and private drafts." };
  if (pathname === "/magazine/editorial") return { title: "Wasta Magazine Editorial Desk", description: "The authorized editorial review desk." };
  if (pathname === "/magazine/publish") return { title: "Publish with Wasta Magazine", description: "Write, preview and publish with Wasta Magazine." };
  const department = pathname.match(/^\/magazine\/department\/([^/]+)$/);
  if (department) return { title: `${departmentLabel(decodeURIComponent(department[1]))} · Wasta Magazine`, description: `Published ${departmentLabel(decodeURIComponent(department[1]))} stories from Wasta Magazine.` };
  if (pathname.startsWith("/magazine/comics/")) return { title: "Wasta Comics Series", description: "Ordered comic episodes from Wasta Magazine." };
  if (pathname.startsWith("/magazine/creators/")) return { title: "Wasta Magazine Creator", description: "A real Wasta Magazine contributor and published portfolio." };
  return { title: "Wasta Magazine Publication", description: DEFAULT_DESCRIPTION };
}

/** The recognizable African editorial cover, inside the Wasta account system. */
export default function MagazineMasthead({ compact = false, title, description, image, type = "website" }) {
  const { pathname } = useLocation();
  useEffect(() => {
    const defaults = metadataFor(pathname);
    const pageTitle = title || defaults.title;
    const pageDescription = description || defaults.description;
    const url = `${window.location.origin}${pathname}`;
    document.title = pageTitle;
    const setMeta = (key, content, attribute = "property") => {
      let meta = document.head.querySelector(`meta[${attribute}="${key}"]`);
      if (!meta) {
        meta = document.createElement("meta");
        meta.setAttribute(attribute, key);
        document.head.appendChild(meta);
      }
      meta.setAttribute("content", content);
    };
    setMeta("description", pageDescription, "name");
    setMeta("og:title", pageTitle);
    setMeta("og:description", pageDescription);
    setMeta("og:url", url);
    setMeta("og:type", type);
    setMeta("og:image", image || "", "property");
    setMeta("twitter:card", type === "article" && image ? "summary_large_image" : "summary", "name");
    // A route without an image must not inherit the previous article's
    // Twitter card image during client-side navigation.
    setMeta("twitter:image", image || "", "name");
    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.setAttribute("rel", "canonical");
      document.head.appendChild(canonical);
    }
    canonical.setAttribute("href", url);
  }, [pathname, title, description, image, type]);

  return (
    <header className="bg-magazine-dark text-magazine-ivory" data-testid="magazine-masthead">
      <div className="mx-auto max-w-7xl px-4 pb-5 pt-4 sm:px-6 sm:pb-7 sm:pt-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Link to="/" className="inline-flex min-h-11 items-center gap-1 text-2xs font-bold uppercase tracking-[0.16em] text-magazine-gold hover:underline">
              <ArrowLeft size={13} aria-hidden="true" /> Back to Wasta
            </Link>
            <Link to="/magazine" className="mt-2 block font-display text-4xl font-bold leading-none tracking-tight text-magazine-ivory sm:text-6xl">
              WASTA<span className="text-magazine-earth-ink">.</span>
            </Link>
            <p className="mt-2 text-[0.68rem] font-bold uppercase tracking-[0.2em] text-magazine-gold sm:text-xs">
              The African Stories Network
            </p>
            {!compact && <p className="mt-3 max-w-2xl text-sm leading-relaxed text-magazine-ivory/75">
              Ideas, stories, laughter and perspectives — from the people and places that make Wasta.
            </p>}
          </div>
          <Link to="/magazine/publish" className="ds-cta min-h-11 !bg-magazine-gold !text-magazine-ink">
            <PenLine size={15} aria-hidden="true" /> Publish with Wasta Magazine
          </Link>
        </div>
        <div className="mt-5 border-t border-magazine-ivory/15 pt-3">
          <EditorialNav light />
        </div>
        {!compact && (
          <nav aria-label="Magazine departments" className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {MAGAZINE_DEPARTMENTS.map((department) => (
              <Link
                key={department.key}
                to={`/magazine/department/${department.key}`}
                className="min-h-11 shrink-0 rounded-full border border-magazine-ivory/25 px-3 py-2 text-2xs font-bold text-magazine-ivory transition-colors hover:bg-magazine-ivory hover:text-magazine-dark"
              >
                {department.shortName}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </header>
  );
}
