# Implementation brief — KRA-ready invoicing & the accountant's bridge

Date: 2026-12-12 · Branch: `arena/5e4b25cb-brief` · Follows: `docs/enerpize-capability-audit.md` §4
Scope: the one accounting-adjacent build the audit recommended — compliant tax
invoices for Kenyan sellers, and journal exports to the accountants' tools
(the "don't build a GL, bridge it" line). Implementation-ready: data model,
API, surfaces, tests, phases, decision gates.

> **Provenance.** Code anchors were read from this repository in this session.
> Compliance facts come from public 2026 sources listed in §10 — this brief is
> engineering scope, **not tax advice**. Every item in the §9 VERIFY list must
> be confirmed with a Kenyan tax agent (and KRA's published material) before
> Phase 2 is switched on.

---

## 1. Why now

KRA has required electronic tax invoices for **every person carrying on
business** in Kenya since 1 Sep 2023 (Tax Procedures Act s.23A, Finance Act
2023; Electronic Tax Invoice Regulations, Legal Notice 64/2024) — VAT
registered or not. Since **1 Jan 2024** an expense without a valid eTIMS
invoice is non-deductible, and since **1 Jan 2026** KRA validates declared
income and expenses against eTIMS data at filing. Corporate buyers already
refuse non-compliant invoices ("reissue with my PIN" is the number-one
support ticket in this category). Our Businesses side serves exactly the
sellers who must comply and cannot afford a compliance accountant.

**The product promise this unlocks:** a seller on Wasta can issue the invoice
their buyer will actually accept, from the order they already have, and hand
their accountant a clean journal — without leaving the platform.

## 2. The one honesty rule (governs everything below)

An invoice is only a **compliant tax invoice** when it carries KRA's control
number (CU invoice number) and KRA's QR code — which arrive **after
transmission to KRA**. Everything we can generate alone is a *commercial
invoice, pre-fiscalisation*. Therefore:

- Phase 1 ships **"commercial invoice (pre-fiscalisation)"** documents —
  every mandatory field we can produce, numbered, immutable, exportable —
  watermarked exactly that, and never sold as compliant.
- Phase 2 adds **transmission and signing** (control number + QR back from
  KRA), and only then does the product say "tax invoice". The send button
  becomes "Issue tax invoice" only when the channel is live for that seller.
- If Phase 1 is all a seller has, the UI says where the gaps are. We do not
  let a small trader believe a pro-forma is a tax invoice.

## 3. What the law requires on the face of it (fields we must model)

From the regulations as summarised by the sources in §10 (each item = a data
field; the contract with KRA is the field list):

| # | Field | Where it comes from | Phase |
|---|---|---|---|
| 1 | Seller's KRA PIN (11-char: `A`/`P` + 9 digits + check letter) | seller tax profile | 1 |
| 2 | Seller registered name & address | seller tax profile | 1 |
| 3 | Buyer's PIN (mandatory for B2B / deductibility) | captured at checkout/quote — the #1 omission | 1 |
| 4 | Serial number (per seller, gapless, immutable) | numbering engine (§5) | 1 |
| 5 | Unique invoice identifier + unique system identifier | our UUID + system code | 1 |
| 6 | Issue date **and time** (naive Nairobi wall-clock, matching `modules/schedule` convention) | clock at issue | 1 |
| 7 | Lines: item code (KRA classification), description, quantity, unit of measure, unit price | catalog/order lines | 1 (item codes verify §9) |
| 8 | Tax rate code per line: `standard_16` / `special_8` / `zero` / `exempt` / `out_of_scope` | product tax setting | 1 |
| 9 | Totals: taxable + tax per rate, gross total | computed, server-side | 1 |
| 10 | Credit/debit note references the original invoice number | credit-note lifecycle | 1 |
| 11 | KRA control number (CU invoice number) | **returned by KRA** | 2 |
| 12 | KRA QR code | **returned by KRA** | 2 |

Delivery format is free — print slip, PDF, QR on screen, **WhatsApp link** —
so we ship WhatsApp-native delivery via the existing `lib/pageShare.js`
pattern plus a print-optimised view (browser "Save as PDF"; no server PDF
dependency in v1 — `backend` has none today).

**Statutory exclusions** (no e-invoice required): emoluments/PAYE, imports,
investment allowances, airline tickets, interest/bank charges with final tax,
final withholding tax payments, non-resident services without a Kenyan PE.
The engine models these as `out_of_scope` lines, not silence.

## 4. Deliverables

**A. Invoice engine** (Phase 1) — the document, numbering, lifecycle, buyer
PIN capture, delivery, export.
**B. Fiscalisation channel** (Phase 2) — transmit at point of issue, receive
control number + QR, outage queue with the 24-hour notification workflow.
Build-vs-partner gate at §8.
**C. Journal export — the accountant's bridge** (Phase 1.5) — deterministic
double-entry exports of the money we already track, to QuickBooks/Zoho/Xero
CSV and a generic format. Explicitly **not** a general ledger.

## 5. Data model (migration `0102_invoicing`, additive)

```
seller_tax_profiles
  vendor_id (FK vendors, unique)      -- one profile per seller
  kra_pin  VARCHAR(11)  CHECK (kra_pin ~ '^[AP][0-9]{9}[A-Z]$')
  registered_name, address, phone
  vat_status  ('vat_16' | 'non_vat' | 'out_of_scope')     -- drives rate codes
  invoice_series  CHAR(1) default 'A', credit_series 'C'
  next_serial BIGINT default 1        -- allocated under row lock
  account_map JSONB                    -- journal export mapping (§7)
  fiscal_status ('pre_fiscal' | 'pending_channel' | 'etims')

invoices
  id UUID, seller_id FK vendors
  series CHAR(1), serial BIGINT        -- UNIQUE (seller_id, series, serial)
  kind ('sale' | 'credit' | 'debit')
  original_invoice_id FK invoices NULL  -- required for credit/debit
  status ('draft' | 'issued' | 'transmitted' | 'signed' | 'void')
  issued_at, transmitted_at, signed_at
  buyer_name, buyer_pin VARCHAR(11) NULL, buyer_contact
  currency ('KES')                     -- KES only in P1 (0102 pattern allows UGX/TZS later)
  totals JSONB                         -- per-rate {taxable, tax} + gross
  qr_payload TEXT NULL, control_number VARCHAR NULL   -- P2
  source_movement_id FK stock_movements NULL          -- one-tap from an order
  UNIQUE (seller_id, series, serial)

invoice_lines
  invoice_id FK, position
  item_code VARCHAR, description, quantity NUMERIC, unit VARCHAR
  unit_price_cents BIGINT, rate_code ('standard_16'|'special_8'|'zero'|'exempt'|'out_of_scope')
  taxable_cents, tax_cents             -- computed server-side, stored

invoice_events                           -- append-only (pattern: modules/fees)
  invoice_id, event ('created'|'issued'|'transmitted'|'signed'|'voided'|'exported'),
  actor_id, at, detail JSONB

fiscal_outbox                            -- P2 transmission queue
  invoice_id, attempts, last_error, queued_at, sent_at
  outage_opened_at                       -- drives the 24h KRA-notification flag
```

Numbering rules (the fiscal core): serials are allocated **in the insert
transaction** under a row lock on `seller_tax_profiles.next_serial` (the
codebase already has row-locking patterns in `models/market_locks.py`).
Gapless by construction; voided invoices keep their number (`status='void'`,
never delete); credit notes live on their own series and must name an
original; issued invoices are immutable except by credit note.

## 6. API surface (`app/modules/invoicing/`)

```
POST   /api/invoicing/profile                 create/update seller tax profile
GET    /api/invoicing/profile/me
POST   /api/invoicing/invoices                draft (from movement id, or standalone lines)
GET    /api/invoicing/invoices?status=&from=&to=&page=
GET    /api/invoicing/invoices/{id}           full document + events
POST   /api/invoicing/invoices/{id}/issue     allocate serial, freeze, emit event
POST   /api/invoicing/invoices/{id}/credit    credit note referencing it
POST   /api/invoicing/invoices/{id}/void      draft-only
GET    /api/invoicing/invoices/{id}/print     print-optimised HTML (WhatsApp/PDF)
GET    /api/invoicing/exports/journal?from=&to=&format=qbo|zoho|xero|csv
POST   /api/invoicing/exports/journal         writes an export event + manifest
```

Validation mirrors `modules/editions/schemas.py` discipline (`extra="forbid"`,
clean-link style rules): PIN regex server-side; rate-code allowed only per
`vat_status` (a `non_vat` seller cannot issue `standard_16` lines); totals
recomputed server-side and compared to any client claim (never trusted).

## 7. Journal export — the bridge spec (deliverable C)

Source events → double-entry rows. Everything below already exists as
authoritative rows; the export only *reads*:

| Source | Account (default map) | Notes |
|---|---|---|
| `modules/orders` settlements | Sales (4xxx), Cash/M-Pesa (1xxx) | per movement |
| `models/payments.py` ledger entries | Cash/M-Pesa, Receivable, Payouts payable | the append-only money ledger |
| `modules/fees` fee ledger | Fees expense / Fee income | platform fees |
| `models/receipts.py` | Purchases/Expenses (+ tax field → VAT input) | the OCR'd receipts |
| `modules/earnings` paid rows | Payouts payable → Cash | pending≠due≠paid respected |

Each seller maps accounts in `seller_tax_profiles.account_map` (settings UI
ships a sensible default set: Sales, VAT Output, VAT Input, Cash/M-Pesa,
Bank, Receivable, Payable, Fees, Payouts, Expenses). Export = rows
`{date, reference, memo, account_code, debit, credit, counterparty}` with a
**manifest hash** (deterministic: same period → same bytes), formats:
QuickBooks Online journal CSV, Zoho Books journal CSV, Xero journal CSV,
generic CSV/JSON. History row per export (`invoice_events`-style table or fee
ledger pattern) so an accountant can prove what was handed over.

## 8. Phases, sizing, decision gates

| Phase | Content | Rough size | Gate |
|---|---|---|---|
| **P1 — the document** | migrations, numbering engine, invoice + lines + events, composer UI, one-tap-from-order, buyer-PIN capture, credit notes, print/WhatsApp, profile settings, tests | ~2 engineer-weeks | §9 VERIFY items 1–3 confirmed |
| **P1.5 — the bridge** | journal export module + 4 formats + account-map UI + manifest | ~1 engineer-week | none |
| **P2 — fiscalisation** | channel integration (transmit/control number/QR, outage queue, 24h-notice workflow, "Issue tax invoice" switch-on) | **gated** | build-vs-partner below |
| **P3 — stock records** | item-code catalogue per KRA classification; stock movement → eTIMS stock records (the regulations also require stock records) | ~1 week | after P2 |

**P2 build-vs-partner (the real decision):** KRA offers several eTIMS
channels (device/OSCU-class hardware, eTIMS Lite/web software, and
third-party fiscalisation providers). Direct device/OSCU certification is a
multi-month compliance project and is **not** our core competence. The brief
recommends: **partner for the channel, own everything around it** — our
numbering, our documents, our queue, our UX; the partner does the signed
transmission. Exact partner/SDK choice is a business decision + §9 item 5.

## 9. VERIFY list (before P1 lands, hard-contract with a tax agent)

1. **Rate codes**: which supplies fall under the 8% "special" rate; exact
   semantics of `exempt` vs `out_of_scope` vs `zero` for our seller mix.
2. **Buyer-initiated invoicing**: one 2026 source says the KES 5M-turnover
   small-seller exemption (buyer issues on seller's behalf) was removed;
   another still describes it. Which regime applies to our sellers in Dec 2026?
3. **Numbering**: KRA's exact expectations for seller serial series (format,
   yearly reset vs continuous, whether OUR serial is the "invoice serial" or
   whether the eTIMS channel assigns it at transmission).
4. **Item codes**: how far the Commissioner's classification must go for
   retail/service micro-sellers (per-SKU? category-level?).
5. **Channel**: current list of approved software channels / fiscalisation
   providers and their API surfaces (the sandbox cannot reach etims.kra.go.ke;
   nobody should code against this from memory).
6. **Penalty exposure wording** (sources differ: up to KES 1M or 10% of tax;
   or twice the tax under s.86) — our UI warning copy must quote the right one.
7. **Non-Kenyan sellers** (UGX/TZS pricing exists in the codebase): out of
   scope for P1 — confirm no cross-border invoicing obligations we'd trip.

## 10. Sources (external, read 2026-12-12)

- [1] Veira — "How to issue a KRA-compliant eTIMS invoice (2026)" — https://www.veirahq.com/etims/how-to-issue-invoice/
- [2] InvoiceDataExtraction — "Kenya eTIMS Requirements: A Finance Team Guide" — https://invoicedataextraction.com/blog/kenya-etims-requirements
- [3] Clay Law — "Kenya eTIMS Mandatory Invoicing" — https://clay-law.com/kenya-etims-mandatory-invoicing/
- [4] LookupTax — "Kenya VAT guidelines" — https://lookuptax.com/docs/country/kenya-vat-guidelines-indirect-tax
- [5] Tuko — "10 expenses KRA requires eTIMS invoices" — https://www.tuko.co.ke/business-economy/money/618578-list-expences-kra-requires-etims-invoices-2026/

These are secondary summaries of the Tax Procedures Act and Legal Notice
64/2024. They agree on the field list and the 2026 validation change; where
they disagree (§9.2, §9.6) the disagreement is recorded rather than resolved.

## 11. Test plan

Backend (`tests/test_invoicing.py`, `tests/test_journal_export.py`):
- serial allocation under concurrency (two parallel issues → no gap, no dup);
- void keeps number; credit note requires and names its original; issued
  invoices immutable;
- totals maths per rate code incl. mixed-rate baskets (pharmacy example);
- PIN regex + rate-code/vat_status matrix (a `non_vat` seller cannot emit
  `standard_16`);
- out_of_scope statutory exclusions render as excluded lines;
- journal export determinism (same period → identical bytes; manifest hash),
  and that pending earnings never export as paid;
- outbox: outage state + 24h notification flag behaviour (P2).

Frontend (`src/test/invoicing*.test.jsx`): composer from an order, buyer-PIN
prompt visibility rules (B2B vs B2C), the pre-fiscalisation watermark text,
print view field completeness, WhatsApp share carries the invoice link,
account-map settings round-trip.

## 12. Where it lives in the product

- Window 04 **My Business** gains two shelves (unique routes per the registry
  rules): `/office/invoices` (the composer + list + print) and
  `/office/books` (the accountant's door: exports + manifest history).
- Order detail pages gain "Create invoice" (one tap, source movement wired).
- Checkout/quote flows gain the buyer-PIN field with the B2B helper copy —
  capturing the PIN **before** the invoice is raised, the omission the
  sources call the most common.
- Receipts (the expense side) stay as they are; exports in §7 read them.

---

*Scope contract: P1 + P1.5 as above are the build order unless the VERIFY
list forces a reshape. P2 is a partner decision first, code second. When a
VERIFY answer changes a field, this brief changes in the same PR.*
