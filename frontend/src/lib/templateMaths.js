// ─────────────────────────────────────────────────────────────────────────────
// TEMPLATE MATHS — the small sums behind the local templates.
//
// Five patterns people already run by phone and notebook, written once so a
// client screen, a group host and a runner all quote the same numbers:
//
//   1. the contribution pot      a family day, a graduation, a burial fund:
//                                members × amount-each, one host, one ledger
//   2. the equal split           the bill divided fairly, to the shilling
//   3. the errand connect fee    a fixed KSh 50 to reach a better seller —
//                                quoted before anyone travels, never a
//                                promised return
//   4. the pooled delivery       neighbours share one trip fee and one
//                                advert budget instead of paying alone
//   5. the meetup split          cost per expected guest, from the show rate
//
// Every amount is whole KES. Invalid inputs throw rather than quietly
// producing a confident wrong number — a template that hides a bad sum
// teaches a group to trust a bad sum.
// ─────────────────────────────────────────────────────────────────────────────

const money = (name, value, { allowZero = true } = {}) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || (!allowZero && n === 0)) {
    throw new RangeError(`${name} must be ${allowZero ? "0" : "more than 0"} or more.`);
  }
  return n;
};

const count = (name, value, { allowZero = false } = {}) =>
  Math.round(money(name, value, { allowZero }));

const roundKes = (value) => Math.round(value);

/**
 * THE CONTRIBUTION POT — members × amount-each, paced to a deadline.
 *
 * Give either `perHeadKes` (the agreed amount each, e.g. KSh 559) or
 * `targetKes` (what the pot must reach) — with a target, the amount each is
 * derived by rounding UP so the pot never falls short by a shilling.
 * `paidCount` says how many have paid so far; `periods` spaces the saving
 * (e.g. 12 monthly periods before the annual day).
 */
export function contributionPlan({
  members,
  perHeadKes = null,
  targetKes = null,
  paidCount = 0,
  periods = 1,
} = {}) {
  const headcount = count("members", members);
  const rounds = count("periods", periods);
  const paid = count("paidCount", paidCount, { allowZero: true });
  if (paid > headcount) throw new RangeError("paidCount cannot be more than members.");
  if (perHeadKes == null && targetKes == null) {
    throw new TypeError("Give either perHeadKes or targetKes.");
  }
  const perHead = perHeadKes != null
    ? roundKes(money("perHeadKes", perHeadKes, { allowZero: false }))
    : Math.ceil(money("targetKes", targetKes, { allowZero: false }) / headcount);
  const pot = perHead * headcount;
  const target = targetKes != null ? roundKes(money("targetKes", targetKes)) : pot;
  const collected = perHead * paid;
  return {
    members: headcount,
    perHeadKes: perHead,
    potKes: pot,
    targetKes: target,
    // Negative means the pot overshoots the target — a surplus to agree on,
    // not a shortfall to chase.
    gapToTargetKes: pot - target,
    collectedKes: collected,
    remainingKes: pot - collected,
    outstandingMembers: headcount - paid,
    progressPct: pot > 0 ? roundKes((collected / pot) * 100) : 0,
    perPeriodPerHeadKes: Math.ceil(perHead / rounds),
  };
}

/**
 * THE EQUAL SPLIT — shares that sum exactly to the total. The odd shilling
 * goes one each to the first shares, so nobody's share is rounded away.
 */
export function splitEqually(totalKes, people) {
  const total = roundKes(money("totalKes", totalKes));
  const headcount = count("people", people);
  const base = Math.floor(total / headcount);
  const remainder = total - base * headcount;
  return Array.from({ length: headcount }, (_, i) => base + (i < remainder ? 1 : 0));
}

/** One rounded per-head figure for quoting ("about KSh 500 a head"). */
export function costPerHead(totalKes, headcount) {
  const total = money("totalKes", totalKes);
  const people = count("headcount", headcount);
  return roundKes(total / people);
}

/**
 * THE ERRAND CONNECT — a fixed fee (KSh 50 by default) to reach a better
 * seller. The trip is worth quoting only when the saving beats the fee;
 * `breakEvenBetterPriceKes` is the highest better-seller price that still
 * pays. Nothing here promises a return: both prices are quoted input.
 */
export function errandConnect({ localPriceKes, betterPriceKes, feeKes = 50 } = {}) {
  const local = money("localPriceKes", localPriceKes);
  const better = money("betterPriceKes", betterPriceKes);
  const fee = money("feeKes", feeKes);
  const grossSaving = roundKes(local - better);
  const netSaving = grossSaving - roundKes(fee);
  return {
    feeKes: roundKes(fee),
    grossSavingKes: grossSaving,
    netSavingKes: netSaving,
    worthIt: netSaving > 0,
    breakEvenBetterPriceKes: roundKes(local - fee),
    // How much of the local price the markup was — context, never a claim.
    markupAvoidedPct: local > 0 ? roundKes((grossSaving / local) * 100) : 0,
  };
}

/**
 * THE POOLED DELIVERY — neighbours on one trip and one advert budget.
 * Each order's delivery share falls as orders join the trip; each shop's
 * advert share falls as shops join the pool. Savings are measured against
 * paying alone, which is the comparison a lone kitchen actually faces.
 */
export function deliveryPool({
  orderCount,
  tripFeeKes,
  adBudgetKes = 0,
  shopCount = 1,
} = {}) {
  const orders = count("orderCount", orderCount);
  const shops = count("shopCount", shopCount);
  const trip = money("tripFeeKes", tripFeeKes);
  const adBudget = money("adBudgetKes", adBudgetKes);
  const feePerOrder = Math.ceil(trip / orders);
  const adPerShop = shops > 0 ? Math.ceil(adBudget / shops) : 0;
  return {
    orders,
    shops,
    feePerOrderKes: feePerOrder,
    // One order alone pays the whole trip fee.
    soloFeePerOrderKes: roundKes(trip),
    feeSavingPerOrderKes: roundKes(trip) - feePerOrder,
    adPerShopKes: adPerShop,
    // One shop alone pays the whole advert budget.
    adSavingPerShopKes: roundKes(adBudget) - adPerShop,
  };
}

/**
 * THE MEETUP SPLIT — plan on the show rate, not the invite list.
 * Expected guests = confirmed × show rate; the per-head cost is quoted
 * against the expected number, so a quiet day is a known risk, not a shock.
 */
export function meetupPlan({ confirmed, showRatePct = 80, costKes = 0 } = {}) {
  const yes = count("confirmed", confirmed, { allowZero: true });
  const rate = money("showRatePct", showRatePct);
  if (rate > 100) throw new RangeError("showRatePct cannot be more than 100.");
  const cost = money("costKes", costKes);
  const expected = Math.round(yes * (rate / 100));
  return {
    confirmed: yes,
    expectedAttendees: expected,
    costPerExpectedKes: expected > 0 ? roundKes(cost / expected) : null,
    costPerConfirmedKes: yes > 0 ? roundKes(cost / yes) : null,
  };
}
