import RatingBadge from "@/components/reviews/RatingBadge";
import { Link } from "react-router-dom";
import Badge from "@/components/ui/Badge";
import Card from "@/components/ui/Card";
import { LISTING_STATUS, kindLabel, listingPath, placeText, priceText, quantityText, timeLeft } from "@/config/soko";

/**
 * One listing in the open list.
 *
 * A card says what it is, what it costs, how much there is and where — the
 * four things a person decides on. Everything else is on the listing's page.
 * `distance_km` is measured to the point the viewer was given, so it is never
 * a distance to a door they were not shown.
 */
export default function ListingCard({ listing }) {
  const status = LISTING_STATUS[listing.status];
  const quantity = quantityText(listing);
  const left = listing.status === "active" ? timeLeft(listing) : "";
  const facts = [
    quantity && `${quantity} available`,
    placeText(listing),
    listing.distance_km !== null && listing.distance_km !== undefined && `${listing.distance_km} km away`,
    left,
  ].filter(Boolean);

  return (
    <Link to={listingPath(listing)} className="ds-focus block rounded-2xl">
      <Card hover className="flex h-full flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={listing.engine === "clearance" ? "brand" : listing.engine === "artist" ? "neutral" : "blue"}>
            {kindLabel(listing.kind)}
          </Badge>
          {listing.sponsored && <Badge variant="amber">Sponsored</Badge>}
          {listing.price_basis === "verified" && <Badge variant="brand">Price checked</Badge>}
          {status && listing.status !== "active" && <Badge variant={status.tone}>{status.label}</Badge>}
        </div>
        <h3 className="text-sm font-semibold leading-snug text-ink-1">{listing.title}</h3>
        <p className="text-sm font-bold text-ink-1">{priceText(listing)}</p>
        {facts.length > 0 && <p className="ds-meta">{facts.join(" · ")}</p>}
        {listing.owner?.name && <p className="ds-meta mt-auto pt-1">{listing.owner.name}</p>}
        {/* Five stars from its customers is what puts a shop at the top of the
            list; the badge says so where the buyer is looking. */}
        {listing.owner?.rating_count > 0 && (
          <RatingBadge
            avg={listing.owner.rating_avg}
            count={listing.owner.rating_count}
            fiveStar={listing.owner.five_star}
            className="mt-1"
          />
        )}
      </Card>
    </Link>
  );
}
