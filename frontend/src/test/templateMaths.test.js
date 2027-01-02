import { describe, it, expect } from "vitest";
import {
  contributionPlan,
  splitEqually,
  costPerHead,
  errandConnect,
  deliveryPool,
  meetupPlan,
} from "@/lib/templateMaths";

/**
 * THE TEMPLATE MATHS — the worked examples, pinned.
 * The family pot at KSh 559 a head, the KSh 50 errand, the pooled trip:
 * if a number here drifts, a client screen somewhere drifts with it.
 */

describe("the contribution pot (family day, graduations, burials)", () => {
  it("turns an agreed amount-each into the pot: 40 cousins at 559", () => {
    const plan = contributionPlan({ members: 40, perHeadKes: 559 });
    expect(plan.potKes).toBe(22360);
    expect(plan.perHeadKes).toBe(559);
    expect(plan.gapToTargetKes).toBe(0);
  });

  it("derives the amount-each from a target by rounding up, never short", () => {
    const plan = contributionPlan({ members: 40, targetKes: 25000 });
    expect(plan.perHeadKes).toBe(625);
    expect(plan.potKes).toBe(25000);
    // 33 members sharing 10,000: 303 each still falls 1 short of 10,000
    // at 302 — rounding up to 304 covers it with a small agreed surplus.
    const odd = contributionPlan({ members: 33, targetKes: 10000 });
    expect(odd.perHeadKes).toBe(304);
    expect(odd.potKes).toBeGreaterThanOrEqual(10000);
  });

  it("tracks who has paid, what remains, and the pace to the deadline", () => {
    const plan = contributionPlan({ members: 40, perHeadKes: 559, paidCount: 30, periods: 12 });
    expect(plan.collectedKes).toBe(16770);
    expect(plan.remainingKes).toBe(5590);
    expect(plan.outstandingMembers).toBe(10);
    expect(plan.progressPct).toBe(75);
    expect(plan.perPeriodPerHeadKes).toBe(47); // ceil(559 / 12)
  });

  it("refuses a plan with neither amount nor target, or more paid than members", () => {
    expect(() => contributionPlan({ members: 10 })).toThrow();
    expect(() => contributionPlan({ members: 10, perHeadKes: 100, paidCount: 11 })).toThrow();
    expect(() => contributionPlan({ members: 0, perHeadKes: 100 })).toThrow();
  });
});

describe("the equal split", () => {
  it("sums exactly, the odd shilling shared one each", () => {
    const shares = splitEqually(10000, 3);
    expect(shares).toEqual([3334, 3333, 3333]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(10000);
    expect(splitEqually(559, 1)).toEqual([559]);
  });

  it("quotes one rounded per-head figure for display", () => {
    expect(costPerHead(22360, 40)).toBe(559);
    expect(costPerHead(10000, 3)).toBe(3333);
  });
});

describe("the errand connect fee (KSh 50 to reach a better seller)", () => {
  it("says the trip pays when the saving beats the fee", () => {
    const trip = errandConnect({ localPriceKes: 2500, betterPriceKes: 1900 });
    expect(trip.feeKes).toBe(50); // the default fixed fee
    expect(trip.grossSavingKes).toBe(600);
    expect(trip.netSavingKes).toBe(550);
    expect(trip.worthIt).toBe(true);
    expect(trip.breakEvenBetterPriceKes).toBe(2450);
    expect(trip.markupAvoidedPct).toBe(24);
  });

  it("says do not travel when the saving is smaller than the fee", () => {
    const trip = errandConnect({ localPriceKes: 1000, betterPriceKes: 970 });
    expect(trip.netSavingKes).toBe(-20);
    expect(trip.worthIt).toBe(false);
  });

  it("promises nothing: an equal price is a loss of the fee, stated plainly", () => {
    const trip = errandConnect({ localPriceKes: 500, betterPriceKes: 500, feeKes: 50 });
    expect(trip.grossSavingKes).toBe(0);
    expect(trip.worthIt).toBe(false);
  });
});

describe("the pooled delivery (many kitchens, one trip, one advert)", () => {
  it("divides one trip fee across the orders riding it", () => {
    const pool = deliveryPool({ orderCount: 20, tripFeeKes: 200 });
    expect(pool.feePerOrderKes).toBe(10);
    expect(pool.soloFeePerOrderKes).toBe(200);
    expect(pool.feeSavingPerOrderKes).toBe(190);
  });

  it("divides one advert budget across the shops sharing it", () => {
    const pool = deliveryPool({ orderCount: 20, tripFeeKes: 200, adBudgetKes: 10000, shopCount: 5 });
    expect(pool.adPerShopKes).toBe(2000);
    expect(pool.adSavingPerShopKes).toBe(8000);
  });

  it("a lone order pays the lone fee — pooling only helps when people join", () => {
    const pool = deliveryPool({ orderCount: 1, tripFeeKes: 200, adBudgetKes: 10000, shopCount: 1 });
    expect(pool.feePerOrderKes).toBe(200);
    expect(pool.feeSavingPerOrderKes).toBe(0);
    expect(pool.adSavingPerShopKes).toBe(0);
  });
});

describe("the meetup split (plan on the show rate)", () => {
  it("costs the outing by expected guests, not by invites sent", () => {
    const plan = meetupPlan({ confirmed: 20, showRatePct: 80, costKes: 8000 });
    expect(plan.expectedAttendees).toBe(16);
    expect(plan.costPerExpectedKes).toBe(500);
    expect(plan.costPerConfirmedKes).toBe(400);
  });

  it("defaults to an 80% show rate and refuses nonsense rates", () => {
    expect(meetupPlan({ confirmed: 10, costKes: 1000 }).expectedAttendees).toBe(8);
    expect(() => meetupPlan({ confirmed: 10, showRatePct: 120 })).toThrow();
  });

  it("an empty guest list has no per-head figure — never a division by zero", () => {
    const plan = meetupPlan({ confirmed: 0, costKes: 5000 });
    expect(plan.expectedAttendees).toBe(0);
    expect(plan.costPerExpectedKes).toBeNull();
  });
});
