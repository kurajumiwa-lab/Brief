import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { PageSpinner } from "@/components/ui/Spinner";
import { UNAVAILABLE_REASON, kindLabel, placeText, priceText } from "@/config/soko";
import { apiError } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";

/**
 * `/s/:code` — where a shared link lands.
 *
 * The open is counted here, once, and the person is sent straight on to the
 * listing. A link that no longer works says why in words: a paused listing
 * and a withdrawn one are different situations, and "this link is broken"
 * helps nobody.
 */
export default function ShareLandingPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState(null); // { available, reason, listing }
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    sokoAPI
      .openShare(code)
      .then(({ data }) => {
        if (!live) return;
        if (data.share.available && data.listing) {
          navigate(`/l/${data.listing.reference}`, { replace: true });
          return;
        }
        setState({ reason: data.share.reason, listing: data.listing });
      })
      .catch((err) => { if (live) setError(apiError(err, "That link could not be opened.")); });
    return () => { live = false; };
  }, [code, navigate]);

  if (error) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="ds-title">That link could not be opened</h1>
        <p className="ds-meta mt-2">{error}</p>
        <Link to="/soko" className="ds-cta-secondary mt-5">See what is live now</Link>
      </div>
    );
  }

  if (!state) return <PageSpinner label="Opening…" />;

  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="ds-title">This link is not working right now</h1>
      <p className="ds-meta mt-2">{UNAVAILABLE_REASON[state.reason] || "The listing is no longer available."}</p>
      {state.listing && (
        <div className="ds-card mt-5 p-4 text-left">
          <p className="ds-eyebrow">{kindLabel(state.listing.kind)}</p>
          <p className="text-sm font-semibold text-ink-1">{state.listing.title}</p>
          <p className="ds-meta mt-1">
            {priceText(state.listing)} · {placeText(state.listing)}
          </p>
        </div>
      )}
      <Link to="/soko" className="ds-cta-secondary mt-5">See what is live now</Link>
    </div>
  );
}
