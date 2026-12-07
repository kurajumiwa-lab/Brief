import { regionFromPlace } from "@/config/regions";

/**
 * WHICH PLACE HOME'S "AROUND YOU" SHELF NAMES.
 *
 * One question, and the answer has to match the results under the heading:
 * the feed is centred on the person's own point — the device's fix, or the
 * area they chose — so the headline is read from that point too.
 *
 * The business address is the fallback for an account that has no point yet.
 * It is NOT a second opinion: an address is where the shop is, and a person
 * can be hundreds of kilometres from it. Reading the headline from the
 * address while the feed looked around the device is what made this shelf
 * say "in and around Kisumu" to someone standing in Ruiru.
 *
 * `null` is an honest answer — the shelf then says "near you" instead of
 * naming a place it cannot stand behind.
 */
export function homeRegion(location, vendor) {
  const hasPoint = Boolean(location)
    && location.source !== "unset"
    && location.lat != null && location.lng != null;
  return hasPoint
    ? regionFromPlace(location.label)
    : regionFromPlace(vendor?.physical_location);
}
