import RatingBadge from "@/components/reviews/RatingBadge";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, Pause, Pencil, Phone, Play, Tag, XCircle } from "lucide-react";
import EnquiryForm from "@/components/soko/EnquiryForm";
import EnquiryList from "@/components/soko/EnquiryList";
import LicenceCard from "@/components/soko/LicenceCard";
import LicencePanel from "@/components/soko/LicencePanel";
import ReportForm from "@/components/soko/ReportForm";
import SharePanel from "@/components/soko/SharePanel";
import SokoNav from "@/components/soko/SokoNav";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { PageSpinner } from "@/components/ui/Spinner";
import { toast } from "@/components/ui/Toast";
import {
  LISTING_STATUS, UNAVAILABLE_REASON, countryName, kindLabel, money, placeLine, priceText, quantityText, timeLeft,
} from "@/config/soko";
import { apiError, failureReason } from "@/lib/api";
import { googleMapsSearch } from "@/lib/mapsLinks";
import { shortDate } from "@/lib/formatters";
import { sokoAPI } from "@/lib/sokoApi";
import { useAuthStore } from "@/stores/authStore";
import { useUIStore } from "@/stores/uiStore";

/**
 * ONE LISTING — `/l/:reference`.
 *
 * Public, because this is the address a shared link points at. What a person
 * may do on it depends on who they are, and the server decides that:
 *
 *   a stranger  reads it, and is told that asking or sharing needs an account
 *   a member    may share it, ask about it, offer a rate card for it, flag it
 *   the owner   publishes, pauses, marks it sold out or withdraws it, and
 *               answers the questions it has received
 */
export default function ListingPage() {
  const { reference } = useParams();
  const here = useLocation();
  const token = useAuthStore((s) => s.token);
  const viewerId = useAuthStore((s) => s.vendor?.id);
  const askConfirm = useUIStore((s) => s.askConfirm);

  const [listing, setListing] = useState(null);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setError("");
    setMissing(false);
    try {
      const { data } = await sokoAPI.detail(reference);
      setListing(data);
    } catch (err) {
      setListing(null);
      if (err?.response?.status === 404) setMissing(true);
      else setError(failureReason(err, "This listing could not be opened."));
    }
  }, [reference]);

  useEffect(() => {
    setListing(null);
    load();
  }, [load]);

  const act = async (what, action, done) => {
    setBusy(what);
    try {
      await action();
      toast.success(done);
      await load();
    } catch (err) {
      toast.error(apiError(err, "That could not be done."));
    } finally {
      setBusy("");
    }
  };

  const confirmThen = async (options, what, action, done) => {
    if (await askConfirm(options)) await act(what, action, done);
  };

  if (missing) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="ds-title">That listing does not exist</h1>
        <p className="ds-meta mt-2">It may have been a draft that was never published, or the address may be wrong.</p>
        <Link to="/soko" className="ds-cta-secondary mt-5">Back to Soko</Link>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="ds-title">This listing could not be opened</h1>
        <p className="ds-meta mt-2">{error}</p>
        <Button className="mt-4" variant="secondary" onClick={load}>Try again</Button>
      </div>
    );
  }

  if (!listing) return <PageSpinner label="Opening…" />;

  // A listing that has ended is a reference and a status, and nothing else,
  // for everybody but its owner. That is the server's answer; say it plainly.
  if (!listing.title) {
    const state = LISTING_STATUS[listing.status];
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <p className="ds-eyebrow">{listing.reference}</p>
        <h1 className="ds-title mt-1">This listing has ended</h1>
        <p className="ds-meta mt-2">
          It is {state ? state.label.toLowerCase() : listing.status}.{" "}
          {UNAVAILABLE_REASON[`listing_${listing.status}`] || ""}
        </p>
        <Link to="/soko" className="ds-cta-secondary mt-5">See what is live now</Link>
      </div>
    );
  }

  const isOwner = Boolean(token && viewerId && listing.owner?.id === viewerId);
  const status = LISTING_STATUS[listing.status];
  const quantity = quantityText(listing);
  const ended = listing.status === "withdrawn" || listing.status === "expired";
  // The point the server was willing to give: the area for a stranger, the
  // door for the owner. Maps opens exactly that, and nothing when there is none.
  const mapsHref = googleMapsSearch({ lat: listing.latitude, lng: listing.longitude });

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 pb-16">
      <SokoNav active="browse" member={Boolean(token)} />
      <Link to="/soko" className="ds-action">
        <ArrowLeft size={15} aria-hidden="true" /> All of Soko
      </Link>

      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={listing.engine === "clearance" ? "brand" : listing.engine === "artist" ? "neutral" : "blue"}>
            {kindLabel(listing.kind)}
          </Badge>
          {status && <Badge variant={status.tone}>{status.label}</Badge>}
          {listing.sponsored && <Badge variant="amber">Sponsored</Badge>}
          {listing.price_basis === "verified" && <Badge variant="brand">Price checked</Badge>}
          {listing.price_basis === "stock_record" && <Badge variant="gray">Priced from the stock record</Badge>}
        </div>

        <h1 className="ds-display">{listing.title}</h1>
        <p className="text-lg font-bold text-ink-1">{priceText(listing)}</p>
        <p className="ds-meta">
          {[
            quantity && `${quantity} available`,
            listing.min_order_quantity > 1 && `minimum ${listing.min_order_quantity}`,
            placeLine(listing),
          ].filter(Boolean).join(" · ")}
        </p>
        {listing.description && <p className="text-sm leading-relaxed text-ink-2">{listing.description}</p>}

        <dl className="grid gap-2 sm:grid-cols-2">
          <div>
            <dt className="ds-eyebrow">Listed by</dt>
            <dd className="text-sm text-ink-1">
              {listing.owner?.name || "A member"}
              {/* What customers said about the shop. Five stars is what puts a
                  shop at the top of the list; the link goes to the reviews. */}
              {listing.owner?.rating_count > 0 && (
                <RatingBadge
                  avg={listing.owner.rating_avg}
                  count={listing.owner.rating_count}
                  fiveStar={listing.owner.five_star}
                  className="ml-2"
                />
              )}
              {listing.owner?.handle && (
                <Link
                  to={`/page/${listing.owner.handle}`}
                  className="mt-0.5 block text-2xs font-bold text-brand-700 underline underline-offset-2 dark:text-brand-300"
                >
                  Read the shop’s reviews
                </Link>
              )}
            </dd>
          </div>
          <div>
            <dt className="ds-eyebrow">Ends</dt>
            <dd className="text-sm text-ink-1">
              {shortDate(listing.expires_at)}
              {listing.status === "active" && timeLeft(listing) ? ` · ${timeLeft(listing)}` : ""}
            </dd>
          </div>
          {listing.contact_phone && (
            <div>
              <dt className="ds-eyebrow">Phone</dt>
              <dd className="text-sm text-ink-1">
                <a href={`tel:${listing.contact_phone}`} className="inline-flex items-center gap-1 underline">
                  <Phone size={13} aria-hidden="true" /> {listing.contact_phone}
                </a>
              </dd>
            </div>
          )}
          <div>
            <dt className="ds-eyebrow">Where</dt>
            <dd className="text-sm text-ink-1">
              {placeLine(listing) || countryName(listing.country)}
              {listing.approximate ? " · the point shown is the area, not the door" : ""}
              {mapsHref && (
                <>
                  {" · "}
                  <a
                    href={mapsHref}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-brand-600 underline underline-offset-2 dark:text-brand-400"
                  >
                    Open in Maps
                  </a>
                </>
              )}
            </dd>
          </div>
        </dl>

        {listing.stock && (
          <p className="ds-meta">
            From the stock record: {listing.stock.name}
            {listing.stock.sku ? ` (${listing.stock.sku})` : ""} · {listing.stock.quantity_available} available
          </p>
        )}

        {Array.isArray(listing.packages) && listing.packages.length > 0 && (
          <div className="space-y-2">
            <h2 className="ds-title">Packages</h2>
            <ul className="divide-y divide-edge-1">
              {listing.packages.map((pkg) => (
                <li key={pkg.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <span className="text-sm text-ink-1">
                    {pkg.name}
                    {pkg.inclusions?.length ? (
                      <span className="ds-meta block">{pkg.inclusions.join(" · ")}</span>
                    ) : null}
                  </span>
                  <span className="text-sm font-semibold text-ink-1">
                    {money(pkg.price_amount, pkg.price_currency)} {String(pkg.price_unit).replace("_", " ")}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {isOwner && (
        <Card className="space-y-3">
          <div>
            <h2 className="ds-title">Your listing</h2>
            <p className="ds-meta mt-0.5">
              {listing.reports?.open
                ? `${listing.reports.open} open report${listing.reports.open === 1 ? "" : "s"} waiting for operations.`
                : "No open reports."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {listing.status === "draft" && (
              <Button
                icon={Play}
                loading={busy === "publish"}
                onClick={() => act("publish", () => sokoAPI.publish(listing.reference), "Published.")}
              >
                Publish
              </Button>
            )}
            {listing.status === "paused" && (
              <Button
                icon={Play}
                loading={busy === "publish"}
                onClick={() => act("publish", () => sokoAPI.publish(listing.reference), "Published again.")}
              >
                Publish again
              </Button>
            )}
            {listing.status === "active" && (
              <Button
                variant="secondary"
                icon={Pause}
                loading={busy === "pause"}
                onClick={() => act("pause", () => sokoAPI.pause(listing.reference), "Paused. Your share links are down until you publish again.")}
              >
                Pause
              </Button>
            )}
            {listing.status === "active" && listing.engine === "clearance" && (
              <Button
                variant="secondary"
                icon={Tag}
                loading={busy === "sold"}
                onClick={() =>
                  confirmThen(
                    { title: "Mark this sold out?", message: "Every share link stops working at once.", confirmLabel: "Mark sold out" },
                    "sold",
                    () => sokoAPI.soldOut(listing.reference),
                    "Marked sold out."
                  )
                }
              >
                Mark sold out
              </Button>
            )}
            {!ended && listing.status !== "draft" && (
              <Button
                variant="dangerGhost"
                icon={XCircle}
                loading={busy === "withdraw"}
                onClick={() =>
                  confirmThen(
                    {
                      title: "Withdraw this listing?",
                      message: "It ends for good and cannot be published again. Your record of it stays.",
                      confirmLabel: "Withdraw",
                      danger: true,
                    },
                    "withdraw",
                    () => sokoAPI.withdraw(listing.reference),
                    "Withdrawn."
                  )
                }
              >
                Withdraw
              </Button>
            )}
            {!ended && (
              <Button as={Link} to={`/soko/new?edit=${listing.reference}`} variant="ghost" icon={Pencil}>
                Edit
              </Button>
            )}
          </div>
        </Card>
      )}

      {!ended && token && <SharePanel listing={listing} shares={listing.distributions || []} onChanged={load} />}

      {isOwner && (
        <section className="space-y-2">
          <h2 className="ds-title">Questions</h2>
          <EnquiryList enquiries={listing.enquiries} owner onChanged={load} emptyText="Nobody has asked anything yet." />
        </section>
      )}

      {isOwner && listing.licences?.length > 0 && (
        <section className="space-y-2">
          <h2 className="ds-title">Licences</h2>
          {listing.licences.map((licence) => (
            <LicenceCard key={licence.id} licence={licence} viewerId={viewerId} onChanged={load} />
          ))}
        </section>
      )}

      {!isOwner && token && listing.status === "active" && (
        <EnquiryForm listing={listing} onSent={load} />
      )}
      {!isOwner && token && listing.engine === "advert" && listing.status === "active" && (
        <LicencePanel listing={listing} onChanged={load} />
      )}
      {!isOwner && token && <ReportForm listing={listing} />}

      {!token && listing.status === "active" && (
        <Card className="space-y-2">
          <h2 className="ds-title">Ask about this</h2>
          <p className="ds-meta">Asking a question, sharing a tracked link or offering a rate card needs an account.</p>
          <Button as={Link} to="/auth" state={{ from: here.pathname }}>Sign in to continue</Button>
        </Card>
      )}
    </div>
  );
}
