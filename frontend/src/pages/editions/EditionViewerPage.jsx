import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import EditionViewer from "@/components/editions/EditionViewer";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import { apiError, editionsAPI } from "@/lib/api";

/**
 * ONE EDITION, FULL SCREEN.
 *
 * A shared link lands here, so the page has to work for someone with no
 * account: it opens, it counts the open, and the button on the last slide
 * takes them to the thing the edition is about. Nothing is asked of them
 * first.
 *
 * The two counters are fire-and-forget. A failed count is not a failed read,
 * and must never interrupt the one thing the person came for.
 */
export default function EditionViewerPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [edition, setEdition] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setEdition(null);
    setError("");
    editionsAPI
      .read(slug)
      .then(({ data }) => {
        if (!live) return;
        setEdition(data);
        editionsAPI.open(slug).catch(() => {});
      })
      .catch((err) => { if (live) setError(apiError(err, "This edition could not be opened.")); });
    return () => { live = false; };
  }, [slug]);

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: edition.title, url });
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
      <div className="grid min-h-[100dvh] place-items-center bg-surface-0 p-6">
        <div className="ds-card max-w-sm p-6 text-center">
          <p className="ds-eyebrow">Wasta Editions</p>
          <h1 className="ds-title mt-1">This edition could not be opened</h1>
          <p className="ds-meta mt-2">{error}</p>
          <Link to="/editions" className="ds-cta mt-4">See all editions</Link>
        </div>
      </div>
    );
  }

  if (!edition) {
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-ink-1">
        <PageSpinner label="Opening…" />
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-ink-1">
      <EditionViewer
        key={slug}
        edition={edition}
        onClose={() => navigate("/editions")}
        onShare={share}
        onTap={() => editionsAPI.tap(slug).catch(() => {})}
        editTo={edition.is_mine ? `/editions/${slug}/edit` : null}
      />
    </div>
  );
}
