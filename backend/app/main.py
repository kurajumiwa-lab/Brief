import asyncio
import logging
import os
import re
import socket
from contextlib import asynccontextmanager

import asyncpg
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import InterfaceError, OperationalError, ProgrammingError

from app.config import settings, validate_production_settings
from app.database import async_session, engine, init_db
from app.middleware.metrics import MetricsMiddleware
from app.middleware.rate_limiter import RateLimitMiddleware, configure_backend
from app.middleware.creator_privacy import OAuthAccessLogFilter, PrivateCreatorResponses
from app.middleware.vendor_only import VendorOnlyMiddleware
from app.modules.billing import router as billing_routes
from app.modules.brief import router as brief_routes
from app.modules.market_opportunities import router as market_opportunity_routes
from app.modules.professional_card.public_portfolio import router as public_portfolio_router
from app.modules.standing import router as passport_routes
from app.modules.standing import sweep as standing_sweep
from app.modules.catalog import router as catalog_routes
from app.modules.intake import router as intake_routes
from app.modules.enterprise import router as enterprise_routes
from app.modules.growth import router as growth_routes
from app.modules.referrals import router as referral_routes
from app.modules.town import router as town_routes
from app.modules.town import ops_router as town_ops_routes
from app.modules.corridor_tasks import router as corridor_task_routes
from app.modules.routines import router as routine_routes
from app.modules.routines import sweep as routine_sweep
from app.modules.street import sweep as street_sweep
from app.modules.social_trust import router as social_trust_routes
from app.modules.price_index import router as price_index_routes
from app.modules.price_index import sweep as price_index_sweep
from app.modules.service_directory import router as service_directory_routes
from app.modules.trade import router as requests_routes
from app.modules.orders.router import router as orders_routes
from app.modules.runs import router as runs_routes
from app.modules.outside import router as outside_routes
from app.modules.ledger import router as ledger_routes
from app.modules.body import router as body_routes
from app.modules.digest import router as digest_routes
from app.modules.body import sweep as body_sweep
from app.platform import event_outbox
from app.routes import (
    analytics,
    auth,
    bookings,
    chamas,
    chat,
    collective,
    event_landing,
    events,
    spotted_deals,
    files,
    governance,
    groups,
    market_locks,
    murabaha,
    notifications,
    payments,
    pos_bridge,
    public_pages as public_pages_routes,
    receipts as receipt_routes,
    reviews,
    route_planner,
    stock,
    tools,
    vendor_lists,
    vendors,
    verification,
)
from app.routes import (
    geo as geo_routes,
)
from app.routes import (
    map as map_routes,
)
from app.routes import (
    markets as markets_routes,
)
from app.routes import (
    media as media_routes,
)
from app.routes import (
    social as social_routes,
)
from app.routes import (
    nearby as nearby_routes,
)
from app.routes import (
    news as news_routes,
)
from app.routes import (
    onboarding as onboarding_routes,
)
from app.routes import (
    ops as ops_routes,
    credentials as credentials_routes,
    professional_card as professional_card_routes,
    integrations as integrations_routes,
)
from app.modules.ratings import router as ratings_routes  # noqa: E402
from app.routes import (
    guide as guide_routes,
)
from app.routes import (
    parks as park_routes,
)
from app.routes import (
    squad as squad_routes,
)
from app.routes import (
    surface as surface_routes,
)
from app import schema
from app.services import geo_data, payment_worker, pos_sync
from app.services.psp_client import PSPError

logging.basicConfig(level=logging.DEBUG if settings.DEBUG else logging.INFO,
                    format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("brief")


logging.getLogger("uvicorn.access").addFilter(OAuthAccessLogFilter())


def _safe_error(exc: BaseException) -> str:
    """Exception text that is safe to hand to a browser.

    A failed DATABASE_URL check is the most useful diagnostic a deploy can show,
    but the driver's message can quote the DSN — and the DSN holds the password.
    Redact anything of the shape `scheme://user:secret@` before returning it.
    """
    text = f"{type(exc).__name__}: {exc}"
    text = re.sub(r"(?i)(://[^:/@\s]+:)[^@\s]+@", r"\1***@", text)
    return text[:300]


# Boot failures that must not take the API down. Failing the ASGI lifespan used
# to kill the whole serverless function, so a bad DATABASE_URL looked like
# "sign in and register are broken" with no explanation anywhere but the logs.
_boot: dict[str, str] = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Validated on construction too; re-stated here so a misconfigured deploy
    # fails at startup with the same message rather than at first request.
    validate_production_settings(settings)
    # The schema comes first, because almost everything below reads a table.
    #
    # A deployed host runs the real migrations: `create_all` creates missing
    # tables and never missing columns, so on a database that was built once and
    # then never migrated it silently leaves a schema that fails every query
    # touching a newer column — and reports the failure as "the tables do not
    # exist". That is precisely what a phone showed us: one screen claiming an
    # empty database while the next rendered the same vendor's shelf.
    if settings.run_migrations_on_boot:
        try:
            result = await schema.upgrade_to_head()
            _boot.pop("database", None)
            if result.get("error"):
                _boot["schema"] = result["error"]
            else:
                _boot.pop("schema", None)
                if result.get("applied") or result.get("stamped_revisions"):
                    log.info(
                        "boot: schema migrated to %s — applied %d, stamped %d "
                        "(already present on the database, recorded rather than re-run)",
                        result.get("head"),
                        len(result.get("applied") or []),
                        len(result.get("stamped_revisions") or []),
                    )
        except Exception as exc:
            # Serve anyway: /api/health then explains what is wrong, instead of
            # the platform returning an opaque 500 for every request.
            _boot["schema"] = _safe_error(exc)
            log.exception("boot: migration failed — the API will start, but queries "
                          "needing the newer schema fail until it is applied")
    elif settings.auto_create_tables:
        try:
            await init_db()
            _boot.pop("database", None)
        except Exception as exc:
            # Serve anyway: /api/health then explains what is wrong, instead of
            # the platform returning an opaque 500 for every request.
            _boot["database"] = _safe_error(exc)
            log.exception("boot: database initialisation failed — the API will start, "
                          "but queries fail until DATABASE_URL or the schema is fixed")
    await configure_backend()
    await chat.manager.configure()
    # The East-African market catalog is static reference data, so it is
    # applied at BOOT (idempotent, only adds missing markets) rather than
    # relying on the background loop's first pass. A missing market here is a
    # quiet, permanent gap — not a retried one.
    try:
        async with async_session() as db:
            added = await geo_data.ensure_market_catalog(db)
            if added:
                log.info("boot: market catalog added %d markets", added)
    except Exception:
        log.exception("boot: market catalog seeding failed")
    scheduler = None
    payments_scheduler = None
    open_data = None
    outbox_task = None
    standing_task = None
    routine_task = None
    price_index_task = None
    street_task = None
    body_task = None
    if settings.RUN_SCHEDULER:
        scheduler = asyncio.create_task(pos_sync.scheduler_loop(async_session, settings.POS_SYNC_INTERVAL))
        payments_scheduler = asyncio.create_task(payment_worker.scheduler_loop(async_session))
        open_data = asyncio.create_task(geo_data.open_data_loop(async_session))
        outbox_task = asyncio.create_task(event_outbox.scheduler_loop(async_session))
        standing_task = asyncio.create_task(standing_sweep.scheduler_loop(async_session))
        routine_task = asyncio.create_task(routine_sweep.scheduler_loop(async_session))
        price_index_task = asyncio.create_task(price_index_sweep.scheduler_loop(async_session))
        street_task = asyncio.create_task(street_sweep.scheduler_loop(async_session))
        body_task = asyncio.create_task(body_sweep.scheduler_loop(async_session))
    else:
        log.info("scheduler disabled here (RUN_SCHEDULER=false) — run `python -m app.worker` once")
    log.info("🏪 Brief Vendor Network v%s initialized", settings.VERSION)
    log.info("📦 People, households, artisans, institutions and businesses.")
    try:
        yield
    finally:
        for task in (scheduler, payments_scheduler, open_data, outbox_task,
                     standing_task, routine_task, price_index_task, street_task, body_task):
            if task:
                task.cancel()
                try:
                    await task
                except (asyncio.CancelledError, Exception):
                    pass
        await chat.manager.shutdown()
        await engine.dispose()
        log.info("👋 Shutting down vendor network")


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.VERSION,
    description=settings.DESCRIPTION,
    lifespan=lifespan,
)

# Middleware order: the last one added is the outermost, so CORS answers
# preflights first, then the rate limiter, then the vendor-only gate. Metrics
# wraps everything (added first = innermost) so it times what the handlers spend.
app.add_middleware(MetricsMiddleware)
app.add_middleware(VendorOnlyMiddleware)
app.add_middleware(RateLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,  # bearer tokens, not cookies
    allow_methods=["*"],
    allow_headers=["*"],
)

# Outside the auth gate and limiter, so their error responses are private too.
app.add_middleware(PrivateCreatorResponses)

# All routes
app.include_router(auth.router, prefix="/api/auth", tags=["Authentication"])
app.include_router(body_routes.router, prefix="/api/body", tags=["Body"])
app.include_router(digest_routes.router, prefix="/api/digest", tags=["Digest"])
app.include_router(social_routes.router, prefix="/api/social", tags=["Social (Caesar)"])
app.include_router(park_routes.router, prefix="/api/parks", tags=["Caesar Park"])
app.include_router(guide_routes.router, prefix="/api/guide", tags=["Caesar Guide"])
app.include_router(vendors.router, prefix="/api/vendors", tags=["Businesses"])
app.include_router(stock.router, prefix="/api/stock", tags=["Stock (Not Listings)"])
app.include_router(vendor_lists.router, prefix="/api/vendor-lists", tags=["Business Lists"])
app.include_router(groups.router, prefix="/api/groups", tags=["Business Groups"])
app.include_router(chat.router, prefix="/api/chat", tags=["Chat & Topics"])
app.include_router(market_locks.router, prefix="/api/locks", tags=["Market Locks"])
# v2.15 — Market Runs (Ruiru Fresh · Githurai Sukari · Daraja Mbili consolidated)
app.include_router(runs_routes.router, prefix="/api/locks", tags=["Market Runs"])
app.include_router(payments.router, prefix="/api/payments", tags=["Payments & Custody"])
app.include_router(chamas.router, prefix="/api/chamas", tags=["Digital Chamas (Table Banking)"])
app.include_router(murabaha.router, prefix="/api/murabaha", tags=["Murabaha Advances (Halal Trade)"])
app.include_router(governance.router, prefix="/api/governance", tags=["Vendor Governance & Benefits"])
app.include_router(tools.router, prefix="/api/tools", tags=["Business Tools"])
app.include_router(events.router, prefix="/api/events", tags=["Events"])
app.include_router(event_landing.router, prefix="/api/event-site", tags=["Event landing page"])
app.include_router(spotted_deals.router, prefix="/api/spotted-deals", tags=["Spotted Deals"])
# 0066 — Work-From-Home corridor tasks: peer-to-peer payouts, fee ledger, no custody.
app.include_router(corridor_task_routes.router, prefix="/api/tasks", tags=["WFH Task Board"])
app.include_router(referral_routes.router, prefix="/api/referrals", tags=["Referral network"])
app.include_router(town_routes.router, prefix="/api/town", tags=["Town commerce"])
app.include_router(town_ops_routes.router, prefix="/api/ops/commerce", tags=["Town commerce (ops)"])
# 0067 — recurring hustle routines: weekly market days, clinics, bulk-buy rounds.
app.include_router(routine_routes.router, prefix="/api/routines", tags=["Recurring Routines"])
# 0068 — social seller signals: bio-link checks, stock-in-hand, delivery reports.
app.include_router(social_trust_routes.router, prefix="/api/social-trust", tags=["Social Seller Trust"])
# The spec's two named endpoints, kept as aliases of the routes above.
app.include_router(social_trust_routes.alias_router, prefix="/api/profile", tags=["Social Seller Trust"])
app.include_router(social_trust_routes.alias_router, prefix="/api/social-proof", tags=["Social Seller Trust"])
# 0069 — live corridor price index: 45-day median/IQR from confirmed local trades.
app.include_router(price_index_routes.router, prefix="/api/corridors", tags=["Corridor Price Index"])
# Services are a separate door: one card per provider, never one per service.
app.include_router(service_directory_routes.router, prefix="/api/service-providers", tags=["Service Directory"])
app.include_router(pos_bridge.router, prefix="/api/pos", tags=["POS Bridge"])
# v2.1
app.include_router(news_routes.router, prefix="/api/news", tags=["Market News"])
app.include_router(geo_routes.router, prefix="/api/geo", tags=["Geo & Open Data"])
app.include_router(squad_routes.router, prefix="/api/squad", tags=["Hustle League"])
app.include_router(markets_routes.router, prefix="/api/markets", tags=["Markets"])
app.include_router(surface_routes.router, prefix="/api/surface", tags=["Surface"])
app.include_router(requests_routes, prefix="/api/requests", tags=["Business Requests"])

# Outside (v4): the location-aware discovery surface. One creation endpoint,
# one ranked feed, one search — reading records the modules below already own.
app.include_router(outside_routes.router, prefix="/api/outside", tags=["Outside Discovery"])
# Local Activity Ledger: 4 posting types, non-custodial bookings, privacy & Phase 2
app.include_router(ledger_routes.router, prefix="/api/ledger", tags=["Local Activity Ledger"])
# v2.11 — verified standing, the passport, renewal reminders and the verifier desk
app.include_router(passport_routes.router, prefix="/api/passport", tags=["Business Passport"])
app.include_router(growth_routes.router, prefix="/api/growth", tags=["Growth & Business Planner"])
# v2.13 — enterprise workspaces: the paid, private side of the dual model
app.include_router(enterprise_routes.router, prefix="/api/enterprise", tags=["Enterprise Workspaces"])
# v2.14 — public storefront catalogue (offers/tiers/trial) + enquiries
app.include_router(catalog_routes.router, prefix="/api/catalog", tags=["Storefront Catalogue"])
# v2.17 — market intake: photographs and pasted signage become confirmed
# market observations, and the market-data views that read them.
app.include_router(intake_routes.router, prefix="/api", tags=["Market Intake"])
app.include_router(orders_routes, prefix="/api/orders", tags=["Order Transactions"])
# v2.7 — the marketplace map: viewport queries, server-side clustering, lazy details
app.include_router(map_routes.router, prefix="/api/map", tags=["Map"])
app.include_router(nearby_routes.router, prefix="/api/nearby", tags=["Nearby (B2C)"])
app.include_router(credentials_routes.router, prefix="/api/credentials", tags=["Credentials & Licences"])
app.include_router(credentials_routes.ops_router, prefix="/api/ops/credentials", tags=["Credentials (operators)"])
app.include_router(ratings_routes.router, prefix="/api/post-trade-ratings", tags=["Post-trade ratings"])
app.include_router(professional_card_routes.router, prefix="/api/professional", tags=["Professional profile card"])
from app.modules.business_pages.router import router as business_pages_router  # noqa: E402
app.include_router(business_pages_router, prefix="/api/business-pages", tags=["Business pages"])
from app.modules.onboarding.router import router as assisted_onboarding_router  # noqa: E402
app.include_router(assisted_onboarding_router, prefix="/api/onboarding", tags=["Assisted onboarding"])
app.include_router(receipt_routes.router, prefix="/api/receipts", tags=["Receipt rewards"])
app.include_router(integrations_routes.router, prefix="/api/integrations", tags=["Ecosystem integrations"])
app.include_router(integrations_routes.ops_router, prefix="/api/ops/integrations", tags=["Ecosystem integrations (operators)"])
app.include_router(onboarding_routes.router, prefix="/api/onboarding", tags=["Onboarding"])
from app.modules.workers import router as workers_routes  # noqa: E402
app.include_router(workers_routes.router, prefix="/api/workers", tags=["Workers"])

# Phase 6: permission-aware network search (products and suppliers).
from app.modules.network_search import router as network_search_routes  # noqa: E402
app.include_router(network_search_routes.router, prefix="/api/search", tags=["Network search"])
app.include_router(notifications.router, prefix="/api/notifications", tags=["Notifications"])
app.include_router(files.router, prefix="/api/files", tags=["Files"])
app.include_router(verification.router, prefix="/api/stock", tags=["Stock Verification"])
app.include_router(collective.router, prefix="/api/collective", tags=["Collective Sourcing"])
# v2.2 — analytics, list reviews, tool bookings & calendars, courier routing, ops
app.include_router(analytics.router, prefix="/api/analytics", tags=["Trade Analytics"])
app.include_router(reviews.router, prefix="/api/vendor-lists", tags=["Business List Reviews"])
app.include_router(bookings.router, prefix="/api/tools", tags=["Tool Bookings & Calendars"])
app.include_router(route_planner.router, prefix="/api/tools", tags=["Courier Routing"])
app.include_router(ops_routes.router, prefix="/api", tags=["Ops"])
# v2.15 — Morning Brief: deterministic, read-only, vendor-scoped
app.include_router(brief_routes.router, prefix="/api/brief", tags=["Morning Brief"])
app.include_router(market_opportunity_routes.router, prefix="/api/market-opportunities", tags=["Market opportunities"])
app.include_router(public_portfolio_router, prefix="/api/profiles", tags=["Public portfolio"])
from app.modules.offerings.router import router as offerings_router, public as offerings_public  # noqa: E402
from app.modules.photo_catalogue.router import router as photo_catalogue_router
app.include_router(photo_catalogue_router, prefix="/api/photo-catalogue", tags=["Photo catalogue"])
app.include_router(offerings_router, prefix="/api/offerings", tags=["Offerings"])
app.include_router(offerings_public, prefix="/api/offerings", tags=["Offerings"])
app.include_router(billing_routes.router, prefix="/api/billing", tags=["Subscription Billing"])
from app.modules.entitlements.router import router as entitlements_router  # noqa: E402
app.include_router(entitlements_router, prefix="/api/entitlements", tags=["Entitlements"])
from app.modules.membership.router import router as membership_router  # noqa: E402
app.include_router(membership_router, prefix="/api/membership", tags=["Membership"])
from app.modules.fees.router import router as fees_router  # noqa: E402
app.include_router(fees_router, prefix="/api/fees", tags=["Fees"])
from app.modules.logistics.router import router as logistics_router  # noqa: E402
app.include_router(logistics_router, prefix="/api/logistics", tags=["Group Logistics"])

from app.modules.schedule.router import router as schedule_router  # noqa: E402
app.include_router(schedule_router, prefix="/api/schedule", tags=["Calendar"])

from app.modules.statuses.router import router as statuses_router
from app.modules.offers.router import router as offers_router  # noqa: E402
app.include_router(offers_router, prefix="/api/offers", tags=["Verified offers"])
app.include_router(statuses_router, prefix="/api/statuses", tags=["Statuses"])
from app.modules.shop_reviews.router import router as shop_reviews_router  # noqa: E402
app.include_router(shop_reviews_router, prefix="/api/shop-reviews", tags=["Shop reviews"])
from app.modules.trust.router import router as trust_router, public as trust_public  # noqa: E402
app.include_router(trust_public, prefix="/api/trust/public", tags=["MarketTrust (public)"])
app.include_router(trust_router, prefix="/api/trust", tags=["MarketTrust"])
from app.modules.office.router import router as office_router, public as office_public  # noqa: E402
app.include_router(office_router, prefix="/api/office", tags=["Home office"])
app.include_router(office_public, prefix="/api/office", tags=["Home office"])
from app.modules.office.partners_router import router as partners_router  # noqa: E402
app.include_router(partners_router, prefix="/api/office/partners", tags=["Fluid Teams"])
from app.modules.office.notices_router import router as notices_router  # noqa: E402
app.include_router(notices_router, prefix="/api/office/notices", tags=["Fluid Teams"])
from app.modules.event_hub.router import router as event_hub_router  # noqa: E402
app.include_router(event_hub_router, prefix="/api/event-hub", tags=["Event hub"])

# Event vendor desk: rate cards, structured broadcasts, quotes and bookings.
# Money stays direct; the public router only serves a published rate card.
from app.modules.event_desk.router import router as event_desk_router, public as event_desk_public  # noqa: E402
app.include_router(event_desk_router, prefix="/api/event-desk", tags=["Event vendor desk"])
app.include_router(event_desk_public, prefix="/api/event-desk", tags=["Event vendor desk"])
# Verified lead ledger: one handshake per person per target, a 5 KES fair
# contribution and a 1 KES direct scout bounty. Brief never holds the money.
from app.modules.leads.router import router as leads_router  # noqa: E402
app.include_router(leads_router, prefix="/api/leads", tags=["Lead ledger"])
# Pulse windows and inventory-capped flash drops. Windows change the feed skin,
# never a price; a drop claim reserves one unit for direct payment.
from app.modules.pulse.router import router as pulse_router, public as pulse_public  # noqa: E402
app.include_router(pulse_router, prefix="/api/pulse", tags=["Market pulse"])
app.include_router(pulse_public, prefix="/api/pulse", tags=["Market pulse"])
from app.modules.trust.router import customer as trust_customer  # noqa: E402
app.include_router(trust_customer, prefix="/api/trust/customer", tags=["MarketTrust (customers)"])

# Merit: the Trust Score, endorsements, mentorship and the Pattern Report.
# It computes a record of what happened; it never lends, holds or pays out.
from app.modules.merit.router import router as merit_router, public as merit_public  # noqa: E402
app.include_router(merit_public, prefix="/api/merit/public", tags=["Merit (public)"])
app.include_router(merit_router, prefix="/api/merit", tags=["Merit"])

from app.modules.knowledge.router import router as knowledge_router  # noqa: E402
app.include_router(knowledge_router, prefix="/api/knowledge", tags=["Knowledge directory"])
from app.modules.earnings.router import router as earnings_router  # noqa: E402
# Earnings: the member's economic evidence. Read-only; holds nothing, pays nothing out.
app.include_router(earnings_router, prefix="/api/earnings", tags=["My earnings"])
from app.modules.routine.router import router as routine_router  # noqa: E402
from app.modules.street.router import router as street_router  # noqa: E402
app.include_router(routine_router, prefix="/api/routine", tags=["Daily routine"])
app.include_router(street_router, prefix="/api/street", tags=["Street engine"])
from app.modules.blueprints.router import router as blueprints_router  # noqa: E402
app.include_router(blueprints_router, prefix="/api/blueprints", tags=["Free blueprints"])

# Hiring (0082): free to post for a direct employer, free to apply forever, and
# money only ever accrues — the applicant never pays and no one is charged until
# a hire is confirmed. See docs/briefs/open-market-claims-and-priority.md §3.
# Template packs (0082): a shelf offers a choice of business type, not a blank
# form. Starting one creates a draft — never a published page, never a price.
from app.modules.blueprints.packs_router import router as packs_router  # noqa: E402
app.include_router(packs_router, prefix="/api/template-packs", tags=["Template packs"])

# Price claims (0082): a price anyone can see may be advertised by anyone. The
# business replies, corrects or disputes; a receipt-backed fact is never deleted.
from app.modules.intake.claims_router import router as claims_router, public as claims_public  # noqa: E402
app.include_router(claims_public, prefix="/api/price-claims", tags=["Price claims (public)"])
app.include_router(claims_router, prefix="/api/price-claims", tags=["Price claims"])

from app.modules.hiring.router import router as hiring_router, public as hiring_public  # noqa: E402
app.include_router(hiring_public, prefix="/api/hiring", tags=["Hiring (public)"])
app.include_router(hiring_router, prefix="/api/hiring", tags=["Hiring"])

# Uploaded files (spec sheets, product photos, CSVs), public by unguessable key.
# One route serves disk AND database bytes — see app/routes/media.py for why a
# StaticFiles mount was not enough on an ephemeral, read-only host.
app.include_router(media_routes.router, tags=["Media"])

# Public share shells (`/p/<handle>`, `/invite/<shop>`) and their 1200×630
# JPEGs. Registered before the SPA catch-all so the server, not the crawler's
# lack of JavaScript, decides what a WhatsApp preview says.
app.include_router(public_pages_routes.router, tags=["Public share cards"])
from app.routes.profile_handles import router as profile_handles_router
app.include_router(profile_handles_router, prefix="/api", tags=["Profile handles"])


@app.get("/api", include_in_schema=False)
@app.get("/api/", include_in_schema=False)
async def api_root():
    return {
        "platform": "Brief",
        "philosophy": "People, households, artisans, institutions and businesses.",
        "message": "Post what is available, wanted, scheduled, or an opportunity — and keep a record that helps next time.",
        "version": settings.VERSION,
        "endpoints": {
            "auth": "/api/auth",
            "vendors": "/api/vendors",
            "stock": "/api/stock",
            "vendor_lists": "/api/vendor-lists",
            "groups": "/api/groups",
            "chat": "/api/chat",
            "tools": "/api/tools",
            "events": "/api/events",
            "pos_bridge": "/api/pos",
            "notifications": "/api/notifications",
            "passport": "/api/passport",
            "growth": "/api/growth",
            "earnings": "/api/earnings",
            "enterprise": "/api/enterprise",
            "files": "/api/files",
            "collective": "/api/collective",
            "market_locks": "/api/locks",
            "governance": "/api/governance",
            "analytics": "/api/analytics",
            "map": "/api/map/viewport",
            "ops": "/api/ops/status",
            "metrics": "/api/metrics",
            "docs": "/docs",
        },
    }


@app.get("/api/health", tags=["Ops"])
async def health():
    """Liveness, a real database round-trip, and **where the schema actually is**.

    `degraded` (503) means the database or catalog could not be read, or a
    critical table/column is missing. This diagnostic also supports API-only
    deployments and create_all development databases. For a combined web
    release at the exact migration head, use `/api/health/ready`.

    `schema_state` is the diagnostic that was missing when this endpoint could
    only answer "tables exist: yes". A database can have every table 0001 created
    and still be twelve migrations behind, which fails on the first column it
    reads and looks like anything but a migration problem. This reports the
    revision, the head, the pending list, and which critical tables are absent.
    """
    db_ok = False
    error = _boot.get("database")
    state: dict = {}
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
            db_ok = True
            _boot.pop("database", None)
            error = None
    except Exception as exc:  # pragma: no cover - depends on the environment
        log.warning("health: database unreachable: %s", exc)
        error = _safe_error(exc)

    if db_ok:
        try:
            state = await schema.report()
        except Exception as exc:  # pragma: no cover - the report itself is guarded
            log.warning("health: schema report failed: %s", _safe_error(exc))
            state = {"reachable": False}

    missing = state.get("missing_tables") or []
    drifted = state.get("drifted") or {}
    pending = state.get("pending_count") or 0
    current = state.get("current")
    head = state.get("head")
    inspected = (state.get("reachable") is True and isinstance(state.get("missing_tables"), list)
                 and isinstance(state.get("drifted"), dict))
    schema_ok = db_ok and inspected and not missing and not drifted

    ok = schema_ok
    media_durable = settings.media_store in ("db", "s3")
    payload = {
        "status": "ok" if ok else "degraded",
        "database": db_ok,
        "schema": schema_ok,
        "version": settings.VERSION,
        # Which switch this process thinks it is running under. An operator
        # setting environment variables by name cannot tell one that was
        # *accepted* from one whose value is stale — and a stale ENVIRONMENT is
        # the difference between enforcing the published-secret guard and not.
        "environment": settings.ENVIRONMENT,
        "production": settings.is_production,
        # Which build and which platform are answering. A green /api/health on a
        # two-week-old deployment is still green; this is what tells them apart.
        "host": settings.host_name,
        "commit": settings.build_commit,
        "managed_host": settings.is_managed_host,
        "media_store": settings.media_store,
        # Durable is the property that matters: `local` means the next request
        # may not find the file, whichever host wrote it.
        "media_durable": media_durable,
        "schema_state": state,
    }
    if error:
        payload["error"] = error
    if _boot.get("schema"):
        payload["boot_error"] = _boot["schema"]
    if not ok:
        if not db_ok:
            payload["hint"] = (
                "Check DATABASE_URL in the deployment's environment variables "
                "(percent-encode special characters in the password), then redeploy."
            )
        elif not inspected:
            payload["hint"] = "Postgres answered, but schema inspection did not finish. Check the API logs and runtime role."
        elif missing:
            payload["hint"] = (
                "These tables are missing: " + ", ".join(missing) + ". "
                "Check the target database and restore point. Have the authorised migrator "
                "run `alembic upgrade head`; do not enable DDL on web replicas."
            )
        else:
            payload["hint"] = (
                "These tables exist but are missing columns this version writes: "
                + "; ".join(f"{table}.{', '.join(cols)}" for table, cols in drifted.items())
                + ". Have the authorised migrator run `alembic upgrade head` — "
                "`create_all` never adds a column to an existing table."
            )
    if not media_durable:
        payload["media_hint"] = (
            f"media_store is '{settings.media_store}': uploads land on a disk that "
            "does not survive this host, so every photo 404s after the next deploy. "
            "Set MEDIA_STORE=db (or S3_BUCKET) on the deployment. Uploads are "
            "refused here on a managed host rather than lost."
        )
    if pending and not (missing or drifted):
        payload["note"] = (
            f"{pending} migration(s) not recorded as applied (the schema is at "
            f"{current or 'no revision'}, head is {head}). Matching tables alone do not verify "
            "permissions or data changes. Review with the authorised migrator before release."
        )
    return JSONResponse(status_code=200 if ok else 503, content=payload, headers={"Cache-Control": "no-store"})


@app.get("/api/health/ready", tags=["Ops"])
async def web_ready():
    """Traffic gate for the combined Railway image, not a liveness-only 200.

    The normal health report also supports an unstamped development DB or an
    API-only host. A combined release must actually serve the SPA and match
    the migrations (including privilege-only revisions) before getting traffic.
    """
    reason = None
    if not _serves_spa:
        reason = "web_bundle_missing"
    else:
        try:
            state = await asyncio.wait_for(schema.report(), timeout=4)
        except Exception:
            state = {}
        if state.get("reachable") is not True:
            reason = "schema_check_unavailable"
        elif state.get("at_head") is not True or state.get("missing_tables") != [] or state.get("drifted") != {}:
            reason = "schema_not_ready"
    return JSONResponse(
        status_code=503 if reason else 200,
        content={"status": "not_ready", "reason": reason} if reason else {"status": "ready"},
        headers={"Cache-Control": "no-store"},
    )


# --- a dead database is a 503 with a reason, not an opaque 500 --------------------
# Connection-level failures (unreachable host, wrong password, pool exhausted)
# reach every route through the session dependency. Turning them into a JSON 503
# means the login form shows "database unavailable" instead of a blank error, and
# the reason is in the response rather than only in the platform logs.
async def database_unavailable(request, exc):  # pragma: no cover - depends on the environment
    log.error("database unavailable on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=503,
        content={
            "detail": "The database is unavailable. Sign-in and registration cannot complete.",
            "error": _safe_error(exc),
            "hint": "Check DATABASE_URL on the deployment (percent-encode special characters in the password).",
        },
    )


async def schema_missing(request, exc):  # pragma: no cover - depends on the environment
    """A `ProgrammingError` — but *which* one?

    Every missing table, missing column, bad cast and permission failure arrives
    as the same exception class. Answering all of them with "the tables do not
    exist yet" is how a vendor's shop front came to announce an empty database
    while their stock rendered fine: the real fault was a column added by a
    migration that never ran. `schema.describe_missing` names the actual cause,
    and the hint says how to fix it either way.
    """
    log.error("schema missing on %s %s: %s", request.method, request.url.path, exc)
    detail = schema.describe_missing(exc)
    body = {
        "detail": detail or "The database rejected this query: its schema and this code disagree.",
        "error": _safe_error(exc),
        "hint": (
            "The database schema is behind the application. Run `alembic upgrade head` "
            "against this database (or set RUN_MIGRATIONS_ON_BOOT=true and redeploy), "
            "then retry."
        ),
        "code": "schema_out_of_date",
    }
    return JSONResponse(status_code=503, content=body)


# Register the handler for every way a failed connection surfaces. SQLAlchemy
# raises some of these itself; asyncpg's own connect-time errors (bad password,
# wrong database, server starting up) arrive unwrapped.
for _exc in (
    OperationalError,
    InterfaceError,
    ConnectionError,
    socket.gaierror,
    asyncpg.InvalidAuthorizationSpecificationError,
    asyncpg.InvalidCatalogNameError,
    asyncpg.CannotConnectNowError,
    asyncpg.TooManyConnectionsError,
    asyncpg.ConnectionDoesNotExistError,
    asyncpg.AdminShutdownError,
    asyncpg.CrashShutdownError,
):
    app.add_exception_handler(_exc, database_unavailable)

# "relation \"vendors\" does not exist" is the other classic first-deploy
# failure: the database answered, but nothing ever created the schema.
for _exc in (ProgrammingError, asyncpg.UndefinedTableError):
    app.add_exception_handler(_exc, schema_missing)


# --- payments that cannot be taken say so, instead of raising a 500 ---------------
# A production deploy with PSP_PROVIDER=mock (or a half-configured IntaSend) is a
# deliberate state, not a crash: the client gets 503 + the reason so the checkout
# screen can explain itself (audit G-03).
@app.exception_handler(PSPError)
async def payments_unavailable(request, exc):  # pragma: no cover - config dependent
    log.warning("payments unavailable on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=503,
        content={
            "detail": "Payments are not available on this deployment yet.",
            "error": _safe_error(exc),
            "provider": (settings.PSP_PROVIDER or "mock").strip().lower(),
        },
    )


from app.modules.grabhub.router import router as grabhub_router  # noqa: E402
app.include_router(grabhub_router, prefix="/api/grabhub", tags=["GrabHub merchant pilot"])

# Wasta Magazine shares the Editions content records and adds its own public
# editorial identity, creator relationships and review desk.
from app.modules.magazine.router import router as magazine_router  # noqa: E402
app.include_router(magazine_router, prefix="/api/magazine", tags=["Wasta Magazine"])

# Wasta Editions: a publishing engine for the whole ecosystem. An edition is a
# presentation layer attached to a record that already exists — an event, a
# co-buy, a seller, a service, a group — so the facts are never typed twice.
from app.modules.editions.router import router as editions_router  # noqa: E402
app.include_router(editions_router, prefix="/api/editions", tags=["Wasta Editions"])

from app.modules.invoicing.router import router as invoicing_router  # noqa: E402
app.include_router(invoicing_router, prefix="/api/invoicing", tags=["Invoicing"])

# Soko — the commercial network: clearance, adverts and artist rate cards in
# one listing table. The open list and shared links are public reads; every
# write depends on get_current_vendor at the route.
from app.modules.commercial.router import router as commercial_router  # noqa: E402
app.include_router(commercial_router, prefix="/api/commercial", tags=["Soko (commercial network)"])
from app.modules.chatgpt.router import router as chatgpt_connections  # noqa: E402
app.include_router(chatgpt_connections, prefix="/api/chatgpt", tags=["ChatGPT connection"])
from app.modules.social_connections.router import router as tiktok_links  # noqa: E402
app.include_router(tiktok_links, prefix="/api/social-connections/tiktok", tags=["Social account connections"])
from app.modules.creators.router import router as creators_router  # noqa: E402
app.include_router(creators_router, prefix="/api/creators", tags=["Creator services"])
from app.modules.campaigns.router import router as campaigns_router  # noqa: E402
app.include_router(campaigns_router, prefix="/api/campaigns", tags=["Marketing campaigns"])

# --- unknown /api paths are JSON 404s, never the SPA shell ------------------------
# The catch-all below hands every unmatched path to the frontend so client-side
# routes (/nearby/retail, /place/{id}) survive a refresh. That must not apply to
# the API: a client deserialising JSON has to get a 404 it can read, not
# index.html with a 200. This is registered after the routers, so real routes
# still win, and before the SPA catch-all, so it wins over that.
@app.api_route(
    "/api/{rest:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"],
    include_in_schema=False,
)
async def api_unknown(rest: str):
    raise HTTPException(404, f"Not found: /api/{rest}")


# --- single-container deploys: serve the built frontend ---------------------------
_dist = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", settings.FRONTEND_DIST))
_index = os.path.join(_dist, "index.html")


def _has_web_bundle(directory: str) -> bool:
    # Vite's generated HTML names the hashed entry script. An empty assets/
    # or assets from an older build next to new HTML would still blank a phone.
    # The image is immutable: read this local file once, not on every probe.
    try:
        with open(os.path.join(directory, "index.html"), encoding="utf-8") as html:
            entries = re.findall(r"""<script\b[^>]*?\bsrc=["']/assets/([^'"/]+\.js)["']""", html.read())
        return bool(entries) and all(os.path.isfile(os.path.join(directory, "assets", name)) for name in entries)
    except (OSError, UnicodeError):
        return False


_serves_spa = _has_web_bundle(_dist)
if _serves_spa:
    app.mount("/assets", StaticFiles(directory=os.path.join(_dist, "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa(full_path: str):
        candidate = os.path.join(_dist, full_path)
        if (full_path and os.path.abspath(candidate) != _index
                and os.path.commonpath([_dist, os.path.abspath(candidate)]) == _dist
                and os.path.isfile(candidate)):
            return FileResponse(candidate)
        # Revalidate the HTML even on a deep link. Its hashed JS/CSS can
        # change at every deploy; caching the old shell can hide new routes.
        return FileResponse(_index, headers={"Cache-Control": "no-cache"})
else:
    @app.get("/", include_in_schema=False)
    async def root():
        return await api_root()
