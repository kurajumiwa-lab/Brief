import { useEffect, useState, lazy, Fragment, useRef, Suspense } from "react";
import { Routes, Route, Navigate, Link, useLocation } from "react-router-dom";
import Shell from "@/components/layout/Shell";
import { PageSpinner } from "@/components/ui/Spinner";
import ErrorBoundary from "@/components/system/ErrorBoundary";
import BootSplash from "@/components/system/BootSplash";
import Button from "@/components/ui/Button";
// Create is the one page that ships in the main chunk, and it is deliberate:
// it is the middle tab on every screen, and the app's primary action should
// not show a spinner. Measured cost: 14.3 kB raw / 3.9 kB gzip.
import CreatePage from "@/pages/create/CreatePage";
import { DESK_ENABLED, INTEGRATIONS_ENABLED, NEARBY_DOORS_ENABLED } from "@/config/flags";
import { useAuthStore } from "@/stores/authStore";
import { useIdentityStore } from "@/stores/identityStore";
import { canSellGoods } from "@/config/identity";

// The five destinations. Today is the landing page; the rest are lazy like
// everything else. The old home, Me and Activity screens stay in the tree as
// deep links, but no navigation points at them.
/**
 * `/mail` is the old conversations-only screen. It is not a page any more; it
 * is the Inbox with its Chats tab already selected. Keeping the URL alive costs
 * one line and keeps yesterday's links working — and now it lands on the tab
 * that means the same thing, rather than on a filter row that no longer exists.
 */
function InboxPageMail() {
  return <Navigate to="/inbox" replace />;
}

const TodayPage = lazy(() => import("@/pages/home/TodayPage"));
// Every page is lazy — including these, in the low-data sweep. The first
// paint needs only the shell; each screen's code arrives when someone asks
// for that screen, so a slow mobile connection downloads the neighbourhood
// and not the whole county. (CreatePage above is the one measured exception.)
const AuthPage = lazy(() => import("@/pages/auth/AuthPage"));
const PreviewPage = lazy(() => import("@/pages/preview/PreviewPage"));
const NearbyPage = lazy(() => import("@/pages/nearby/NearbyPage"));
const PlaceProfile = lazy(() => import("@/pages/nearby/PlaceProfile"));
const TaskTrack = lazy(() => import("@/pages/tasks/TaskTrack"));
const BusinessDeskPage = lazy(() => import("@/pages/storefront/BusinessDeskPage"));
const LegalPage = lazy(() => import("@/pages/legal/LegalPage"));
const SubscriptionPage = lazy(() => import("@/pages/billing/SubscriptionPage"));
const MembershipPage = lazy(() => import("@/pages/membership/MembershipPage"));
const DirectoryPage = lazy(() => import("@/pages/membership/DirectoryPage"));
const LogisticsPage = lazy(() => import("@/pages/logistics/LogisticsPage"));
const LogisticsOrderPage = lazy(() => import("@/pages/logistics/LogisticsOrderPage"));
const CalendarPage = lazy(() => import("@/pages/calendar/CalendarPage"));
const BookPage = lazy(() => import("@/pages/calendar/BookPage"));
const OffersBrowsePage = lazy(() => import("@/pages/offers/OffersBrowsePage"));
const InviteShopPage = lazy(() => import("@/pages/trades/InviteShopPage"));
const TrustBrowsePage = lazy(() => import("@/pages/trust/TrustBrowsePage"));
const TrustBranchPage = lazy(() => import("@/pages/trust/TrustBranchPage"));
const TrustMePage = lazy(() => import("@/pages/trust/TrustMePage"));
const TrustStaffPage = lazy(() => import("@/pages/trust/TrustStaffPage"));
const TrustMyReviewsPage = lazy(() => import("@/pages/trust/TrustMyReviewsPage"));
const OfficeJoinPage = lazy(() => import("@/pages/office/OfficeJoinPage"));
const OfficePage = lazy(() => import("@/pages/office/OfficePage"));
const LearnPage = lazy(() => import("@/pages/learn/LearnPage"));
const LearnDetailPage = lazy(() => import("@/pages/learn/LearnDetailPage"));
const LearnNewPage = lazy(() => import("@/pages/learn/LearnNewPage"));
const DayPage = lazy(() => import("@/pages/today/TodayPage"));
const DeskPage = lazy(() => import("@/pages/desk/DeskPage"));
const BlueprintsPage = lazy(() => import("@/pages/templates/BlueprintsPage"));
const BlueprintDetailPage = lazy(() => import("@/pages/templates/BlueprintDetailPage"));
const TemplatePacksPage = lazy(() => import("@/pages/templates/TemplatePacksPage"));
const TemplatePackDetailPage = lazy(() =>
  import("@/pages/templates/TemplatePacksPage").then((m) => ({ default: m.TemplatePackDetailPage }))
);
const SavingsPage = lazy(() => import("@/pages/market/SavingsPage"));
const MeritPage = lazy(() => import("@/pages/merit/MeritPage"));
const PriceWorkPage = lazy(() => import("@/pages/work/PriceWorkPage"));
const MarketOpportunitiesPage = lazy(() => import("@/pages/market/MarketOpportunitiesPage"));
// The jobs pages share one module — one chunk, four routes.
const JobsBoardPage = lazy(() =>
  import("@/pages/jobs/JobsPages").then((m) => ({ default: m.JobsBoardPage }))
);
const MyJobsPage = lazy(() =>
  import("@/pages/jobs/JobsPages").then((m) => ({ default: m.MyJobsPage }))
);
const PostJobPage = lazy(() =>
  import("@/pages/jobs/JobsPages").then((m) => ({ default: m.PostJobPage }))
);
const JobDetailPage = lazy(() =>
  import("@/pages/jobs/JobsPages").then((m) => ({ default: m.JobDetailPage }))
);
const ReceiptsPage = lazy(() => import("@/pages/payments/ReceiptsPage"));
const AppWindowPage = lazy(() => import("@/pages/desktop/AppWindowPage"));
// Public storefront rendering and the owner editor are substantial, unrelated
// route surfaces. Keep them out of the initial app entry and load on navigation.
const PublicPage = lazy(() => import("@/pages/page/PublicPage"));
const PageEditor = lazy(() => import("@/pages/page/PageEditor"));
const MyPages = lazy(() => import("@/pages/page/MyPages"));
const RegionsPage = lazy(() => import("@/pages/regions/RegionsPage"));
const DiscoverSectionPage = lazy(() => import("@/pages/discover/DiscoverSectionPage"));
const DiscoverFavoritesPage = lazy(() => import("@/pages/discover/DiscoverFavoritesPage"));
const ReceiptLedgerPage = lazy(() => import("@/pages/receipts/ReceiptLedgerPage"));
const ReferralsPage = lazy(() => import("@/pages/referrals/ReferralsPage"));
const ForBusinessPage = lazy(() => import("@/pages/onboarding/ForBusinessPage"));
const AddBusinessPage = lazy(() => import("@/pages/onboarding/AddBusinessPage"));
const ClaimBusinessPage = lazy(() => import("@/pages/onboarding/ClaimBusinessPage"));
const ReferralLandingPage = lazy(() => import("@/pages/referrals/ReferralLandingPage"));
const AffiliatesPage = lazy(() => import("@/pages/referrals/AffiliatesPage"));
const AffiliateLandingPage = lazy(() => import("@/pages/referrals/AffiliateLandingPage"));
const EventLandingPage = lazy(() => import("@/pages/events/EventLandingPage"));
const ReceiptRewardsPage = lazy(() => import("@/pages/town/ReceiptRewardsPage"));
const GrabHubPage = lazy(() => import("@/pages/grabhub/GrabHubPage"));
const GrabCounterCard = lazy(() => import("@/pages/grabhub/CounterCard"));
const ReferralIndexPage = lazy(() => import("@/pages/town/ReferralIndexPage"));
const ReferralShareLandingPage = lazy(() => import("@/pages/town/ReferralShareLandingPage"));
const ScoutMarketplacePage = lazy(() => import("@/pages/town/ScoutMarketplacePage"));
const MerchantCommercePage = lazy(() => import("@/pages/town/MerchantCommercePage"));
const CommerceOpsPage = lazy(() => import("@/pages/town/CommerceOpsPage"));
const TradeProofsPage = lazy(() => import("@/pages/trades/TradeProofsPage"));
const RegionsIndexPage = lazy(() => import("@/pages/regions/RegionsIndexPage"));
const RegionPage = lazy(() => import("@/pages/regions/RegionPage"));
const PortfolioPage = lazy(() => import("@/pages/you/PortfolioPage"));
const YouPage = lazy(() => import("@/pages/you/YouPage"));
const WorkspacePage = lazy(() => import("@/pages/workspace/WorkspacePage"));
const IdentityPage = lazy(() => import("@/pages/you/IdentityPage"));
const RankPage = lazy(() => import("@/pages/you/RankPage"));
const EarningsPage = lazy(() => import("@/pages/earnings/EarningsPage"));
const StartPage = lazy(() => import("@/pages/start/StartPage"));
const InboxPage = lazy(() => import("@/pages/inbox/InboxPage"));
const RoutinesPage = lazy(() => import("@/pages/routines/RoutinesPage"));
const StreetPage = lazy(() => import("@/pages/street/StreetPage"));
const MorePage = lazy(() => import("@/pages/more/MorePage"));
const NotificationsSettings = lazy(() => import("@/pages/more/NotificationsSettings"));
// Flag-gated pages are lazy on purpose: the flag decides whether the route
// exists, but a page nobody can open should not be downloaded by anybody.
const IntegrationsPage = lazy(() => import("@/pages/integrations/IntegrationsPage"));
const FrontDoorsPage = lazy(() => import("@/pages/nearby/FrontDoorsPage"));
const NoticeBoardPage = lazy(() => import("@/pages/noticeboard/NoticeBoardPage"));
// Wasta Editions. The discovery feed and the viewer are public — an edition
// is a link people share, so it opens for a stranger. The composer is not:
// it is a publisher's desk and sits inside the shell, behind sign-in.
const EditionsPage = lazy(() => import("@/pages/editions/EditionsPage"));
const EditionsHome = lazy(() => import("@/pages/editions/EditionsHome"));
const BriefPage = lazy(() => import("@/pages/digest/BriefPage"));
const EditionsPolicyPage = lazy(() => import("@/pages/editions/EditionsPolicyPage"));
const EditionViewerPage = lazy(() => import("@/pages/editions/EditionViewerPage"));
const EditionComposerPage = lazy(() => import("@/pages/editions/EditionComposerPage"));
// Wasta Magazine is a separate public editorial identity over the same
// publishing engine. Reading routes stay public; the studio and review desk
// are registered inside the authenticated shell below.
const MagazineHome = lazy(() => import("@/pages/magazine/MagazineHome"));
const MagazineDiscover = lazy(() => import("@/pages/magazine/MagazineDiscover"));
const MagazineLibrary = lazy(() => import("@/pages/magazine/MagazineLibrary"));
const MagazineWriters = lazy(() => import("@/pages/magazine/MagazineWriters"));
const MagazineAccount = lazy(() => import("@/pages/magazine/MagazineAccount"));
const MagazineMine = lazy(() => import("@/pages/magazine/MagazineMine"));
const MagazineDepartment = lazy(() => import("@/pages/magazine/MagazineDepartment"));
const MagazineReader = lazy(() => import("@/pages/magazine/MagazineReader"));
const MagazineSeriesPage = lazy(() => import("@/pages/magazine/MagazineSeriesPage"));
const CreatorProfilePage = lazy(() => import("@/pages/magazine/CreatorProfilePage"));
const MagazinePublish = lazy(() => import("@/pages/magazine/MagazinePublish"));
const EditorialDesk = lazy(() => import("@/pages/magazine/EditorialDesk"));
// Soko, the commercial network. The list, one listing and a shared link are
// public, because a share arrives in WhatsApp and has to open for whoever
// receives it. The desk — listing, answering, licensing — is a member's.
const SokoPage = lazy(() => import("@/pages/soko/SokoPage"));
const SokoListingPage = lazy(() => import("@/pages/soko/ListingPage"));
const SokoShareLanding = lazy(() => import("@/pages/soko/ShareLandingPage"));
const SokoTrackedLanding = lazy(() => import("@/pages/soko/TrackedLandingPage"));
const SokoMyListings = lazy(() => import("@/pages/soko/MyListingsPage"));
const SokoNewListing = lazy(() => import("@/pages/soko/NewListingPage"));
const SokoEnquiries = lazy(() => import("@/pages/soko/EnquiriesPage"));
const SokoLicences = lazy(() => import("@/pages/soko/LicencesPage"));
const SokoMarketRead = lazy(() => import("@/pages/soko/MarketReadPage"));

// Every page is lazy. The home screen downloads only what it renders —
// Leaflet (map), chat, analytics, ops and the rest split into chunks fetched
// on first navigation.
const BrowsePage = lazy(() => import("@/pages/browse/BrowsePage"));
// Outside (v4) destinations. Explore and Activity are lazy like everything
// else. Create is the one exception and it is deliberate: it is the middle tab
// on every screen, and the app's primary action should not show a spinner.
// Measured cost of keeping it in the main chunk: 14.3 kB raw / 3.9 kB gzip
// (`npm run build`, index 327.90 kB vs 313.56 kB lazy). If first paint ever
// needs those kilobytes back, making it lazy is a one-line change and the
// Suspense fallback in Shell already handles it.
const CommunityPage = lazy(() => import("@/pages/community/CommunityPage"));
const ParksPage = lazy(() =>
  import("@/pages/parks/ParksPage").then((m) => ({ default: m.ParksPage }))
);
const ParkDetailPage = lazy(() =>
  import("@/pages/parks/ParksPage").then((m) => ({ default: m.ParkDetailPage }))
);
const ActivityDetailPage = lazy(() => import("@/pages/activities/ActivityDetailPage"));
const ListingPage = lazy(() => import("@/pages/listing/ListingPage"));
const OrdersPage = lazy(() => import("@/pages/orders/OrdersPage"));
const RepeatOrderPage = lazy(() => import("@/pages/orders/RepeatOrderPage"));
const TradeRecordsPage = lazy(() => import("@/pages/orders/TradeRecordsPage"));
const OrderDetailPage = lazy(() => import("@/pages/orders/OrderDetailPage"));
const InvoicesPage = lazy(() => import("@/pages/invoicing/InvoicesPage"));
const InvoiceComposerPage = lazy(() => import("@/pages/invoicing/InvoiceComposerPage"));
const InvoiceDetailPage = lazy(() => import("@/pages/invoicing/InvoiceDetailPage"));
const WorkPage = lazy(() => import("@/pages/work/WorkPage"));
const SurfaceFeed = lazy(() => import("@/pages/surface/SurfaceFeed"));
const SearchHub = lazy(() => import("@/pages/search/SearchHub"));
const MapPage = lazy(() => import("@/pages/map/MapPage"));
const News = lazy(() => import("@/pages/news/News"));
const TasksPortal = lazy(() => import("@/pages/tasks/TasksPortal"));
const PassportPage = lazy(() => import("@/pages/standing/PassportPage"));
const GrowthPlannerPage = lazy(() => import("@/pages/growth/GrowthPlannerPage"));
const EnterprisePage = lazy(() => import("@/pages/enterprise/EnterprisePage"));
const StockRoom = lazy(() => import("@/pages/stock/StockRoom"));
const Network = lazy(() => import("@/pages/network/Network"));
const VendorLists = lazy(() => import("@/pages/lists/VendorLists"));
const Groups = lazy(() => import("@/pages/groups/Groups"));
const ChatPage = lazy(() => import("@/pages/chat/ChatPage"));
const MarketLocks = lazy(() => import("@/pages/locks/MarketLocks"));
const OurNetwork = lazy(() => import("@/pages/governance/OurNetwork"));
const ToolsPage = lazy(() => import("@/pages/tools/ToolsPage"));
const EventShareRedirect = lazy(() => import("@/pages/events/EventShareRedirect"));
const EventsPage = lazy(() => import("@/pages/events/EventsPage"));
const EventHubPage = lazy(() => import("@/pages/events/EventHubPage"));
const EventDeskPage = lazy(() => import("@/pages/events/EventDeskPage"));
const CreatorDirectoryPage = lazy(() => import("@/pages/creators/CreatorDirectoryPage"));
const CampaignMarketplacePage = lazy(() => import("@/pages/campaigns/CampaignMarketplacePage"));
const RateCardPage = lazy(() => import("@/pages/events/RateCardPage"));
const ChatGPTConsent = lazy(() => import("@/pages/creators/Connections").then((m) => ({ default: m.ChatGPTConsent })));
const PublicRateCardPage = lazy(() => import("@/pages/events/PublicRateCardPage"));
const POSBridge = lazy(() => import("@/pages/pos/POSBridge"));
const Analytics = lazy(() => import("@/pages/analytics/Analytics"));
const Ops = lazy(() => import("@/pages/ops/Ops"));
// Operator-only: kept out of the bundle a customer downloads.
const EnquiryInboxPage = lazy(() => import("@/pages/storefront/EnquiryInboxPage"));
// Operator-only intake desk: photographs of public advertising become market
// data. The API answers 403 without a market-ops role, so the route is public.
const MarketIntakePage = lazy(() => import("@/pages/intake/MarketIntakePage"));
const PhotoCataloguePage = lazy(() => import("@/pages/catalogue/PhotoCataloguePage"));
const PublicProductPage = lazy(() => import("@/pages/catalogue/PublicProductPage"));
// The product sold to signed-in vendors: prices from public advertising, with
// seller contacts behind the partner tier.
const MarketDataPage = lazy(() => import("@/pages/market/MarketDataPage"));

/** Signed in, but the profile call failed. Saying so — in words that name the
    kind of failure — beats the old silent bounce to /auth, which was
    indistinguishable from a wrong password and sent people round the login
    loop. The server's own words are still here, but behind a disclosure: they
    are a fault report, not a headline. */
export function SessionProblem() {
  const authError = useAuthStore((s) => s.authError);
  const authFailure = useAuthStore((s) => s.authFailure);
  const slow = useAuthStore((s) => s.slow);
  const fetchVendor = useAuthStore((s) => s.fetchVendor);
  const logout = useAuthStore((s) => s.logout);
  return (
    <div className="min-h-screen grid place-items-center p-6 bg-surface-0">
      <div
        data-testid="session-problem"
        className="w-full max-w-md rounded-2xl border border-edge-1 bg-surface-0 shadow-sm p-6 space-y-4 animate-fade-in"
      >
        <div role="alert" className="space-y-2">
          <h1 className="text-lg font-extrabold tracking-tight text-ink-1">
            {authFailure?.title || "Almost in"}
          </h1>
          <p className="text-sm text-ink-3 leading-relaxed">
            {authFailure?.description || authError}
          </p>
          {authFailure?.technical && (
            <details className="text-left">
              <summary className="cursor-pointer text-micro font-semibold text-ink-3 hover:text-ink-2">
                What the server said
              </summary>
              <p className="mt-1.5 rounded-lg bg-surface-2 px-2.5 py-2 font-mono text-micro leading-relaxed text-ink-3 break-words">
                {authFailure.technical}
              </p>
            </details>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => fetchVendor()} loading={slow}>
            {slow ? "Trying again…" : "Try again"}
          </Button>
          <Button variant="ghost" onClick={logout}>Sign out</Button>
        </div>
      </div>
    </div>
  );
}

/** Gate: no token → /auth (remembering where to return); token but vendor not
    loaded yet → spinner; token but the profile call failed → the reason. */
function RequireVendor({ children }) {
  const { token, vendor, ready, loading, authError } = useAuthStore();
  const location = useLocation();
  if (!token) {
    // Public portfolio data comes from a dedicated read-only endpoint.
    const shared = location.pathname.match(/^\/p\/([^/]+)\/?$/);
    if (shared) return children;
    return <Navigate to="/auth" replace state={{ from: location.pathname + location.search + location.hash }} />;
  }
  // During login the token arrives before the profile. Keep the original
  // campaign/deep link instead of bouncing to /auth a second time.
  if (!ready || (loading && !vendor)) return <PageSpinner label="Entering the network…" />;
  if (!vendor) return authError ? <SessionProblem /> : <Navigate to="/auth" replace />;
  return children;
}

/**
 * Stock is not a universal screen any more. It appears when the person has said
 * they sell goods — or when the account already holds stock, so nobody with a
 * live shelf is locked out by a preference they never set.
 */
function StockRoute() {
  const vendor = useAuthStore((s) => s.vendor);
  const identity = useIdentityStore();
  const loaded = identity.loaded;
  const declared = identity.intent !== null || identity.capabilities.length > 0;
  const allowed =
    !loaded ||
    !declared ||
    canSellGoods(identity) ||
    Boolean(vendor?.has_stock) ||
    Number(vendor?.total_stock_moved || 0) > 0;

  if (!allowed) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-edge-1 bg-surface-1 p-6 text-center">
        <h1 className="text-lg font-extrabold text-ink-1">Stock is off</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-3">
          You have not said you sell goods, so there is no shelf to manage. If
          that changes, turn it on and the shelf appears — nothing was deleted.
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <Button as={Link} to="/you" size="sm">Open You</Button>
          <Button as={Link} to="/create" size="sm" variant="secondary">Publish instead</Button>
        </div>
      </div>
    );
  }
  return <StockRoom />;
}

export default function App() {
  const token = useAuthStore((s) => s.token);
  const ready = useAuthStore((s) => s.ready);
  const vendor = useAuthStore((s) => s.vendor);
  const fetchVendor = useAuthStore((s) => s.fetchVendor);
  // The session check timed out once and is being asked again. The opening
  // screen says so rather than holding its last line while nothing happens.
  const slow = useAuthStore((s) => s.slow);
  const [splashDone, setSplashDone] = useState(false);
  const appRef = useRef(null);

  useEffect(() => {
    if (!ready) fetchVendor();
  }, [ready, token, fetchVendor]);

  /* ── What the application actually knows ─────────────────────────────────
     The cold-start screen does not keep its own opinions about how far along
     the boot is. It is told, in the screen's own words, and it says nothing
     the application has not established:

       no session to check   → the shelf is opening
       a session in flight   → the network is being discovered
       the profile is known  → the connections are being curated
       the session settled   → the experience is being prepared

     A signed-out visitor has no network to discover, so they are not told
     about one. */
  const milestone = !token ? "shelf" : !ready ? "network" : vendor ? "curate" : "prepare";

  /* ── The application behind the screen is inert while it is up ──────────
     A fixed overlay hides the page but does not stop the keyboard walking
     into it: a tab press could land on a button nobody can see, and a
     screen reader would be reading a page that is not there yet. `inert`
     takes the whole subtree out of the pointer, the tab order and the
     accessibility tree until the screen has gone.

     The attribute is set here rather than by React because React 18 does not
     support `inert` as a property, and a boolean prop would be dropped with
     a warning. */
  useEffect(() => {
    const el = appRef.current;
    if (!el) return;
    if (splashDone) el.removeAttribute("inert");
    else el.setAttribute("inert", "");
  }, [splashDone]);

  return (
    <>
      {/* The cold-start screen. It runs alongside the session check rather
          than before it, so the time is spent, not added — and it leaves
          when the application is ready, not when a timer says so. */}
      {!splashDone && (
        <BootSplash
          onDone={() => setSplashDone(true)}
          ready={ready}
          milestone={milestone}
          slow={slow}
          showReplay={import.meta.env.DEV}
        />
      )}
      {/* `contents` keeps the wrapper out of the layout: the routes are
          exactly where they were, and the wrapper is only here to hold the
          `inert` attribute. */}
      <div ref={appRef} className="contents">
        {/* Public share links are lazy too, but live outside Shell's boundary. */}
        <ErrorBoundary>
          <Suspense fallback={<PageSpinner />}><AppRoutes /></Suspense>
        </ErrorBoundary>
      </div>
    </>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/auth" element={<AuthPage />} />
      {/* The onboarding edge (docs/onboarding-edge.md): readable without an
          account, because the businesses it invites have none yet — and the
          link travels through WhatsApp. */}
      <Route path="/for-business" element={<ForBusinessPage />} />
      <Route path="/add-business" element={<AddBusinessPage />} />
      <Route path="/claim/:token" element={<ClaimBusinessPage />} />
      {/* A referral link is shared in WhatsApp and must open before sign-up.
          The page stores the code, then sends the visitor through auth with
          `state.from` pointing back at the claim. */}
      <Route path="/grabhub/r/:code" element={<GrabCounterCard />} />
      <Route path="/r/:code" element={<ReferralLandingPage />} />
      {/* An affiliate link must open for someone with no account. */}
      <Route path="/a/:code" element={<AffiliateLandingPage />} />
      {/* A real event page: its own identity, its portfolio, its facts. */}
      <Route path="/e/:slug/site" element={<EventLandingPage />} />
      <Route path="/referral-index/go/:code" element={<ReferralShareLandingPage />} />
      {/* Dev-only living spec for the redesign. See pages/preview/PreviewPage. */}
      <Route path="/preview" element={<PreviewPage />} />
      {/* Public storefront (v2.14): catalogue, tiers, trial — readable without
          an account; enquiring attaches to a vendor @handle. */}
      <Route path="/storefront" element={<BusinessDeskPage />} />
      {/* Open to everyone, no account: browse offers, the knowledge directory and free templates. */}
      <Route path="/offers" element={<OffersBrowsePage />} />
      {/* The public Page: a mini site per business. No account needed to read it. */}
      <Route path="/page/:handle" element={<PublicPage />} />
      {/* The event vendor rate card is public, like a Page. No account needed to read it. */}
      <Route path="/rate-card/:handle" element={<PublicRateCardPage />} />
      {/* A customer scanned a receipt from a shop with no page. Public, so the
          link in a WhatsApp group works before anyone installs anything. */}
      <Route path="/invite/:slug" element={<InviteShopPage />} />
      {/* MarketTrust: checked shops in Kenya, Ethiopia and Uganda. Open to everyone; rating needs sign-in. */}
      <Route path="/trust" element={<TrustBrowsePage />} />
      <Route path="/trust/branches/:id" element={<TrustBranchPage />} />
      {/* A customer's own review history on this device. No account needed. */}
      <Route path="/trust/my-reviews" element={<TrustMyReviewsPage />} />
      {/* Home office: a single-use invite link works without an account. */}
      <Route path="/office/join/:token" element={<OfficeJoinPage />} />
      <Route path="/learn" element={<LearnPage />} />
      <Route path="/learn/:id" element={<LearnDetailPage />} />
      <Route path="/templates" element={<BlueprintsPage />} />
      {/* 0082: template packs. A shelf offers a choice of business type; the
          detail route is declared first so /packs is not read as a pack key. */}
      <Route path="/templates/packs" element={<TemplatePacksPage />} />
      <Route path="/templates/packs/:key" element={<TemplatePackDetailPage />} />
      <Route path="/templates/:key" element={<BlueprintDetailPage />} />
      {/* 0082: what the next shop charges. Public — a saving is information
          the whole town should be able to check before joining anything. */}
      <Route path="/savings" element={<SavingsPage />} />
      {/* 0083: a business's trust record. Public — the point of publishing a
          score is that a stranger can read it without an account. */}
      <Route path="/merit/:handle" element={<MeritPage />} />
      {/* Wasta Editions: a public creative space. Browse it, open one and
          follow its button without an account. */}
      <Route path="/digest/:id" element={<BriefPage />} />
      <Route path="/editions" element={<EditionsHome />} />
      <Route path="/editions/feed" element={<EditionsPage />} />
      <Route path="/editions/policies" element={<EditionsPolicyPage />} />
      <Route path="/editions/:slug" element={<EditionViewerPage />} />
      {/* Wasta Magazine: public cover, departments, series, creators and
          SEO-friendly publication reads. Static studio/review routes below
          outrank the publication slug route in React Router. */}
      <Route path="/magazine" element={<MagazineHome />} />
      {/* Static magazine destinations must outrank /magazine/:slug. */}
      <Route path="/magazine/discover" element={<MagazineDiscover />} />
      <Route path="/magazine/saved" element={<MagazineLibrary />} />
      <Route path="/magazine/writers" element={<MagazineWriters />} />
      <Route path="/magazine/account" element={<MagazineAccount />} />
      <Route path="/magazine/mine" element={<MagazineMine />} />
      <Route path="/magazine/department/:department" element={<MagazineDepartment />} />
      <Route path="/magazine/comics/:seriesId" element={<MagazineSeriesPage />} />
      <Route path="/magazine/creators/:handle" element={<CreatorProfilePage />} />
      <Route path="/magazine/:slug" element={<MagazineReader />} />
      {/* Soko: the open list, one listing, and the two link landings. A
          stranger reads; a member acts; the server enforces both. */}
      <Route path="/soko" element={<SokoPage />} />
      <Route path="/l/:reference" element={<SokoListingPage />} />
      <Route path="/s/:code" element={<SokoShareLanding />} />
      <Route path="/t/:code" element={<SokoTrackedLanding />} />
      {/* Jobs are readable before sign-in; applying needs an account and is
          free. Nothing on either page takes money from the applicant. */}
      <Route path="/jobs" element={<JobsBoardPage />} />
      <Route path="/jobs/post" element={<PostJobPage />} />
      <Route path="/jobs/mine" element={<MyJobsPage />} />
      <Route path="/jobs/:id" element={<JobDetailPage />} />
      {/* Operator side of the same desk: where a request lands. The API answers
          403 for anyone without a market-ops role, so the page can be public. */}
      <Route path="/storefront/inbox" element={<EnquiryInboxPage />} />
      {/* Operator side of the market dataset: read photographs, confirm prices. */}
      <Route path="/intake" element={<MarketIntakePage />} />
      <Route path="/product/:handle/:id" element={<PublicProductPage />} />
      <Route path="/catalogue/photo" element={<RequireVendor><PhotoCataloguePage /></RequireVendor>} />
      <Route path="/market-data" element={<MarketDataPage />} />
      {/* The post-join question. Outside the shell on purpose: no tabs, no
          drawer, no shelves — one answer and then the app. */}
      <Route
        path="/start"
        element={
          <RequireVendor>
            <StartPage />
          </RequireVendor>
        }
      />
      <Route
        element={
          <RequireVendor>
            <Shell />
          </RequireVendor>
        }
      >
        <Fragment>
          {/* ── Primary destinations ───────────────────────────────────
              Home · Browse · Work · Inbox · Business — organised around what
              an owner is doing, not around our databases. Discovery routes
              remain deep-linkable beneath Browse (/network, /nearby, /map,
              /markets, /news are views of the same results); work routes
              (/orders, /tasks, /locks, /tools) under Work; business routes
              under /me. Nothing was deleted — only duplicated navigation. */}
          {/* Phase 10: the Morning Brief is the landing page when flagged; Home stays at /home. */}
          {/* ── The five destinations ─────────────────────────────────── */}
          <Route path="/" element={<TodayPage />} />
          <Route path="/home" element={<TodayPage />} />
          {/* The digital desktop: every major area is a window at /apps/:slug.
              /apps alone is not a place, so it returns to the desktop. */}
          <Route path="/apps" element={<Navigate to="/" replace />} />
          <Route path="/apps/:slug" element={<AppWindowPage />} />
          <Route path="/regions" element={<RegionsPage />} />
          <Route path="/market-opportunities" element={<MarketOpportunitiesPage />} />
          <Route path="/connections/chatgpt" element={<ChatGPTConsent />} />
          <Route path="/creator-hub" element={<RateCardPage />} />
          <Route path="/creators" element={<CreatorDirectoryPage />} />
          <Route path="/campaigns" element={<CampaignMarketplacePage />} />
          {/* Shareable smart-category doors. The section sets a default query;
              /discover/favorites is local-only and has no server feed. */}
          <Route path="/discover" element={<RegionsPage />} />
          <Route path="/discover/favorites" element={<DiscoverFavoritesPage />} />
          <Route path="/discover/:section" element={<DiscoverSectionPage />} />
          <Route path="/receipts" element={<ReceiptLedgerPage />} />
          <Route path="/receipt-rewards" element={<ReceiptRewardsPage />} />
          <Route path="/grabhub" element={<GrabHubPage />} />
          {/* Soko's desk. The public list is at /soko, outside the shell. */}
          <Route path="/soko/mine" element={<SokoMyListings />} />
          <Route path="/soko/new" element={<SokoNewListing />} />
          <Route path="/soko/enquiries" element={<SokoEnquiries />} />
          <Route path="/soko/licences" element={<SokoLicences />} />
          <Route path="/soko/market" element={<SokoMarketRead />} />
          <Route path="/referrals" element={<ReferralsPage />} />
          {/* Affiliates: everyone may join, earning a slice of Wasta's own fee. */}
          <Route path="/affiliate" element={<AffiliatesPage />} />
          <Route path="/referral-index" element={<ReferralIndexPage />} />
          <Route path="/scout" element={<ScoutMarketplacePage />} />
          <Route path="/merchant" element={<MerchantCommercePage />} />
          <Route path="/ops/commerce" element={<CommerceOpsPage />} />
          <Route path="/trades/proofs" element={<TradeProofsPage />} />
          <Route path="/regions/all" element={<RegionsIndexPage />} />
          <Route path="/regions/:slug" element={<RegionPage />} />
          {/* THE ONE INBOX. /activity and /mail are kept because links in
              WhatsApp threads and old notification payloads point at them, but
              they no longer render a second and third inbox — they render this
              one. `/mail` opens it already filtered to conversations, which is
              the only thing the old Mail page did. */}
          <Route path="/inbox" element={<InboxPage />} />
          <Route path="/activity" element={<InboxPage />} />
          <Route path="/mail" element={<InboxPageMail />} />
          <Route path="/routines" element={<RoutinesPage />} />
          <Route path="/street" element={<StreetPage />} />
          {/* 0082: the receipt game as a paid task. Signed in, so a day can be
              assessed against a real person and a monthly cap. */}
          <Route path="/price-work" element={<PriceWorkPage />} />
          <Route path="/live" element={<Navigate to="/street" replace />} />
          <Route path="/e/:slug" element={<EventShareRedirect />} />
          <Route path="/you" element={<YouPage />} />
          {/* The business workspace: where a business stands, what is waiting
              on it, and what is on the record. It records trades; it holds no
              money, and it says so. */}
          <Route path="/workspace" element={<WorkspacePage />} />
          <Route path="/you/page" element={<PageEditor />} />
          <Route path="/you/pages" element={<MyPages />} />
          <Route path="/you/identity" element={<IdentityPage />} />
          <Route path="/you/rank" element={<RankPage />} />
          {/* The member's economic evidence: opportunities, referrals, events,
              commissions (pending ≠ due ≠ paid) and what the page cannot count. */}
          <Route path="/you/earnings" element={<EarningsPage />} />
          <Route path="/more" element={<MorePage />} />
          {/* The watches panel moved out of the Inbox and into Settings, where
              it belongs: it decides what will be sent, it is not what was sent. */}
          <Route path="/more/notifications" element={<NotificationsSettings />} />
          {/* Linked from the notice-board shelf. The page already existed and
              was never registered, so the link was a 404 in an empty room. */}
          <Route path="/notices" element={<NoticeBoardPage />} />
          <Route path="/p/:handle" element={<PortfolioPage />} />
          {/* Old address for the same page. A handle is a URL, not a product. */}
          <Route path="/you/settings" element={<Navigate to="/more" replace />} />
          {/* The Morning Brief is the first block of Today, so `/brief` is an
              old address, not a page. It used to resolve to both a page and a
              redirect in this same block — the redirect won, which meant the
              page was unreachable while still being imported into the bundle. */}
          <Route path="/legal" element={<LegalPage />} />
          <Route path="/billing" element={<SubscriptionPage />} />
          {/* Free for now: membership, member directory and group orders */}
          <Route path="/membership" element={<MembershipPage />} />
          <Route path="/membership/directory" element={<DirectoryPage />} />
          <Route path="/logistics" element={<LogisticsPage />} />
          <Route path="/logistics/:id" element={<LogisticsOrderPage />} />
          {/* Calendar: my week, appointments and a booking page for clients */}
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/office" element={<OfficePage />} />
          <Route path="/my-page" element={<PageEditor />} />
          {INTEGRATIONS_ENABLED && <Route path="/integrations" element={<IntegrationsPage />} />}
          <Route path="/learn/new" element={<LearnNewPage />} />
          <Route path="/today" element={<DayPage />} />
          {/* Flagged: off unless VITE_DESK_ENABLED=true. A false child is skipped by Routes. */}
          {DESK_ENABLED && <Route path="/desk" element={<DeskPage />} />}
          {/* Flagged: off unless VITE_MAIL_ENABLED=true. */}
          {/* Flagged: off unless VITE_NEARBY_DOORS_ENABLED=true. */}
          {NEARBY_DOORS_ENABLED && <Route path="/doors" element={<FrontDoorsPage />} />}
          <Route path="/book/:vendorId" element={<BookPage />} />
          <Route path="/payments" element={<ReceiptsPage />} />
          {/* ── Outside destinations (v4) ──────────────────────────────────
              Explore absorbs Browse's discovery surfaces; Activity absorbs
              Work and Inbox. Every older URL below still resolves and still
              highlights the right tab (see config/navigation.js areas). */}
          <Route path="/community" element={<CommunityPage />} />
          <Route path="/parks" element={<ParksPage />} />
          <Route path="/parks/:slug" element={<ParkDetailPage />} />
          <Route path="/create" element={<CreatePage />} />
          {/* Magazine publishing and editorial administration stay behind the
              existing account gate; the API enforces roles independently. */}
          <Route path="/magazine/publish" element={<MagazinePublish />} />
          <Route path="/magazine/editorial" element={<EditorialDesk />} />
          {/* Publishing an edition. Declared inside the shell so a signed-in
              publisher keeps their tabs; `/editions/new` is a static segment
              and therefore outranks the public `/editions/:slug` viewer. */}
          <Route path="/editions/new" element={<EditionComposerPage />} />
          <Route path="/editions/:slug/edit" element={<EditionComposerPage />} />
          <Route path="/activities/:id" element={<ActivityDetailPage />} />
          <Route path="/browse" element={<BrowsePage />} />
          <Route path="/listing/:id" element={<ListingPage />} />
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/orders/repeat" element={<RepeatOrderPage />} />
          <Route path="/orders/records" element={<TradeRecordsPage />} />
          <Route path="/orders/:id" element={<OrderDetailPage />} />
          {/* Invoices: the document engine from the KRA invoicing brief.
              `/invoices/new` is a static segment and therefore outranks the
              `/invoices/:id` detail route. */}
          <Route path="/invoices" element={<InvoicesPage />} />
          <Route path="/invoices/new" element={<InvoiceComposerPage />} />
          <Route path="/invoices/:id" element={<InvoiceDetailPage />} />
          <Route path="/work" element={<WorkPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/stock" element={<StockRoute />} />

          {/* ── Browse and supporting discovery surfaces ──────────────── */}
          <Route path="/nearby" element={<NearbyPage />} />
          <Route path="/nearby/:group" element={<NearbyPage />} />
          <Route path="/place/:id" element={<PlaceProfile />} />
          <Route path="/feed" element={<SurfaceFeed />} />
          <Route path="/search" element={<SearchHub />} />
          <Route path="/search/:tab" element={<SearchHub />} />
          <Route path="/map" element={<MapPage />} />
          <Route path="/news" element={<News />} />
          <Route path="/news/:kind" element={<News />} />
          {/* Markets were retired in place of regions. The old addresses still
              resolve so a WhatsApp link from last month lands somewhere useful. */}
          <Route path="/markets" element={<Navigate to="/regions" replace />} />
          <Route path="/markets/:id" element={<Navigate to="/regions" replace />} />
          <Route path="/mall" element={<Navigate to="/regions" replace />} />
          <Route path="/explore" element={<Navigate to="/regions" replace />} />
          <Route path="/identity/ops" element={<Navigate to="/ops" replace />} />
          <Route path="/inbox/:tab" element={<InboxPage />} />
          <Route path="/network" element={<Network />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="/groups" element={<Groups />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/event/:eventId" element={<EventHubPage />} />
          <Route path="/events/desk" element={<EventDeskPage />} />
          <Route path="/rate-card" element={<RateCardPage />} />
          <Route path="/lists" element={<VendorLists />} />
          <Route path="/locks" element={<MarketLocks />} />

          {/* ── Tasks (Squad league + Workspace) ──────────────────────── */}
          <Route path="/squad" element={<Navigate to="/tasks/squad" replace />} />
          <Route path="/tasks" element={<TasksPortal />} />
          <Route path="/tasks/:track" element={<TaskTrack />} />

          {/* ── Your business ─────────────────────────────────────────── */}
          <Route path="/me" element={<Navigate to="/you" replace />} />
          {/* MarketTrust, signed in: my shops, till codes and points. Linked from /trust. */}
          <Route path="/trust/me" element={<TrustMePage />} />
          {/* MarketTrust check desk: Wasta staff approve or reject shops. The API refuses everyone else. */}
          <Route path="/trust/staff" element={<TrustStaffPage />} />
          {/* Brief is the legacy name for the Me workspace; /brief still redirects. */}
          <Route path="/brief" element={<Navigate to="/me" replace />} />
          <Route path="/profile" element={<Navigate to="/me" replace />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/pos" element={<POSBridge />} />
          <Route path="/governance" element={<OurNetwork />} />
          <Route path="/ops" element={<Ops />} />
          <Route path="/passport" element={<PassportPage />} />
          <Route path="/growth" element={<GrowthPlannerPage />} />
          {/* v2.13 enterprise workspaces — the paid, private side of the dual
              model. Lazy-imported above and named in ME_ROOTS, so the surface is
              reachable at the URL the README and the API both use. */}
          <Route path="/enterprise" element={<EnterprisePage />} />
          {/* The creative-portfolio page was retired in v2.16. Its capability —
              showing work — now lives on the shop front (selected work), its
              price list lives on the Business Desk, and its inquiry pipeline is
              the enquiry inbox. LinkedIn-old links still land somewhere useful. */}
          <Route path="/portfolio" element={<Navigate to="/me" replace />} />
          <Route path="/studio" element={<Navigate to="/me" replace />} />
          <Route path="/:handle" element={<VendorHandleRoute />} />

          {/* ── v2 URLs that moved ────────────────────────────────────── */}
          <Route path="/movements" element={<Navigate to="/orders" replace />} />
          <Route path="/stock/:id" element={<ListingRedirect />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Fragment>
      </Route>
    </Routes>
  );
}

function VendorHandleRoute() {
  const { pathname } = useLocation();
  // /@handle is the old address for a page. It still resolves to the page,
  // because a link in a WhatsApp thread must not break — but the page itself
  // uses /p/handle and never presents the handle as the identity.
  if (pathname.startsWith("/@") && pathname.length > 2) {
    return <PortfolioPage />;
  }
  return <Navigate to="/" replace />;
}

function ListingRedirect() {
  const { pathname } = useLocation();
  return <Navigate to={pathname.replace(/^\/stock\//, "/listing/")} replace />;
}

