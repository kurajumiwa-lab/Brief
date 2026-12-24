import {
  LayoutGrid, Package, Wrench, KeyRound, CalendarDays, BadgePercent, Store,
  MapPin, Map, Radio, Users, Megaphone, ClipboardList, Briefcase, Swords,
  ClipboardCheck, CalendarClock, Repeat, Coins, Building2, FileText, Layers,
  ShoppingBag, Receipt, BookCheck, BarChart3, MessagesSquare, Trees,
  Network, Ticket, Truck, Newspaper, PenLine, BookOpen, Globe, Wallet,
  ScanLine, PiggyBank, UserRound, Inbox, MessageCircle, Bell, Bookmark,
  Award, Settings, LockKeyhole, CreditCard, ShieldCheck,
} from "lucide-react";

/**
 * WASTA WINDOWS — the digital desktop's information architecture.
 * ============================================================================
 *
 * The transformation's core idea: Wasta Home is a desktop, and every major
 * area of the product is an application window on it. This file is the one
 * registry those windows and their folders are read from — the home grid, the
 * workspace drawer, the desktop rail and each window's own screen all render
 * the same map, so the product can never disagree with itself about where a
 * thing lives.
 *
 * THE RULES THIS MAP FOLLOWS:
 *
 *   · Every folder opens a REAL page. There are no placeholder destinations
 *     and no decorative tiles: if a window shows it, it works.
 *   · One destination appears once. The old product answered "where do I
 *     look?" with several doors into the same screen; here a module lives in
 *     the window whose question it answers, and only there.
 *   · The windows group what already exists. Nothing here re-implements a
 *     feature — Marketplace's folders are the five categories plus the
 *     existing offers and Soko surfaces; Work & Earn is the existing scout,
 *     task board, jobs and routines; and so on. The audit behind this map is
 *     in the header of each window below.
 *
 * TINTS. Each window wears one colour identity from the six-colour palette:
 * terracotta for the marketplace, live teal for the neighbourhood, gold for
 * work, deep forest for the business, electric blue for community, a coral-to-
 * gold gradient for rewards, paper-ink for editorial and a forest-to-teal
 * gradient for the personal window. The classes are static strings so Tailwind
 * can see them; the pairs differ enough that eight windows read as eight
 * places without leaving the palette.
 */

export const WINDOWS = [
  {
    slug: "marketplace",
    title: "Marketplace",
    tagline: "Sell or rent goods, services, rentals and events.",
    icon: Store,
    // Terracotta — the category colour Goods already wears across search.
    tint: "from-accent-600 to-accent-500",
    wash: "bg-accent-50",
    text: "text-accent-700",
    chip: "bg-accent-50 text-accent-700",
    note: "Ordered by proximity and record. Nothing here is paid placement.",
    shelves: [
      {
        title: "All categories",
        blurb: "The whole marketplace, in one feed.",
        icon: LayoutGrid,
        to: "/regions",
      },
      {
        title: "Goods",
        blurb: "Products, produce and supplies.",
        icon: Package,
        to: "/regions?kind=listing",
      },
      {
        title: "Services",
        blurb: "Skills, fundis and professionals.",
        icon: Wrench,
        to: "/regions?kind=service",
      },
      {
        title: "Rentals",
        blurb: "Tools, rooms, vans and spaces.",
        icon: KeyRound,
        to: "/regions?kind=rental",
      },
      {
        title: "Events",
        blurb: "Meetups, rounds and gatherings.",
        icon: CalendarDays,
        to: "/events",
      },
      {
        title: "Featured offers",
        blurb: "Live deals spotted near you.",
        icon: BadgePercent,
        to: "/offers",
      },
      {
        title: "Soko market",
        blurb: "Clearance stock, adverts and rate cards.",
        icon: Store,
        to: "/soko",
      },
      {
        title: "Nearby opportunities",
        blurb: "What the markets around you are asking for.",
        icon: ClipboardList,
        to: "/market-opportunities",
      },
    ],
  },
  {
    slug: "around-you",
    title: "Around You",
    tagline: "The neighbourhood, nearest first.",
    icon: MapPin,
    // Live teal — the same voice the live badges use.
    tint: "from-tech-600 to-tech-500",
    wash: "bg-tech-50",
    text: "text-tech-700",
    chip: "bg-tech-50 text-tech-700",
    note: "Approximate areas only. You choose when to meet, and where.",
    shelves: [
      {
        title: "Nearby feed",
        blurb: "Goods, services, people and events near you.",
        icon: Radio,
        to: "/nearby",
      },
      {
        title: "On the map",
        blurb: "See what is around you on the map.",
        icon: Map,
        to: "/map",
      },
      {
        title: "Streets & tables",
        blurb: "Open a table: co-buy, delivery or a meet-up.",
        icon: Store,
        to: "/street",
      },
      {
        title: "People",
        blurb: "Who trades and works around you.",
        icon: Users,
        to: "/network",
      },
      {
        title: "Notice board",
        blurb: "What the neighbourhood is saying and asking.",
        icon: Megaphone,
        to: "/noticeboard",
      },
    ],
  },
  {
    slug: "work-and-earn",
    title: "Work & Earn",
    tagline: "Find work, post a task, get paid.",
    icon: Briefcase,
    // Gold — earning and featured moments.
    tint: "from-gold-600 to-gold-500",
    wash: "bg-gold-50",
    text: "text-gold-700",
    chip: "bg-gold-50 text-gold-700",
    note: "The shop pays you directly. Wasta holds no money and lends none.",
    shelves: [
      {
        title: "Find work",
        blurb: "Acquisition, shop checks, delivery and QR jobs.",
        icon: Briefcase,
        to: "/scout",
      },
      {
        title: "The task board",
        blurb: "Delivery handoffs, shop checks and onboarding.",
        icon: Swords,
        to: "/tasks",
      },
      {
        title: "Jobs board",
        blurb: "Open jobs posted by shops and neighbours.",
        icon: ClipboardCheck,
        to: "/jobs",
      },
      {
        title: "Post a job",
        blurb: "Ask for help; name what it pays.",
        icon: PenLine,
        to: "/jobs/post",
      },
      {
        title: "My jobs",
        blurb: "What you posted and what you claimed.",
        icon: BookCheck,
        to: "/jobs/mine",
      },
      {
        title: "Weekly routines",
        blurb: "The work that repeats, and its records.",
        icon: Repeat,
        to: "/routines",
      },
      {
        title: "Earnings & records",
        blurb: "Earned, pending and fees — recorded, not held.",
        icon: Coins,
        to: "/you/earnings",
      },
      {
        title: "Price your work",
        blurb: "What your time and your craft cost.",
        icon: CalendarClock,
        to: "/price-work",
      },
    ],
  },
  {
    slug: "my-business",
    title: "My Business",
    tagline: "Your workspace, page, stock and books.",
    icon: Building2,
    // Deep forest — the business's own house colour.
    tint: "from-brand-700 to-brand-600",
    wash: "bg-brand-50",
    text: "text-brand-800",
    chip: "bg-brand-50 text-brand-800",
    note: "Records only. Wasta holds no money for you and lends you none.",
    shelves: [
      {
        title: "Business workspace",
        blurb: "The desk: numbers, feed and suggestions.",
        icon: LayoutGrid,
        to: "/workspace",
      },
      {
        title: "Your page",
        blurb: "What buyers see when they look you up.",
        icon: FileText,
        to: "/you/page",
      },
      {
        title: "What you offer",
        blurb: "Services, goods and tools — with prices.",
        icon: Layers,
        to: "/desk",
      },
      {
        title: "Offers & inventory",
        blurb: "What is on the shelf right now.",
        icon: Package,
        to: "/stock",
      },
      {
        title: "Orders & trades",
        blurb: "The live work: what is happening now.",
        icon: ShoppingBag,
        to: "/orders",
      },
      {
        title: "Receipts & record",
        blurb: "M-Pesa texts and receipts, filed as signals.",
        icon: Receipt,
        to: "/payments",
      },
      {
        title: "Every record",
        blurb: "Completed trades, in one honest ledger.",
        icon: BookCheck,
        to: "/orders/records",
      },
      {
        title: "Invoices",
        blurb: "Buyer-ready invoices with your KRA PIN.",
        icon: FileText,
        to: "/invoices",
      },
      {
        title: "Calendar & bookings",
        blurb: "Your diary: rounds, sessions and stops.",
        icon: CalendarDays,
        to: "/calendar",
      },
      {
        title: "Business performance",
        blurb: "How the work is trending, week by week.",
        icon: BarChart3,
        to: "/analytics",
      },
    ],
  },
  {
    slug: "community",
    title: "Community",
    tagline: "Groups, parks, referrals and connections.",
    icon: Users,
    // Electric — the people voice, forward-looking.
    tint: "from-electric-600 to-electric-500",
    wash: "bg-electric-50",
    text: "text-electric-700",
    chip: "bg-electric-50 text-electric-700",
    note: "Provenance first. Sponsored slots are always labelled.",
    shelves: [
      {
        title: "Groups",
        blurb: "Circles around a trade, a place or an interest.",
        icon: Users,
        to: "/groups",
      },
      {
        title: "Community feed",
        blurb: "What the wider network is talking about.",
        icon: MessagesSquare,
        to: "/community",
      },
      {
        title: "Meet nearby",
        blurb: "Co-buy, delivery or a meet-up with people close by.",
        icon: Radio,
        to: "/network?tab=suggested",
      },
      {
        title: "Parks & neighbourhoods",
        blurb: "Bounded places with rules at the gate.",
        icon: Trees,
        to: "/parks",
      },
      {
        title: "My referrals",
        blurb: "Who you introduced, and what it earned.",
        icon: Network,
        to: "/referrals",
      },
      {
        title: "Local referral codes",
        blurb: "Ride-hailing, coach and local codes. Proof first.",
        icon: Ticket,
        to: "/referral-index",
      },
      {
        title: "GrabHub offers",
        blurb: "Publish an offer; share a code with a buyer.",
        icon: BadgePercent,
        to: "/grabhub",
      },
      {
        title: "Delivery & logistics",
        blurb: "Riders, routes and handoffs between you.",
        icon: Truck,
        to: "/logistics",
      },
    ],
  },
  {
    slug: "rewards-and-wallet",
    title: "Rewards & Wallet",
    tagline: "Receipts, points, vouchers and shops.",
    icon: Wallet,
    // Coral-to-gold — the rewards highlight colour from the brief.
    tint: "from-accent-500 to-gold-500",
    wash: "bg-gold-50",
    text: "text-accent-700",
    chip: "bg-accent-50 text-accent-700",
    note: "Points are shop-funded, never cash. The receipt in your hand counts most.",
    shelves: [
      {
        title: "Receipt rewards",
        blurb: "Scan within fifteen minutes for the most points.",
        icon: BadgePercent,
        to: "/receipt-rewards",
      },
      {
        title: "Scan a receipt",
        blurb: "The QR on the receipt in your hand, right now.",
        icon: ScanLine,
        to: "/receipts",
      },
      {
        title: "Voucher wallet",
        blurb: "What your points have earned, ready to spend.",
        icon: Wallet,
        to: "/receipts#voucher-wallet",
      },
      {
        title: "For shop owners",
        blurb: "Prepaid credit, reward rates and redemptions.",
        icon: Store,
        to: "/merchant",
      },
      {
        title: "Savings",
        blurb: "What you have set aside, group by group.",
        icon: PiggyBank,
        to: "/savings",
      },
    ],
  },
  {
    slug: "wasta-editions",
    title: "Wasta Editions",
    tagline: "The African Stories Network.",
    icon: Newspaper,
    // Paper and ink — the editorial voice, with gold featured moments.
    tint: "from-ink-2 to-ink-3",
    wash: "bg-surface-2",
    text: "text-ink-1",
    chip: "bg-surface-2 text-ink-1",
    note: "Stories, ideas and enterprise from independent voices. Free to read, free to publish — every paid placement labelled.",
    shelves: [
      {
        title: "The Stories Network",
        blurb: "Editor's pick, the publications, and the latest.",
        icon: Newspaper,
        to: "/editions",
      },
      {
        title: "All stories",
        blurb: "Everything published, in one reading feed.",
        icon: BookOpen,
        to: "/editions/feed",
      },
      {
        title: "Publish an edition",
        blurb: "Pick a template, attach it, and publish.",
        icon: PenLine,
        to: "/editions/new",
      },
      {
        title: "Editorial & sponsorship policy",
        blurb: "The trust distinction, in plain words.",
        icon: ShieldCheck,
        to: "/editions/policies",
      },
      {
        title: "Templates",
        blurb: "Start from a shape that already works.",
        icon: FileText,
        to: "/templates",
      },
      {
        title: "Template packs",
        blurb: "Bundles of templates for a trade or an event.",
        icon: Layers,
        to: "/templates/packs",
      },
      {
        title: "Learn & guides",
        blurb: "How the network works, in plain words.",
        icon: BookOpen,
        to: "/learn",
      },
      {
        title: "News",
        blurb: "What is happening across the network.",
        icon: Globe,
        to: "/news",
      },
    ],
  },
  {
    slug: "my-wasta",
    title: "My Wasta",
    tagline: "Profile, inbox, saved items and settings.",
    icon: UserRound,
    // Forest-to-teal — the personal window blends house colours.
    tint: "from-brand-600 to-tech-600",
    wash: "bg-brand-50",
    text: "text-brand-800",
    chip: "bg-brand-50 text-brand-800",
    note: "Your account, your records, your rules.",
    shelves: [
      {
        title: "My profile",
        blurb: "Who you are on Wasta, and your standing.",
        icon: UserRound,
        to: "/you",
      },
      {
        title: "My pages",
        blurb: "The public pages you keep.",
        icon: FileText,
        to: "/you/pages",
      },
      {
        title: "Inbox",
        blurb: "Chats, notifications and trade confirmations.",
        icon: Inbox,
        to: "/inbox",
      },
      {
        title: "Messages",
        blurb: "Straight to your conversations.",
        icon: MessageCircle,
        to: "/chat",
      },
      {
        title: "Notifications",
        blurb: "What happened while you were away.",
        icon: Bell,
        to: "/inbox/notifications",
      },
      {
        title: "Saved items",
        blurb: "What you kept for later.",
        icon: Bookmark,
        to: "/discover/favorites",
      },
      {
        title: "Standing & rank",
        blurb: "Your level, and what it took to get there.",
        icon: Award,
        to: "/you/rank",
      },
      {
        title: "Membership",
        blurb: "Your place in the network's directory.",
        icon: Users,
        to: "/membership",
      },
      {
        title: "Billing",
        blurb: "Plans and receipts for the account.",
        icon: CreditCard,
        to: "/billing",
      },
      {
        title: "Settings",
        blurb: "Account, notifications and records.",
        icon: Settings,
        to: "/more",
      },
      {
        title: "Privacy & security",
        blurb: "Your data rights, and how to get help.",
        icon: LockKeyhole,
        to: "/legal#privacy",
      },
    ],
  },
];

/** The window a slug belongs to, or null. */
export function windowBySlug(slug) {
  return WINDOWS.find((win) => win.slug === slug) || null;
}

/** Quick access — the six actions a person reaches for without browsing. */
// The declutter (2026-12-24): the Search tile is gone — search lives once,
// on Explore (the person's own markup: no duplicated search shortcuts).
// The unified home (2026-12-24, same day): three remain, exactly the three
// the redesign names. Scan a receipt keeps its real door in the Rewards &
// Wallet window ("Scan a receipt" → /receipts) and Inbox lives in the fixed
// bottom navigation — one destination, one door, nothing lost.
export const QUICK_ACTIONS = [
  {
    key: "create",
    label: "Create",
    icon: PenLine,
    to: "/create",
    hint: "Publish one thing.",
  },
  {
    key: "offer",
    label: "Post an offer",
    icon: BadgePercent,
    to: "/create?type=available",
    hint: "Something to sell, lend or share.",
  },
  {
    key: "work",
    label: "Find work",
    icon: Briefcase,
    to: "/scout",
    hint: "Jobs near you, paid by the shop.",
  },
];
