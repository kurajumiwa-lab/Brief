# Brief

**The digital connection layer for everyday trade.** A network for people who
already trade with each other — market traders, kiosk owners, wholesalers,
couriers, hotel suppliers — where every account is a business and the record of
what was bought, sold and delivered is what makes the next trade possible.

This README describes the application as it is built today. It was previously
621 lines announcing a product called "My Shop App", alongside nine root
documents describing a fifth product called "Byway" that no longer exists. Those
are gone.

## Creator and sales tools

Sign in with your existing account. **Home → Quick actions** sits directly below search. For a specific editor, use **Create → Business publishing**.

| Tool | From Home | To publish from Create |
|---|---|---|
| **Creator Hub** | **Edit rate card** — open your service packages and prices | **Edit rate card** (`/creator-hub`) |
| **Brand Campaigns** | **Hire a creator** — browse briefs, invitations and bookings | **Write a campaign brief** (`/campaigns#campaign-editor`) |
| **GrabHub** | **Find referral offers** — choose an offer to get a code | **Publish a referral offer** (`/grabhub?tab=publish`) |

**Profile → Sales and creator tools** keeps all three workspaces together above the work photos. Opening a shortcut does not publish anything.

**GrabHub (Kenya pilot):** In **Profile → GrabHub** (`/grabhub`), publish a KES counter offer and reward a creator or scout for a paid sale or first paying customer. The buyer needs no account. Private results are merchant-reported, not bank-verified; clicks and enquiries never count. See the [pilot offer, economics and acceptance test](docs/grabhub-kenya-pilot.md). TikTok linking and read-only ChatGPT access now default on **when configured**; neither is needed for GrabHub, and neither grants access without consent.

---

## Marketing decks

On **Home → Marketing decks**, swipe through niche articles, product specifications and marketing features. Tap a cover to read the slides and speaker notes or download the editable PowerPoint. **Add deck** saves a personal copy for this account on this browser; it does not publish to the network. See [adding personal decks and shared editions](docs/marketing-decks.md).

## What the application is

Five destinations, and everything else is a row inside one of them.

| Tab | Route | What it answers |
|---|---|---|
| **Home** | `/` | What is happening for *me* today |
| **Explore** | `/regions` | What is happening *here* |
| **Create** | `/create` | Publish one thing |
| **Inbox** | `/inbox` | What is waiting on me |
| **Profile** | `/you` | My page, my rank, my identity |

The full sitemap is `frontend/src/App.jsx`. The five destinations
are declared in `frontend/src/config/navigation.js`, which is the single source
of truth for navigation. Old URLs still resolve — a link in a WhatsApp thread
must keep working — but only five are *navigation*.

### The Inbox

One screen. `pages/inbox/InboxPage.jsx`. It used to be four:

| was | now |
|---|---|
| `pages/activity/ActivityPage` | absorbed — its three-number summary, neighbourhood watches and grouped feed live in the Inbox |
| `pages/mail/MailPage` | absorbed — `/mail` renders the Inbox filtered to conversations |
| the notification bell | the same feed, same page |
| `/inbox` | the page itself |

`/activity` and `/mail` are kept as routes so old links work, and both render
the one Inbox. Every notification type the backend can emit maps to a real route
in `frontend/src/config/constants.js`; `tests/notificationRoutes.test.js` fails
the build if one does not.

---

## Repository layout

```
backend/            FastAPI application
  app/routes/       older route modules
  app/modules/      domain feature modules
  alembic/versions/ ordered migrations, single head
  tests/            API, isolation and migration checks
mcp_service/        separate, opt-in Streamable HTTP/OAuth service
frontend/           React + Vite single-page app
  src/pages/        route-level screens
  src/components/   shared UI
  src/styles/tokens.css   every colour, spacing and shadow
  src/test/         93 test files
docs/briefs/        design and scope notes that are still true
docs/architecture/  ADRs, hard-coded economic model, testing strategy, design artifacts
db/schema/          reference DDL for tenancy, payments and ledger (not applied migrations)
.github/workflows/  CI: tests, build, compile check, migration-head check

See [docs/architecture/README.md](docs/architecture/README.md) for the decision
records, the runnable unit-economics model and the clickable design prototypes —
and for how those artifacts relate to the application as built today.
```

**The backend has two generations of structure** — `routes/` and `modules/` —
and both are live: `main.py` registers routers from both. New features go in
`modules/`; the older `routes/` modules are not dead, they are just older.

---

## Running it locally

### Everything, with Docker

```bash
docker compose up --build
```

`db` (PostgreSQL 16), `redis`, `backend` on `:8000`, `frontend` on `:3000`.
The backend entrypoint waits for Postgres, applies migrations, then serves.

### Frontend only, against any API

```bash
cd frontend
npm ci
npm run dev          # http://localhost:3000, proxies /api to VITE_API_URL
npm test             # vitest
npm run build        # production bundle
```

`frontend/.env` holds the dev proxy target and contains no secrets.

### Backend only

```bash
cd backend
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
```

`requirements-dev.txt` includes `pgserver`, which bundles PostgreSQL 16 — the
tests need a real Postgres because they take advisory locks and call
`to_regclass`. SQLite will not work.

Environment variables that matter:

| Variable | Default | What it does |
|---|---|---|
| `DATABASE_URL` | required | `postgresql+asyncpg://…` |
| `SECRET_KEY` | required | JWT signing |
| `RUN_MIGRATIONS` | `true` (standalone container) | standalone startup runs Alembic; the Railway `web` command never migrates |
| `RUN_SCHEDULER` | `true` | nightly standing recompute and sweeps |
| `AUTO_CREATE_TABLES` | `false` | dev only; never in production |

### Tests

```bash
(cd frontend && npx vitest run)
(cd backend && python -m pytest -q)
```

For the creator browser and independent OAuth checks (including the SDK environment), see [release gates](docs/creator-services-release.md#reproduce-the-release-gates-locally).

---

## Migrations

```bash
cd backend
alembic current    # what this database has
alembic heads      # must print exactly one revision
```

Use one authorised migrator and verify the actual runtime settings. Follow the [migration-first rollout](docs/creator-services-release.md#migration-first-rollout); the container entrypoint and app startup are separate migration switches.

Features whose tables are missing report `503` with the migration named, rather
than crashing. See `backend/app/modules/merit/router.py`.

---

## Deployment

Railway can serve the API and built SPA together. The Vercel project has two services (`vercel.json`): FastAPI for `/api/*` and `/static/*`, and Vite for the SPA. Both configurations exist; a green build does not establish which origin members use. During the Railway 502 investigation the public health report showed `current = head = 0091_grabhub_pilot`; the deployed commit was unknown. That observation is not an uptime or authenticated booking check. See [Railway web recovery](docs/ops/railway-web-health.md) and the [dated production baseline and public-access checks](docs/creator-services-release.md#observed-production-baseline-read-only) before rollout.

---

## CI

The CI-only workflow is prepared at `docs/ci/ci.yml`, but is not installed
at `.github/workflows/ci.yml` in this checkout. Installing it needs a GitHub
account/token with workflow-file permission; Arena's current GitHub App was
refused that push. See [`docs/ci/README.md`](docs/ci/README.md) for activation
and required status checks. Once installed, on every push and pull request to
`main`:

- **Frontend** — `npm ci`, changed-file lint, tests, production build,
  bundle-size report.
- **Backend** — `compileall`, then the full suite on a bundled PostgreSQL.
- **Migrations** — one Alembic head, migration drill over seeded data, and
  schema parity after `alembic upgrade head`.

The frontend tests include repository-wide invariants that no single component
test could catch:

| test | what it prevents |
|---|---|
| `notificationRoutes.test.js` | a notification type with no destination; a link to a route that does not exist; a duplicate route path |
| `contrast.test.js` | unreadable text — it reads the real tokens and computes WCAG ratios |
| `brand.test.js` | a second product name reaching the interface |

---

## Conventions worth knowing before you change something

- **Colour** lives in `frontend/src/styles/tokens.css` and nowhere else. Adding a
  hex literal to a component is how this product ended up with a magenta banner
  in a green interface.
- **Navigation** lives in `frontend/src/config/navigation.js`. Adding a route
  does not make it a destination.
- **Money**: Brief never holds client funds and never lends. Payments go directly
  between the parties; Brief records that they happened.
- **Discovery position** is capped at 5% of ranking weight, and no feature may
  spend Brief's own capital.
- **Design notes** for anything non-obvious go in `docs/briefs/`, named for the
  decision rather than the sprint.
