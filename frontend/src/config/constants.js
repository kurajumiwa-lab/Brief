// Every list here mirrors a value set the API validates against.
// backend/app/models/vendor.py · VendorRole
export const VENDOR_ROLES = [
  { value: "sourcing", label: "Sourcing", emoji: "🔍", color: "text-blue-400", hint: "Buying from the network" },
  { value: "selling", label: "Selling", emoji: "📦", color: "text-amber-400", hint: "Supplying the network" },
  { value: "both", label: "Both", emoji: "🔄", color: "text-brand-400", hint: "Sourcing and selling" },
  { value: "dormant", label: "Dormant", emoji: "💤", color: "text-ink-4", hint: "Watching, not trading" },
];

export const ROLE_BADGE = { sourcing: "blue", selling: "amber", both: "brand", dormant: "gray" };

// backend/app/models/groups.py · GroupType
export const GROUP_TYPES = [
  { value: "open", label: "Open" },
  { value: "niche", label: "Niche" },
  { value: "regional", label: "Regional" },
  { value: "trade", label: "Trade" },
  { value: "sourcing", label: "Sourcing Collective" },
  { value: "event", label: "Event" },
];

// backend/app/models/tools.py · ToolCategory
export const TOOL_CATEGORIES = [
  { value: "warehouse", label: "Warehouse", icon: "Warehouse" },
  { value: "transport", label: "Transport", icon: "Truck" },
  { value: "courier", label: "Courier", icon: "Package" },
  { value: "popup_shop", label: "Popup Shop", icon: "Store" },
  { value: "hotel_sourcing", label: "Hotel Sourcing", icon: "Hotel" },
  { value: "equipment", label: "Equipment", icon: "Wrench" },
  { value: "packaging", label: "Packaging", icon: "Box" },
  { value: "cold_storage", label: "Cold Storage", icon: "Snowflake" },
];

// backend/app/routes/events.py · EVENT_TYPES
export const EVENT_TYPES = [
  { value: "networking", label: "Networking" },
  { value: "trade_show", label: "Trade Show" },
  { value: "trade_fair", label: "Trade Fair" },
  { value: "sourcing_trip", label: "Sourcing Trip" },
  { value: "market_day", label: "Market Day" },
  { value: "popup_market", label: "Popup Market" },
  { value: "workshop", label: "Workshop" },
  { value: "auction", label: "Auction" },
  { value: "wedding", label: "Wedding" },
  { value: "ceremony", label: "Ceremony" },
  { value: "corporate_event", label: "Corporate Event" },
  { value: "conference", label: "Conference" },
  { value: "party", label: "Party" },
  // ACTIVITIES — the owner's "dinner dates, not limited to dinner". Same table,
  // same booking engine and the same waitlist as a trade fair; a different
  // kind of evening.
  { value: "dinner_date", label: "Dinner date", group: "activity" },
  { value: "pool", label: "Pool", group: "activity" },
  { value: "tennis", label: "Tennis", group: "activity" },
  { value: "golf", label: "Golf", group: "activity" },
  { value: "running", label: "Running", group: "activity" },
  { value: "gym", label: "Gym", group: "activity" },
  { value: "cooking_club", label: "Cooking club", group: "activity" },
  { value: "hike", label: "Hike", group: "activity" },
  { value: "cycling", label: "Cycling", group: "activity" },
  { value: "book_club", label: "Book club", group: "activity" },
  { value: "games_night", label: "Games night", group: "activity" },
  { value: "coffee", label: "Coffee", group: "activity" },
];

/** The activity half of EVENT_TYPES, for a picker that asks the question first. */
export const ACTIVITY_TYPES = EVENT_TYPES.filter((t) => t.group === "activity");

// backend/app/modules/event_desk/models.py · EVENT_VENDOR_CATEGORIES
export const EVENT_VENDOR_CATEGORIES = [
  { value: "catering", label: "Catering" },
  { value: "decor", label: "Decor & styling" },
  { value: "photography", label: "Photography & video" },
  { value: "sound_lighting", label: "Sound & lighting" },
  { value: "venue", label: "Venue" },
  { value: "transport", label: "Transport" },
  { value: "security", label: "Security" },
  { value: "mc", label: "MC & entertainment" },
  { value: "makeup", label: "Makeup & beauty" },
  { value: "staffing", label: "Staffing" },
  { value: "creator_marketing", label: "Creators & marketing" },
  { value: "other", label: "Other" },
];

// backend/app/config.py · ALLOWED_POS_SYSTEMS  (mode from services/pos_sync.py)
export const POS_SYSTEMS = [
  { value: "manual", label: "Manual Entry", desc: "Enter or push stock by hand", mode: "push" },
  { value: "csv", label: "CSV Import", desc: "Upload your till's spreadsheet export", mode: "push" },
  { value: "square", label: "Square POS", desc: "Auto-sync from Square", mode: "pull" },
  { value: "shopify", label: "Shopify", desc: "Auto-sync from Shopify", mode: "pull" },
  { value: "custom_api", label: "Custom API", desc: "Your system posts stock to Wasta", mode: "push" },
];

export const PRICE_UNITS = [
  { value: "per_hour", label: "/ hour" },
  { value: "per_day", label: "/ day" },
  { value: "per_week", label: "/ week" },
  { value: "per_month", label: "/ month" },
  { value: "per_trip", label: "/ trip" },
  { value: "per_kg", label: "/ kg" },
  { value: "per_sqm", label: "/ m²" },
  { value: "flat", label: "flat" },
];

export const STOCK_UNITS = ["units", "pieces", "kg", "bunches", "crates", "boxes", "bales", "pallets", "litres", "metres", "cartons", "dozens", "trays"];

// backend/app/models/stock.py · MovementStatus
export const MOVEMENT_BADGE = { pending: "amber", confirmed: "blue", in_transit: "blue", received: "brand", cancelled: "red" };

export const MESSAGE_TYPES = [
  { value: "text", label: "Message" },
  { value: "stock_share", label: "Share Stock" },
  { value: "deal_proposal", label: "Propose Deal" },
];

// backend/app/models/stock.py · QualityStatus (v2.1)
export const QUALITY_STATUSES = [
  { value: "unverified", label: "Unverified", variant: "gray", hint: "No provenance on file" },
  { value: "self_declared", label: "Self-declared", variant: "blue", hint: "Batch and origin declared by the business" },
  { value: "patron_verified", label: "Patron-verified", variant: "purple", hint: "Checked by the patron of a list this business is on" },
  { value: "lab_certified", label: "Lab-certified", variant: "brand", hint: "Certificate / spec sheet attached" },
];

// backend/app/routes/chat.py · DealProposalData (v2.1)
export const DELIVERY_TERMS = [
  { value: "pickup", label: "Pickup" },
  { value: "delivery", label: "Seller delivers" },
  { value: "courier", label: "Courier" },
];
export const PAYMENT_TERMS = [
  { value: "on_delivery", label: "On delivery" },
  { value: "advance", label: "In advance" },
  { value: "credit_30", label: "30-day credit" },
];
export const DEAL_STATUS_BADGE = { proposed: "amber", countered: "blue", accepted: "brand", declined: "red" };

// backend/app/models/tools.py · SHIPMENT_STATUSES (v2.1)
export const SHIPMENT_STATUSES = [
  { value: "picked_up", label: "Picked up", variant: "gray" },
  { value: "in_transit", label: "In transit", variant: "blue" },
  { value: "out_for_delivery", label: "Out for delivery", variant: "amber" },
  { value: "delivered", label: "Delivered", variant: "brand" },
  { value: "failed", label: "Failed", variant: "red" },
];

// backend/app/models/collective.py · COLLECTIVE_STATUSES (v2.1)
export const COLLECTIVE_STATUSES = [
  { value: "gathering", label: "Gathering pledges", variant: "amber" },
  { value: "quota_met", label: "Quota met", variant: "brand" },
  { value: "negotiating", label: "Negotiating", variant: "blue" },
  { value: "ordered", label: "Ordered", variant: "purple" },
  { value: "fulfilled", label: "Fulfilled", variant: "brand" },
  { value: "cancelled", label: "Cancelled", variant: "red" },
];

// backend/app/models/patron.py · PatronTier + services/patron_service.py TIER_REQUIREMENTS (v2.1)
export const PATRON_TIERS = [
  { value: "starter", label: "Starter", next: "established", requirements: null },
  { value: "established", label: "Established", next: "mogul", requirements: { vendors: 20, events: 3, reputation: 50 } },
  { value: "mogul", label: "Mogul", next: "legend", requirements: { vendors: 100, events: 10, reputation: 80 } },
  { value: "legend", label: "Legend", next: null, requirements: { vendors: 500, events: 25, reputation: 95 } },
];

// backend/app/models/notification.py · NotificationType → where a click should land
export const NOTIFICATION_ROUTES = {
  // ── Stock and sources ────────────────────────────────────────────────
  source_request: "/stock?tab=movements&direction=outgoing",
  source_accepted: "/stock?tab=movements&direction=incoming",
  source_shipped: "/stock?tab=movements&direction=incoming",
  source_received: "/stock?tab=movements&direction=outgoing",
  source_cancelled: "/stock?tab=movements",
  stock_low: "/stock",
  stock_verified: "/stock",

  // ── Deals and conversations ──────────────────────────────────────────
  deal_proposal: "/chat",
  deal_accepted: "/chat",
  deal_countered: "/chat",
  deal_declined: "/chat",
  delivery_quote_request: "/logistics",

  // ── Groups, lists and memberships ────────────────────────────────────
  group_invite: "/groups",
  group_join_request: "/groups?tab=mine",
  group_approved: "/groups?tab=mine",
  collective_update: "/groups?tab=mine",
  list_registration: "/lists?tab=mine",
  list_approved: "/lists",
  list_rejected: "/lists",
  list_review: "/lists?tab=mine",

  // ── Events. These used to say "/inbox", which is the page the notification
  // already appears on: a tap that did nothing. An event notification now
  // opens the event. ──────────────────────────────────────────────────────
  event_payment_submitted: "/events?tab=mine",
  event_payment_confirmed: "/events?tab=mine",
  event_payment_rejected: "/events?tab=mine",
  event_waitlist_promoted: "/events?tab=mine",
  event_hold_expired: "/events?tab=mine",
  event_registration: "/events?tab=mine",
  event_reminder: "/events",
  event_host_update: "/events?tab=mine",

  // ── Bookings, routes, logistics ──────────────────────────────────────
  booking_request: "/calendar",
  booking_update: "/calendar",
  route_update: "/logistics",
  shipment_update: "/tools?tab=shipments",
  payment_update: "/payments",

  // ── Trade proof ──────────────────────────────────────────────────────
  trade_proof_request: "/trades/proofs",
  trade_proof_confirmed: "/trades/proofs",
  trade_proof_disputed: "/trades/proofs",

  // ── Verification, claims, standing ───────────────────────────────────
  claim_verification_requested: "/trust/me",
  claim_verified: "/trust/me",
  claim_rejected: "/trust/me",
  claim_expiring: "/trust/me",
  business_follow: "/trust/me",
  appeal_update: "/trust/me",

  // ── Money and markets ────────────────────────────────────────────────
  chama_update: "/savings",
  benefit_update: "/receipt-rewards",
  flash_drop_claim: "/locks",
  opportunity_match: "/work",
  parasitism: "/analytics",
  // The backend emits `parasitism`; this key was the old spelling and is kept
  // only so a notification written before the rename still resolves.
  parasitism_milestone: "/analytics",
  patron_promotion: "/you/rank",

  // ── Soko, the commercial network ─────────────────────────────────────
  // The payload carries a precise `to` (the listing), but the type table is
  // consulted first and lands where the work is done: the question and its
  // answer on the enquiries page, a licence on the licences page.
  listing_enquiry: "/soko/enquiries",
  licence_update: "/soko/licences",

  // ── Governance and office ────────────────────────────────────────────
  governance_update: "/governance",
  system: "/",
};
