import os
from typing import List, Optional

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


# The values that ship in this repository. They are public the moment anyone
# reads the source, so they must never sign or verify anything real.
DEFAULT_SECRET_KEY = "vendor-network-secret-change-in-production"
DEFAULT_PSP_WEBHOOK_SECRET = "psp-webhook-secret-dev"

# Spellings accepted for the financial containment flags (P0-B). Anything
# outside these two sets is a configuration error, not a silent "off": an
# operator who wrote `CHAMA_ENABLED=enabled` should be told, not left to
# wonder why the feature they turned on is not there.
_TRUTHY = frozenset({"1", "true", "yes", "on"})
_FALSY = frozenset({"0", "false", "no", "off", ""})


def _rename_query_option(url: str, old: str, new: str) -> str:
    """Rename one `?key=value` option, leaving every other byte of the URL alone.

    libpq (psycopg2) spells the TLS option `sslmode`, asyncpg spells it `ssl`, and
    SQLAlchemy forwards query options to the driver verbatim — so the wrong
    spelling is rejected (`invalid connection option "ssl"` / `unexpected keyword
    argument 'sslmode'`). Hosts hand out the libpq spelling; people copy the asyncpg
    one from SQLAlchemy docs. Accepting both means one DATABASE_URL serves both
    drivers. If the target spelling is already present it wins and `old` is dropped.
    """
    # rpartition: a `?` inside the password must not be mistaken for the query start.
    base, sep, query = url.rpartition("?")
    if not sep:
        return url
    pairs = query.split("&")
    keys = [pair.partition("=")[0] for pair in pairs]
    if old not in keys:
        return url
    kept = []
    for pair, key in zip(pairs, keys):
        if key == old:
            if new in keys:
                continue
            pair = new + pair[len(old):]
        kept.append(pair)
    return base + "?" + "&".join(kept)


def _to_async_url(url: str) -> str:
    """Accept the URL shapes hosts hand out (`postgres://`, `postgresql://`)
    and normalise to the asyncpg driver the app uses."""
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://"):]
    return _rename_query_option(url, "sslmode", "ssl")


def _to_sync_url(url: str) -> str:
    """Alembic and one-off scripts use psycopg2."""
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql+asyncpg://"):
        url = "postgresql://" + url[len("postgresql+asyncpg://"):]
    return _rename_query_option(url, "ssl", "sslmode")


def validate_production_settings(settings: "Settings") -> None:
    """Refuse a production configuration whose secrets are published here.

    Both defaults live in this repository: a token signed with SECRET_KEY
    authenticates as any vendor, and a body signed with PSP_WEBHOOK_SECRET
    settles a payment. Raising is deliberate — a deploy that refuses to start
    is a two minute fix; a silent account takeover is not.

    Called on construction *and* at application startup, so the tests can
    exercise both paths without relying on import-time module caching.
    """
    if not settings.is_production:
        return
    problems = []
    if settings.SECRET_KEY.strip() in ("", DEFAULT_SECRET_KEY) or len(settings.SECRET_KEY) < 32:
        problems.append(
            "SECRET_KEY must be a private value of at least 32 characters "
            "(`openssl rand -hex 32`); it signs every login token"
        )
    if (settings.PSP_PROVIDER or "").strip().lower() != "mock":
        if settings.PSP_WEBHOOK_SECRET.strip() in ("", DEFAULT_PSP_WEBHOOK_SECRET) or len(settings.PSP_WEBHOOK_SECRET) < 32:
            problems.append(
                "PSP_WEBHOOK_SECRET must be a private value of at least 32 characters "
                "when PSP_PROVIDER is not mock; it authenticates payment callbacks"
            )
    if problems:
        raise RuntimeError(
            "Refusing to start with ENVIRONMENT="
            f"{settings.ENVIRONMENT!r}: " + "; ".join(problems)
        )


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Default on when configured; these independent kill switches never grant member consent.
    MCP_ENABLED: bool = True
    MCP_ORIGIN: str = ""  # canonical HTTPS origin of the separately hosted MCP service
    MCP_CLIENT_ID: str = ""
    MCP_REDIRECT_URI: str = ""  # exact pre-registered ChatGPT callback
    MCP_BRIDGE_SECRET: str = ""  # service-to-service only
    TIKTOK_LINK_ENABLED: bool = True
    TIKTOK_CLIENT_KEY: str = ""
    TIKTOK_CLIENT_SECRET: str = ""
    TIKTOK_REDIRECT_URI: str = ""
    TIKTOK_TOKEN_KEYS: str = ""  # comma-separated Fernet keys, active key first
    TIKTOK_STATS_APPROVED: bool = False

    # Optional paid vision provider; never expose the key to the browser.
    PHOTO_VISION_API_KEY: str = ""
    PHOTO_VISION_MODEL: str = "gpt-4o-mini"
    GEMINI_CATALOGUE_API_KEY: str = ""
    GEMINI_CATALOGUE_MODEL: str = "gemini-2.5-flash"

    APP_NAME: str = "Brief Vendor Network"
    VERSION: str = "2.2.0"
    DESCRIPTION: str = "Local activity and trade for people, households, artisans, institutions and businesses."
    DEBUG: bool = False
    ENVIRONMENT: str = "development"

    # Six-month rollout & motion window (v2.12). When disabled or past its end
    # date, new experimental motion launches are refused while all existing
    # transactions, audit logs, outstanding obligations and records remain open.
    SIX_MONTH_PROGRAM_ENABLED: bool = True
    SIX_MONTH_PROGRAM_END_DATE: str = "2027-04-12"

    # Enterprise workspaces & managed devices (v2.13). Brief is not an MDM:
    # device commands are only dispatched when a workspace has bound its own
    # Android Enterprise / EMM *and* this deployment switch is on. Otherwise
    # commands stay `requested` (audited, never reported as carried out).
    ENTERPRISE_DEVICE_COMMANDS_DISPATCH_ENABLED: bool = False

    # Free for now (product decision, 2026-11). Every capability is open to every
    # account: no paywall, no membership subscription and no logistics fee is
    # collected. Set to False only when monetisation is deliberately switched on.
    FREE_FOR_NOW: bool = True
    # Subscription billing (Growth / Business Pro) is off by default. While off,
    # no new subscription can be started. Existing subscriptions are not touched.
    BILLING_ENABLED: bool = False
    # Future fee engine. Off by default: fee rules are read and reported but
    # never applied to a transaction until this is switched on.
    FEES_ENABLED: bool = False

    # AFFILIATES. Anyone may join; the cap (49.99%) is in the service and in a
    # database CHECK, so this number cannot be raised past the owner's rule.
    # 3000 bps = 30% of Wasta's OWN fee, not of the sale: on a KES 10,000 trade
    # with a 5% platform fee, the affiliate earns KES 150 and the seller is
    # untouched.
    AFFILIATE_SHARE_BPS: int = 3000

    # Town-wide commerce (receipt rewards, referral exchange, scout work).
    # These are merchant-funded surfaces, not platform payouts.
    # Commercial rates are percentages and live in the `commerce_settings`
    # table so an operator can change them at runtime. These values seed the
    # table on first read and are the fallback if it is unavailable. Collection
    # still honours FREE_FOR_NOW: the quote is shown, but no fee is charged.
    TOWN_CAMPAIGN_FEE_PCT: float = 2.0
    TOWN_LEAD_FEE_PCT: float = 6.0
    TOWN_CREDIT_EXPIRY_DAYS: int = 365
    # A receipt photo may be stored only when the uploader has consented. The
    # OCR text is kept separately from the image so analytics can run on the
    # text without retaining a photograph of someone's shopping.
    TOWN_RECEIPT_PHOTO_CONSENT_REQUIRED: bool = True
    # A pasted M-Pesa message is a signal, never proof. This threshold is the
    # number of independent signals needed before the admin surface labels a
    # task payment "confirmed" rather than "reported".
    TOWN_TASK_PAYMENT_SIGNAL_THRESHOLD: int = 2
    # Ceiling on a sponsored referral bid, as a percentage of the listing's
    # bounty. Keeps the exchange from becoming a pure auction for attention.
    TOWN_MAX_SPONSOR_OF_BOUNTY_PCT: float = 100.0
    # Betting/gaming referrals carry advertising and age-gate obligations. They
    # stay off until counsel has reviewed the category policy; the rest of the
    # index works without them.
    TOWN_BETTING_CATEGORY_ENABLED: bool = False
    # Service providers (service-providers plan, Phase 3). Off by default: while off, the front
    # doors list a provider's services whether or not they have opening hours, as before. On, a
    # provider's services count toward a front door only when they have opening hours set.
    SERVICE_PROFILES_ENABLED: bool = False
    # Credentials and licences (Phase 4). OFF by default until the legal review (plan D3) is done.
    # Set CREDENTIALS_ENABLED=true to opt in. While off, the routes return 404 and front doors carry
    # no credential data. Never changes visibility.
    CREDENTIALS_ENABLED: bool = False
    # Ecosystem integrations (P4): fact provenance and e-GP links. OFF by default.
    INTEGRATIONS_ENABLED: bool = False
    # Post-trade ratings (Phase 7, PR 102). OFF by default. On: a completed appointment or a received
    # stock movement becomes FINAL only once its post-trade rating is recorded. Ratings measure
    # exposure to the market; they never move money and never change a trade's status.
    POST_TRADE_RATING_GATE_ENABLED: bool = False
    # Fluid Teams (Phase 7, PR 3): partner teams between two home offices. OFF by default. While off,
    # the /api/office/partners routes return 404 and no partner link can be made.
    FLUID_TEAMS_ENABLED: bool = False
    # Event hub (Phase 8): meeting point, host gallery, host–attendee messages. ON by default (owner decision).
    EVENT_HUB_ENABLED: bool = True
    # Data-based discovery (Phase 7, PR 102). OFF by default. On: front doors and supplier lists are
    # ordered by real data completeness and recent post-trade ratings. Distances stay true.
    DATA_DISCOVERY_RANKING_ENABLED: bool = False
    # Professional profile card (Phase 5). ON by default. Set PROFESSIONAL_PROFILE_ENABLED=false
    # to switch the route off (404). Built only from real rows.
    PROFESSIONAL_PROFILE_ENABLED: bool = True

    # Database — Postgres only. Either shape is accepted; both derived URLs are
    # normalised in the validators below.
    DATABASE_URL: str = "postgresql+asyncpg://brief:brief@db:5432/brief_vendors"
    DATABASE_URL_SYNC: Optional[str] = None
    # Dev convenience: create tables at boot. Production runs `alembic upgrade head`
    # (see the `auto_create_tables` property for the production policy).
    AUTO_CREATE_TABLES: bool = True
    # Apply `alembic upgrade head` at boot. `None` means "decide from the host":
    # on a managed platform (Vercel, a container, any host whose disk does not
    # survive a deploy) migrations run; on a development machine they do not,
    # because a developer's database is usually created by `create_all`.
    RUN_MIGRATIONS_ON_BOOT: Optional[bool] = None
    # Escape hatch for a production first-boot that genuinely has no schema yet.
    ALLOW_SCHEMA_AUTOCREATE_IN_PRODUCTION: bool = False
    # entrypoint.sh keeps retrying this many seconds for Postgres to accept connections
    # before it gives up with "database never became reachable" (0 = one attempt).
    DB_WAIT_TIMEOUT: int = 60
    # Connections each running copy of the API may hold open. Serverless hosts run
    # many copies at once, and the Supabase Session pooler caps the total (15 on the
    # live project). On Vercel use DB_POOL_SIZE=2 and DB_MAX_OVERFLOW=0.
    DB_POOL_SIZE: int = 5
    DB_MAX_OVERFLOW: int = 10

    # Redis for the rate limiter (optional; falls back to in-process memory).
    REDIS_URL: str = "redis://redis:6379/0"

    # Auth
    SECRET_KEY: str = DEFAULT_SECRET_KEY
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440  # 24 hours - vendors are busy
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    # Password rule: PASSWORD_MIN_LENGTH+ chars, one uppercase, one digit (v2.1).
    PASSWORD_MIN_LENGTH: int = 8
    # Login lockout: after MAX_LOGIN_ATTEMPTS failures for one account within
    # LOGIN_LOCKOUT_MINUTES, further attempts get a 429.
    MAX_LOGIN_ATTEMPTS: int = 5
    LOGIN_LOCKOUT_MINUTES: int = 15
    # The per-client budget is a different question with a different answer.
    # One account gets five tries, because five wrong guesses at one password
    # is a person; one *address* gets many, because on a mobile network an
    # address is a carrier's NAT serving thousands of subscribers, and a
    # stranger's typos must not sign out a market. This is the ceiling for
    # spray-and-pray from a single host, not a budget for a household.
    MAX_LOGIN_ATTEMPTS_PER_IP: int = 50

    # Browser clients on another origin. The Vite dev server proxies /api and the
    # production image serves the built frontend itself, so same-origin needs
    # none of these. Comma-separated so it can be set from any host's env UI.
    # Caesar's dev server runs on 5180 and talks to this API through Vite's
    # proxy; the direct origin is allowed too so a page served from the Vite
    # port can call the API without a proxy during development.
    CORS_ORIGINS: str = (
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000,"
        "http://localhost:5180,http://127.0.0.1:5180"
    )

    # POS Bridge + housekeeping scheduler (hold expiry, event reminders).
    # Multi-worker deploys set RUN_SCHEDULER=false on the API and run
    # `python -m app.worker` once instead.
    POS_SYNC_INTERVAL: int = 300  # seconds between scheduler passes
    RUN_SCHEDULER: bool = True
    ALLOWED_POS_SYSTEMS: str = "square,shopify,csv,manual,custom_api"

    # Rate limits (requests per minute)
    # The auth request budget follows the per-client philosophy above: one
    # address on a mobile network is a carrier's NAT serving thousands of
    # subscribers — twenty auth calls a minute is three households opening the
    # app. Spray-and-pray is answered by the failure counters (five per
    # account, fifty per address), not by rationing ordinary logins. This is
    # the flood valve; raise it from a host's env if a bigger NAT ever knocks.
    RATE_LIMIT_AUTH: int = 120
    RATE_LIMIT_API: int = 600

    # Observability (v2.2 §6.2). METRICS_ENABLED off removes the timing middleware;
    # METRICS_TOKEN set gates GET /api/metrics behind ?token= or a bearer token.
    METRICS_ENABLED: bool = True
    METRICS_TOKEN: str = ""
    SLOW_REQUEST_MS: int = 1000          # requests above this are logged and listed by /api/ops/slow

    # Tool bookings & routing (v2.2 §5.x)
    # Short videos in business statuses. Off until the video storage decision is made
    # (uploads currently accept images only). Photos and text are always on.
    STATUS_VIDEO_ENABLED: bool = False
    BOOKING_MAX_DAYS: int = 365          # longest window a single booking may span
    ROUTE_DEFAULT_SPEED_KMH: float = 25.0

    # Payments & custody (v2.5) — PSP-as-abstraction model, no direct Daraja.
    # PSP holds all float in segregated sub-accounts; this app holds the
    # append-only ledger. Funds never touch the operating account.
    #   mock      — in-process PSP with in-memory wallets (dev, tests, demo)
    #   intasend  — real PSP (set PSP_API_KEY / PSP_API_SECRET)
    PSP_PROVIDER: str = "mock"
    PSP_API_KEY: str = ""
    PSP_API_SECRET: str = ""
    PSP_BASE_URL: str = ""   # override; provider default otherwise
    # HMAC-SHA256 secret for the single inbound webhook (X-Webhook-Signature).
    PSP_WEBHOOK_SECRET: str = DEFAULT_PSP_WEBHOOK_SECRET
    # Disbursements above this amount require two different approvers.
    DUAL_APPROVAL_THRESHOLD_KSH: int = 10_000
    # Platform facilitation fee on settled Lock clusters (supplier settlement).
    PLATFORM_FEE_RATE: float = 0.04
    # Pending payment intents expire after this long (the PSP may still deliver
    # a late success, which is then treated as an orphan by reconciliation).
    PAYMENT_INTENT_TTL_MINUTES: int = 30
    # Reconciliation: run daily at this UTC hour (01:00 EAT) and flag any
    # wallet whose PSP balance disagrees with the ledger by more than this.
    DAILY_RECONCILIATION_HOUR_UTC: int = 22
    RECONCILIATION_VARIANCE_TOLERANCE_KSH: int = 100
    # When true, collections require vendor.phone_verified_at to be set.
    PAYMENT_REQUIRE_VERIFIED_PHONE: bool = False
    # Marketplace orders stay payment-disabled until a licensed PSP has agreed
    # to the collection/settlement flow and the merchant sub-account is set.
    # Never point order collections at an ordinary operating account.
    TRADE_PAYMENTS_ENABLED: bool = False
    TRADE_SETTLEMENT_ENABLED: bool = False
    TRADE_PSP_SUB_ACCOUNT: str = ""
    TRADE_PLATFORM_FEE_RATE: float = 0.0
    # Per-transaction and per-day collection caps (KSh).
    COLLECT_PER_TRANSACTION_LIMIT_KSH: int = 150_000
    COLLECT_DAILY_PER_VENDOR_LIMIT_KSH: int = 500_000
    # Per-transaction disbursement cap (KSh).
    DISBURSE_PER_TRANSACTION_LIMIT_KSH: int = 250_000
    # ── Financial containment (P0-B) ──────────────────────────────────────
    # Brief's product boundary is no lending and no custody of client capital.
    # The chama and murabaha engines were built and mounted before that
    # boundary was settled, so both default OFF and must be turned on
    # deliberately, per deployment.
    #
    # These gate *new financial activity only*. Historical reads, staff
    # investigation, reconciliation and PSP webhooks for payments that
    # already existed stay available — containment must never strand a record
    # or blind an operator. See `services/financial_gates.py`.
    #
    # Values are matched explicitly rather than parsed by pydantic's permissive
    # bool caster, so that a malformed value stops the process at startup with
    # a message naming the variable. "Fail closed" and "refuse to boot" are
    # different guarantees, and a containment flag should give both: the
    # default is off, and a value nobody can interpret never becomes on.
    CHAMA_ENABLED: bool = False
    MURABAHA_ENABLED: bool = False

    @field_validator("CHAMA_ENABLED", "MURABAHA_ENABLED", mode="before")
    @classmethod
    def _strict_containment_flag(cls, v, info):
        """Accept only enumerated spellings; reject everything else loudly.

        pydantic's own bool parsing accepts ``"yes"``, ``"on"`` and ``"1"`` but
        also raises an opaque ValidationError on ``""`` and ``"maybe"``. This
        validator makes the accepted set explicit and the error actionable, so
        an operator who mistypes a containment flag learns why the app will
        not start instead of debugging a stack trace.
        """
        if isinstance(v, bool):
            return v
        if v is None:
            return False
        token = str(v).strip().lower()
        if token in _TRUTHY:
            return True
        if token in _FALSY:
            return False
        raise ValueError(
            f"{info.field_name} must be one of {sorted(_TRUTHY | _FALSY)} "
            f"(or unset for false); got {v!r}. "
            "Financial containment flags are never enabled by an unreadable value."
        )

    # Digital chamas (Layer 2, table banking).
    CHAMA_MIN_MEMBERS: int = 5          # members required before a chama activates
    CHAMA_MAX_MEMBERS: int = 30
    CHAMA_MAX_POOL_KSH: int = 5_000_000  # per-chama pool cap
    # Halal pools (v2.6): flat admin fee (KSh) netted from each zero-interest
    # loan payout — covers PSP network charges; it is a disclosed cost, not
    # interest. Loans must exceed it.
    CHAMA_QARD_ADMIN_FEE_KSH: int = 50
    # Murabaha (cost-plus) advances: grace days after the payment due date
    # before the worker marks the contract defaulted.
    MURABAHA_GRACE_DAYS: int = 3

    # Pilot market staff are explicitly allow-listed as role:vendor_handle pairs,
    # e.g. admin:brief_admin,spotter:market_spotter,negotiator:market_negotiator.
    MARKET_OPS_ROLES: str = ""
    # Explicit claim-verifier allowlist (v2.11), as vendor handles. A verifier
    # is an ordinary account whose handle is listed here: the role lives in
    # config, never in a grant a bug could hand out. Leave empty to disable
    # the desk — claims then stay `documented` until someone is appointed.
    VERIFIER_HANDLES: str = ""
    # Platform operators (v2.15). /api/ops/* exposes pool health, slow routes and
    # job control; before this list existed any signed-in vendor could read it.
    # Empty means nobody — the endpoints stay closed rather than open by default.
    OPERATOR_HANDLES: str = ""
    # Merchant claims (v2.20): a fresh challenge sale can unlock a probationary
    # shop immediately. Probation is a capped state, never a verified badge.
    MERCHANT_CLAIM_PROBATION_DAYS: int = 14
    MERCHANT_CLAIM_CHALLENGE_MINUTES: int = 10
    MERCHANT_CLAIM_CONTEST_HOURS: int = 48
    MERCHANT_CLAIM_WEEKLY_VOUCHER_CAP: int = 5
    MERCHANT_CLAIM_ACTIVE_OFFER_CAP: int = 1
    MERCHANT_CLAIM_REQUIRED_CUSTOMERS: int = 3
    # Reserved for a server-side KRA/DigiTax fetch with a host allowlist. Until
    # that adapter exists this fails closed: a fresh challenge sale moves a shop
    # to probationary, never to verified.
    MERCHANT_CLAIM_AUTHORITY_VERIFY: bool = False
    # How often the scheduler sweeps claim expiry and queues renewal reminders.
    STANDING_SWEEP_INTERVAL: int = 3600
    # Recurring routine sweep (0067): hourly is the spec. Each pass publishes
    # only routines whose 48h lead window has opened, and is idempotent.
    ROUTINE_SWEEP_INTERVAL: int = 3600
    # Corridor price index (0069): hourly rebuild of the 45-day percentile
    # snapshot. Confirmed trades also trigger a refresh opportunistically.
    PRICE_INDEX_REFRESH_INTERVAL: int = 3600
    # Street tables and the official weekday stamp. A minute is cheap: the
    # sweep is two indexed UPDATE/INSERT statements and is idempotent.
    STREET_SWEEP_INTERVAL: int = 60
    # The free open-data context layer: one Overpass request per H3 block,
    # cached for a day, with a failure cooldown so an empty cell is cheap.
    GEO_HEX_RADIUS_M: int = 900
    GEO_HEX_TTL_HOURS: int = 24
    GEO_HEX_RETRY_MINUTES: int = 30
    # Cooperative member votes are disabled unless a registered entity and its
    # reviewed legal basis are configured explicitly.
    GOVERNANCE_COOPERATIVE_ENABLED: bool = False
    GOVERNANCE_LEGAL_BASIS: str = ""

    # Single-container deploys: serve the built frontend from here if it exists.
    FRONTEND_DIST: str = "../frontend/dist"

    # File storage (spec sheets, CSVs, images) — Directive v2.1 §2.4.
    # Setting S3_BUCKET switches uploads to any S3-compatible bucket (AWS,
    # MinIO, Cloudflare R2, DO Spaces — S3_ENDPOINT selects the host).
    # Otherwise files land under UPLOAD_DIR and are served at /static.
    #
    # MEDIA_STORE picks the backend explicitly, because "no S3" is not the same
    # answer on every host:
    #
    #   auto    S3 when S3_BUCKET is set; **Postgres** in production otherwise;
    #           UPLOAD_DIR on a normal dev machine.
    #   s3      any S3-compatible bucket (S3_BUCKET required)
    #   db      store bytes in the `media_objects` table, served by /static
    #   local   UPLOAD_DIR on this machine's disk
    #
    # `auto` answers with Postgres in production because a serverless or
    # container disk is not durable: Vercel mounts the image read-only and hands
    # each instance an ephemeral /tmp, and a Railway/Render container loses its
    # filesystem on every deploy. In both cases a photo uploaded on one
    # invocation is gone by the next, so `/static/uploads/…` 404s and every
    # product card shows a broken image. Postgres is already a dependency and
    # already durable, so it is the honest default until a bucket is configured.
    MEDIA_STORE: str = "auto"
    S3_BUCKET: str = ""
    AWS_ACCESS_KEY: str = ""
    AWS_SECRET_KEY: str = ""
    AWS_REGION: str = "us-east-1"
    S3_ENDPOINT: str = ""
    S3_PUBLIC_URL: str = ""      # CDN / public base URL for keys; optional
    S3_PUBLIC_ACL: bool = False  # send ACL=public-read (only buckets with ACLs enabled accept it)
    UPLOAD_DIR: str = "./static"
    MAX_UPLOAD_MB: int = 10
    # Voice notes live outside the public /static mount and are served only by
    # the authenticated chat endpoint. In production, use a private S3 bucket.
    VOICE_UPLOAD_DIR: str = "./voice_uploads"
    VOICE_MAX_BYTES: int = 512 * 1024
    VOICE_MAX_SECONDS: int = 15

    # ── Map / viewport tiles (v2.7) ──────────────────────────────────────────
    # The map NEVER downloads the whole directory. Every screenful is a bbox
    # query that returns clusters below these zoom levels and individual pins
    # above them, capped at MAP_POINT_LIMIT.
    #
    # Tile backend: chosen here, in one setting, and served to the client by
    # GET /api/map/config together with the attribution its licence requires
    # (see app/services/tile_providers.py).
    #
    #   auto      MapTiler when MAP_TILE_KEY is set, else the public OSM tiles
    #             (dev only) — so a fresh checkout needs no signup
    #   maptiler  OSM-derived raster, keyed  ← the production default
    #   stadia / thunderforest   OSM-derived alternatives, keyed
    #   osm       public OpenStreetMap tile server — DEVELOPMENT ONLY
    #   custom    your own tile stack; set MAP_TILE_URL (+ attribution)
    #
    # The public OSM tile server is community-funded, rate-limited and its
    # policy forbids bulk downloading. `/api/ops/status` and `/api/map/config`
    # both keep warning until it is replaced.
    MAP_TILE_PROVIDER: str = "auto"
    MAP_TILE_KEY: str = ""                          # {key} in a provider template
    MAP_TILE_URL: str = ""                          # override: self-hosted stack
    MAP_TILE_ATTRIBUTION: str = ""                  # override: its licence credit
    MAP_TILE_SUBDOMAINS: str = ""                   # e.g. "abc" for {s}-style CDNs
    MAP_TILE_MIN_ZOOM: int = 2
    MAP_TILE_MAX_ZOOM: int = 19
    # Zoom at or above which a layer stops clustering and returns real pins.
    MAP_PLACES_POINT_ZOOM: int = 15
    MAP_VENDORS_POINT_ZOOM: int = 12
    MAP_MARKETS_POINT_ZOOM: int = 6
    MAP_POINT_LIMIT: int = 300          # hard ceiling on pins per layer per view
    MAP_CLUSTER_CELL_PX: int = 96       # grid cell size on screen, in CSS pixels
    MAP_MAX_BBOX_DEG: float = 40.0      # reject absurd viewports (whole continents)
    # Server-side cache for viewport responses (process-local, then ETag/304 for
    # the browser). Redis is not used: these are cheap, short-lived and per-box.
    MAP_CACHE_TTL_SECONDS: int = 60
    MAP_CACHE_ENTRIES: int = 256
    MAP_COUNTS_TTL_SECONDS: int = 300   # the headline counters change slowly
    # Browser cache for a viewport response. Short: pins move, stock changes.
    MAP_HTTP_MAX_AGE_SECONDS: int = 30
    # v2.8 — the network-first map. A pin on the map is not a marketplace
    # member. Unclaimed public-data places are external: hidden by default on
    # the client, muted when shown, and dropped from the commercial map once
    # the source has not confirmed them for MAP_PLACE_STALE_DAYS. A sweep
    # archives what has been silent for MAP_PLACE_ARCHIVE_DAYS (the ingest
    # revives an archived row the day the source lists it again).
    MAP_PLACE_STALE_DAYS: int = 180
    MAP_PLACE_ARCHIVE_DAYS: int = 365

    # Notifications & holds
    STOCK_LOW_THRESHOLD: int = 5        # units at or below which a STOCK_LOW alert fires
    EVENT_REMINDER_HOURS: int = 24
    RESERVATION_HOLD_HOURS: int = 72    # unconfirmed sourcing requests lapse after this
    PERFORMANCE_ON_TIME_HOURS: int = 72  # confirm → ship inside this counts as on time

    @field_validator("DATABASE_URL")
    @classmethod
    def _norm_async(cls, v: str) -> str:
        return _to_async_url(v)

    @property
    def database_url_sync(self) -> str:
        return _to_sync_url(self.DATABASE_URL_SYNC or self.DATABASE_URL)

    @staticmethod
    def _split(value: str) -> List[str]:
        return [part.strip() for part in value.split(",") if part.strip()]

    @property
    def cors_origins(self) -> List[str]:
        return self._split(self.CORS_ORIGINS)

    @property
    def allowed_pos_systems(self) -> List[str]:
        return self._split(self.ALLOWED_POS_SYSTEMS)

    @property
    def is_production(self) -> bool:
        return (self.ENVIRONMENT or "").strip().lower() in ("production", "prod")

    @property
    def is_managed_host(self) -> bool:
        """Is this process on a platform whose disk does not survive a request?

        `ENVIRONMENT` is a *convention* — it is only production if somebody
        remembered to set it. The host, on the other hand, always knows where it
        is running, and these variables are set by the platforms themselves.

        This exists because a deploy without `ENVIRONMENT=production` resolved
        `media_store` to `local`, wrote uploads into a read-only image's `/tmp`,
        and served a 404 for every photograph afterwards — while the records kept
        the URLs and the UI kept drawing empty placeholders. The symptom was
        "photos do not work"; the cause was a missing environment variable.
        """
        markers = (
            "VERCEL",
            "AWS_LAMBDA_FUNCTION_NAME",
            "K_SERVICE",
            "NETLIFY",
            "CF_PAGES",
            "DYNO",
            "RAILWAY_ENVIRONMENT",
            "FLY_APP_NAME",
            "RENDER",
        )
        return any(os.environ.get(marker) for marker in markers)

    @property
    def host_name(self) -> str:
        """Which platform is answering, as the platform itself spells it.

        `is_managed_host` answers "will my disk survive?"; this answers "who am
        I?". Two hosts can serve the same repository, and only one of them is
        the URL a vendor opens — a deployment that has not run since October
        looks exactly like a live one from the outside until somebody asks the
        process which build it is.
        """
        for marker, name in (
            ("VERCEL", "vercel"),
            ("RAILWAY_ENVIRONMENT", "railway"),
            ("FLY_APP_NAME", "fly"),
            ("K_SERVICE", "cloud-run"),
            ("RENDER", "render"),
            ("DYNO", "heroku"),
            ("AWS_LAMBDA_FUNCTION_NAME", "lambda"),
            ("CF_PAGES", "cloudflare-pages"),
        ):
            if os.environ.get(marker):
                return name
        return "local"

    @property
    def build_commit(self) -> str:
        """The commit this process was built from, if the build said so.

        Every platform records it under a different name and nothing sets it on
        a developer's machine, so "unknown" is the honest answer there. Deploy
        metadata that arrives via `COMMIT_SHA`/`GIT_SHA` in the Dockerfile is
        checked too, because a container is built from a tag, not a checkout.
        """
        for marker in (
            "COMMIT_SHA",
            "GIT_SHA",
            "GIT_COMMIT",
            "SOURCE_COMMIT",
            "VERCEL_GIT_COMMIT_SHA",
            "RAILWAY_GIT_COMMIT_SHA",
        ):
            value = (os.environ.get(marker) or "").strip()
            # Older Docker images supply the literal "unknown". It must not
            # mask the actual commit Railway supplies to the running service.
            if value and value.lower() != "unknown":
                return value[:40]
        return "unknown"

    @property
    def media_store(self) -> str:
        """The storage backend actually in use: `s3`, `db` or `local`.

        `MEDIA_STORE=auto` is resolved here, once, so every caller (uploads,
        `/static`, ops status) agrees on the same answer.
        """
        chosen = (self.MEDIA_STORE or "auto").strip().lower()
        if chosen in ("s3", "db", "local"):
            return chosen
        if self.S3_BUCKET:
            return "s3"
        # A production disk — serverless /tmp, or a container that is replaced on
        # every deploy — does not survive the next request. Postgres does. The
        # host is trusted here, not just ENVIRONMENT: relying on the variable
        # alone is what silently turned every upload into a 404.
        if self.is_production or self.is_managed_host:
            return "db"
        return "local"

    def model_post_init(self, __context) -> None:
        """Construction validates too, so a bad environment fails at import."""
        validate_production_settings(self)

    @property
    def verifier_handles(self) -> List[str]:
        return [h.lower() for h in self._split(self.VERIFIER_HANDLES)]

    @property
    def operator_handles(self) -> List[str]:
        return [h.lower() for h in self._split(self.OPERATOR_HANDLES)]

    def is_operator(self, handle: str) -> bool:
        """Is this account allowed to read platform ops and drive operations jobs?

        Fails closed: an unset list grants the role to nobody. Configure
        OPERATOR_HANDLES=handle_one,handle_two on the deployment.
        """
        return (handle or "").lower() in self.operator_handles

    @property
    def auto_create_tables(self) -> bool:
        """Whether boot may run DDL.

        Production defaults to **no**: once Alembic owns the schema, an
        accidental `create_all` masks a failed migration. A first deploy that
        genuinely needs it opts in with ALLOW_SCHEMA_AUTOCREATE_IN_PRODUCTION.
        """
        if not self.AUTO_CREATE_TABLES:
            return False
        # `create_all` creates missing *tables* and never missing *columns*, so on
        # a deployed host it does not repair a schema — it disguises one. The
        # database is migrated instead (`RUN_MIGRATIONS_ON_BOOT`).
        if self.is_managed_host:
            return False
        return not self.is_production or self.ALLOW_SCHEMA_AUTOCREATE_IN_PRODUCTION

    @property
    def run_migrations_on_boot(self) -> bool:
        """Whether startup should bring the schema to head."""
        if self.RUN_MIGRATIONS_ON_BOOT is not None:
            return self.RUN_MIGRATIONS_ON_BOOT
        return self.is_production or self.is_managed_host

    @property
    def payments_available(self) -> bool:
        """False when a real payment cannot be taken with this configuration.

        The UI and the payment routes both read this so "payments are not set up"
        is a stated fact (503 with a reason) rather than a stack trace.
        """
        provider = (self.PSP_PROVIDER or "mock").strip().lower()
        if provider == "mock":
            return not self.is_production
        if provider == "intasend":
            return bool(self.PSP_API_KEY and self.PSP_API_SECRET)
        return False

    def is_verifier(self, handle: str) -> bool:
        """Is this account allowed to check other businesses' documents?"""
        return (handle or "").lower() in self.verifier_handles

    def market_ops_role(self, handle: str) -> Optional[str]:
        """Resolve a configured market staff role without storing role grants in app sessions."""
        valid_roles = {"admin", "clerk", "spotter", "negotiator"}
        for assignment in self._split(self.MARKET_OPS_ROLES):
            role, separator, vendor_handle = assignment.partition(":")
            if separator and role.strip().lower() in valid_roles and vendor_handle.strip().lower() == (handle or "").lower():
                return role.strip().lower()
        return None


settings = Settings()
