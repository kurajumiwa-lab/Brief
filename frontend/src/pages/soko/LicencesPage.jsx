import { useCallback, useEffect, useState } from "react";
import LicenceCard from "@/components/soko/LicenceCard";
import SokoNav from "@/components/soko/SokoNav";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import { PageSpinner } from "@/components/ui/Spinner";
import { failureReason } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";
import { useAuthStore } from "@/stores/authStore";

/**
 * LICENCES — every rate card this account offered or was offered.
 *
 * The buttons on each card are the ones this account's side of the agreement
 * may press. Nothing here settles anything: a licence records what two people
 * agreed, and "paid" means the artist says they were.
 */
export default function LicencesPage() {
  const viewerId = useAuthStore((s) => s.vendor?.id);
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const { data } = await sokoAPI.myLicences();
      setItems(data.items || []);
    } catch (err) {
      setError(failureReason(err, "Your licences could not be loaded."));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <SokoNav active="licences" />
      <header>
        <p className="ds-eyebrow">Soko</p>
        <h1 className="ds-title">Licences</h1>
        <p className="ds-meta mt-1">
          An artist offers a rate card for an advert; the advertiser accepts or declines. A licence in force ends
          only when one side asks and the other confirms.
        </p>
      </header>

      {error && (
        <div role="alert" className="ds-panel space-y-2 p-4">
          <p className="text-sm text-ink-1">{error}</p>
          <Button size="sm" variant="secondary" onClick={load}>Try again</Button>
        </div>
      )}
      {!items && !error && <PageSpinner label="Loading your licences…" />}

      {items && items.length === 0 && !error && (
        <EmptyState
          title="No licences yet"
          description="An artist offers a rate card on an advert; the advertiser accepts it. Either side can start that from a listing."
          action={<Button as="a" href="/soko">Browse Soko</Button>}
        />
      )}

      {items && items.length > 0 && (
        <ul className="space-y-3">
          {items.map((licence) => (
            <li key={licence.id}>
              <LicenceCard licence={licence} viewerId={viewerId} onChanged={load} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
