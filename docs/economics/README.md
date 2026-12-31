# Unit economics — the edge, hard-coded

`edge-model.py` is a single-file, dependency-free model with every constant
hard-coded on purpose. It exists so that the commercial argument can be
**falsified** rather than asserted: change a constant, re-run, and see whether
the conclusion survives.

```bash
python3 docs/economics/edge-model.py          # human-readable report
python3 docs/economics/edge-model.py --json   # machine-readable
```

## What it says

### 1. On small tickets, the payment rail costs more than our fee earns

Lipa na M-Pesa Paybill charges a **flat, banded** fee, capped at KES 108
([mobilemoney.co.ke][paybill]). Our facilitation fee is a **percentage**. They
scale in opposite directions: our revenue grows with *ticket size*, the rail cost
grows with *transaction count*.

| Ticket (KES) | Our 0.5% | Paybill fee | Verdict |
|---|---|---|---|
| 1,000 | 5 | 10 | rail > our fee |
| 2,000 | 10 | 20 | **rail > our fee** |
| 3,500 | 18 | 25 | rail > our fee |
| 10,000 | 50 | 48 | fee covers rail |
| 47,000 | 235 | 108 | fee covers rail |
| 500,000 | 2,500 | 108 | 23× coverage |

Because the tariff is a staircase, the comparison is **not monotone**: our fee
crosses the rail at KES 9,600, dips back under it on the next band, and only
dominates permanently above **~KES 11,400**. The model computes both crossings.

Consequence: never aggregate funds (ADR 0002). Chama contributions of KES 2,000
sit far below the line; procurement sits far above it.

### 2. One architectural decision moves payback 5–19×

| Programme | Group-owned rail | Platform-aggregated |
|---|---|---|
| Chama, 25 × KES 2,000/mo | GM 83%, payback **4.0 mo** | GM 16%, payback **20.8 mo** |
| Estate, 120 × KES 3,500/mo | GM 88%, payback **0.8 mo** | GM 5%, payback **15.1 mo** |

Same product, same price, same customers. Only variable: custody of the rail.

### 3. Utility ARPU beats attention ARPU ~7×

| Segment | Revenue / member / year |
|---|---|
| Chama member | KES 360 |
| Estate household | KES 360 |
| Ad-funded social user | KES 50 (assumption) |

And the utility figure is contractual rather than engagement-dependent.

### 4. Procurement is the revenue engine

One cement cycle (680 participants, KES 47,000 each, KES 31.96M throughput)
yields KES 159,800 of facilitation — **26.6× a chama's entire annual
subscription**, or 14.4× if we bore the rail. Chama is the habit layer; buying
clubs are the revenue line.

### 5. The sober USD check

Blended ARR per group is ~KES 14,130.

| Target | Groups needed |
|---|---|
| KES 100M (USD 0.78M) | 7,077 |
| KES 500M (USD 3.88M) | 35,386 |
| USD 10M (KES 1.29B) | **91,295** |

Subscriptions alone cannot reach venture scale in KES. Procurement take has to
carry the number.

### 6. The ledger is worth 2.5× LTV

| Monthly churn | LTV (KES) | LTV/CAC |
|---|---|---|
| 3.0% | 20,667 | 8.3 |
| 2.5% (base) | 24,800 | 9.9 |
| 1.5% | 41,333 | 16.5 |
| 1.0% | 62,000 | 24.8 |
| 0.6% | 103,333 | 41.3 |

Append-only records are the churn lever. That is the commercial justification for
ADR 0003, which otherwise looks like an engineering indulgence.

---

## Inputs

**Sourced** (verify before relying on them in a pitch):

- Paybill and Buy Goods tariffs — [mobilemoney.co.ke][paybill], [Safaricom][till]
- VAT 16%, corporate tax 30%, VAT registration threshold KES 5M — [Kenya tax summary][tax]

**Assumptions — these decide the answer:**

| Constant | Value | Why it is soft |
|---|---|---|
| `SMS_COST` | KES 0.80/msg | Get three bulk quotes; it moves ADR 0008 directly |
| `CAC_PER_GROUP` | KES 2,500 | Is it 2,500 or 6,000? Field-agent motion swings this hard |
| `CHURN_MO` | 2.5%/mo | Cohort a pilot; §6 shows how much it matters |
| `AD_ARPU_KES_YR` | KES 50 | Sanity bound only, not a researched figure |
| `NOTIFS_PER_MEMBER_MO` | 4 | Drives the SMS line, ~10.7% of gross revenue |

`CAC` and `CHURN` decide whether the chama business works at all. Everything else
is second-order.

## What the model does not include

Deliberately excluded, and each one biases the picture **optimistically**:

- Salaries. The model is contribution margin per group, not a P&L.
- Payment partner negotiation, float, and settlement risk.
- Support cost beyond KES 40/group/month — ADR 0004 argues this is understated
  under the group-owned rail.
- Bad debt, disputes, and refunds.
- VAT on our own fee once turnover passes KES 5M.
- The cost of building any of it.

Treat the figures as *relative* signals for comparing decisions, not as a
financial forecast.

[paybill]: https://mobilemoney.co.ke/guides/lipa-na-mpesa-paybill-charges-and-limits/
[till]: https://www.safaricom.co.ke/main-mpesa/for-your-business/business-till
[tax]: https://www.tuko.co.ke/facts-lifehacks/guides/647707-types-taxes-kenya-rates-required-to-pay-them/
