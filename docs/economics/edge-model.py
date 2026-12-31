#!/usr/bin/env python3
"""
Edge model for the collective-economy platform.

Every number is HARD-CODED on purpose. This file exists to be argued with:
change a constant, re-run, and the conclusion either holds or it doesn't.

Sourced inputs are marked [SOURCED]. Unvalidated assumptions are marked
[ASSUME] and are listed at the bottom of `report()` so they cannot hide.

Run:      python3 docs/economics/edge-model.py
Machine:  python3 docs/economics/edge-model.py --json > out.json
"""

from __future__ import annotations

import json
import sys
from dataclasses import dataclass, asdict

# =============================================================================
# [SOURCED] Macro & tax (Kenya)
# =============================================================================
KES_PER_USD = 129.0
VAT_RATE = 0.16          # standard rate
CORP_TAX = 0.30          # resident corporate income tax
VAT_THRESHOLD_KES = 5_000_000  # mandatory registration threshold, 12 months

# =============================================================================
# [SOURCED] Lipa na M-Pesa Paybill: FLAT fee bands, NOT a percentage.
# Total fee per transaction; the customer/business split depends on the
# tariff (Business Bouquet / Customer Bouquet / Mgao). The bands below are
# the TOTAL fee, which is what matters for the comparison in section 1.
# Cap is KES 108, which is why our percentage fee and the rail diverge.
# =============================================================================
PAYBILL_BANDS: list[tuple[int, int]] = [
    (100, 0), (500, 5), (1_000, 10), (1_500, 15), (2_500, 20), (3_500, 25),
    (5_000, 34), (7_500, 42), (10_000, 48), (15_000, 57), (20_000, 62),
    (25_000, 67), (30_000, 72), (35_000, 83), (40_000, 99), (45_000, 103),
    (50_000, 108), (250_000, 108),
]

# Buy Goods / Business Till: 0.55% capped at KES 200, free at or below 500.
BUYGOODS_RATE = 0.0055
BUYGOODS_CAP = 200
BUYGOODS_FREE_BELOW = 500

# =============================================================================
# [ASSUME] Operating parameters. These are ours, not sources. Attack these.
# =============================================================================
SMS_COST = 0.80            # per bulk SMS
SUPPORT_PER_GROUP_MO = 40  # blended human support per group per month
INFRA_PER_GROUP_MO = 10    # DB / compute / storage per group per month
CAC_PER_GROUP = 2_500      # blended field agent + referral per ACTIVATED group
CHURN_MO = 0.025           # base monthly logo churn
FACILITATION_RATE = 0.005  # our take on programme throughput
AD_ARPU_KES_YR = 50.0      # ad-funded social ARPU in Kenya (plausible 20-100)
NOTIFS_PER_MEMBER_MO = 4   # notifications sent per member per month


# =============================================================================
# Rail cost functions
# =============================================================================
def paybill_fee(amount_kes: float) -> float:
    """Total Lipa na M-Pesa Paybill fee for a transaction of this size."""
    for cap, fee in PAYBILL_BANDS:
        if amount_kes <= cap:
            return float(fee)
    return 108.0


def buygoods_fee(amount_kes: float) -> float:
    """Buy Goods / Business Till fee borne by the merchant."""
    if amount_kes <= BUYGOODS_FREE_BELOW:
        return 0.0
    return min(amount_kes * BUYGOODS_RATE, BUYGOODS_CAP)


def crossover_ticket() -> float:
    """FIRST ticket size at which our percentage fee equals the flat rail fee.

    NOTE: because the tariff is a staircase and our fee is continuous, the
    comparison is NOT monotone -- the 0.5% line crosses the staircase more
    than once. Use `permanent_crossover()` for the threshold that holds.
    """
    lo, hi = 1.0, 250_000.0
    for _ in range(200):
        mid = (lo + hi) / 2
        if mid * FACILITATION_RATE < paybill_fee(mid):
            lo = mid
        else:
            hi = mid
    return lo


def permanent_crossover() -> float:
    """Smallest ticket T such that our fee covers the rail for ALL x >= T.

    Required because the first crossing is not the last: the staircase dips
    back above our fee on the next band. Above this T, our percentage take
    dominates the rail permanently and the model is monotone.
    """
    t = 1.0
    for x in range(1, 250_001):
        if x * FACILITATION_RATE > paybill_fee(x):
            # Confirm it holds all the way to the cap.
            if all(y * FACILITATION_RATE > paybill_fee(y)
                   for y in range(x, 250_001, 250)):
                t = float(x)
                break
    return t


# =============================================================================
# Per-programme economics
# =============================================================================
@dataclass
class Programme:
    name: str
    txns_per_year: int
    ticket_kes: float
    subscription_mo_kes: float
    members: int
    note: str = ""

    @property
    def throughput(self) -> float:
        return self.txns_per_year * self.ticket_kes

    @property
    def facilitation(self) -> float:
        return self.throughput * FACILITATION_RATE

    @property
    def subscription(self) -> float:
        return self.subscription_mo_kes * 12

    @property
    def revenue(self) -> float:
        return self.facilitation + self.subscription

    def rail_cost(self) -> float:
        return self.txns_per_year * paybill_fee(self.ticket_kes)

    @property
    def sms_cost(self) -> float:
        return self.members * NOTIFS_PER_MEMBER_MO * SMS_COST * 12

    @property
    def overhead(self) -> float:
        return (SUPPORT_PER_GROUP_MO + INFRA_PER_GROUP_MO) * 12

    def gross_margin(self, bears_rail: bool) -> float:
        cost = self.sms_cost + self.overhead + (self.rail_cost() if bears_rail else 0.0)
        return self.revenue - cost

    def monthly_margin(self, bears_rail: bool) -> float:
        return self.gross_margin(bears_rail) / 12

    def ltv(self, bears_rail: bool, churn_mo: float = CHURN_MO) -> float:
        m = self.monthly_margin(bears_rail)
        return m / churn_mo if m > 0 else 0.0

    def payback_months(self, bears_rail: bool) -> float:
        m = self.monthly_margin(bears_rail)
        return CAC_PER_GROUP / m if m > 0 else float("inf")


CHAMA = Programme("Chama 25ppl x 2,000/mo", 300, 2_000, 500, 25,
                  "doc pricing band: active association 500-1,500")
ESTATE = Programme("Estate 120hh x 3,500/mo", 1_440, 3_500, 1_500, 120,
                   "service charge, high count small ticket")
CEMENT = Programme("Cement club 680 x 47,000", 2_720, 47_000, 3_000, 680,
                   "680 participants, 4 cycles/yr, ~59 bags each")
CREW = Programme("Work crew 40 x 8,800/mo", 480, 8_800, 2_500, 40,
                 "40 workers, weekly wage disbursement")

PORTFOLIO = [CHAMA, ESTATE, CEMENT, CREW]


# =============================================================================
# Reporting
# =============================================================================
def rule(title: str, ch: str = "=") -> None:
    print()
    print(ch * 78)
    print(title)
    print(ch * 78)


def fmt(n: float) -> str:
    if n == float("inf"):
        return "inf"
    return f"{n:,.0f}"


def fmt_payback(months: float) -> str:
    """Payback reads as '<0.1m' rather than '0.0m' -- a rounded zero lies."""
    if months == float("inf"):
        return "never"
    if months < 0.1:
        return "<0.1m"
    return f"{months:.1f}m"


def section_1_fee_vs_rail() -> dict:
    rule("1. OUR FEE vs THE RAIL: percentage revenue against flat rail cost")
    print(f"{'ticket':>10} {'our fee':>9} {'paybill':>8} {'till':>7}   verdict")
    rows = []
    for t in (500, 1_000, 2_000, 3_500, 5_000, 10_000, 15_000, 25_000,
              47_000, 500_000, 3_200_000):
        f, p, g = t * FACILITATION_RATE, paybill_fee(t), buygoods_fee(t)
        verdict = "FEE COVERS RAIL" if f > p else "rail > our fee"
        rows.append({"ticket": t, "our_fee": f, "paybill": p,
                     "till": g, "verdict": verdict})
        print(f"{t:>10,} {f:>9,.0f} {p:>8,} {g:>7,.0f}   {verdict}")

    x = crossover_ticket()
    p = permanent_crossover()
    print()
    print(f">>> First crossover at KES {x:,.0f}; PERMANENT above KES {p:,.0f}.")
    print("    The tariff is a staircase and our fee is continuous, so the")
    print("    relationship is non-monotone: our fee crosses the rail, dips")
    print("    back under it on the next band, and only dominates for good")
    print(f"    above KES {p:,.0f}.")
    print("    Rail cost scales with TRANSACTION COUNT.")
    print("    Our revenue scales with TICKET SIZE.")
    print("    Chama contributions (2,000) sit far below. Procurement sits far above.")
    return {"first_crossover_ticket": x, "permanent_crossover_ticket": p,
            "rows": rows}


def section_2_unit_economics() -> dict:
    rule("2. THE ARCHITECTURAL FORK: who owns the collection rail")
    out = {}
    for label, bears in (("MODEL 1: group-owned rail (payer bears fee)", False),
                         ("MODEL 2: platform-aggregated (we bear fee)", True)):
        print()
        print(label)
        print(f"{'programme':<28}{'rev/yr':>10}{'rail':>10}{'GM/yr':>10}"
              f"{'GM%':>7}{'payback':>9}")
        rows = []
        for p in PORTFOLIO:
            gm = p.gross_margin(bears)
            rev = p.revenue
            pct = gm / rev * 100 if rev else 0.0
            pb = p.payback_months(bears)
            print(f"{p.name:<28}{rev:>10,.0f}"
                  f"{(p.rail_cost() if bears else 0):>10,.0f}"
                  f"{gm:>10,.0f}{pct:>6.0f}%{fmt_payback(pb):>8}")
            rows.append({"programme": p.name, "revenue": rev,
                         "rail": p.rail_cost() if bears else 0.0,
                         "gross_margin": gm, "gm_pct": pct,
                         "payback_months": pb,
                         "ltv": p.ltv(bears)})
        out["group_owned" if not bears else "aggregated"] = rows

    print()
    print(">>> Same product, same price, same customers.")
    print("    The only variable is custody of the rail.")
    return out


def section_3_edge_vs_attention() -> dict:
    rule("3. THE EDGE: revenue per member per year, utility vs attention")
    chama_rpm = CHAMA.revenue / CHAMA.members
    estate_rpm = ESTATE.revenue / ESTATE.members
    print(f"  Chama member            KES {chama_rpm:>6,.0f}/yr")
    print(f"  Estate household        KES {estate_rpm:>6,.0f}/yr")
    print(f"  Ad-funded social user   KES {AD_ARPU_KES_YR:>6,.0f}/yr  [ASSUME 20-100]")
    print()
    print(f"  Utility premium: {chama_rpm / AD_ARPU_KES_YR:.1f}x per member,")
    print("  and contractual rather than engagement-dependent.")
    return {"chama_per_member_yr": chama_rpm,
            "estate_per_member_yr": estate_rpm,
            "ad_arpu_yr": AD_ARPU_KES_YR,
            "multiple": chama_rpm / AD_ARPU_KES_YR}


def section_4_arr_path() -> dict:
    rule("4. PATH TO ARR (Model 1) and the USD reality check")
    mix = 0.85 * CHAMA.revenue + 0.15 * ESTATE.revenue
    print(f"  Blended ARR per group (85% chama / 15% estate): KES {mix:,.0f}")
    print()
    target_rows = []
    for target in (25e6, 50e6, 100e6, 250e6, 500e6, 1.29e9):
        n = target / mix
        print(f"  KES {target/1e6:>6,.0f}M ARR = USD {target/KES_PER_USD/1e6:>5.2f}M"
              f"  -> {n:>8,.0f} groups")
        target_rows.append({"arr_kes": target,
                            "arr_usd": target / KES_PER_USD,
                            "groups": n})

    usd10m = 10e6 * KES_PER_USD
    print()
    print(f"  USD 10M ARR requires KES {usd10m/1e6:,.0f}M = "
          f"{usd10m/mix:,.0f} groups.")
    print("  Subscriptions alone cannot reach venture scale in KES.")
    print("  Procurement take has to carry the number.")
    return {"blended_arr_per_group": mix, "targets": target_rows,
            "groups_for_10m_usd": usd10m / mix}


def section_5_procurement() -> dict:
    rule("5. PROCUREMENT IS THE REVENUE ENGINE")
    thru = CEMENT.throughput / 4  # one cycle
    fac = thru * FACILITATION_RATE
    rail = (CEMENT.txns_per_year / 4) * paybill_fee(CEMENT.ticket_kes)
    chama_sub = CHAMA.subscription
    print(f"  One cycle throughput         KES {thru:>12,.0f}")
    print(f"  Our 0.5% facilitation        KES {fac:>12,.0f}")
    print(f"  Rail, if we bear it          KES {rail:>12,.0f}")
    print(f"  Net per cycle, group rail    KES {fac:>12,.0f}")
    print(f"  Net per cycle, we bear rail  KES {fac - rail:>12,.0f}")
    print(f"  Chama annual subscription    KES {chama_sub:>12,.0f}")
    print()
    print(f"  One procurement cycle = {fac/chama_sub:.1f}x a chama's whole year")
    print(f"  under Model 1, or {(fac-rail)/chama_sub:.1f}x if we bear the rail.")
    print("  Chama is the habit layer. Buying clubs are the revenue line.")
    return {"cycle_throughput": thru, "cycle_facilitation": fac,
            "cycle_rail": rail, "chama_annual_subscription": chama_sub,
            "multiple_group_owned": fac / chama_sub,
            "multiple_aggregated": (fac - rail) / chama_sub}


def section_6_churn() -> dict:
    rule("6. WHAT THE LEDGER IS WORTH: churn sensitivity")
    m = CHAMA.monthly_margin(False)
    rows = []
    for c, label in ((0.030, "spreadsheet substitute"),
                     (0.025, "base case"),
                     (0.015, "branded statements + audit trail"),
                     (0.010, "multi-year ledger + annual accounts"),
                     (0.006, "records are the system of record")):
        ltv = m / c
        print(f"  churn {c*100:>4.1f}%/mo  LTV KES {ltv:>9,.0f}  "
              f"LTV/CAC {ltv/CAC_PER_GROUP:>6.1f}  [{label}]")
        rows.append({"churn_mo": c, "ltv": ltv,
                     "ltv_cac": ltv / CAC_PER_GROUP, "label": label})
    print()
    print("  The append-only ledger is the churn lever, not a compliance chore.")
    return {"monthly_margin": m, "rows": rows}


def section_7_assumptions() -> None:
    rule("7. ASSUMPTIONS THAT DECIDE THE ANSWER", "-")
    print(f"  SMS_COST             KES {SMS_COST}/msg   [ASSUME] - get 3 quotes")
    print(f"  CAC_PER_GROUP        KES {CAC_PER_GROUP:,}      [ASSUME] - is it 2,500 or 6,000?")
    print(f"  CHURN_MO             {CHURN_MO*100:.1f}%/mo      [ASSUME] - cohort a pilot")
    print(f"  AD_ARPU_KES_YR       KES {AD_ARPU_KES_YR}      [ASSUME] - sanity bound only")
    print(f"  NOTIFS_PER_MEMBER_MO {NOTIFS_PER_MEMBER_MO}         [ASSUME] - drives SMS line")
    print()
    print("  CAC and churn decide whether the chama business works at all.")
    print("  Everything else is second-order.")


def report() -> dict:
    return {
        "constants": {
            "kes_per_usd": KES_PER_USD, "vat_rate": VAT_RATE,
            "corp_tax": CORP_TAX, "sms_cost": SMS_COST,
            "cac_per_group": CAC_PER_GROUP, "churn_mo": CHURN_MO,
            "facilitation_rate": FACILITATION_RATE,
        },
        "s1_fee_vs_rail": section_1_fee_vs_rail(),
        "s2_unit_economics": section_2_unit_economics(),
        "s3_edge_vs_attention": section_3_edge_vs_attention(),
        "s4_arr_path": section_4_arr_path(),
        "s5_procurement": section_5_procurement(),
        "s6_churn": section_6_churn(),
    }


def main() -> None:
    as_json = "--json" in sys.argv
    if as_json:
        # Suppress the human report so stdout stays valid JSON.
        import contextlib, io
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            data = report()
        json.dump(data, sys.stdout, indent=2)
        print()
        return

    data = report()
    section_7_assumptions()

    # Headline is computed, never asserted -- it must survive a constant change.
    p = data["s1_fee_vs_rail"]["permanent_crossover_ticket"]
    # Swing only over the small-ticket recurring programmes, which is the
    # population the claim is actually about (crew has few members, low SMS).
    swing = [q.payback_months(True) / q.payback_months(False)
             for q in (CHAMA, ESTATE)]
    edge = data["s3_edge_vs_attention"]["multiple"]
    usd = data["s4_arr_path"]["targets"][2]["arr_usd"] / 1e6

    rule("HEADLINE")
    print(f"  1. Just above KES {p:,.0f} per transaction, the rail costs more than")
    print("     our fee earns. Never aggregate funds; externalise the flat fee.")
    print(f"  2. For small-ticket recurring programmes that one choice moves")
    print(f"     payback {min(swing):.1f}-{max(swing):.1f}x, before any pricing change.")
    print(f"  3. Utility ARPU beats attention ARPU {edge:.1f}x, contractually.")
    print(f"  4. KES 100M ARR is USD {usd:.2f}M. Procurement take must carry scale.")
    print()
    print(f"  (machine-readable: --json, {len(json.dumps(data))} bytes)")


if __name__ == "__main__":
    main()
