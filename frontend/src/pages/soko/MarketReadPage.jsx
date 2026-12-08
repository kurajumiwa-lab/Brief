import { useCallback, useEffect, useState } from "react";
import SokoNav from "@/components/soko/SokoNav";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { PageSpinner } from "@/components/ui/Spinner";
import { COUNTRIES, ENQUIRY_STATUS, money } from "@/config/soko";
import { failureReason } from "@/lib/api";
import { sokoAPI } from "@/lib/sokoApi";

const WINDOWS = [7, 14, 30, 90].map((days) => ({ value: String(days), label: `Last ${days} days` }));

/**
 * MARKET READ — what the network's own listings say.
 *
 * It is a reading of what members published, not a forecast, and it says so.
 * A median price appears only when five owners stand behind it; below that
 * the count is shown and the price is not, because one person's price is not
 * a market's. Currencies are never mixed: KES, UGX and TZS are three
 * different numbers.
 */
export default function MarketReadPage() {
  const [region, setRegion] = useState("");
  const [category, setCategory] = useState("");
  const [country, setCountry] = useState("");
  const [windowDays, setWindowDays] = useState("7");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const response = await sokoAPI.intelligence({
        region: region.trim() || undefined,
        category: category.trim() || undefined,
        country: country || undefined,
        window_days: Number(windowDays),
      });
      setData(response.data);
    } catch (err) {
      setData(null);
      setError(failureReason(err, "The market read could not be loaded."));
    } finally {
      setBusy(false);
    }
  }, [region, category, country, windowDays]);

  useEffect(() => {
    const handle = setTimeout(load, 250);
    return () => clearTimeout(handle);
  }, [load]);

  return (
    <div className="space-y-4">
      <SokoNav active="market" />
      <header>
        <p className="ds-eyebrow">Soko</p>
        <h1 className="ds-title">Market read</h1>
        <p className="ds-meta mt-1">
          What members published in a place, in a category, over a window. Counts and medians only — never a
          person’s data.
        </p>
      </header>

      <Card className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input label="Town or county" value={region} maxLength={100} onChange={(e) => setRegion(e.target.value)} placeholder="Kisumu" />
        <Input label="Category" value={category} maxLength={80} onChange={(e) => setCategory(e.target.value)} placeholder="food" />
        <Select
          label="Country"
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          placeholder="Every country"
          options={COUNTRIES.map((c) => ({ value: c.code, label: c.name }))}
        />
        <Select label="Window" value={windowDays} onChange={(e) => setWindowDays(e.target.value)} options={WINDOWS} />
      </Card>

      {error && (
        <div role="alert" className="ds-panel space-y-2 p-4">
          <p className="text-sm text-ink-1">{error}</p>
          <Button size="sm" variant="secondary" onClick={load}>Try again</Button>
        </div>
      )}
      {!data && !error && <PageSpinner label="Reading the market…" />}

      {data && (
        <div className="space-y-3">
          <p className="ds-meta">
            {[
              data.scope.region ? `around ${data.scope.region}` : "everywhere",
              data.scope.category ? `in ${data.scope.category}` : null,
              data.scope.country ? `in ${data.scope.country}` : null,
              `over the last ${data.scope.window_days} days`,
            ].filter(Boolean).join(" · ")}
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <Card className="space-y-2">
              <h2 className="ds-title">Clearance</h2>
              <p className="ds-meta">
                {data.clearance.active} live of {data.clearance.listings} listed · {data.clearance.owners} owner
                {data.clearance.owners === 1 ? "" : "s"} · {data.clearance.units} units
              </p>
              {Object.keys(data.clearance.prices).length === 0 && (
                <p className="text-sm text-ink-2">Nobody has priced clearance stock here yet.</p>
              )}
              {Object.entries(data.clearance.prices).map(([currency, row]) => (
                <p key={currency} className="text-sm text-ink-1">
                  {row.median === null ? (
                    <>
                      Median price is not published — {row.owners} owner{row.owners === 1 ? "" : "s"} behind it, and a
                      price needs {data.min_owners_for_a_price}.
                    </>
                  ) : (
                    <>
                      Median {money(row.median, currency)} · {row.owners} owners · {row.listings} listings
                    </>
                  )}
                </p>
              ))}
            </Card>

            <Card className="space-y-2">
              <h2 className="ds-title">Adverts</h2>
              <p className="ds-meta">
                {data.advertising.active} live of {data.advertising.listings} listed · {data.advertising.owners} owner
                {data.advertising.owners === 1 ? "" : "s"}
                {data.advertising.sponsored ? ` · ${data.advertising.sponsored} sponsored` : ""}
              </p>
              <ul className="text-sm text-ink-1">
                {Object.entries(data.advertising.by_kind).map(([kind, count]) => (
                  <li key={kind}>
                    {kind.replace("_", " ")}: {count}
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="space-y-2">
              <h2 className="ds-title">Artists</h2>
              <p className="ds-meta">
                {data.artists.active} live rate card{data.artists.active === 1 ? "" : "s"} · {data.artists.owners} artist
                {data.artists.owners === 1 ? "" : "s"}
              </p>
            </Card>

            <Card className="space-y-2">
              <h2 className="ds-title">Enquiries</h2>
              <p className="ds-meta">
                {data.enquiries.total} in the window
                {data.enquiries.conversion_rate !== null
                  ? ` · ${Math.round(data.enquiries.conversion_rate * 100)}% became a sale`
                  : ""}
              </p>
              <ul className="text-sm text-ink-1">
                {Object.entries(data.enquiries.by_status).map(([status, count]) => (
                  <li key={status}>
                    {ENQUIRY_STATUS[status]?.label ?? status}: {count}
                  </li>
                ))}
              </ul>
            </Card>
          </div>

          {data.opportunities.length > 0 && (
            <Card className="space-y-2">
              <h2 className="ds-title">What the list itself shows</h2>
              <ul className="space-y-1">
                {data.opportunities.map((row) => (
                  <li key={`${row.kind}-${row.category}`} className="text-sm text-ink-1">
                    {row.note}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {busy && <p className="ds-meta">Updating…</p>}
        </div>
      )}
    </div>
  );
}
