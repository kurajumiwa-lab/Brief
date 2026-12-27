"""
Vendor-only gate.

Every route already depends on `get_current_vendor`, so this middleware is
defence in depth: an unauthenticated request to anything under /api that is
not the front door is refused before it reaches a handler, with the one
sentence the platform has to say about who it is for.
"""

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

# `/api/metrics` is the Prometheus scrape target (gate it with METRICS_TOKEN in
# production — see app/routes/ops.py). Everything else under /api needs a member.
# The PSP webhook is signed (HMAC-SHA256) instead of bearer-authenticated.
OPEN_PREFIXES = ("/api/auth/", "/api/health", "/api/metrics", "/api/payments/webhook",
                 "/api/catalog", "/docs", "/redoc", "/openapi.json",
                 # Caesar's front door: a participant joins the conversation
                 # without being a vendor, so there is no token to present yet.
                 # Every other /api/social/* route still requires one.
                 "/api/social/accounts",
                 # Customer reviews: no login. Each route checks its own device key and till code.
                 "/api/trust/customer")
# Home office: a single-use invite link is the proof, so the person needs no account. Only
# the exact POST in OFFICE_OPEN_POST is open; every other /api/office route needs a signed-in member.


# Read-only public browsing (no account): the open offer list, the knowledge
# directory and the free blueprint library. Only GET is open here. Every route
# under these prefixes that is personal or changes data still depends on
# `get_current_vendor`, so it answers 401 without a token at the route level too.
PUBLIC_READ_PREFIXES = ("/api/profiles/", "/api/og/events/", "/api/offers/public", "/api/knowledge/sectors", "/api/knowledge/listings",
                        "/api/blueprints", "/api/trust/public", "/api/office/public/",
                        # Offerings a person shows the network: visible rows only, GET only.
                        "/api/offerings/of/",
                        # A published event-vendor rate card: public read, GET only.
                        "/api/event-desk/public/rate-cards/",
                        # The counter offer is public. The merchant ledger is never public.
                        "/api/grabhub/public/",
                        # The public Page (/page/:handle): one read per business, no account.
                        "/api/professional/page/",
                        # Storefront discovery/public card reads; owner routes under this
                        # prefix independently require the signed-in account.
                        # The event landing page: a shared link must open for a
                        # stranger, which is how an event is actually attended.
                        "/api/event-site/",
                        "/api/business-pages/",
                        # A business's trust card, ticker and endorsements: published
                        # precisely so a stranger can check them, GET only.
                        "/api/merit/public/",
                        # Pulse windows and live drops are browsable before sign-in.
                        # Claiming a drop is a POST and still needs a member.
                        "/api/pulse",
                        # Social seller trust card: the page a TikTok/Facebook buyer
                        # opens from a bio link. Read-only, GET only.
                        "/api/social-trust/public/",
                        # Corridor price ranges: market information, no seller
                        # identities and no personal data. Read-only, GET only.
                        "/api/corridors/",
                        # Receipt-network shop cards and merchant-funded deals:
                        # readable without an account, GET only. A claim, a claim
                        # of a voucher and redemption all still require a member.
                        "/api/receipts/merchants", "/api/receipts/offers",
                        "/api/receipts/invites",
                        # A referral link arrives in WhatsApp. Opening it needs no
                        # account; claiming it is a POST and stays behind auth.
                        "/api/referrals/public/",
                        # The invoicing badge: whether a seller sends tax-ready
                        # invoices is published so a buyer can choose a
                        # professional counterparty. The PIN never travels here.
                        "/api/invoicing/sellers/",
                        # The referral index is browsable before sign-in. Its
                        # share-link landing records a click; claiming is a POST
                        # and stays behind auth.
                        "/api/town/referral-index/public/",
                        # 0082 — the open market. Each of these is a read that a
                        # person deciding whether to join should see first: what
                        # a cutback is worth, who is hiring, what a day of price
                        # work pays, and the template packs. Every write under
                        # these prefixes (reporting a price, applying, assessing
                        # a day, starting a pack) is a POST and still needs a
                        # member, checked at the route as well.
                        "/api/offerings/terms/",
                        "/api/price-claims/savings",
                        "/api/hiring/board",
                        "/api/hiring/broadcasts/",
                        "/api/hiring/rewards/today",
                        "/api/template-packs",
                        # Wasta Editions is a public creative space: the feed,
                        # the template catalogue and any published edition are
                        # readable by a stranger, because an edition is a link
                        # people share in WhatsApp. Every write under this
                        # prefix — create, edit, publish, upload — still
                        # depends on get_current_vendor and answers 401.
                        "/api/editions",
                        # Wasta Magazine is public reading too. GET-only access
                        # is allowed here; every write and personal route still
                        # depends on get_current_vendor at the route itself.
                        "/api/magazine",
                        # Soko, the commercial network: the open list, an active
                        # listing and a shared link are readable by a stranger,
                        # because a share arrives in WhatsApp. `/listings/mine`
                        # sits under the same prefix and still depends on
                        # get_current_vendor, so it answers 401 without a token.
                        "/api/commercial/listings", "/api/commercial/s/", "/api/commercial/t/",
                        # A shop's status row and a shop's own statuses: the
                        # thing a person sees before they have an account. The
                        # member routes under the same prefix (`/mine`, the
                        # writes) depend on get_current_vendor and answer 401.
                        "/api/statuses/feed", "/api/statuses/shop/",
                        # What customers said about a shop. Reading it needs no
                        # account; writing one is a POST and needs a member.
                        "/api/shop-reviews/",
                        # The digestive system: reading is free (the Editions
                        # binding — never gatekeep, never paywall). Answers and
                        # submissions are POSTs and stay behind auth at the route.
                        "/api/digest/today", "/api/digest/items",
                        # The body's vitals: a network summary, no personal data.
                        "/api/body/pulse",
                        # Assisted onboarding: a pending presence, its journey and a
                        # claim preview are public reads — a trader must be able to
                        # see their own shop's page before owning an account.
                        "/api/onboarding/")

OFFICE_OPEN_POST = ("/api/office/links/accept",)


def onboarding_front_door(request: Request) -> bool:
    """The assisted-onboarding POSTs a stranger must be able to make.

    Adding a business, sending its photograph, and reporting a wrongful
    claim are exactly the acts the philosophy says cannot require an
    account. Claiming itself is NOT here: ownership must attach to a real
    account, so that POST still demands the bearer token.
    """
    if request.method != "POST":
        return False
    path = request.url.path
    return (path == "/api/onboarding/presences"
            or path == "/api/onboarding/photo"
            or (path.startswith("/api/onboarding/presences/") and path.endswith("/dispute")))


def editions_counter(request: Request) -> bool:
    """Opening a published edition, or tapping its call to action.

    These two POSTs are counters, not writes a person owns: they carry no
    content, change nothing but a number, and must work for a reader who has
    no account. `POST /api/editions/{id}/publish` and the other member routes
    under the same prefix do not end in `/open` or `/tap`, so they stay behind
    the gate.
    """
    return (request.method == "POST"
            and request.url.path.startswith("/api/editions/")
            and request.url.path.endswith(("/open", "/tap")))


def status_counter(request: Request) -> bool:
    """A customer with no account opened a status, or tapped it.

    These two POSTs are counters, not writes a person owns: they carry no
    content, change nothing but a number, and have to work for someone who has
    no account. The route checks the device key itself. Every other POST under
    `/api/statuses` — posting, pinning, following — stays behind the gate.
    """
    return (request.method == "POST"
            and request.url.path.startswith("/api/statuses/")
            and request.url.path.endswith(("/seen", "/tapped")))


class VendorOnlyMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        public_read = (request.method == "GET" and (path.startswith(PUBLIC_READ_PREFIXES) or path == "/api/social-connections/tiktok/callback")) or (request.method == "HEAD" and path.startswith("/api/og/events/"))
        office_link = request.method == "POST" and (path in OFFICE_OPEN_POST or (path.startswith("/api/spotted-deals/") and path.endswith("/opt-out")))
        if path.startswith("/api/") and not path.startswith(OPEN_PREFIXES) and not public_read \
                and not office_link and not editions_counter(request) \
                and not status_counter(request) \
                and not onboarding_front_door(request) \
                and request.method != "OPTIONS":
            auth = request.headers.get("authorization", "")
            # WebSocket upgrades authenticate with ?token= inside the handler.
            is_ws = request.headers.get("upgrade", "").lower() == "websocket"
            if not is_ws and not auth.lower().startswith("bearer "):
                return JSONResponse(
                    status_code=401,
                    content={"detail": "Not authenticated. Sign in to continue."},
                    headers={"WWW-Authenticate": "Bearer", "X-Brief-Network": "members"},
                )
        response = await call_next(request)
        response.headers["X-Brief-Network"] = "members"
        return response
