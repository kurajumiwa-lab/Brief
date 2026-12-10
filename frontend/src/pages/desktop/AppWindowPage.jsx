import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { FolderOpen } from "lucide-react";
import WindowWorkspace from "@/components/desktop/WindowWorkspace";
import AppIcon from "@/components/desktop/AppIcon";
import EmptyState from "@/components/ui/EmptyState";
import { WINDOWS, windowBySlug } from "@/config/windows";
import { recentFor } from "@/lib/windowRecent";

/**
 * /apps/:slug — a Wasta window, opened.
 *
 * The route is thin on purpose: it resolves the window from the one registry
 * (config/windows.js), reads this device's recently-visited list, and renders
 * the application workspace. An unknown slug gets a real recovery screen with
 * the eight windows on it — never a blank page and never a silent redirect.
 */
export default function AppWindowPage() {
  const { slug } = useParams();
  const win = windowBySlug(slug);
  const [recent, setRecent] = useState([]);

  useEffect(() => {
    setRecent(recentFor(slug));
  }, [slug]);

  if (!win) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <EmptyState
          icon={FolderOpen}
          title="That window does not exist"
          description="It may have been renamed. Every window on the Wasta desktop is below — one of them is the place you are looking for."
        />
        <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {WINDOWS.map((item) => (
            <li key={item.slug}>
              <Link to={`/apps/${item.slug}`} className="desk-tile h-full">
                <AppIcon icon={item.icon} tint={item.tint} size="md" />
                <span className="text-[0.72rem] font-extrabold text-ink-1">{item.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return <WindowWorkspace key={win.slug} window={win} recent={recent} />;
}
