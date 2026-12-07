import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { PageSpinner } from "@/components/ui/Spinner";
import { UNAVAILABLE_REASON } from "@/config/soko";
import { apiError } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";

/**
 * `/t/:code` — the tracked link.
 *
 * It answers one question before anything else: does this still work? If it
 * does, the person is sent on to the listing and the tap is counted. If it
 * does not, nothing is counted — a tap on a dead link is not a visit — and
 * the reason is given in words.
 */
export default function TrackedLandingPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    sokoAPI
      .track(code)
      .then(({ data }) => {
        if (!live) return;
        if (data.available && data.destination) {
          navigate(data.destination, { replace: true });
          return;
        }
        setState(data);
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

  if (!state) return <PageSpinner label="Checking the link…" />;

  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="ds-title">This link is not working right now</h1>
      <p className="ds-meta mt-2">{UNAVAILABLE_REASON[state.reason] || "The listing is no longer available."}</p>
      {state.material_title && <p className="ds-meta mt-1">It was a link to “{state.material_title}”.</p>}
      <Link to="/soko" className="ds-cta-secondary mt-5">See what is live now</Link>
    </div>
  );
}
