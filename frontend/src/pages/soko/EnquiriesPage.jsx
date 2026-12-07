import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import EnquiryList from "@/components/soko/EnquiryList";
import SokoNav from "@/components/soko/SokoNav";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { PageSpinner } from "@/components/ui/Spinner";
import { failureReason } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";

/**
 * ENQUIRIES — what was asked of this account, and what it asked.
 *
 * Two lists, because they answer two questions: "what is waiting on me" and
 * "what did I ask, and did anyone answer". The owner answers from the first;
 * either side can close a question from either.
 */
export default function EnquiriesPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const response = await sokoAPI.myEnquiries();
      setData(response.data);
    } catch (err) {
      setError(failureReason(err, "Your questions could not be loaded."));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <SokoNav active="enquiries" />
      <header>
        <p className="ds-eyebrow">Soko</p>
        <h1 className="ds-title">Enquiries</h1>
      </header>

      {error && (
        <div role="alert" className="ds-panel space-y-2 p-4">
          <p className="text-sm text-ink-1">{error}</p>
          <Button size="sm" variant="secondary" onClick={load}>Try again</Button>
        </div>
      )}
      {!data && !error && <PageSpinner label="Loading your questions…" />}

      {data && (
        <>
          <section className="space-y-2">
            <h2 className="ds-title">Asked about your listings</h2>
            <EnquiryList
              enquiries={data.received}
              owner
              onChanged={load}
              emptyText="Nobody has asked about your listings yet."
            />
          </section>
          <section className="space-y-2">
            <h2 className="ds-title">What you asked</h2>
            <EnquiryList
              enquiries={data.sent}
              onChanged={load}
              emptyText="You have not asked about anything yet."
            />
          </section>
          <Card className="ds-meta">
            Questions are answered on the listing they are about.{" "}
            <Link to="/soko/mine" className="underline">Open your listings</Link>.
          </Card>
        </>
      )}
    </div>
  );
}
