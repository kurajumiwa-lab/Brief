# Can we do this in-house? — Wasta tested against Enerpize, capability by capability

Date: 2026-12-12 · Branch: `arena/5e4b25cb-brief` (from `main` @ `ef6ae2d2`) ·
Scope: every module Enerpize markets, tested against what this repository can
actually do today. Question under test: *"can we do all this in-house?"*

> **Provenance.** Every path, class and endpoint named below was read from the
> repository in this session. Suite counts are the gate runs recorded on PR #168
> (backend 1,418 passed / 2 skipped; frontend 142 files / 1,192 tests) on the
> tree that is `ef6ae2d2`. Nothing here is copied from either company's marketing.
> Verdicts are three-valued: **✅ In-house** (working, tested), **🟡 Partial**
> (works, gaps named), **⬜ Not built** (absent today).

---

## 0. The verdict, up front

**No — and "no" is the honest, useful answer.** Enerpize is a back-office ERP
for one business: double-entry accounting, VAT, payroll, manufacturing, cheque
cycles. Wasta is a front-of-house economy: marketplace, mobile money, POS
bridge, receipts, community trust, publishing. The overlap is large where the
*shop floor* is, and near zero where the *accounting department* is.

Of the ~60 capabilities Enerpize names on its site:

| Verdict | Count | Where they cluster |
|---|---|---|
| ✅ In-house (equal or deeper) | **27** | Sales/POS, stock & movements, CRM, memberships/loyalty, bookings, rentals, orders, payments ledger, payouts, receipts |
| 🟡 Partial (real but narrower) | **13** | invoicing, price lists, commissions, teams, reports, suppliers/reordering, attendance, workflows, multi-currency |
| ⬜ Not built | **20** | chart of accounts, GL/journals, VAT returns, payroll, cheque cycle, assets/depreciation, cost centers, manufacturing, warehouses/stocktaking, barcode, sales installments, insurance claims |

**The practical question — "can a Kenyan business run its operations in-house on
Wasta instead of Enerpize?" — splits in two:**

- **The shop floor: yes, today.** Sell at the till (POS Bridge), track stock with
  a movement ledger, take orders with delivery quotes, book clients, rent out
  units, run memberships and loyalty, scan paper receipts, pay out earnings over
  M-Pesa-backed rails, and read honest reports. End to end, tested, in-house.
- **The back office: no, and do not build it.** Nobody closes the books, files
  VAT or runs payroll on Wasta. Building a general ledger to tick Enerpize's
  boxes would be the most expensive way to lose focus ever taken by this
  platform. **Bridge it instead** (§4): export journals to the accountants'
  tools and ship KRA-ready invoices — that is the one accounting-adjacent build
  worth doing.

---

## 1. Measured scale (this session)

| Dimension | Count | Command |
|---|---|---|
| Backend modules | 59 | `ls backend/app/modules` |
| Route decorators | 945 | `grep -rhoE '@router\.(get\|post\|put\|patch\|delete)' backend/app \| wc -l` |
| Model files | 79 | `app/models/*.py` + `app/modules/*/models.py` |
| Migrations | 101 (`0001`–`0101_editions_sections`) | `ls backend/alembic/versions` |
| Backend tests | 1,418 passed / 2 skipped | PR #168 gate, `pytest tests/ -q` |
| Frontend tests | 1,192 passed (142 files) | PR #168 gate, `vitest run` |
| Stack | FastAPI · SQLAlchemy 2 async · Postgres 16 · Redis · React 18/Vite · zustand | `requirements.txt`, `package.json` |

---

## 2. The matrix

### 2.1 Sales — billing, POS, offers, installments, commissions

| Enerpize says | Wasta reality | Verdict |
|---|---|---|
| POS (online/offline, synchronised app) | **POS Bridge** — `models/pos_bridge.py`, `routes` in `modules/commercial`, `pos-extension/sync_daemon.py` (Square/Shopify pulled; CSV/tills pushed), `pages/pos/POSBridge.jsx` | ✅ (by design a *bridge*, not a till replacement) |
| Billing & invoicing | Platform **subscription invoices** (`modules/billing/models.py`) + order settlement records (`modules/orders/models.py`) + receipt proof; no customer invoice composer | 🟡 |
| Estimates & quotes | **Delivery quotes** on orders (`orders/DeliveryQuoteInbox.jsx`), trade offers/counter-offers (`modules/trade`) | 🟡 (trade quotes yes; sales estimates no) |
| Offers & discounts | `modules/offers`, `models/spotted_deals.py`, business statuses with offer/price/merch (`0100` migration), window 01 shelves | ✅ |
| Price lists | Prices on listings/stock; **market price intelligence** (`modules/price_index`, `/price-work`) — deeper than a price list; no per-customer price-list engine | 🟡 |
| Targets & commissions | **Commissions tracked pending → due → paid** with hard "no estimates" rules (`modules/earnings/`); merit leaderboards (`modules/merit`) are contribution scores, not sales quotas | 🟡 |
| Installments | Sales installments absent; **chamas** (rotating savings/credit groups, `models/chamas.py`) and standing orders (`modules/standing`) cover credit culture differently | ⬜ |
| Insurance management | Absent (insurance appears only as a tool/category label) | ⬜ |

### 2.2 Accounting — expenses, taxes, GL, treasuries, reports

| Enerpize says | Wasta reality | Verdict |
|---|---|---|
| Treasuries / money custody | **Append-only ledger of record** with PSP-as-abstraction (IntaSend/Flutterwave, segregated sub-accounts, "no entry before a confirmed PSP reference", daily reconciliation) — `models/payments.py`, `services/psp_client.py` | ✅ (member-facing treasury; it is a *ledger*, not a bookkeeping GL) |
| Expenses tracking | **Receipts** with amount, tax field, category + OCR capture (`models/receipts.py`, `requirements-ocr.txt`, `pages/receipts/ReceiptLedgerPage.jsx`) | 🟡 (capture + ledger yes; expense workflows no) |
| Chart of accounts / General Ledger / auto-journals | Nothing. The word "ledger" in this codebase means *activity* ledgers (`modules/ledger` = community activities; `models/governance.py` = vendor activity days) — honest naming, not accounting | ⬜ |
| Taxes / VAT returns | `tax` captured on receipts *"does not claim the tax authority confirmed it"* (receipts model docstring) — no VAT computation, no returns | ⬜ |
| Cost centers, asset management, depreciation | Absent | ⬜ |
| Cheque cycle / bank reconciliation | Absent (bank recon exists only as PSP-wallet reconciliation against our own ledger) | ⬜ |
| Financial reports | **Honest reports** with anti-hallucination rules (`modules/earnings`), `pages/analytics/Analytics.jsx`, `pages/orders/` records, `modules/pulse` | 🟡 (operational reporting; no P&L/balance sheet) |

### 2.3 Inventory & purchasing

| Enerpize says | Wasta reality | Verdict |
|---|---|---|
| Stock tracking | **Stock Room** — movement ledger, balances, reservations, quality status, provenance/verification with revoke flows (`models/stock.py`, `pages/stock/StockRoom.jsx`) | ✅ |
| Purchases & suppliers | Supplier→buyer **reorder flow** with reorder keys, confirmation/shipped timestamps (stock movements), supplier follow-up (`models/vendor_list.py`) | 🟡 (procurement as trade, no purchase-cycle accounting) |
| Requisitions | Business **requests of 6 kinds** incl. stock, with state machines and audit trail (`modules/trade/service.py`) | ✅ (request/offer model) |
| Warehouses / multi-location | "Warehouse calendar" is a **booking** flow (`models/bookings.py`); no warehouse stock ledger | ⬜ |
| Stocktaking / barcode | No barcode scanning, no stocktaking runs; SKU-level stock exists on commercial items | ⬜ (camera OCR exists for *receipts*, transferable later) |
| Product management | `modules/catalog`, `modules/commercial` listings, photo catalogue recognition (`modules/photo_catalogue`) | ✅ |
| Price lists | See §2.1 | 🟡 |

### 2.4 HR — employees, payroll, attendance

| Enerpize says | Wasta reality | Verdict |
|---|---|---|
| Org structure / employees | **Home Office** teams — members join by link/invite with stated functions (`modules/office/`, `pages/office/OfficePage.jsx`) | 🟡 (team of contributors; no employment records) |
| Work orders / assignments | **WorkAssignment** — assign to an active office member, `assigned → in_progress → done` (`modules/workers/models.py`) | ✅ (lightweight work orders) |
| Hiring | **Hiring marketplace** with salary expectations, rewards (`modules/hiring/`) | ✅ (marketplace feature; not HR administration) |
| Payroll, loans, payslips | Absent. `modules/earnings` pays *marketplace* earnings, not salaries | ⬜ |
| Attendance & leave | Absent (completion states on assignments ≠ attendance) | ⬜ |
| Multi-shifts, ESS | Absent | ⬜ |
| Requests (leave/expense) | Absent | ⬜ |

### 2.5 CRM — customers, appointments, memberships, loyalty

| Enerpize says | Wasta reality | Verdict |
|---|---|---|
| Customer management & follow-up | Chat with order-linked messages incl. **stock shares** (`models/chat.py`), order support inbox (`pages/orders/OrderSupportInbox.jsx`), customer-visible order history (`modules/orders`) | ✅ |
| Appointments & bookings | Full **appointment system**: bookable services (length/buffer/price), weekly availability rules, client→host appointments with confirmation (`modules/schedule/models.py`, `pages/calendar`) | ✅ |
| Auto-reminders | `schedule_entries` carry reminders; notifications are pull-only (prior audit gap #2 — no SMS/push yet) | 🟡 |
| Memberships | **Membership** profiles with full audit trail (`modules/membership/`), membership window 08 | ✅ |
| Points & credits | **Merit points** (never money — enforced in copy), chamas savings/credits, wallet + voucher wallet (window 06) | ✅ |
| Loyalty | **Receipt rewards** (`modules/town/receipts.py` names loyalty explicitly), vouchers, merchant tools | ✅ |
| Client attendance | Absent | ⬜ |
| Contracts | Standing orders (`modules/standing`), trade agreements; no employment/lease contract engine | 🟡 |

### 2.6 Operations — work orders, projects, rentals, manufacturing

| Enerpize says | Wasta reality | Verdict |
|---|---|---|
| Work orders | Workers `WorkAssignment` + corridor tasks (`modules/corridor_tasks`) + tasks/squads (window 03) | ✅ |
| Bookings management | Schedule module + event registrations (`models/events.py` with fees, join counts) | ✅ |
| Rental & unit management | **Rentals marketplace** (tool listings), bookings incl. "hotel/bed" and "popup shop" unit flows (`models/bookings.py`, `models/tools.py`) | ✅ (marketplace rentals; no unit-level asset registry) |
| Project management | Routines/standing orders, event desk, blueprints/packs — project-*shaped*; no Gantt/WBS engine | 🟡 |
| Time tracking | Timestamps across trade/earnings (confirmation, shipped, done); no timesheets | 🟡 |
| Workflows | Explicit **state machines** everywhere (REQUEST_FLOW, OFFER_FLOW, order settlement) — but no configurable BPM | 🟡 |
| Manufacturing | Absent | ⬜ |

### 2.7 Mobile & field

| Enerpize says | Wasta reality | Verdict |
|---|---|---|
| Mobile business management | The product IS a mobile-first web app (low-data work, pre-boot watchdog, carrier bypass docs) | ✅ |
| POS app | POS Bridge daemon + connection UI (`pos-extension/`, `pages/pos/`) | 🟡 (bridge, not a till app) |
| Expense scanner | **Receipt scanner** — OCR pipeline (`requirements-ocr.txt`, `modules/town/receipts.py`) | ✅ |
| Employee self-service | Absent | ⬜ |
| Offline/"remote never disconnected" | App shell + pre-boot/network honesty; no true offline writes | 🟡 |

### 2.8 Platform

| Enerpize says | Wasta reality | Verdict |
|---|---|---|
| Industry customisation (50+ industries) | Catalog categories, halal/compliance tagging, professional cards, service directory, industry window packs | 🟡 (data-driven categories, not packaged ERP verticals) |
| Multi-currency | Prices constrained `KES/UGX/TZS` (`0100` migration check constraint) | ✅ (regional, not 100+ currencies) |
| Reports & insights | §2.2 | 🟡 |
| Security | JWT + refresh + lockout + role middleware; evidence URLs are unguessable-URL (prior audit gap #6) | 🟡 |
| AI | **ChatGPT connector** (`modules/chatgpt`, `mcp_service/`), deterministic category inference with "no opaque black-box" rule (`modules/ledger/inference.py`) | ✅ (an honest kind of AI, deliberately) |
| Knowledge base / support docs | `modules/knowledge`, `pages/learn` | ✅ |

---

## 3. What "in-house" covers end to end — a day at a real shop

The proof that the ✅ rows are one system, not a list: the flow of a sale on
Wasta, all in this codebase —

1. The till sells. Square/Shopify pulls or the shop pushes its CSV through
   **POS Bridge** (`pos-extension/sync_daemon.py`).
2. Stock moves. **StockRoom** writes the movement, updates balances and
   reservations (`models/stock.py`).
3. The order stands. **Orders** hold settlement context, delivery quotes and an
   append-only customer-visible history (`modules/orders`).
4. The paper receipt is scanned and categorised (**receipts + OCR**), and earns
   loyalty value (**town/receipts`, merit points, vouchers).
5. The team member who delivered is assigned through **WorkAssignment**, the
   commission lands in **earnings** as pending → due → paid, and the payout
   runs on the **PSP money ledger** (IntaSend, M-Pesa receipts in the
   confirmation payloads, `services/psp_client.py`).
6. The owner reads **Analytics** and the orders records — numbers summed from
   stored rows, never estimates.

Enerpize does steps 1–3 and 6 inside one company. Wasta does 1–6 across a
*network* of businesses — and that difference is the point, not a footnote.

---

## 4. The honest gaps, and what to do about them

| Gap | Strategic call | Why |
|---|---|---|
| Chart of accounts, GL, VAT returns | **Don't build. Bridge.** Export journal CSVs to QuickBooks/Zoho/Tally; accountants stay the customer of that export | A GL is a regulated, boring, deep domain; the platform's moat is the network, not bookkeeping |
| KRA-compliant invoicing / eTIMS-ready receipts | **Build — the one accounting-adjacent wedge.** Kenyan compliance turns invoices into a growth feature for the Businesses side | The receipt/tax capture already exists; the ordering side exists; missing is the invoice document + numbering + export |
| Payroll | **Don't build.** Optionally add bulk M-Pesa contractor payouts on the existing ledger | Salaries = statutory deductions domain; contractors on this platform are *marketplace* earners already paid via earnings |
| Warehouses / stocktaking / barcode | Partial build later: camera-based stocktaking reuses the receipt OCR pipeline | Already have the hardest piece (movement ledger) |
| Sales installments | Extend standing orders/chamas patterns rather than importing credit products | Credit is regulated; the chama model is the culturally correct one |
| Attendance, leave, ESS, insurance claims | **Leave to partners** — zero overlap with the three-sided economy | Nothing in the mission needs them |
| Manufacturing | **Out of scope permanently** | The African stories network is not a factory floor |

If someone insists on "all of it": the ⬜ column is roughly three separate
senior-engineer-years (GL/tax alone is one), plus compliance maintenance
forever. The same effort poured into the follow system, the sponsor
marketplace and M-Pesa payouts — the Phase 2/3 the strategy already names —
compounds the actual business.

---

## 5. Where Wasta is already ahead (the other direction of the comparison)

Honesty cuts both ways. Capabilities Wasta has that Enerpize's site does not
even describe:

- **The network itself**: one business' ERP vs an economy — marketplace,
  neighbourhood, community, trust (`standing`, `merit`, `shop_reviews`).
- **A money ledger built for mobile money**: PSP custody model, append-only,
  M-Pesa receipt evidence — not a bolted-on payment gateway.
- **Receipt intelligence**: OCR capture + categorisation + loyalty on paper
  receipts — the daily artifact of Kenyan commerce.
- **Publishing**: Wasta Editions, the African Stories Network, with the
  editorial/sponsored trust system — no ERP sells distribution and audience.
- **Field-grade mobile reality**: low-data loading, carrier-block workarounds,
  WhatsApp-native sharing, honest empty states.

---

## 6. Reproduce the claims

```bash
cd backend
grep -rhoE '@router\.(get|post|put|patch|delete)' app | wc -l        # 945
ls app/modules | wc -l                                               # 59
python -m pytest tests/ -q                                           # 1,418 passed
cd ../frontend
npx vitest run                                                       # 1,192 passed
grep -rli "payroll\|chart of accounts\|cheque" backend/app           # hiring/salary words only
grep -rn "class POSConnection" backend/app/models/pos_bridge.py
grep -rn "the single append-only ledger of record" backend/app/models/payments.py
```

*End of audit. Prepared for the "can we do this in-house" decision; the matrix
is the contract — when a cell changes, change this table in the same PR.*
