import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Plus } from "lucide-react";
import SokoNav from "@/components/soko/SokoNav";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import { LISTING_STATUS, kindLabel, placeText, priceText, timeLeft } from "@/config/soko";
import { apiError, failureReason } from "@/lib/api";
import { saveCsv, sokoAPI } from "@/lib/sokoApi";

/**
 * MY LISTINGS — everything this account has listed, live or not.
 *
 * A listing that ended stays in the book: it is the owner's own record of what
 * they published, and the whole book can be downloaded as CSV.
 */
export default function MyListingsPage() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const { data } = await sokoAPI.mine();
      setItems(data.items || []);
    } catch (err) {
      setError(failureReason(err, "Your listings could not be loaded."));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const download = async () => {
    setBusy(true);
    try {
      saveCsv(await sokoAPI.exportAll(), "soko-listings.csv");
    } catch (err) {
      toast.error(apiError(err, "The export could not be downloaded."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <SokoNav active="mine" />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="ds-eyebrow">Soko</p>
          <h1 className="ds-title">My listings</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={Download} loading={busy} onClick={download} disabled={!items?.length}>
            Download as CSV
          </Button>
          <Button as={Link} to="/soko/new" icon={Plus}>List something</Button>
        </div>
      </header>

      {error && (
        <div role="alert" className="ds-panel space-y-2 p-4">
          <p className="text-sm text-ink-1">{error}</p>
          <Button size="sm" variant="secondary" onClick={load}>Try again</Button>
        </div>
      )}
      {!items && !error && <PageSpinner label="Loading your listings…" />}

      {items && items.length === 0 && !error && (
        <EmptyState
          title="You have not listed anything yet"
          description="Clearance stock, an advert for what you sell or need, or your rate card — they all live here."
          action={<Button as={Link} to="/soko/new" icon={Plus}>List something</Button>}
        />
      )}

      {items && items.length > 0 && (
        <ul className="space-y-2">
          {items.map((listing) => {
            const status = LISTING_STATUS[listing.status] || { label: listing.status, tone: "gray" };
            return (
              <li key={listing.id}>
                <Card className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={status.tone}>{status.label}</Badge>
                      <Badge variant="gray">{kindLabel(listing.kind)}</Badge>
                      <span className="ds-meta">{listing.reference}</span>
                    </div>
                    <Link to={`/l/${listing.reference}`} className="ds-focus mt-1 block text-sm font-semibold text-ink-1 underline">
                      {listing.title}
                    </Link>
                    <p className="ds-meta">
                      {[
                        priceText(listing),
                        placeText(listing),
                        listing.status === "active" && timeLeft(listing),
                        `${listing.open_enquiries} open question${listing.open_enquiries === 1 ? "" : "s"}`,
                        `${listing.active_shares} working link${listing.active_shares === 1 ? "" : "s"}`,
                        `${listing.tracked_visits} visit${listing.tracked_visits === 1 ? "" : "s"}`,
                      ].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <Button as={Link} to={`/l/${listing.reference}`} size="sm" variant="secondary">
                    Open
                  </Button>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
