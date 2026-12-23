import {
  Home, Compass, ClipboardList, Store, Map, Newspaper, Package,
  Truck, MapPin, Users, Wrench, CalendarDays, UserRound, Building2, Percent,
  Plus, MessagesSquare, ShieldCheck, Layers3, BarChart3, FileCheck, LayoutDashboard,
  Sparkles, Receipt, ShoppingBag, ShoppingCart, List, ListChecks, Inbox,
  ScanLine, Mail, Search, ClipboardCheck, Settings, BookOpen, HeartHandshake, FileText,
  Ruler, KeyRound, SlidersHorizontal, FolderOpen, LockKeyhole, LifeBuoy, Bell, Megaphone, Ticket,
} from "lucide-react";
import { BRIEF_LANDING_ENABLED, DESK_ENABLED, MAIL_ENABLED } from "@/config/flags";

/**
 * THE NEW MAP — five destinations, three drawer sections, one identity.
 *
 * The app used to answer "what can I do here?" with thirty-five links in a
 * drawer, five tabs, a browse rail, three shelves and a settings page per
 * feature. The count was not the real problem; the *duplication* was. Home,
 * Local network, Mall, Browse, Markets, Map and Search were seven doors into
 * the same four results, and My World, Business desk, Shop front, Passport and
 * Settings were five names for one page.
 *
 * This map collapses them into what a person is actually doing:
 *
 *   Home      what is happening for *me* today
 *   Explore   what is happening *here* (the old network + mall + markets + map)
 *   Create    publish one thing
 *   Inbox     what is waiting on me (notifications + messages + trades)
 *   Profile   my page, my rank, my identity (the old My World + desk + settings)
 *
 * Everything else is a row inside one of those five. The drawer keeps only the
 * things a person opens from a standing start, and the long tail lives in one
 * Settings page rather than in the navigation.
 *
 * Routes did not vanish. Old URLs still resolve — see App.jsx — because a link
 * in a WhatsApp thread must keep working. What changed is that only five are
 * *navigation*.
 *
 * THE LABELS. "Regions" and "You" were working names, not words a person
 * would say. A town is not a *region* and a person is not a *you-tab*: they
 * said "Explore" and "Profile", and both names describe what the tab does
 * rather than naming the machinery behind it. The ROUTES are unchanged — the
 * tab is still `/regions` and `/you` — because a link in a WhatsApp thread
 * must keep working, and because renaming a URL is a cost with no product
 * benefit. Only the label moved.
 */

export const PRIMARY_NAV = [
  // "/" is Today. BRIEF_LANDING_ENABLED used to swap this for the Morning Brief;
  // the Brief is now the first block of Today, so the flag no longer moves the tab.
  { to: "/", label: "Home", icon: Home, end: true, area: "home" },
  { to: "/regions", label: "Explore", icon: Compass, area: "regions" },
  { to: "/create", label: "Create", icon: Plus, action: true, area: "create" },
  { to: "/inbox", label: "Inbox", icon: Inbox, area: "inbox", badge: "activity" },
  { to: "/you", label: "Profile", icon: UserRound, area: "you" },
];

// Home opens a tool; Create opens its editor. `to` stays the canonical member
// route for Profile, active tabs and the sign-in handoff. No click publishes.
export const SALES_TOOLS = [
  {
    label: "Creator Hub", icon: FileCheck, to: "/creator-hub",
    action: "Edit rate card", description: "Publish your service packages and share your rate card.",
  },
  {
    label: "Brand Campaigns", icon: Megaphone, to: "/campaigns",
    action: "Hire a creator", description: "Post a brief, invite a creator and confirm a booking.",
    editor: { action: "Write a campaign brief", to: "/campaigns#campaign-editor" },
  },
  {
    label: "GrabHub", icon: Ticket, to: "/grabhub",
    action: "Find referral offers", description: "Publish an offer or get a referral code to share with a buyer.",
    editor: { action: "Publish a referral offer", to: "/grabhub?tab=publish" },
  },
  {
    label: "Soko", icon: Store, to: "/soko",
    action: "Trade on Soko", description: "Clearance stock, adverts and artist rate cards in one list.",
    editor: { action: "List something on Soko", to: "/soko/new" },
  },
];

/** Kept as an alias for older imports. There is only one tab shape now. */
export const PRIMARY_NAV_FIVE = PRIMARY_NAV;
export const PRIMARY_TABS = PRIMARY_NAV;

/** Create is a tab again. It stays exported because the header also uses it. */
export const CREATE_NAV = { to: "/create", label: "Create", icon: Plus };

/**
 * THE WORKSPACE DRAWER — Wasta 2.0.
 *
 * Three sections, which is the whole information architecture outside the five
 * tabs:
 *
 *   My workspace   what the business owns — its overview, page, shelf, live
 *                  orders, diary and ledger. Six rows, six existing modules.
 *   Network        who it trades with and where it learns: markets and
 *                  regions, groups, learning, events.
 *   Account        the two doors that are about the account rather than the
 *                  work. Settings is `/more`, the settings page itself; the
 *                  two legal rows open the section they name on `/legal`.
 *
 * Orders & trades, Records & receipts and Offers & inventory stay three
 * separate rows on purpose: they answer three different questions (what is
 * happening, what happened, what is available) and they are three different
 * modules in the API. Merging them into one "Inventory" screen was rejected.
 */
export const SECTION_GROUPS = [
  {
    title: "My workspace",
    /** The workspace is what a business owns. Every row here is an existing
     *  module: the surface that answers it, not a new page for it. */
    items: [
      { to: "/workspace", label: "Business overview", icon: LayoutDashboard },
      { to: "/you/page", label: "My business page", icon: FileCheck },
      { to: "/stock", label: "Offers & inventory", icon: Package },
      { to: "/orders", label: "Orders & trades", icon: ShoppingBag },
      { to: "/calendar", label: "Calendar", icon: CalendarDays },
      { to: "/orders/records", label: "Records & receipts", icon: ClipboardCheck },
    ],
  },
  {
    title: "Network",
    items: [
      // The Explore tab's own screen. "Where am I looking" is a place a person
      // opens from a standing start, which is what this drawer is for.
      { to: "/regions", label: "Markets & regions", icon: MapPin, tab: "Explore" },
      { to: "/groups", label: "Groups & community", icon: Users },
      { to: "/learn", label: "Learn", icon: BookOpen },
      { to: "/events", label: "Events", icon: CalendarDays },
    ],
  },
  {
    title: "Account",
    items: [
      // `/more` IS the settings page. It used to be reached through a
      // `/you/settings` redirect, which meant the row could never show as
      // current — the address bar had already moved on.
      { to: "/more", label: "Settings", icon: Settings },
      { to: "/legal#privacy", label: "Privacy & security", icon: LockKeyhole },
      { to: "/legal#support", label: "Help & support", icon: LifeBuoy },
    ],
  },
];

/** Every drawer row, flattened. Tests and tooling count from here. */
export const DRAWER_ITEMS = SECTION_GROUPS.flatMap((group) => group.items);

/**
 * IS THIS ROW THE CURRENT DESTINATION?
 *
 * A plain prefix test is wrong twice over:
 *
 *   · `/orders` is a prefix of `/orders/records`, so "Orders & trades" and
 *     "Records & receipts" would both light up on the ledger — two rows lit at
 *     once is how a drawer stops being trustworthy about where you are;
 *   · a hash row (`/legal#privacy`) must not claim the page for whichever of
 *     the two legal rows renders first.
 *
 * So the one prefix that has a child route is special-cased to its own detail
 * pages (`/orders/<id>`), and hash rows are decided by the hash, in the drawer.
 */
export function isDrawerActive(pathname, to) {
  if (!to || to.includes("#")) return false;
  if (pathname === to) return true;
  // `/orders/123` is still the trade you are looking at. `/orders/records`
  // is a different module and has its own row.
  if (to === "/orders") return /^\/orders\/[^/]+$/.test(pathname) && pathname !== "/orders/records";
  return pathname.startsWith(`${to}/`);
}

/** Flat inventory, kept for tests and anything counting the drawer. */
export const SECONDARY_NAV = SECTION_GROUPS.flatMap((group) => group.items);

/* ── Area helpers ────────────────────────────────────────────────────────── */

const inArea = (pathname, roots) =>
  roots.some((root) => pathname === root || pathname.startsWith(`${root}/`));

/**
 * Regions absorbs the discovery surfaces. A listing, a supplier, an event and a
 * map pin are all "something in a region"; they were never four products.
 */
const REGION_ROOTS = [
  "/regions", "/explore", "/browse", "/network", "/nearby", "/map", "/news",
  "/search", "/listing", "/place", "/feed", "/events", "/groups", "/lists",
  "/markets", "/community", "/parks", "/mall",
];

/** Inbox absorbs everything waiting on a person or on someone else. */
const INBOX_ROOTS = [
  "/inbox", "/activity", "/activities", "/work", "/orders", "/chat", "/tasks", "/scout",
  "/locks", "/tools", "/payments", "/logistics", "/calendar", "/book", "/mail",
  "/requests",
];

/** You is the workspace: page, identity, rank, records and the long tail. */
const YOU_ROOTS = [
  "/you", "/me", "/workspace", "/stock", "/analytics", "/pos", "/brief", "/passport", "/growth",
  "/billing", "/enterprise", "/governance", "/ops", "/membership", "/office",
  ...SALES_TOOLS.map(({ to }) => to), "/referrals", "/referral-index", "/affiliate", "/merchant", "/receipt-rewards",
  "/more", "/settings", "/legal", "/storefront", "/desk", "/today",
];

const HOME_ROOTS = ["/home"];

export const isHomePath = (pathname = "") => pathname === "/" || inArea(pathname, HOME_ROOTS);
export const isRegionPath = (pathname = "") => inArea(pathname, REGION_ROOTS);
export const isInboxPath = (pathname = "") => inArea(pathname, INBOX_ROOTS);
export const isYouPath = (pathname = "", vendorHandle = "") =>
  inArea(pathname, YOU_ROOTS) || (vendorHandle && pathname === `/@${vendorHandle}`);
export const isCreatePath = (pathname = "") => inArea(pathname, ["/create"]);

// Legacy aliases: pages and tests import these names.
export const isExplorePath = isRegionPath;
export const isBrowsePath = isRegionPath;
export const isActivityPath = isInboxPath;
export const isWorkPath = isInboxPath;
export const isMePath = isYouPath;
export const isMallPath = isRegionPath;
export const isMailPath = (pathname = "") => inArea(pathname, ["/mail", "/chat"]);

export const isPrimaryActive = (item, pathname, vendorHandle) => {
  if (item.area === "home") return isHomePath(pathname);
  if (item.area === "regions") return isRegionPath(pathname);
  if (item.area === "inbox") return isInboxPath(pathname) || (!MAIL_ENABLED && isMailPath(pathname));
  if (item.area === "you") return isYouPath(pathname, vendorHandle);
  if (item.area === "create") return isCreatePath(pathname);
  if (item.end) return pathname === item.to;
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
};

/* ── Content types and discovery ─────────────────────────────────────────── */

/** What a person can publish. Four doors, not six tabs. */
export const PRIMARY_POSTING_TYPES = [
  { value: "available", label: "Available", icon: Package, hint: "An offer attached to a good, a service or a rental" },
  { value: "wanted", label: "Wanted", icon: Wrench, hint: "Ask for a fundi, a repair, a group buy or local help" },
  { value: "scheduled", label: "Scheduled", icon: CalendarDays, hint: "A round, a session or a collection window" },
  { value: "opportunity", label: "Opportunity", icon: ClipboardList, hint: "Work, an apprenticeship or a youth task" },
];

export const CREATE_TYPES = [
  { value: "post", label: "Post", icon: Newspaper, hint: "An update, a question or a recommendation" },
  { value: "event", label: "Event", icon: CalendarDays, hint: "A party, meetup, trip or workshop" },
  { value: "listing", label: "Goods", icon: Package, hint: "Something to sell, lend or give away" },
  { value: "community", label: "Community", icon: Users, hint: "A group around a place or an interest" },
  { value: "collection", label: "Collection", icon: Store, hint: "A curated shelf or a guide" },
  { value: "opportunity", label: "Opportunity", icon: ClipboardList, hint: "A request, an offer or help wanted" },
];

/**
 * The four business jobs, retained on the region screen as filters. Each one is
 * a view of ONE result set, so choosing a job never changes which screen you
 * are on — it narrows what is already there.
 */
export const JOB_TILES = [
  {
    type: "goods", label: "Find stock", icon: Package,
    blurb: "Products and wholesale deals",
    tint: "bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-300",
  },
  {
    type: "people", label: "Find people", icon: Users,
    blurb: "Fundis, casuals and specialists",
    tint: "bg-accent-50 text-accent-700 dark:bg-accent-500/10 dark:text-accent-300",
  },
  {
    type: "services", label: "Move goods", icon: Truck,
    blurb: "Riders, pickups and delivery",
    tint: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300",
  },
  {
    type: "equipment", label: "Get equipment", icon: Wrench,
    blurb: "Tools, machinery and rentals",
    tint: "bg-orchid-50 text-orchid-700 dark:bg-orchid-500/10 dark:text-orchid-300",
  },
];

/** Legacy aliases. The region screen is where these now point. */
export const DISCOVERY_SHORTCUTS = [
  { to: "/regions?filter=goods", label: "Goods", icon: Package },
  { to: "/network?tab=suggested", label: "People", icon: Users },
  { to: "/regions?filter=services", label: "Services", icon: Wrench },
  { to: "/regions?filter=equipment", label: "Equipment", icon: Truck },
  { to: "/regions?filter=opportunities", label: "Opportunities", icon: ClipboardList },
];

export const BROWSE_NAV = [
  { to: "/regions?filter=goods", label: "Goods", icon: Package },
  { to: "/network?tab=suggested", label: "People", icon: Users },
  { to: "/regions?filter=services", label: "Services", icon: Wrench },
  { to: "/regions?filter=equipment", label: "Equipment", icon: Truck },
  { to: "/map", label: "Map", icon: Map },
];

export const EXPLORE_NAV = [
  { to: "/regions", label: "Everything", icon: Compass },
  { to: "/regions?filter=goods", label: "Goods", icon: Package },
  { to: "/regions?filter=services", label: "Services", icon: Wrench },
  { to: "/network?tab=suggested", label: "People", icon: Users },
  { to: "/map", label: "Map", icon: Map },
];

/** Search scopes route into the ONE results system. Markets are gone. */
export const SEARCH_SCOPES = [
  { value: "stock", label: "Goods", to: (q) => `/regions?filter=goods&search=${encodeURIComponent(q)}`, icon: Package },
  { value: "vendors", label: "Pages", to: (q) => `/regions?search=${encodeURIComponent(q)}`, icon: Store },
  { value: "services", label: "Services", to: (q) => `/regions?filter=services&search=${encodeURIComponent(q)}`, icon: Wrench },
  { value: "rentals", label: "Rentals", to: (q) => `/regions?filter=equipment&search=${encodeURIComponent(q)}`, icon: Truck },
];

/**
 * The Settings page, grouped so the long tail is still findable. This is the
 * only place the old destinations are listed, and it is reached deliberately.
 */
export const SETTINGS_GROUPS = [
  {
    title: "Your records",
    items: [
      { to: "/workspace", label: "Business workspace", icon: LayoutDashboard },
      { to: "/orders", label: "Orders & trades", icon: ShoppingBag },
      { to: "/orders/records", label: "Trades & receipts", icon: ClipboardCheck },
      { to: "/receipts", label: "Receipt ledger", icon: ScanLine },
      { to: "/invoices", label: "Invoices", icon: FileText },
      { to: "/payments", label: "Receipts & record", icon: Receipt },
      { to: "/calendar", label: "Calendar", icon: CalendarDays },
    ],
  },
  {
    title: "What you are told about",
    items: [
      // Moved out of the Inbox: a watch decides which notifications arrive, so
      // it is configuration, not a message. It sat above the conversation list
      // because the deleted Activity screen had nowhere else to put it.
      { to: "/more/notifications", label: "Notification watches", icon: Bell },
    ],
  },
  {
    title: "Your page",
    items: [
      { to: "/you/page", label: "Edit page", icon: FileCheck },
      { to: "/you/identity", label: "Identity & claims", icon: ShieldCheck },
      { to: "/you/rank", label: "Rank & exposure", icon: Sparkles },
      { to: "/stock", label: "Stock", icon: Package },
    ],
  },
  {
    title: "Tools",
    items: [
      { to: "/analytics", label: "Analytics", icon: BarChart3 },
      { to: "/tools", label: "Rentals & logistics", icon: Truck },
      { to: "/lists", label: "Lists", icon: List },
      { to: "/locks", label: "Market locks", icon: ShoppingCart },
      { to: "/tasks", label: "Tasks", icon: ListChecks },
      { to: "/referrals", label: "Referral network", icon: Users },
      { to: "/grabhub", label: "GrabHub · paid referrals", icon: Store },
      { to: "/soko", label: "Soko · commercial network", icon: Store },
      { to: "/referral-index", label: "Referrals", icon: Users },
      // The affiliate programme is a different promise from a referral: anyone
      // can join, and the money is a share of Wasta's own fee, recorded here so
      // it is never confused with the platform holding a balance.
      { to: "/affiliate", label: "Affiliate earnings", icon: Percent },
      { to: "/receipt-rewards", label: "Receipt rewards", icon: Receipt },
      { to: "/scout", label: "Scout work", icon: ListChecks },
      { to: "/merchant", label: "For shop owners", icon: Store },
      { to: "/growth", label: "Growth planner", icon: Sparkles },
      { to: "/pos", label: "POS bridge", icon: ScanLine },
      { to: "/integrations", label: "Records & links", icon: FolderOpen },
    ],
  },
  {
    title: "Plans & governance",
    items: [
      { to: "/membership", label: "Membership", icon: HeartHandshake },
      { to: "/billing", label: "Plan & billing", icon: Receipt },
      { to: "/enterprise", label: "Enterprise workspace", icon: Building2 },
      { to: "/governance", label: "Our network", icon: ShieldCheck },
      { to: "/legal", label: "Trust & data", icon: ShieldCheck },
    ],
  },
  {
    title: "Operators",
    items: [
      { to: "/ops", label: "Ops console", icon: SlidersHorizontal, quiet: true },
      { to: "/ops/commerce", label: "Commerce moderation", icon: SlidersHorizontal, quiet: true },
      { to: "/storefront/inbox", label: "Enquiry inbox", icon: Inbox, quiet: true },
      { to: "/market-data", label: "Market data", icon: BarChart3, quiet: true },
      { to: "/intake", label: "Intake", icon: ScanLine, quiet: true },
      { to: "/trust/staff", label: "Trust desk", icon: ShieldCheck, quiet: true },
      { to: "/identity/ops", label: "Identity claims", icon: Ruler, quiet: true },
    ],
  },
];

/** Kept for pages that still render a "surfaces" door. */
export const LEGACY_TOOLS = [
  { to: "/desk", label: "Desk", icon: ClipboardCheck },
  { to: "/today", label: "Today", icon: ListChecks },
  { to: "/mail", label: "Mail", icon: Mail },
  { to: "/search", label: "Search", icon: Search },
  { to: "/feed", label: "Surfaces", icon: Layers3 },
  { to: "/community", label: "Community", icon: MessagesSquare },
  { to: "/news", label: "News", icon: Newspaper },
  { to: "/mall", label: "Mall", icon: Store },
  { to: "/markets", label: "Markets", icon: MapPin },
  { to: "/key", label: "Access", icon: KeyRound },
];

export const FLAGS_IN_NAV = { BRIEF_LANDING_ENABLED, DESK_ENABLED, MAIL_ENABLED };
