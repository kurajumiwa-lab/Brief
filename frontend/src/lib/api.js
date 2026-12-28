import { getCustomerKey } from "@/lib/customerKey";
import axios from "axios";
import { describeFailure } from "@/lib/failure";
import { useAuthStore } from "@/stores/authStore";

const api = axios.create({
  baseURL: "/api",
  timeout: 30000,
  headers: { "Content-Type": "application/json" },
});

// A customer with no account is identified by a key that lives on this device
// only; the server stores a hash of it. Used by the till-code review and by
// the reach counts on a shop status.
const customerHeaders = () => ({ headers: { "X-Customer-Key": getCustomerKey() } });

// Bearer token on every request (store is read lazily to keep the import cycle inert)
api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// 401 anywhere → try the refresh token once (v2.1), then replay the request;
// if that fails too the session is dead: drop it and let the router bounce to /auth.
let refreshing = null;
api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config || {};
    const store = useAuthStore.getState();
    const isAuthCall = String(original.url || "").startsWith("/auth/");
    if (err.response?.status === 401 && store.token && !isAuthCall && !original._retried) {
      original._retried = true;
      try {
        refreshing = refreshing || store.refresh();
        const token = await refreshing;
        refreshing = null;
        if (token) {
          original.headers = { ...(original.headers || {}), Authorization: `Bearer ${token}` };
          return api.request(original);
        }
      } catch {
        refreshing = null;
      }
      // Only now, with no way to renew it, is the session actually over — and
      // the sign-in screen says so instead of just appearing.
      useAuthStore.getState().logout(
        "Your session expired. Sign in again — your account and records are untouched."
      );
    }
    return Promise.reject(err);
  }
);

/**
 * Human-readable message from an axios error, for a toast or a form's error line.
 *
 * The rule this enforces: **a 5xx is never described in the server's words.** A
 * `detail` written for an operator ("The database is reachable but its tables do
 * not exist yet") reads as an accusation on a vendor's phone, and a page that used
 * it as a headline was the bug that sent us looking for a deleted business that
 * had never been deleted. Client errors (4xx) are the server explaining a rule to
 * the person holding the phone, so those keep their `detail`.
 *
 * `describeFailure()` in `@/lib/failure` is the fuller version — kind, headline,
 * description and the technical text kept separate — and is what a whole-screen
 * failure should use.
 */
export function apiError(err, fallback = "Something went wrong") {
  // An error that carries its own user-facing words (a failed photo upload says
  // *why*: HEIC, too large, session expired). Checked first because it may wrap
  // a 5xx, whose generic "the server hit a problem" would be less true and less
  // useful. Only errors that opt in with `expose` are trusted: a stray
  // `TypeError` message is a bug report, not a sentence for a customer.
  if (err?.expose && typeof err.message === "string" && err.message.trim()) {
    return err.message;
  }
  const status = err?.response?.status;
  if (status >= 500) return describeFailure(err).description;
  const d = err?.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && d.length) {
    const first = d[0];
    const where = Array.isArray(first?.loc) ? first.loc.slice(-1)[0] : null;
    return where ? `${where}: ${first.msg}` : first.msg || fallback;
  }
  // A locked feature (402) carries a sentence for the user in `detail.message`.
  if (d && typeof d === "object" && typeof d.message === "string" && d.message.trim()) return d.message;
  if (err?.isTimeout || err?.code === "ECONNABORTED") return "The server took too long to respond";
  if (err?.message === "Network Error") return "Can't reach the network right now";
  return fallback;
}

/**
 * WHY IT FAILED, in a sentence a person can act on.
 *
 * `apiError` answers "what should I say", which is right for a form. A shelf
 * that failed needs something slightly different: the reader is looking at a
 * card that says "didn't load" and has no way to tell a dead server from a bad
 * token from their own bundle dying. So the reason names the kind of failure and
 * the status when there is one — the next bug report is then a fact, not a
 * picture of a spinner.
 *
 * Deliberately no URLs or internal detail: this is rendered to the user.
 */
export function failureReason(err, fallback = "Something went wrong") {
  const status = err?.response?.status;
  if (err?.isTimeout || err?.code === "ECONNABORTED") {
    return "No answer in time. The server may be starting up — try again in a moment.";
  }
  if (!status) return "The network couldn't be reached. Check your connection and try again.";
  if (status === 401) return "Your session expired. Sign in again to see your numbers.";
  if (status === 403) return "This account isn't allowed to read that.";
  if (status === 404) return "That endpoint doesn't exist on this server — the app and the API are out of step.";
  if (status === 422 || status === 400) return apiError(err, fallback);
  if (status === 402) return apiError(err, "This feature is part of a paid plan.");
  if (status === 429) return "Too many requests just now. Give it a moment.";
  if (status >= 500) return `The server answered ${status}. Nothing was changed — this is a server-side problem.`;
  return `${apiError(err, fallback)} (${status})`;
}

const noEmpty = (o = {}) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v !== null && v !== undefined));

// ── Auth ───────────────────────────────────────────────────────────────────
export const authAPI = {
  register: (data) => api.post("/auth/register", data),
  // `config` is the caller's clock for this request: sign-in is asked twice
  // when the first attempt times out (`@/lib/coldStart`), and each attempt is
  // given its own timeout.
  login: (identifier, password, config) => {
    const form = new URLSearchParams();
    form.append("username", identifier);
    form.append("password", password);
    return api.post("/auth/login", form, {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      ...config,
    });
  },
  refresh: (refreshToken) => api.post("/auth/refresh", { refresh_token: refreshToken }),
  changePassword: (data) => api.post("/auth/change-password", data), // { current_password, new_password }
};

// ── Vendors ────────────────────────────────────────────────────────────────
export const vendorAPI = {
  // `config` is the caller's clock for this request — the session check is
  // asked twice when the first attempt times out (`@/lib/coldStart`).
  me: (config) => api.get("/vendors/me", config),
  update: (data) => api.put("/vendors/me", data),
  profile: () => api.get("/vendors/me/profile"),
  updateProfile: (data) => api.put("/vendors/me/profile", data),
  /** Server-issued, short-lived intent token for the dormancy write. */
  dormantConfirmation: () => api.post("/vendors/switch-role/dormant/confirmation"),
  switchRole: (role, confirmation) =>
    confirmation
      ? api.post(`/vendors/switch-role/${role}`, confirmation)
      : api.post(`/vendors/switch-role/${role}`),
  network: (params) => api.get("/vendors/network", { params: noEmpty(params) }),
  byHandle: (handle) => api.get(`/vendors/${handle}`),
  publicPortfolio: (handle) => api.get(`/profiles/${encodeURIComponent(handle)}`),
  // The onboarding edge, counted (docs/onboarding-edge.md). Public: four real
  // counts of things a business can join for free right now. Callers render a
  // count only when it is above zero — no empty counters.
  networkPulse: () => api.get("/profiles/network-pulse"),
  connect: (id) => api.post(`/vendors/connect/${id}`),
  disconnect: (id) => api.delete(`/vendors/connect/${id}`),
  connections: () => api.get("/vendors/connections"),
  suggested: (limit = 6) => api.get("/vendors/suggested", { params: { limit } }),
  /** Discovery algorithm (v2.2): ranked vendors with the factors behind each score. */
  discover: (params) => api.get("/vendors/discover", { params: noEmpty(params) }), // limit, category, location, group_id, min_score, include_connected
  discoverWeights: () => api.get("/vendors/discover/weights"),
  graph: () => api.get("/vendors/graph"),
  stats: () => api.get("/vendors/stats"),
  becomePatron: () => api.post("/vendors/become-patron"),
  patronStatus: () => api.get("/vendors/me/patron"),
  performance: (handle) => api.get(`/vendors/${handle}/performance`), // SRM-lite metrics
};

// ── Stock ──────────────────────────────────────────────────────────────────
// ── Public offer browse (no account) and the verified offer shelf ─────────
export const offersPublicAPI = {
  browse: (params) => api.get("/offers/public", { params: noEmpty(params) }),
};

// ── Knowledge directory: seminars, courses, mentor sessions ───────────────
export const knowledgeAPI = {
  sectors: () => api.get("/knowledge/sectors"),
  listings: (params) => api.get("/knowledge/listings", { params: noEmpty(params) }),
  listing: (id) => api.get(`/knowledge/listings/${id}`),
  mine: () => api.get("/knowledge/mine"),
  create: (data) => api.post("/knowledge/listings", data),
  publish: (id) => api.post(`/knowledge/listings/${id}/publish`),
  cancel: (id) => api.post(`/knowledge/listings/${id}/cancel`),
  deliver: (id, delivered_outcomes) => api.post(`/knowledge/listings/${id}/deliver`, { delivered_outcomes }),
  attendees: (id) => api.get(`/knowledge/listings/${id}/attendees`),
  checkIn: (id, vendorId) => api.post(`/knowledge/listings/${id}/check-in/${vendorId}`),
  register: (id) => api.post(`/knowledge/listings/${id}/register`),
  unregister: (id) => api.delete(`/knowledge/listings/${id}/register`),
  review: (id, data) => api.post(`/knowledge/listings/${id}/review`, data),
  me: (id) => api.get(`/knowledge/listings/${id}/me`),
};

// ── Daily routine: the Today window ───────────────────────────────────────
export const routineAPI = {
  today: () => api.get("/routine/today"),
  catalogue: () => api.get("/routine/catalogue"),
  setChecks: (checks) => api.put("/routine/preferences", { checks }),
  done: (key) => api.post(`/routine/done/${key}`),
  undo: (key) => api.delete(`/routine/done/${key}`),
};

// ── Free blueprints (templates) ───────────────────────────────────────────
export const blueprintsAPI = {
  library: () => api.get("/blueprints"),
  one: (key) => api.get(`/blueprints/${key}`),
  mine: () => api.get("/blueprints/mine/progress"),
  start: (key) => api.post(`/blueprints/${key}/start`),
  tick: (key, step) => api.post(`/blueprints/${key}/steps/${step}`),
  untick: (key, step) => api.delete(`/blueprints/${key}/steps/${step}`),
};

// ── Verified offer shelf ───────────────────────────────────────────────────
export const offersAPI = {
  confirmed: (params) => api.get("/offers/confirmed", { params: noEmpty(params) }),
  mine: () => api.get("/offers/mine"),
};

export const stockAPI = {
  add: (data) => api.post("/stock/add", data),
  get: (id) => api.get(`/stock/${id}`),
  update: (id, data) => api.put(`/stock/${id}`, data),
  remove: (id) => api.delete(`/stock/${id}`),
  mine: () => api.get("/stock/my-stock"),
  network: (params) => api.get("/stock/network-stock", { params: noEmpty(params) }),
  categories: () => api.get("/stock/categories"),
  source: (id, data) => api.post(`/stock/${id}/source`, data),
  movements: (params) => api.get("/stock/movements", { params: noEmpty(params) }), // status, direction
  advance: (id, action, receiptCode) => api.post(`/stock/movements/${id}/${action}`, null, { params: noEmpty({ receipt_code: receiptCode }) }), // confirm | ship | receive | cancel
  alternatives: (id, limit = 6) => api.get(`/stock/${id}/alternatives`, { params: { limit } }),
  /** Lines the same buyers sourced — counted from received movements only. */
  alsoSourced: (id, limit = 6) => api.get(`/stock/${id}/also-sourced`, { params: { limit } }),
  /** Self-declare / lab-certify provenance. `fields`: batch_number*, origin_country, expiry_date, lab_certified, spec_sheet_url; `file`: spec sheet */
  verify: (id, fields, file) => {
    const form = new FormData();
    Object.entries(noEmpty(fields)).forEach(([k, v]) => form.append(k, v));
    if (file) form.append("spec_sheet", file);
    return api.post(`/stock/${id}/verify`, form, { headers: { "Content-Type": "multipart/form-data" } });
  },
  patronVerify: (id) => api.post(`/stock/${id}/patron-verify`),
  revokePatronVerify: (id) => api.delete(`/stock/${id}/patron-verify`),
  bulkImport: (file) => {
    const form = new FormData();
    form.append("file", file);
    return api.post("/stock/bulk-import", form, { headers: { "Content-Type": "multipart/form-data" } });
  },
};

// ── Live orders and fulfilment ────────────────────────────────────────────
export const ordersAPI = {
  get: (id) => api.get(`/orders/${id}`),
  repeatable: () => api.get("/orders/repeatable"),
  repeat: (body, idempotencyKey) => api.post("/orders/repeat", body, { headers: { "Idempotency-Key": idempotencyKey } }),
  records: (params) => api.get("/orders/records", { params: noEmpty(params) }),
  exportRecords: (params) => api.get("/orders/records.csv", { params: noEmpty(params), responseType: "blob" }),
  supportDisputes: (params) => api.get("/orders/support/disputes", { params: noEmpty(params) }),
  resolveDispute: (movementId, disputeId, data) => api.post(`/orders/${movementId}/disputes/${disputeId}/resolve`, data),
  setPickup: (id, data) => api.put(`/orders/${id}/pickup`, data),
  requestDeliveryQuote: (id, data) => api.post(`/orders/${id}/delivery-requests`, data),
  deliveryInbox: () => api.get("/orders/delivery-requests/inbox"),
  answerDeliveryQuote: (requestId, data) => api.post(`/orders/delivery-requests/${requestId}/quote`, data),
  selectDeliveryQuote: (id, quoteId) => api.post(`/orders/${id}/delivery-quotes/${quoteId}/select`),
  createReceiptCode: (id) => api.post(`/orders/${id}/receipt-code`),
  receive: (id, receiptCode) => api.post(`/orders/${id}/receive`, { receipt_code: receiptCode }),
  pay: (id, data) => api.post(`/orders/${id}/payments`, data),
  tracking: (id, data) => api.post(`/orders/${id}/tracking`, data),
  openDispute: (id, data) => api.post(`/orders/${id}/disputes`, data),
  retrySettlement: (id) => api.post(`/orders/${id}/settlement/retry`),
};

// ── Groups ─────────────────────────────────────────────────────────────────
export const groupAPI = {
  browse: (params) => api.get("/groups/browse", { params: noEmpty(params) }),
  mine: () => api.get("/groups/mine"),
  get: (id) => api.get(`/groups/${id}`),
  members: (id) => api.get(`/groups/${id}/members`),
  create: (data) => api.post("/groups/create", data),
  join: (id) => api.post(`/groups/${id}/join`),
  leave: (id) => api.post(`/groups/${id}/leave`),
  approve: (id, vendorId) => api.post(`/groups/${id}/approve/${vendorId}`),
  createList: (id, data) => api.post(`/groups/${id}/create-vendor-list`, data), // JSON body, not query params
};

// ── Vendor lists ───────────────────────────────────────────────────────────
export const listAPI = {
  browse: (params) => api.get("/vendor-lists/browse", { params: noEmpty(params) }),
  mine: () => api.get("/vendor-lists/mine"),
  members: (id) => api.get(`/vendor-lists/${id}/members`),
  create: (data) => api.post("/vendor-lists/create", data),
  register: (id) => api.post(`/vendor-lists/${id}/register`),
  approve: (id, vendorId) => api.post(`/vendor-lists/${id}/approve/${vendorId}`),
  reject: (id, vendorId) => api.post(`/vendor-lists/${id}/reject/${vendorId}`),
  setOpen: (id, isOpen) => api.post(`/vendor-lists/${id}/close`, null, { params: { is_open: isOpen } }),
  // reviews (v2.2)
  reviews: (id, params) => api.get(`/vendor-lists/${id}/reviews`, { params: noEmpty(params) }), // skip, limit
  myReview: (id) => api.get(`/vendor-lists/${id}/reviews/mine`),
  createReview: (id, data) => api.post(`/vendor-lists/${id}/reviews`, data), // { rating, title, body }
  updateReview: (id, data) => api.put(`/vendor-lists/${id}/reviews/mine`, data),
  deleteReview: (id) => api.delete(`/vendor-lists/${id}/reviews/mine`),
  markHelpful: (id, reviewId) => api.post(`/vendor-lists/${id}/reviews/${reviewId}/helpful`),
};

// ── Chat ───────────────────────────────────────────────────────────────────
export const chatAPI = {
  rooms: (params) => api.get("/chat/rooms", { params: noEmpty(params) }), // room_type, mine_only
  room: (id) => api.get(`/chat/${id}`),
  messages: (id, params) => api.get(`/chat/${id}/messages`, { params: noEmpty(params) }), // skip, limit
  send: (id, data) => api.post(`/chat/${id}/message`, data),
  sendVoice: (id, blob, durationSeconds) => {
    const form = new FormData();
    const mime = blob.type.split(";", 1)[0].toLowerCase();
    const extension = mime.includes("ogg") ? "ogg" : mime.includes("mp4") ? "m4a" : mime.includes("aac") ? "aac" : mime.includes("mpeg") ? "mp3" : mime.includes("wav") ? "wav" : "webm";
    form.append("file", blob, `voice-note.${extension}`);
    form.append("duration_seconds", String(durationSeconds));
    return api.post(`/chat/${id}/voice`, form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 60000 });
  },
  voice: (roomId, messageId) => api.get(`/chat/${roomId}/voice/${messageId}`, { responseType: "blob", timeout: 60000 }),
  join: (id) => api.post(`/chat/${id}/join`),
  createTopic: (data) => api.post("/chat/niche-topic", data), // { name, topic, topic_tags }
  directRoom: (vendorId) => api.post(`/chat/direct/${vendorId}`),
  dealRoom: (stockId) => api.post(`/chat/deal/${stockId}`),
  orderRoom: (movementId) => api.post(`/chat/orders/${movementId}`),
  // deal protocol (v2.1)
  acceptDeal: (roomId, messageId) => api.post(`/chat/${roomId}/deals/${messageId}/accept`),
  counterDeal: (roomId, messageId, data) => api.post(`/chat/${roomId}/deals/${messageId}/counter`, data), // { proposed_price_per_unit*, quantity, delivery_terms, payment_terms, notes }
  declineDeal: (roomId, messageId) => api.post(`/chat/${roomId}/deals/${messageId}/decline`),
};

// ── Daily Flash market Locks ───────────────────────────────────────────────
export const locksAPI = {
  home: () => api.get("/locks/me"),
  zones: () => api.get("/locks/zones"),
  assignZone: (zoneId) => api.post("/locks/me/zone", { zone_id: zoneId }),
  submitPick: (windowId, data) => api.post(`/locks/windows/${windowId}/picks`, data),
  withdrawPick: (pickId) => api.delete(`/locks/picks/${pickId}`),
  opsMe: () => api.get("/locks/ops/me"),
  opsBoard: () => api.get("/locks/ops/board"),
  createZone: (data) => api.post("/locks/ops/zones", data),
  updateZone: (id, data) => api.patch(`/locks/ops/zones/${id}`, data),
  createProduct: (data) => api.post("/locks/ops/products", data),
  updateProduct: (id, isActive) => api.patch(`/locks/ops/products/${id}`, { is_active: isActive }),
  upsertOffer: (data) => api.post("/locks/ops/offers", data),
  updateOffer: (id, isActive) => api.patch(`/locks/ops/offers/${id}`, { is_active: isActive }),
  createWindow: (data) => api.post("/locks/ops/windows", data),
  closeWindow: (id) => api.post(`/locks/ops/windows/${id}/close`),
  addQuote: (clusterId, data) => api.post(`/locks/ops/clusters/${clusterId}/quotes`, data),
  selectQuote: (clusterId, quoteId) => api.post(`/locks/ops/clusters/${clusterId}/select/${quoteId}`),
  // Market Runs (v2.15): scheduled buying runs + the per-run order ledger.
  runTemplates: () => api.get("/locks/runs/templates"),
  createRun: (body) => api.post("/locks/runs", body),
  runs: (params) => api.get("/locks/runs", { params: noEmpty(params) }),
  runLedger: (runId) => api.get(`/locks/runs/${runId}/ledger`),
  setRunStatus: (runId, status) => api.post(`/locks/runs/${runId}/status`, { status }),
  createRunOrder: (runId, body) => api.post(`/locks/runs/${runId}/orders`, body),
  confirmRunOrder: (orderId) => api.post(`/locks/runs/orders/${orderId}/confirm`),
  cancelRunOrder: (orderId) => api.post(`/locks/runs/orders/${orderId}/cancel`),
  allocateRunOrder: (orderId, body) => api.post(`/locks/runs/orders/${orderId}/allocate`, body),
  recordRunPayment: (orderId, body) => api.post(`/locks/runs/orders/${orderId}/payments`, body),
  handoverRunOrder: (orderId, outcome) => api.post(`/locks/runs/orders/${orderId}/handover`, { outcome }),
  advanceRunParcel: (orderId, state) => api.post(`/locks/runs/orders/${orderId}/parcel-state`, { state }),
  recordRunPurchase: (runId, body) => api.post(`/locks/runs/${runId}/purchases`, body),
  recordRunExpense: (runId, body) => api.post(`/locks/runs/${runId}/expenses`, body),
  myRunOrders: () => api.get("/locks/runs/orders/mine"),
};

// ── Governance, appeals, transparent rules and non-cash benefits ─────────────
export const governanceAPI = {
  proposals: (params) => api.get("/governance/proposals", { params: noEmpty(params) }),
  proposal: (id) => api.get(`/governance/proposals/${id}`),
  createProposal: (data) => api.post("/governance/proposals", data),
  vote: (id, vote) => api.post(`/governance/proposals/${id}/votes`, { vote }),
  results: (id) => api.get(`/governance/proposals/${id}/results`),
  council: (zoneId) => api.get("/governance/council", { params: noEmpty({ zone_id: zoneId }) }),
  scoreRules: () => api.get("/governance/rules/biashara-score"),
  myScore: () => api.get("/governance/score/me"),
  myBenefits: () => api.get("/governance/benefits/me"),
  allocationPolicy: () => api.get("/governance/benefits/allocation-policy"),
  consents: () => api.get("/governance/consents"),
  setConsent: (purpose, data) => api.put(`/governance/consents/${purpose}`, data),
  submitAppeal: (data) => api.post("/governance/appeals", data),
  myAppeals: () => api.get("/governance/appeals/me"),
  opsAppeals: (status) => api.get("/governance/ops/appeals", { params: noEmpty({ status }) }),
  resolveAppeal: (id, data) => api.post(`/governance/ops/appeals/${id}/resolve`, data),
  audit: (limit = 100) => api.get("/governance/ops/audit", { params: { limit } }),
  approvals: () => api.get("/governance/ops/approvals"),
  requestPolicy: (data) => api.post("/governance/ops/allocation-policy-requests", data),
  requestScoreRules: (data) => api.post("/governance/ops/rule-version-requests", data),
  decideApproval: (id, data) => api.post(`/governance/ops/approvals/${id}/decision`, data),
  recordRevenue: (data) => api.post("/governance/ops/revenue-events", data),
  recordBenefitEvent: (data) => api.post("/governance/ops/benefit-events", data),
  calculateBenefitPeriod: (data) => api.post("/governance/ops/benefit-periods/calculate", data),
  createCouncilTerm: (data) => api.post("/governance/ops/council-terms", data),
  recallCouncilTerm: (id, data) => api.post(`/governance/ops/council-terms/${id}/recall`, data),
};

// ── Tools ──────────────────────────────────────────────────────────────────
export const toolAPI = {
  browse: (params) => api.get("/tools/browse", { params: noEmpty(params) }), // category, location, search
  mine: () => api.get("/tools/mine"),
  create: (data) => api.post("/tools/list", data),
  setAvailability: (id, isAvailable) => api.post(`/tools/${id}/availability`, null, { params: { is_available: isAvailable } }),
  couriers: (params) => api.get("/tools/couriers", { params: noEmpty(params) }), // area, service_type
  registerCourier: (data) => api.post("/tools/courier/register", data),
  bookWarehouse: (id, data) => api.post(`/tools/${id}/book-warehouse`, data), // { start_date, end_date, space_allocated }
  // dated bookings & calendars (v2.2)
  book: (id, data) => api.post(`/tools/${id}/book`, data), // { start_date, end_date, quantity, unit, details, notes }
  calendar: (id, params) => api.get(`/tools/${id}/availability-calendar`, { params: noEmpty(params) }), // from, to, days
  bookings: (role = "all") => api.get("/tools/bookings", { params: { role } }), // host | booker | all
  booking: (id) => api.get(`/tools/bookings/${id}`),
  setBookingStatus: (id, status, note) =>
    api.post(`/tools/bookings/${id}/status`, null, { params: noEmpty({ status, note }) }),
  // route optimisation (v2.2)
  planRoute: (courierId, data) => api.post(`/tools/couriers/${courierId}/routes`, data),
  planRouteFromShipments: (courierId, params) =>
    api.post(`/tools/couriers/${courierId}/routes/from-shipments`, null, { params: noEmpty(params) }),
  routes: (params) => api.get("/tools/routes", { params: noEmpty(params) }), // role, status
  route: (id) => api.get(`/tools/routes/${id}`),
  setRouteStatus: (id, status) => api.post(`/tools/routes/${id}/status`, null, { params: { status } }),
  solveStop: (routeId, stopId, solved = true) =>
    api.post(`/tools/routes/${routeId}/stops/${stopId}/solve`, null, { params: { solved } }),
  // courier shipments (v2.1)
  shipments: (role) => api.get("/tools/shipments", { params: noEmpty({ role }) }), // sent | received | courier
  bookShipment: (courierId, data) => api.post(`/tools/couriers/${courierId}/shipments`, data), // { receiver_vendor_id*, origin, destination, weight_kg, cost, notes, movement_id }
  shipmentStatus: (id, status, note) => api.post(`/tools/shipments/${id}/status`, null, { params: noEmpty({ status, note }) }),
  rateShipment: (id, data) => api.post(`/tools/shipments/${id}/rate`, data), // { rating 1-5, review }
  track: (trackingNumber) => api.get(`/tools/shipments/track/${encodeURIComponent(trackingNumber)}`),
};

// ── Events ─────────────────────────────────────────────────────────────────
export const eventAPI = {
  browse: (params) => api.get("/events/browse", { params: noEmpty(params) }), // event_type, location, include_past
  mine: () => api.get("/events/mine"),
  get: (id) => api.get(`/events/${id}`),
  registrations: (id) => api.get(`/events/${id}/registrations`),
  resolveShare: (slug) => api.get(`/og/events/${encodeURIComponent(slug)}`),
  paymentQueue: () => api.get("/events/payment-queue"),
  submitPayment: (id, raw_text) => api.post(`/events/${id}/submit-payment`, { raw_text }),
  confirmPayment: (id, registrationId) => api.post(`/events/${id}/confirm-payment/${registrationId}`),
  roster: (id) => api.get(`/events/${id}/roster`),
  create: (data) => api.post("/events/create", data),
  updatePayment: (id, data) => api.patch(`/events/${id}/payment`, data),
  register: (id) => api.post(`/events/${id}/register`),
  // Activity invites are drawn from the network this account has actually
  // made: connections and shared niches, each with the reason it qualifies.
  inviteCandidates: (search = "") => api.get("/events/invite-candidates", { params: noEmpty({ search }) }),
  invite: (eventId, inviteeId, message) =>
    api.post(`/events/${eventId}/invites`, { message }, { params: { invitee_id: inviteeId } }),
  invites: (eventId) => api.get(`/events/${eventId}/invites`),
  myInvites: () => api.get("/events/invites/mine"),
  respondInvite: (inviteId, accept) =>
    api.post(`/events/invites/${inviteId}/respond`, {}, { params: { accept } }),
  landing: (identifier) => api.get(`/event-site/${encodeURIComponent(identifier)}`),
  cancelRegistration: (id) => api.post(`/events/${id}/cancel-registration`),
  setStatus: (id, status) => api.post(`/events/${id}/status`, null, { params: { status } }),
  checkIn: (id) => api.post(`/events/${id}/check-in`),
  checkInVendor: (id, vendorId) => api.post(`/events/${id}/check-in/${vendorId}`),
  analytics: (id) => api.get(`/events/${id}/analytics`),
};

export const spottedDealAPI = {
  list: (region_slug, q = "") => api.get("/spotted-deals", { params: { region_slug, q } }),
  shops: (region_slug, q = "") => api.get("/spotted-deals/shops", { params: { region_slug, q } }),
  mine: () => api.get("/spotted-deals/mine"),
  create: (data) => api.post("/spotted-deals", data),
  seen: (id) => api.post(`/spotted-deals/${id}/seen`),
  flag: (id, flag_type) => api.post(`/spotted-deals/${id}/flags`, { flag_type }),
  link: (id, receipt_id) => api.post(`/spotted-deals/${id}/confirm-receipt`, { receipt_id }),
  optOut: (id, body = {}) => api.post(`/spotted-deals/${id}/opt-out`, body),
  dispute: (id, receipt_id) => api.post(`/spotted-deals/${id}/dispute`, { receipt_id }),
  jury: () => api.get("/spotted-deals/jury-assignments"),
  vote: (id, decision) => api.post(`/spotted-deals/${id}/dispute/vote`, { decision }),
  settings: (id, opt_out_all_future) => api.post(`/spotted-deals/merchants/${id}/settings`, { opt_out_all_future }),
};

// ── Notifications (v2.1) ───────────────────────────────────────────────────
export const notificationAPI = {
  list: (params) => api.get("/notifications", { params: noEmpty(params) }), // unread_only, skip, limit → { unread_count, notifications }
  unreadCount: () => api.get("/notifications/unread-count"),
  markRead: (id) => api.post(`/notifications/${id}/read`),
  markAllRead: () => api.post("/notifications/read-all"),
};

// ── Body (physiology v1) ────────────────────────────────────────────────────
// The autonomic layer: heart (pulse/circulation), lymph (quality findings),
// hippocampus (notes), DNA (review duty + customer alarms).
export const bodyAPI = {
  pulse: () => api.get("/body/pulse"),
  beat: () => api.post("/body/beat"),
  lymph: (params) => api.get("/body/lymph", { params: noEmpty(params) }),
  resolveLymph: (id) => api.post(`/body/lymph/${id}/resolve`),
  notes: (params) => api.get("/body/notes", { params: noEmpty(params) }),
  addNote: (payload) => api.post("/body/notes", payload),
  updateNote: (id, payload) => api.patch(`/body/notes/${id}`, payload),
  deleteNote: (id) => api.delete(`/body/notes/${id}`),
  reviewDuty: (customerRating) =>
    api.get("/body/dna/review-duty", {
      params: customerRating ? { customer_rating: customerRating } : {},
    }),
  raiseAlarm: (payload) => api.post("/body/dna/alarm", payload),
};

// ── Digest (the digestive system) ───────────────────────────────────────────
export const digestAPI = {
  today: () => api.get("/digest/today"),
  items: (params) => api.get("/digest/items", { params: noEmpty(params) }),
  item: (id) => api.get(`/digest/items/${id}`),
  answer: (id, answerIndex) => api.post(`/digest/items/${id}/answer`, { answer_index: answerIndex }),
  submit: (payload) => api.post("/digest/submissions", payload),
  mySubmissions: () => api.get("/digest/submissions/mine"),
};

// ── Files (v2.1) ───────────────────────────────────────────────────────────
export const fileAPI = {
  upload: (file) => {
    const form = new FormData();
    form.append("file", file);
    return api.post("/files/upload", form, { headers: { "Content-Type": "multipart/form-data" } });
  },
  /** Up to twelve files in one request — a gallery selection is not twelve taps. */
  uploadMany: (files) => {
    const form = new FormData();
    for (const file of files || []) form.append("files", file);
    return api.post("/files/upload-many", form, { headers: { "Content-Type": "multipart/form-data" } });
  },
  limits: () => api.get("/files/limits"),
  /**
   * Which of *my* recorded photos this deployment cannot serve.
   *
   * The recovery tool for a deployment that wrote uploads to a disk it lost: the
   * records keep their URLs, the files are gone, and every affected card looks
   * identical to one that never had a photo. This names them.
   */
  audit: () => api.get("/files/audit"),
};

// ── Market news (derived from real rows; see backend/app/routes/news.py) ───
export const newsAPI = {
  feed: (days = 7) => api.get("/news", { params: { days } }), // { items, counts, new_today, window_days }
};

// ── Onboarding — your shop page + your market radar ────────────────────────
// Assisted onboarding (docs/assisted-onboarding.md): a business presence
// before an account — submit (public), preview/claim (token), journey,
// dispute, and the helper's own record. The trader never needs an account
// to be made visible; claiming is the moment ownership attaches.
export const presenceAPI = {
  submit: (body) => api.post("/onboarding/presences", body),
  uploadPhoto: (file) => {
    const form = new FormData();
    form.append("file", file);
    return api.post("/onboarding/photo", form, { headers: { "Content-Type": "multipart/form-data" } });
  },
  journey: (handle) => api.get(`/onboarding/presences/${encodeURIComponent(handle)}/journey`),
  previewClaim: (token) => api.get(`/onboarding/claim/${encodeURIComponent(token)}`),
  claim: (token) => api.post(`/onboarding/claim/${encodeURIComponent(token)}`),
  dispute: (handle, body) => api.post(`/onboarding/presences/${encodeURIComponent(handle)}/dispute`, body),
  assistedMine: () => api.get("/onboarding/assisted/mine"),
};

export const onboardingAPI = {
  get: () => api.get("/onboarding"),
  getActivities: () => api.get("/onboarding/activities"),
  saveActivities: (activities) => api.put("/onboarding/activities", { activities }),
  skipActivities: () => api.post("/onboarding/activities/skip"),
};

// ── Nearby (B2C) — businesses & professionals around a point ───────────────
export const nearbyAPI = {
  list: (params) => api.get("/nearby", { params: noEmpty(params) }),
  /** Open front doors: nearby people who currently offer something. No phone numbers. */
  frontDoors: (params) => api.get("/nearby/front-doors", { params: noEmpty(params) }),
  /** Whether my own door is listed to nearby people. Off until I turn it on. */
  frontDoorSetting: () => api.get("/nearby/front-door"),
  setFrontDoorSetting: (visible) => api.put("/nearby/front-door", { front_door_visible: visible }),
};

// ── Map (v2.7) — viewport queries, never the whole directory ───────────────
// The phone asks for one screenful at a time and gets either clusters or a
// capped list of pins. Details (phone, hours, claim state) are a second call
// that fires when a pin is tapped — no images, no bulk transfers.
export const mapAPI = {
  /** Tile backend + zoom thresholds + limits, served from the server. */
  config: () => api.get("/map/config"),
  /** The headline chips: markets / vendors / places, plus filter facets. */
  counts: () => api.get("/map/counts"),
  /** bbox + zoom (+ q / filter / kind) → clusters or pins. `opts` carries
      `signal` so a pan can cancel the request it just made. */
  viewport: (params, opts) => api.get("/map/viewport", { params: noEmpty(params), ...opts }),
  /** Lazy detail, on tap only (`opts` carries an AbortController signal). */
  place: (id, opts) => api.get(`/map/places/${id}`, opts),
  vendor: (id, opts) => api.get(`/map/vendors/${id}`, opts),
  market: (id, opts) => api.get(`/map/markets/${id}`, opts),
  // v2.8 — the network keeps the directory honest. A vendor standing in front
  // of an external place confirms it (revalidation) or reports it gone
  // (archive). See docs/briefs/network-first-map.md.
  reportPlace: (id, verdict) => api.post(`/map/places/${id}/report`, { verdict }),
};

// ── Requests — express a need, collect offers, close the loop ───────────────
// The reusable interface behind all four jobs (stock, workers, delivery,
// rentals): the type changes the wording, never the flow.
export const requestsAPI = {
  create: (body) => api.post("/requests", body),
  list: (params) => api.get("/requests", { params: noEmpty(params) }),
  get: (id) => api.get(`/requests/${id}`),
  offer: (id, body) => api.post(`/requests/${id}/offers`, body),
  accept: (id, offerId) => api.post(`/requests/${id}/offers/${offerId}/accept`),
  cancel: (id) => api.post(`/requests/${id}/cancel`),
  // v2.11 — how this request measures against my verified facts, in words.
  fit: (id) => api.get(`/requests/${id}/fit`),
  // Standing watches: "tell me when a request looks like this".
  watches: () => api.get("/requests/watches"),
  createWatch: (body) => api.post("/requests/watches", body),
  setWatchState: (id, active) => api.post(`/requests/watches/${id}/state`, null, { params: { active } }),
  deleteWatch: (id) => api.delete(`/requests/watches/${id}`),
};

// ── Business passport (v2.11) — verified facts, readiness, the verifier desk ─
//
// A claim is evidence, never a verdict: the API says who checked what, on
// which date, and the UI must show those words unchanged. Uploads use
// multipart because the evidence is a file (PDF/PNG/JPG/WEBP, same storage
// layer as spec sheets).
const asForm = (fields = {}) => {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => {
    if (v === undefined || v === null || v === "") return;
    form.append(k, typeof v === "boolean" ? String(v) : v);
  });
  return form;
};

export const passportAPI = {
  catalog: () => api.get("/passport/catalog"),
  me: () => api.get("/passport"),
  of: (handle) => api.get(`/passport/${encodeURIComponent(handle)}`),
  readiness: (checklist, handle) => api.get(`/passport/readiness/${checklist}`, { params: noEmpty({ handle }) }),
  setProfile: (headline, publishedChecklists) =>
    api.put("/passport/profile", asForm({
      headline,
      published_checklists: publishedChecklists ? publishedChecklists.join(",") : undefined,
    }), { headers: { "Content-Type": "multipart/form-data" } }),
  saveClaim: (fields, file) => {
    const form = asForm(fields);
    if (file) form.append("evidence", file);
    return api.post("/passport/claims", form, { headers: { "Content-Type": "multipart/form-data" } });
  },
  requestVerification: (id) => api.post(`/passport/claims/${id}/request-verification`),
  withdraw: (id) => api.delete(`/passport/claims/${id}`),
  // The desk answers 403 for ordinary accounts — the page hides itself then.
  queue: () => api.get("/passport/queue"),
  verify: (id, fields) => api.post(`/passport/claims/${id}/verify`, asForm(fields),
    { headers: { "Content-Type": "multipart/form-data" } }),
  reject: (id, reason) => api.post(`/passport/claims/${id}/reject`, asForm({ reason }),
    { headers: { "Content-Type": "multipart/form-data" } }),
};

// ── Surface — the mixed feed, the price index, and the map pins ────────────
export const surfaceAPI = {
  feed: () => api.get("/surface/feed"),
  index: (params) => api.get("/surface/index", { params: noEmpty(params) }),
  // /surface/map is RETIRED — it returned the whole place directory. The map
  // uses mapAPI.viewport (one screenful at a time) and the search hub uses
  // mapAPI.viewport with scope=network.
};

// ── Markets — the East-African catalog, scan, multi-market data, patron ────
export const marketsAPI = {
  list: (params) => api.get("/markets", { params: noEmpty(params) }),
  scan: (params) => api.get("/markets/scan", { params: noEmpty(params) }),
  data: (zone_ids, params) => api.post("/markets/data", { zone_ids, ...noEmpty(params) }),
  mine: () => api.get("/markets/mine"),
  join: (id) => api.post(`/markets/${id}/join`),
  leave: (id) => api.post(`/markets/${id}/leave`),
  welcome: (id, text) => api.put(`/markets/${id}/welcome`, { text }),
  /** Markets around you, busiest first. No scan button — this is what Home calls. */
  around: (params) => api.get("/markets/around", { params: noEmpty(params) }),
  /** One market's activity: active vendors, listings, categories, four doors. */
  activity: (id) => api.get(`/markets/${id}/activity`),
  /** The market's live shelf — a join over its members' own published records. */
  shelf: (id, params) => api.get(`/markets/${id}/shelf`, { params: noEmpty(params) }),
};

// ── Hustle League (Squad) — the real-work game ─────────────────────────────
export const squadAPI = {
  me: () => api.get("/squad/me"),
  recent: () => api.get("/squad/recent"),
  calls: (params) => api.get("/squad/job-calls", { params: noEmpty(params) }),
  postCall: (body) => api.post("/squad/job-calls", body),
  accept: (id) => api.post(`/squad/job-calls/${id}/accept`),
  start: (id) => api.post(`/squad/contracts/${id}/start`),
  complete: (id, body) => api.post(`/squad/contracts/${id}/complete`, body),
  confirm: (id, body) => api.post(`/squad/contracts/${id}/confirm`, body),
  rateClient: (id, stars) => api.post(`/squad/contracts/${id}/rate-client`, { stars }),
  cancel: (id, reason) => api.post(`/squad/contracts/${id}/cancel`, { reason }),
  league: (month) => api.get("/squad/league", { params: noEmpty({ month }) }),
  squads: () => api.get("/squad/squads/mine"),
  createSquad: (name) => api.post("/squad/squads", { name }),
  invite: (id, handle) => api.post(`/squad/squads/${id}/invite`, { handle }),
  leave: (id) => api.post(`/squad/squads/${id}/leave`),
};

// ── Geo + open data (free sources only: Nominatim + Overpass, both OSM) ────
export const geoAPI = {
  /** One best match for a place name — what a background job wants. */
  geocode: (query) => api.post("/geo/geocode", { query }),
  /**
   * Candidates for a place name — what a person choosing where to look needs.
   * Counties and towns come from the offline list; streets, landmarks and
   * estates from OpenStreetMap. `remote` says what the geocoder did, so the
   * screen can be honest when it could not be reached.
   */
  places: (query, limit = 8) => api.post("/geo/places", { query, limit }),
  /** A point → a readable name, plus the county, town and estate behind it. */
  reverse: (latitude, longitude, config) => api.post("/geo/reverse", { latitude, longitude }, config),
  /**
   * The same question answered from the bundled list, with no network at all.
   * `label: null` when the list does not know the point. Used first, so a
   * device fix has a name even on a connection that cannot reach a geocoder.
   */
  nearest: (latitude, longitude) => api.get("/geo/nearest", { params: { lat: latitude, lng: longitude } }),
  nearby: (params) => api.get("/geo/nearby", { params: noEmpty(params) }),
  zones: () => api.get("/geo/zones"),
  publicPlaces: (params) => api.get("/geo/public-places", { params: noEmpty(params) }),
  claim: (id) => api.post(`/geo/public-places/${id}/claim`),
  ingestZone: (id) => api.post(`/geo/zones/${id}/ingest`),
  ingestAll: () => api.post("/geo/ingest-all"),
};

// ── Collective sourcing (v2.1) ─────────────────────────────────────────────
export const collectiveAPI = {
  list: (params) => api.get("/collective", { params: noEmpty(params) }), // group_id, status
  get: (id) => api.get(`/collective/${id}`),
  create: (data) => api.post("/collective/create", data), // { group_id*, item_name*, target_quantity*, target_price_per_unit, unit_of_measure, description, deadline }
  pledge: (id, data) => api.post(`/collective/${id}/pledge`, data), // { pledged_quantity*, max_price_per_unit, notes }
  withdraw: (id) => api.post(`/collective/${id}/withdraw`),
  setStatus: (id, status) => api.post(`/collective/${id}/status`, null, { params: { status } }),
};

// ── POS bridge ─────────────────────────────────────────────────────────────
export const posAPI = {
  connect: (data) => api.post("/pos/connect", data),
  connections: () => api.get("/pos/connections"),
  disconnect: (id) => api.delete(`/pos/${id}`),
  sync: (id) => api.post(`/pos/${id}/sync`),
  push: (id, items) => api.post(`/pos/${id}/push`, { items }),
  pushCsv: (id, file) => {
    const form = new FormData();
    form.append("file", file);
    return api.post(`/pos/${id}/push-csv`, form, { headers: { "Content-Type": "multipart/form-data" } });
  },
  syncLogs: (id) => api.get(`/pos/sync-logs/${id}`),
};

// ── Trade analytics (v2.2) ─────────────────────────────────────────────────
export const analyticsAPI = {
  overview: (days = 90) => api.get("/analytics/overview", { params: { days } }),
  trend: (days = 90) => api.get("/analytics/trend", { params: { days } }),
  counterparties: (params) => api.get("/analytics/counterparties", { params: noEmpty(params) }), // days, limit
  categories: (days = 90) => api.get("/analytics/categories", { params: { days } }),
  pricePosition: (days = 90) => api.get("/analytics/price-position", { params: { days } }),
  network: (days = 30) => api.get("/analytics/network", { params: { days } }),
  counterparty: (handle, days = 180) => api.get(`/analytics/counterparty/${encodeURIComponent(handle)}`, { params: { days } }),
  weights: () => api.get("/analytics/weights"),
};

// ── Growth planner, live pulse, 5-gear motions & server-side entitlements (v2.12)
export const growthAPI = {
  blueprint: () => api.get("/growth/blueprint"),
  pulse: () => api.get("/growth/pulse"),
  changePlan: (plan_tier) => api.put("/growth/plan", { plan_tier }),
  seats: () => api.get("/growth/seats"),
  addSeat: (body) => api.post("/growth/seats", body),
  removeSeat: (id) => api.delete(`/growth/seats/${id}`),
};

// ── Enterprise workspaces & managed devices (v2.13) ────────────────────────
// The paid, private side of the dual model: an organisation workspace inside
// Brief, its member register, field-officer activity and managed Android
// devices. Commands report `dispatched` honestly — see the plans payload.
export const enterpriseAPI = {
  plans: () => api.get("/enterprise/plans"),
  createWorkspace: (body) => api.post("/enterprise/workspaces", body),
  myWorkspaces: () => api.get("/enterprise/workspaces"),
  discover: (q) => api.get("/enterprise/discover", { params: noEmpty({ q }) }),
  workspace: (id) => api.get(`/enterprise/workspaces/${id}`),
  updateWorkspace: (id, body) => api.put(`/enterprise/workspaces/${id}`, body),
  dashboard: (id) => api.get(`/enterprise/workspaces/${id}/dashboard`),
  members: (id) => api.get(`/enterprise/workspaces/${id}/members`),
  addMember: (id, body) => api.post(`/enterprise/workspaces/${id}/members`, body),
  revokeMember: (id, membershipId) => api.delete(`/enterprise/workspaces/${id}/members/${membershipId}`),
  devices: (id) => api.get(`/enterprise/workspaces/${id}/devices`),
  enrolDevice: (id, body) => api.post(`/enterprise/workspaces/${id}/devices`, body),
  commands: (id) => api.get(`/enterprise/workspaces/${id}/commands`),
  requestCommand: (id, deviceId, body) => api.post(`/enterprise/workspaces/${id}/devices/${deviceId}/commands`, body),
};

// ── Storefront catalogue & enquiries (v2.14) ───────────────────────────────
// Public catalogue (offers, account tiers, trial terms, BYOD); enquiries
// attach to the signed-in vendor so a human can follow up and invoice.
export const catalogAPI = {
  catalogue: () => api.get("/catalog"),
  createEnquiry: (body) => api.post("/catalog/enquiries", body),
  myEnquiries: () => api.get("/catalog/enquiries/mine"),
  // Operator side: the people who answer the requests, not the customers who
  // send them. Both are refused for a vendor without an ops role (403).
  inbox: (params) => api.get("/catalog/enquiries", { params }),
  setEnquiryStatus: (id, status) => api.patch(`/catalog/enquiries/${id}`, { status }),
};

// ── Market intake (v2.17) — photographs become a price dataset ──────────────
// Uploading is multipart with up to twelve files in one request; the operator
// endpoints are refused for anyone without a market-ops role.
export const intakeAPI = {
  /** 1–12 photographs (File[]) plus optional text, market and note. */
  upload: (files, { text = "", market = "", note = "" } = {}) => {
    const form = new FormData();
    for (const file of files || []) form.append("files", file);
    if (text) form.append("text", text);
    if (market) form.append("market", market);
    if (note) form.append("note", note);
    return api.post("/intake/batches", form, { headers: { "Content-Type": "multipart/form-data" } });
  },
  /** The same intake with no photograph — paste what the sign says. */
  fromText: (body) => api.post("/intake/batches/text", body),
  batches: (limit = 20) => api.get("/intake/batches", { params: { limit } }),
  batch: (id) => api.get(`/intake/batches/${id}`),
  decide: (id, status) => api.patch(`/intake/observations/${id}`, { status }),
};

export const marketDataAPI = {
  summary: () => api.get("/market-data/summary"),
  observations: (params) => api.get("/market-data/observations", { params }),
  claim: (virtualId) => api.post(`/market-data/presences/${encodeURIComponent(virtualId)}/claim`),
};

// ── Network search (Phase 6) — permission-aware, server-side ───────────────
export const searchAPI = {
  /** Products and suppliers I can see, matched on the server. Blocked and suspended vendors are never returned. */
  network: (params) => api.get("/search/network", { params: noEmpty(params) }),
};

// ── Outside (v4) — location-aware discovery ────────────────────────────────
// One feed, one search, one creation endpoint. Every call reads records the
// other modules already own; Outside adds no parallel inventory of its own.
/** The outside endpoints expect `kinds=a,b`, never a serialized array.
 *
 * The previous spread put `kinds` back after joining it, so axios sent
 * `kinds[]=listing`; FastAPI ignored that and every category returned the full
 * mixed feed. One helper, used by both feed and search, keeps the contract.
 */
export function outsideParams(params = {}) {
  const { kinds, ...rest } = params || {};
  return noEmpty({
    ...rest,
    kinds: Array.isArray(kinds) ? kinds.join(",") : kinds,
  });
}

export const outsideAPI = {
  /** Shelf manifest — names, sources, radii and empty states as data. */
  shelves: (keys) => api.get("/outside/shelves", { params: noEmpty({ keys: Array.isArray(keys) ? keys.join(",") : keys }) }),
  /** One ranked page. `cursor` comes from the previous response. */
  feed: (params) => api.get("/outside/feed", { params: outsideParams(params) }),
  search: (params) => api.get("/outside/search", { params: outsideParams(params) }),
  /** THE one publishing call. `content_type` decides which fields are read. */
  create: (body) => api.post("/outside/content", body),
  detail: (kind, id) => api.get(`/outside/content/${kind}/${id}`),
  update: (kind, id, body) => api.patch(`/outside/content/${kind}/${id}`, body),
  remove: (kind, id) => api.delete(`/outside/content/${kind}/${id}`),
  react: (body) => api.post("/outside/reactions", body),
  unreact: (body) => api.delete("/outside/reactions", { data: body }),
  location: () => api.get("/outside/location"),
  setLocation: (body) => api.put("/outside/location", body),
  report: (body) => api.post("/outside/reports", body),
  activity: (params) => api.get("/outside/activity", { params: noEmpty(params) }),
  agenda: (params) => api.get("/outside/agenda", { params: noEmpty(params) }),
};

// ── Local Activity Ledger (`/api/ledger`) ──────────────────────────────────
export const ledgerAPI = {
  templates: () => api.get("/ledger/templates"),
  infer: (body) => api.post("/ledger/infer", body),
  listActivities: (params) => api.get("/ledger/activities", { params: noEmpty(params) }),
  createActivity: (body) => api.post("/ledger/activities", body),
  getActivity: (id) => api.get(`/ledger/activities/${id}`),
  respond: (activityId, body) => api.post(`/ledger/activities/${activityId}/responses`, body),
  confirmGuardianConsent: (responseId, body) => api.post(`/ledger/responses/${responseId}/guardian-consent`, body),
  createBooking: (activityId, body) => api.post(`/ledger/activities/${activityId}/bookings`, body),
  myBookings: () => api.get("/ledger/bookings/mine"),
  proposeChange: (bookingId, body) => api.post(`/ledger/bookings/${bookingId}/changes`, body),
  confirmCompletion: (bookingId, body = {}) => api.post(`/ledger/bookings/${bookingId}/confirm-completion`, body),
  leaveFeedback: (bookingId, body) => api.post(`/ledger/bookings/${bookingId}/feedback`, body),
  repeatBooking: (bookingId, body = {}) => api.post(`/ledger/bookings/${bookingId}/repeat`, body),
  records: () => api.get("/ledger/records"),
  listWatches: () => api.get("/ledger/watches"),
  createWatch: (body) => api.post("/ledger/watches", body),
  deleteWatch: (watchId) => api.delete(`/ledger/watches/${watchId}`),
  markNotificationActed: (notificationId) => api.post(`/ledger/notifications/${notificationId}/acted`),
  listRelationships: () => api.get("/ledger/relationships"),
  saveRelationship: (body) => api.post("/ledger/relationships", body),
  deleteRelationship: (relationshipId) => api.delete(`/ledger/relationships/${relationshipId}`),
  alternatives: (params) => api.get("/ledger/alternatives", { params: noEmpty(params) }),
  getHomeStorefront: () => api.get("/ledger/home-storefront"),
  updateHomeStorefront: (body) => api.put("/ledger/home-storefront", body),
  metricsSummary: () => api.get("/ledger/metrics/summary"),
};

// ── Ops / monitoring (v2.2) ────────────────────────────────────────────────
export const opsAPI = {
  status: () => api.get("/ops/status"),
  slow: (thresholdMs) => api.get("/ops/slow", { params: noEmpty({ threshold_ms: thresholdMs }) }),
  /** /metrics answers Prometheus text, not JSON — ask axios for the raw string. */
  metrics: () => api.get("/metrics", { responseType: "text", transformResponse: [(d) => d] }),
  jobs: (params) => api.get("/ops/jobs", { params: noEmpty(params) }),
  createJob: (body) => api.post("/ops/jobs", body),
  actOnJob: (id, body) => api.post(`/ops/jobs/${id}/action`, body),
  /** Activation/repeat/completion counts, each with the definition that produced it. */
  measurement: (days) => api.get("/ops/measurement", { params: noEmpty({ days }) }),
};

// ── Morning Brief and account rights (v2.15) ───────────────────────────────
export const briefAPI = {
  /** Read-only, vendor-scoped, every line cited. No parameters: the token decides. */
  morning: () => api.get("/brief/morning"),
};

// ── Offerings: what a person can be asked for (read-only aggregate) ─────────
/** Workers (Phase 4). Access is enforced by the backend: managers assign, workers act on their own. */
export const workersAPI = {
  /** My open work across the offices I belong to. */
  mine: (params) => api.get("/workers/mine", params ? { params } : undefined),
  /** All of one office's work. Owners and editors only. */
  assignments: (officeId, params) => api.get(`/workers/offices/${officeId}/assignments`, params ? { params } : undefined),
  assign: (officeId, body) => api.post(`/workers/offices/${officeId}/assignments`, body),
  start: (id) => api.post(`/workers/assignments/${id}/start`),
  complete: (id) => api.post(`/workers/assignments/${id}/complete`),
  cancel: (id) => api.post(`/workers/assignments/${id}/cancel`),
  reassign: (id, assigneeHandle) => api.post(`/workers/assignments/${id}/reassign`, { assignee_handle: assigneeHandle }),
  history: (id) => api.get(`/workers/assignments/${id}/history`),
};

export const photoCatalogueAPI = {
  analyse: (files, language, description = "", provider = "openai") => {
    const form = new FormData();
    files.forEach((file) => form.append("files", file));
    form.append("language", language);
    form.append("description", description);
    form.append("provider", provider);
    form.append("consent", "true");
    return api.post("/photo-catalogue/analyse", form, { timeout: 60000, headers: { "Content-Type": "multipart/form-data" } });
  },
};

export const offeringsAPI = {
  /** My offerings, including hidden and unavailable ones. */
  mine: (params) => api.get("/offerings/mine", params ? { params } : undefined),
  /** What a person shows the network. Public; visible rows only. */
  of: (handle) => api.get(`/offerings/of/${encodeURIComponent(handle)}`),
  publicItem: (handle, kind, id) => api.get(`/offerings/of/${encodeURIComponent(handle)}/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`),
  /** Create goods, a service or a tool. No business profile needed. */
  create: (body) => api.post("/offerings", body),
  /** Edit my offering. Only the fields you send change. */
  update: (kind, id, body) => api.patch(`/offerings/${kind}/${id}`, body),
  /** pause | resume | archive. Archive cannot be undone. */
  setStatus: (kind, id, action) => api.post(`/offerings/${kind}/${id}/status`, { action }),
  /** 0082: suggested percentages per line of business, with the published ceilings. */
  terms: () => api.get("/offerings/terms/suggestions"),
};

// ── Receipts: a vendor's own payment attempts (v2.15, Track 1) ─────────────
// Read-only. Money state comes from the PSP's verified callback, never from this
// call; a receipt number exists only once the provider confirmed it.
export const receiptsAPI = {
  list: (status) => api.get("/payments/intents", { params: noEmpty({ status }) }),
  one: (id) => api.get(`/payments/intents/${id}`),
};

// ── Invoicing (Kenya tax invoices) ─────────────────────────────────────────
// The document engine from the KRA invoicing brief: a tax profile, gapless
// serials, credit notes that name their originals. Print/share is the page's
// job; nothing here claims fiscalisation that has not happened.
export const invoicingAPI = {
  profile: () => api.get("/invoicing/profile"),
  saveProfile: (data) => api.put("/invoicing/profile", data),
  prefill: (movementId) => api.get("/invoicing/prefill", { params: { movement_id: movementId } }),
  create: (data) => api.post("/invoicing/invoices", data),
  list: (params) => api.get("/invoicing/invoices", { params: noEmpty(params) }),
  get: (id) => api.get(`/invoicing/invoices/${id}`),
  update: (id, data) => api.patch(`/invoicing/invoices/${id}`, data),
  issue: (id) => api.post(`/invoicing/invoices/${id}/issue`),
  void: (id) => api.post(`/invoicing/invoices/${id}/void`),
  credit: (id, data) => api.post(`/invoicing/invoices/${id}/credit`, data),
  /** Public: whether this seller sends tax-ready invoices (never the PIN). */
  sellerBadge: (vendorId) => api.get(`/invoicing/sellers/${vendorId}`),
};

// ── Subscription billing (v2.15, Track 2) ──────────────────────────────────
// Separate from transaction payments on purpose: this charges for access to the
// platform, not for goods. Every response carries `billing.live`.
export const billingAPI = {
  me: () => api.get("/billing/me"),
  subscribe: (plan_tier, billing_period = "monthly") =>
    api.post("/billing/subscribe", { plan_tier, billing_period }),
  cancel: (immediate = false) => api.post("/billing/cancel", { immediate }),
  /** Mock provider only; refuses to run once a real provider is configured. */
  simulatePayment: (invoiceId) => api.post(`/billing/invoices/${invoiceId}/simulate`),
};

// ── Membership (free for now) ──────────────────────────────────────────────
export const membershipAPI = {
  categories: () => api.get("/membership/categories"),
  me: () => api.get("/membership/me"),
  update: (data) => api.put("/membership/me", data),
  requestVerification: () => api.post("/membership/me/verification"),
  events: () => api.get("/membership/me/events"),
  directory: (params) => api.get("/membership/directory", { params: noEmpty(params) }),
};

// ── Calendar: my week, plans, services, hours and appointments ─────────────
export const scheduleAPI = {
  week: (start) => api.get("/schedule/week", { params: noEmpty({ start }) }),
  addEntry: (data) => api.post("/schedule/entries", data),
  updateEntry: (id, data) => api.patch(`/schedule/entries/${id}`, data),
  deleteEntry: (id) => api.delete(`/schedule/entries/${id}`),
  services: () => api.get("/schedule/services"),
  addService: (data) => api.post("/schedule/services", data),
  updateService: (id, data) => api.patch(`/schedule/services/${id}`, data),
  availability: () => api.get("/schedule/availability"),
  setAvailability: (windows) => api.put("/schedule/availability", windows),
  vendorServices: (vendorId) => api.get(`/schedule/vendors/${vendorId}/services`),
  slots: (vendorId, serviceId, day) =>
    api.get(`/schedule/vendors/${vendorId}/slots`, { params: { service_id: serviceId, day } }),
  book: (data) => api.post("/schedule/appointments", data),
  appointments: (role) => api.get("/schedule/appointments", { params: { role } }),
  setAppointmentStatus: (id, status) => api.post(`/schedule/appointments/${id}/status`, { status }),
};

// ── Group logistics (free for now) ─────────────────────────────────────────
export const logisticsAPI = {
  providers: () => api.get("/logistics/providers"),
  openOrders: () => api.get("/logistics/orders/open"),
  mine: () => api.get("/logistics/orders/mine"),
  create: (data) => api.post("/logistics/orders", data),
  get: (id) => api.get(`/logistics/orders/${id}`),
  join: (id, quantity_note) => api.post(`/logistics/orders/${id}/join`, { quantity_note: quantity_note || null }),
  leave: (id) => api.post(`/logistics/orders/${id}/leave`),
  route: (id, data) => api.post(`/logistics/orders/${id}/route`, data),
  schedule: (id, data) => api.post(`/logistics/orders/${id}/schedule`, data),
  status: (id, status, note) => api.post(`/logistics/orders/${id}/status`, { status, note: note || null }),
};

// ── Fees (schedule is public; nothing is charged while free) ───────────────
export const feesAPI = {
  schedule: () => api.get("/fees/schedule"),
};

export const accountAPI = {
  /** Everything this account put into the network, as one JSON document. */
  export: () => api.get("/vendors/me/export"),
  /** Irreversible: anonymises the identity, keeps the trade record. */
  close: (confirmation, reason) => api.post("/vendors/me/close", { confirmation, reason }),
};

// ── Social layer (Caesar) ──────────────────────────────────────────────────
/**
 * The community surfaces, over the same session as everything else.
 *
 * A Brief login reaches every one of these: the backend provisions a social
 * identity for a vendor on first use, and will equally issue a standalone
 * social account for someone with no business at all. Nothing here requires a
 * vendor row — that is the deliberate design, so a reader who only wants to
 * talk is not asked to open a shop first.
 */
export const socialAPI = {
  /** Who the session is inside the community, and whether a shop is attached. */
  me: () => api.get("/social/me"),
  feed: (params) => api.get("/social/feed", { params: noEmpty(params) }),
  circles: () => api.get("/social/circles"),
  followCircle: (id) => api.post(`/social/circles/${id}/follow`),
  unfollowCircle: (id) => api.delete(`/social/circles/${id}/follow`),
  post: (data) => api.post("/social/posts", data),
  removePost: (id) => api.delete(`/social/posts/${id}`),
  react: (id, value) => api.post(`/social/posts/${id}/reactions`, { value }),
  withdrawReaction: (id) => api.delete(`/social/posts/${id}/reactions`),
  report: (id, reason, detail) => api.post(`/social/posts/${id}/reports`, { reason, detail }),
  reports: () => api.get("/social/reports"),
  blocks: (params) => api.get("/social/blocks", { params: noEmpty(params) }),
  block: (targetId, kind = "block") => api.post("/social/blocks", { target_id: targetId, kind }),
  unblock: (targetId, kind = "block") => api.delete(`/social/blocks/${targetId}`, { params: { kind } }),
};

// ── Business statuses (v3.7) ──────────────────────────────────────────────
/**
 * A shop's daily broadcast: an offer, a reminder, a pinned price, merch.
 *
 * Reading is open — the row and a shop's own statuses need no account, and a
 * customer with no account is counted by the device key the till-code review
 * already uses. Everything that writes needs a member, except the two reach
 * calls a customer makes (`seen`, `tapped`), which carry that key instead.
 *
 * A status ends when the seller asked it to (24 hours, 3 days, 7 days) unless
 * it is pinned to the shop's page. A price is stated in the shop's own
 * currency and is never converted.
 */
export const statusesAPI = {
  /** Followed shops first, then the shops near the point given. */
  feed: (params) => api.get("/statuses/feed", { params: noEmpty(params) }),
  /** What a shop's page shows: what is live, and what it has pinned. */
  shop: (handle) => api.get(`/statuses/shop/${encodeURIComponent(handle)}`),
  mine: () => api.get("/statuses/mine"),
  radar: () => api.get("/statuses/radar"),
  suggestions: () => api.get("/statuses/suggestions"),
  following: () => api.get("/statuses/following"),
  post: (data) => api.post("/statuses", data),
  remove: (id) => api.delete(`/statuses/${id}`),
  /** Pin a status to the shop's page, or take the pin off. */
  pin: (id, pinned) => api.post(`/statuses/${id}/pin`, { pinned }),
  /** Stamp a status out of stock, or say it is back. The stamp is never a delete. */
  stock: (id, inStock) => api.post(`/statuses/${id}/stock`, { in_stock: inStock }),
  view: (id) => api.post(`/statuses/${id}/view`),
  tap: (id) => api.post(`/statuses/${id}/tap`),
  /** A customer with no account viewed it. Counted by device, never by name. */
  seen: (id) => api.post(`/statuses/${id}/seen`, null, customerHeaders()),
  tapped: (id) => api.post(`/statuses/${id}/tapped`, null, customerHeaders()),
  viewers: (id) => api.get(`/statuses/${id}/viewers`),
  followState: (vendorId) => api.get(`/statuses/follow/${vendorId}`),
  follow: (vendorId) => api.post(`/statuses/follow/${vendorId}`),
  unfollow: (vendorId) => api.delete(`/statuses/follow/${vendorId}`),
};

// ── Reviews of a shop ─────────────────────────────────────────────────────
/**
 * Any member may review any shop except their own, and anyone may read the
 * reviews. A shop whose published reviews average five stars is listed first
 * in Explore and Soko: position, never a fee.
 *
 * The till-code customer review of a checked shop stays where it is, on
 * MarketTrust (`trustAPI`); it is counted in the same rating and is shown
 * here beside the member reviews.
 */
export const shopReviewsAPI = {
  read: (shopId) => api.get(`/shop-reviews/${shopId}`),
  byHandle: (handle) => api.get(`/shop-reviews/by-handle/${encodeURIComponent(handle)}`),
  write: (shopId, data) => api.post(`/shop-reviews/${shopId}`, data),
  edit: (shopId, data) => api.put(`/shop-reviews/${shopId}`, data),
  remove: (shopId) => api.delete(`/shop-reviews/${shopId}`),
};

// ── Caesar the guide ───────────────────────────────────────────────────────
/**
 * Suggestions, the shelf map, and the demand signal.
 *
 * Every read here is deterministic server-side: a suggestion always traces to a
 * live shelf row or to the declared shelf map, and `basis` says which. Nothing
 * in this client decides what to suggest — it asks and renders.
 */
export const guideAPI = {
  suggest: (q, params) => api.get("/guide/suggest", { params: noEmpty({ q, ...params }) }),
  parse: (q) => api.get("/guide/parse", { params: { q } }),
  next: (from) => api.get("/guide/next", { params: { from } }),
  demand: (params) => api.get("/guide/demand", { params: noEmpty(params) }),
  shelves: () => api.get("/guide/shelves"),
  /** Fire-and-forget: a search happened. Never awaited by the UI. */
  searched: (data) => api.post("/guide/searched", data),
  /** Fire-and-forget: a shelf was opened. */
  visited: (shelf) => api.post("/guide/visited", { shelf }),
};

// ── Caesar Park ────────────────────────────────────────────────────────────
/**
 * Bounded places with a gate. `bounded_by`, `entry_rule` and `rules` come back
 * on the listing, so the screen can show the boundary before anybody knocks.
 */
export const parksAPI = {
  list: (params) => api.get("/parks", { params: noEmpty(params) }),
  get: (slug) => api.get(`/parks/${slug}`),
  create: (data) => api.post("/parks", data),
  join: (slug, leash = "off") => api.post(`/parks/${slug}/join`, null, { params: { leash } }),
  leave: (slug) => api.post(`/parks/${slug}/leave`),
  setLeash: (slug, leash) => api.patch(`/parks/${slug}/leash`, { leash }),
  linkCircle: (slug, circleId, offLeash = false) =>
    api.post(`/parks/${slug}/circles`, null, { params: { circle_id: circleId, off_leash: offLeash } }),
  feed: (slug, params) => api.get(`/parks/${slug}/feed`, { params: noEmpty(params) }),
  post: (slug, body, lang = "en") => api.post(`/parks/${slug}/posts`, { body, lang }),
};

// ── Wasta Editions ─────────────────────────────────────────────────────────
// A publishing engine for the whole ecosystem. An edition is a presentation
// layer attached to a record that already exists — an event, a co-buy, a
// seller, a service, a group — so its facts are read live and never retyped.
//
// The first five are public: the feed, the template catalogue, any published
// edition and its two counters work for a stranger with no account, because an
// edition is a link people share in WhatsApp. The rest are the publisher's.
export const editionsAPI = {
  feed: (params = {}) => api.get("/editions", { params: noEmpty(params) }),
  templates: () => api.get("/editions/templates"),
  read: (slug) => api.get(`/editions/${encodeURIComponent(slug)}`),
  open: (slug) => api.post(`/editions/${encodeURIComponent(slug)}/open`),
  tap: (slug) => api.post(`/editions/${encodeURIComponent(slug)}/tap`),
  mine: () => api.get("/editions/mine"),
  subjects: () => api.get("/editions/subjects"),
  create: (body) => api.post("/editions", body),
  update: (id, body) => api.patch(`/editions/${encodeURIComponent(id)}`, body),
  publish: (id) => api.post(`/editions/${encodeURIComponent(id)}/publish`),
  unpublish: (id) => api.post(`/editions/${encodeURIComponent(id)}/unpublish`),
  remove: (id) => api.delete(`/editions/${encodeURIComponent(id)}`),
  /** One file for one slide. The answer says whether it is image, audio or video. */
  uploadMedia: (file) => {
    const form = new FormData();
    form.append("file", file);
    return api.post("/editions/media", form, { headers: { "Content-Type": "multipart/form-data" } });
  },
};

// Wasta Magazine uses the same authenticated axios client and the same media
// uploader as Editions. Its routes are a presentation/editorial layer over the
// same records, not a second set of credentials or content APIs.
export const magazineAPI = {
  feed: (params = {}) => api.get("/magazine", { params: noEmpty(params) }),
  departments: () => api.get("/magazine/departments"),
  read: (slug) => api.get(`/magazine/${encodeURIComponent(slug)}`),
  create: (body) => api.post("/magazine", body),
  update: (id, body) => api.patch(`/magazine/${encodeURIComponent(id)}`, body),
  mine: () => api.get("/magazine/mine"),
  submit: (id) => api.post(`/magazine/${encodeURIComponent(id)}/submit`),
  publish: (id) => api.post(`/magazine/${encodeURIComponent(id)}/publish`),
  unpublish: (id) => api.post(`/magazine/${encodeURIComponent(id)}/unpublish`),
  remove: (id) => api.delete(`/magazine/${encodeURIComponent(id)}`),
  like: (slug) => api.post(`/magazine/${encodeURIComponent(slug)}/like`),
  bookmark: (slug) => api.post(`/magazine/${encodeURIComponent(slug)}/bookmark`),
  comment: (slug, body) => api.post(`/magazine/${encodeURIComponent(slug)}/comments`, { body }),
  comics: () => api.get("/magazine/comics"),
  comic: (id) => api.get(`/magazine/comics/${encodeURIComponent(id)}`),
  createComic: (body) => api.post("/magazine/comics", body),
  updateComic: (id, body) => api.patch(`/magazine/comics/${encodeURIComponent(id)}`, body),
  reorderComic: (id, episode_ids) => api.post(`/magazine/comics/${encodeURIComponent(id)}/reorder`, { episode_ids }),
  createEpisode: (id, body) => api.post(`/magazine/comics/${encodeURIComponent(id)}/episodes`, body),
  creators: (params = {}) => api.get("/magazine/creators", { params: noEmpty(params) }),
  following: () => api.get("/magazine/creators/following"),
  bookmarks: () => api.get("/magazine/bookmarks"),
  report: (slug, body) => api.post(`/magazine/${encodeURIComponent(slug)}/report`, body),
  creator: (handle) => api.get(`/magazine/creators/${encodeURIComponent(handle)}`),
  updateCreator: (body) => api.put("/magazine/creators/me", body),
  follow: (handle) => api.post(`/magazine/creators/${encodeURIComponent(handle)}/follow`),
  queue: () => api.get("/magazine/editorial/queue"),
  myRole: () => api.get("/magazine/editorial/roles/me"),
  grantRole: (body) => api.post("/magazine/editorial/roles", body),
  review: (id, body) => api.post(`/magazine/editorial/${encodeURIComponent(id)}/review`, body),
  feature: (id, featured = true) => api.post(`/magazine/editorial/${encodeURIComponent(id)}/feature`, { featured }),
  takedown: (id, note = "") => api.post(`/magazine/editorial/${encodeURIComponent(id)}/takedown`, null, { params: noEmpty({ note }) }),
  revisions: (id) => api.get(`/magazine/editorial/${encodeURIComponent(id)}/revisions`),
  reports: () => api.get("/magazine/editorial/reports"),
  resolveReport: (id, body) => api.post(`/magazine/editorial/reports/${encodeURIComponent(id)}/resolve`, body),
};

export default api;

// ── MarketTrust: shops, till codes, reviews, points (Kenya · Ethiopia · Uganda) ──
// Points are rewards, not money. Public reads and customer reviews need no login.
// Customer calls carry a device key instead (see lib/customerKey.js).

export const trustAPI = {
  branches: (params) => api.get("/trust/public/branches", { params: noEmpty(params) }),
  branch: (id) => api.get(`/trust/public/branches/${id}`),
  reviews: (id) => api.get(`/trust/public/branches/${id}/reviews`),
  customerReview: (id, body) => api.post(`/trust/customer/branches/${id}/reviews`, body, customerHeaders()),
  customerReviews: () => api.get("/trust/customer/reviews", customerHeaders()),
  customerProfile: (display_name) => api.put("/trust/customer/profile", { display_name }, customerHeaders()),
  mine: () => api.get("/trust/branches/mine"),
  addBranch: (data) => api.post("/trust/branches", data),
  issueToken: (id, data) => api.post(`/trust/branches/${id}/tokens`, data),
  setDelivery: (id, data) => api.put(`/trust/branches/${id}/delivery`, data),
  review: (id, data) => api.post(`/trust/branches/${id}/reviews`, data),
  points: () => api.get("/trust/points"),
  services: () => api.get("/trust/services"),
  redeem: (data, idempotencyKey) =>
    api.post("/trust/points/redeem", data, { headers: { "Idempotency-Key": idempotencyKey } }),
  pendingBranches: () => api.get("/trust/admin/branches", { params: { status: "pending" } }),
  verify: (id, data) => api.post(`/trust/admin/branches/${id}/verifications`, data),
  flaggedReviews: () => api.get("/trust/admin/reviews/flagged"),
  moderateReview: (id, data) => api.post(`/trust/admin/reviews/${id}/moderation`, data),
};

// ── Identity: why you joined, what you can do, and who has checked it ──────
// The account is a person. Capabilities are changeable; claims of institution
// or licence are only marked verified by a check, never by the account itself.
export const identityAPI = {
  me: () => api.get("/identity/me"),
  save: (body) => api.put("/identity/me", body), // { intent, capabilities, contact }
  claimAffiliation: (body) => api.post("/identity/affiliations", body),
  confirmAffiliation: (id, code) => api.post(`/identity/affiliations/${id}/confirm`, { code }),
  claimLicence: (body) => api.post("/identity/licences", body),
  // Operator side: the queue of claims waiting for a person to check them.
  opsClaims: () => api.get("/identity/ops/claims"),
  opsVerifyAffiliation: (id, body) => api.post(`/identity/ops/affiliations/${id}/verify`, body || {}),
  opsVerifyLicence: (id, body) => api.post(`/identity/ops/licences/${id}/verify`, body || {}),
  opsReject: (kind, id, reason) => api.post(`/identity/ops/${kind}/${id}/reject`, { reason }),
};

/** Service directory: one card per provider, not one per service. */
export const serviceProviderAPI = {
  list: (params) => api.get("/service-providers", { params: noEmpty(params) }),
};

// ── Home office: a solo profile first, then team members by link or invite ──
// Nobody is added without agreeing. Links are single-use and expire in seven days.
export const officeAPI = {
  mine: () => api.get("/office/offices/mine"),
  create: (body) => api.post("/office/offices", body),
  detail: (id) => api.get(`/office/offices/${id}`),
  inviteAccount: (id, body) => api.post(`/office/offices/${id}/invites/account`, body),
  inviteLink: (id, body) => api.post(`/office/offices/${id}/invites/link`, body),
  respond: (id, accept) => api.post(`/office/offices/${id}/invites/respond`, { accept }),
  removeMember: (id, memberId) => api.delete(`/office/offices/${id}/members/${memberId}`),
  addEvent: (id, body) => api.post(`/office/offices/${id}/events`, body),
  calendar: (id) => api.get(`/office/offices/${id}/calendar.ics`, { responseType: "blob" }),
  setVisibility: (id, visibility) => api.patch(`/office/offices/${id}/visibility`, { visibility }),
  publicProfile: (id) => api.get(`/office/public/offices/${id}`),
  acceptLink: (body) => api.post("/office/links/accept", body),
  saved: (id, scope = "all") => api.get(`/office/offices/${id}/saved`, { params: { scope } }),
  saveItem: (id, body) => api.post(`/office/offices/${id}/saved`, body),
  updateSaved: (id, itemId, body) => api.patch(`/office/offices/${id}/saved/${itemId}`, body),
  deleteSaved: (id, itemId) => api.delete(`/office/offices/${id}/saved/${itemId}`),
  publicSaved: (id) => api.get(`/office/public/offices/${id}/saved`),
};

/** Event hub (Phase 8): meeting point, host gallery, host–attendee messages. Behind EVENT_HUB_ENABLED. */
export const eventHubAPI = {
  getMeetingPoint: (eventId) => api.get(`/event-hub/events/${eventId}/meeting-point`),
  setMeetingPoint: (eventId, body) => api.put(`/event-hub/events/${eventId}/meeting-point`, body),
  gallery: (eventId) => api.get(`/event-hub/events/${eventId}/gallery`),
  addPhoto: (eventId, file, caption) => {
    const form = new FormData();
    form.append("file", file);
    if (caption) form.append("caption", caption);
    return api.post(`/event-hub/events/${eventId}/gallery`, form, { headers: { "Content-Type": "multipart/form-data" } });
  },
  hostGallery: (hostId) => api.get(`/event-hub/hosts/${hostId}/gallery`),
  editPhotoCaption: (eventId, photoId, caption) =>
    api.patch(`/event-hub/events/${eventId}/gallery/${photoId}`, { caption }),
  deletePhoto: (eventId, photoId) => api.delete(`/event-hub/events/${eventId}/gallery/${photoId}`),
  messages: (eventId) => api.get(`/event-hub/events/${eventId}/messages`),
  sendMessage: (eventId, body) => api.post(`/event-hub/events/${eventId}/messages`, { body }),
};

/** Fluid Teams (Phase 7): partner teams and the noticeboard. Behind FLUID_TEAMS_ENABLED on the backend. */
export const teamsAPI = {
  listPartners: (officeId) => api.get(`/office/partners/offices/${officeId}`),
  invitePartner: (officeId, partnerOfficeId) =>
    api.post("/office/partners/invites", { office_id: officeId, partner_office_id: partnerOfficeId }),
  answerPartner: (linkId, accept) => api.post(`/office/partners/${linkId}/answer`, { accept }),
  endPartner: (linkId) => api.delete(`/office/partners/${linkId}`),
  notices: (officeId) => api.get(`/office/notices/offices/${officeId}`),
  postNotice: (officeId, body) => api.post(`/office/notices/offices/${officeId}`, body),
  editNotice: (officeId, noticeId, body) => api.patch(`/office/notices/offices/${officeId}/${noticeId}`, body),
  deleteNotice: (officeId, noticeId) => api.delete(`/office/notices/offices/${officeId}/${noticeId}`),
};

/** Licences and credentials (Phase 4). Behind CREDENTIALS_ENABLED on the backend. */
export const credentialsAPI = {
  mine: () => api.get("/credentials"),
  add: (body) => api.post("/credentials", body),
  remove: (id) => api.delete(`/credentials/${id}`),
  forMember: (handle) => api.get(`/credentials/of/${handle}`),
  opsQueue: () => api.get("/ops/credentials"),
  verify: (id) => api.post(`/ops/credentials/${id}/verify`),
  reject: (id, reason) => api.post(`/ops/credentials/${id}/reject`, { reason }),
};

/** Professional profile card (Phase 5). Behind PROFESSIONAL_PROFILE_ENABLED on the backend. */
export const profileHandleAPI = { change: (new_handle) => api.patch("/profile/handle", { new_handle }) };

export const businessPagesAPI = {
  discover: (params = {}) => api.get("/business-pages/discover", { params: noEmpty(params) }),
  list: () => api.get("/business-pages/me/pages"),
  create: (body) => api.post("/business-pages/me/pages", body),
  get: (id) => api.get(`/business-pages/me/pages/${encodeURIComponent(id)}`),
  /** The page as a stranger sees it, for its owner — at any status, so a draft can be previewed. */
  myCard: (id) => api.get(`/business-pages/me/pages/${encodeURIComponent(id)}/card`),
  update: (id, body) => api.put(`/business-pages/me/pages/${encodeURIComponent(id)}`, body),
  remove: (id) => api.delete(`/business-pages/me/pages/${encodeURIComponent(id)}`),
  setPrimary: (id) => api.post(`/business-pages/me/pages/${encodeURIComponent(id)}/primary`),
  offerings: (id) => api.get(`/business-pages/me/pages/${encodeURIComponent(id)}/offerings`),
  createOffering: (id, body) => api.post(`/business-pages/me/pages/${encodeURIComponent(id)}/offerings`, body),
  updateOffering: (id, offeringId, body) => api.put(`/business-pages/me/pages/${encodeURIComponent(id)}/offerings/${encodeURIComponent(offeringId)}`, body),
  removeOffering: (id, offeringId) => api.delete(`/business-pages/me/pages/${encodeURIComponent(id)}/offerings/${encodeURIComponent(offeringId)}`),
};

export const professionalAPI = {
  card: (handle) => api.get(`/professional/${handle}`),
  // The public Page: no sign-in. Verified registrations only. `params` is where
  // the visitor is looking from (lat, lng, radius_km) so the page can say how
  // far away it is; it never changes what the page shows.
  page: (handle, params) => api.get(`/professional/page/${encodeURIComponent(handle)}`, { params: noEmpty(params || {}) }),
  // The owner's Page settings (signed in). Only the owner can read or write their own.
  myPage: () => api.get("/professional/me/page"),
  savePage: (body) => api.put("/professional/me/page", body),
};

// ── Ecosystem integrations (P4). Routes return 404 while INTEGRATIONS_ENABLED is off. ──
export const integrationsAPI = {
  facts: () => api.get("/integrations/facts"),
  record: (body) => api.post("/integrations/facts", body),
  links: () => api.get("/integrations/links"),
};

// ── Post-trade ratings (Phase 7, PR 102). Routes return 404 while the gate is off. ──
export const postTradeRatingAPI = {
  status: (subject_kind, subject_id) =>
    api.get("/post-trade-ratings/status", { params: { subject_kind, subject_id } }),
  record: (body) => api.post("/post-trade-ratings", body),
};

// ── 0066: Work-From-Home corridor tasks ─────────────────────────────────────
// Peer-to-peer M-Pesa payouts with a 5–8% platform fee ledger. The platform
// holds no money; `signal_note` on every row says what the proof does not prove.
// ── 0071: referral engine ───────────────────────────────────────────────────
// A code is an introduction, not a purchase. `claim` attaches the invitation
// and leaves it pending until the receipt engine qualifies it.
export const referralAPI = {
  campaigns: (region) => api.get("/referrals/campaigns", { params: noEmpty({ region }) }),
  overview: () => api.get("/referrals/me"),
  publicCode: (code) => api.get(`/referrals/public/codes/${encodeURIComponent(code)}`),
  createCampaign: (body) => api.post("/referrals/campaigns", body),
  setStatus: (id, status) => api.post(`/referrals/campaigns/${id}/status`, { status }),
  link: (id) => api.post(`/referrals/campaigns/${id}/link`),
  claim: (code) => api.post("/referrals/claim", { code }),
  markPaid: (id, note) => api.post(`/referrals/${id}/paid`, { note }),

  // AFFILIATES — anyone may join; the share is a slice of Wasta's own fee,
  // capped below 50% on the server. No wallet: a balance is a sum of rows.
  affiliate: () => api.get("/referrals/affiliate/me"),
  joinAffiliate: (body = {}) => api.post("/referrals/affiliate/join", body),
  leaveAffiliate: () => api.delete("/referrals/affiliate/me"),
  attributeAffiliate: (code) => api.post("/referrals/affiliate/attribute", { code }),
  affiliateEarningPaid: (id, reference) =>
    api.post(`/referrals/affiliate/earnings/${encodeURIComponent(id)}/paid`, { reference }),
};

export const corridorTaskAPI = {
  inbox: (days = 7) => api.get("/tasks/inbox", { params: { days } }),
  board: ({ region_slug, town, days = 7 } = {}) =>
    api.get("/tasks/board", { params: { ...(region_slug ? { region_slug } : {}), ...(town ? { town } : {}), days } }),
  mine: () => api.get("/tasks/mine"),
  create: (body) => api.post("/tasks", body),
  claim: (id) => api.post(`/tasks/${id}/claim`),
  submitProof: (id, body) => api.post(`/tasks/${id}/proof`, body),
  approve: (id) => api.post(`/tasks/${id}/approve`),
  dispute: (id, note) => api.post(`/tasks/${id}/dispute`, { note }),
  withdraw: (id) => api.post(`/tasks/${id}/withdraw`),
};

// ── 0067: recurring hustle routines ─────────────────────────────────────────
// A routine publishes an ordinary local activity when its lead window opens.
export const recurringRoutineAPI = {
  mine: () => api.get("/routines"),
  create: (body) => api.post("/routines", body),
  update: (id, body) => api.patch(`/routines/${id}`, body),
  remove: (id) => api.delete(`/routines/${id}`),
  publish: (id) => api.post(`/routines/${id}/publish`),
  markShared: (instanceId) => api.post(`/routines/instances/${instanceId}/shared`),
};

// ── 0068: social seller trust signals ───────────────────────────────────────
// Bio-link matches, stock-in-hand photos and delivery reports are signals.
// None of them awards standing credit; every payload carries its own caveat.
export const socialTrustAPI = {
  publicCard: (handle) => api.get(`/social-trust/public/${encodeURIComponent(String(handle).replace(/^@/, ""))}`),
  me: () => api.get("/social-trust/me"),
  saveLinks: (links) => api.put("/social-trust/links", { links }),
  verifyBio: (platform) => api.post("/social-trust/verify-bio", { platform }),
  challenge: () => api.get("/social-trust/challenge"),
  publishStockProof: (body) => api.post("/social-trust/stock-proof", body),
  deliveryReports: () => api.get("/social-trust/delivery-reports"),
  reportDelivery: (body) => api.post("/social-trust/delivery-reports", body),
  resolveDelivery: (id, note) => api.post(`/social-trust/delivery-reports/${id}/resolve`, { note }),
};

// ── 0078: the street engine ─────────────────────────────────────────────────
// The calendar is a deterministic weekday/season rule; tables are expiring
// introductions. A handoff URL is only returned after joining, and Brief never
// sends the message or holds a payment.
export const streetAPI = {
  now: () => api.get("/street/now"),
  calendar: () => api.get("/street/calendar"),
  guide: () => api.get("/street/guide"),
  /** Free OSM anchors around the saved H3 pin; cached server-side. */
  context: (params = {}) => api.get("/street/context", { params: noEmpty(params) }),
  lobbies: (params = {}) => api.get("/street/lobbies", { params: noEmpty(params) }),
  mine: () => api.get("/street/lobbies/mine"),
  create: (body) => api.post("/street/lobbies", body),
  join: (id) => api.post(`/street/lobbies/${id}/join`),
  leave: (id) => api.delete(`/street/lobbies/${id}/membership`),
  close: (id) => api.post(`/street/lobbies/${id}/close`),
};

// ── 0069: live corridor price index ─────────────────────────────────────────
// Public read: a 45-day interquartile range from confirmed local trades. The
// endpoint is allowed to answer `{ available: false }`; callers must stay
// silent rather than invent a number.
export const corridorAPI = {
  priceHint: (regionSlug, { category, town } = {}) =>
    api.get(`/corridors/${regionSlug}/price-hint`, {
      params: { category, ...(town ? { town } : {}) },
    }),
  // The corridor delivery ETA: the next run taking orders that serves this
  // corridor ("arrives via the Friday run"). Allowed to answer
  // `{ available: false }`; callers stay silent rather than promise a date.
  nextRun: (regionSlug) => api.get(`/corridors/${regionSlug}/next-run`),
};


// ── 0082: hiring — free to apply, money only on a confirmed hire ────────────
// The applicant never pays. There is no endpoint here that takes their money,
// and the payloads say so (`free_to_apply`), because a promise a client can drop
// is not a promise.
export const hiringAPI = {
  /** Open broadcasts. Public: a job is readable before anyone signs up. */
  board: (params) => api.get("/hiring/board", { params: noEmpty(params) }),
  broadcast: (id) => api.get(`/hiring/broadcasts/${id}`),
  /** Post a job. Free for a direct employer; an intermediary is a paid poster. */
  post: (body) => api.post("/hiring/broadcasts", body),
  /** Apply. `via` is the broadcaster's code; the first touch wins. */
  apply: (id, body) => api.post(`/hiring/broadcasts/${id}/apply`, body),
  shortlist: (applicationId) => api.post(`/hiring/applications/${applicationId}/status`, { status: "shortlisted" }),
  reject: (applicationId) => api.post(`/hiring/applications/${applicationId}/status`, { status: "rejected" }),
  /** Mark as hired. Numbers accrue; nobody is paid until a second signal. */
  hire: (applicationId) => api.post(`/hiring/applications/${applicationId}/status`, { status: "hired" }),
  /** The employer's confirmation: the accrued claims become payable. */
  confirm: (applicationId) => api.post(`/hiring/applications/${applicationId}/confirm`),
  /** The hiree's start check-in: also makes the claims payable. */
  checkin: (applicationId) => api.post(`/hiring/applications/${applicationId}/checkin`),
  /** Record a DIRECT payment. Brief never sends this money. */
  settle: (claimId, payment_reference) => api.post(`/hiring/claims/${claimId}/settle`, { payment_reference }),
  voidClaim: (claimId, reason) => api.post(`/hiring/claims/${claimId}/void`, { reason }),
  mine: () => api.get("/hiring/mine"),
  /** What a full day of price work pays in this town today, published first. */
  rewardsToday: (town) => api.get("/hiring/rewards/today", { params: noEmpty({ town }) }),
  assessDay: (body) => api.post("/hiring/rewards", body),
  markRewardPaid: (id, payment_reference) => api.post(`/hiring/rewards/${id}/paid`, { payment_reference }),
  myRewards: () => api.get("/hiring/rewards/mine"),
};

// ── 0082: price claims and the savings figure ───────────────────────────────
// Anyone may advertise a price they can see; the business always answers. A
// saving needs five confirmed samples before it is published at all.
export const priceClaimsAPI = {
  /** Where the same item is cheaper nearby. Public. Answers `items: []` honestly. */
  savings: (params) => api.get("/price-claims/savings", { params: noEmpty(params) }),
  /** Report a price. source: customer | employee | rival | owner. */
  report: (body) => api.post("/price-claims", body),
  reply: (id, body) => api.post(`/price-claims/${id}/reply`, { body }),
  correct: (id, price_kes) => api.post(`/price-claims/${id}/correct`, { price_kes }),
  dispute: (id, reason) => api.post(`/price-claims/${id}/dispute`, { reason }),
};

// ── 0082: template packs — a choice of business type, never a blank form ────
export const templatePacksAPI = {
  list: (params) => api.get("/template-packs", { params: noEmpty(params) }),
  one: (key) => api.get(`/template-packs/${key}`),
  /** Creates the DRAFT the pack describes. Publishes nothing. */
  start: (key) => api.post(`/template-packs/${key}/start`),
};


// ── 0083: merit — a published record of what a business did ─────────────────
// No endpoint here charges, lends, pays out or sells a score. The report is
// exported by the business itself; Brief sends it to nobody.
export const meritAPI = {
  /** A page's trust card. Public: a claim nobody can check is a boast. */
  card: (handle) => api.get(`/merit/public/${handle}`),
  ticker: (handle, days = 30) => api.get(`/merit/public/${handle}/ticker`, { params: { days } }),
  endorsements: (handle) => api.get(`/merit/public/${handle}/endorsements`),
  leaderboard: () => api.get("/merit/public/leaderboard/records"),
  mine: () => api.get("/merit/me"),
  endorse: (handle, reason, context) => api.post("/merit/endorsements", { handle, reason, context }),
  withdraw: (id) => api.delete(`/merit/endorsements/${id}`),
  startMentorship: (handle, note) => api.post("/merit/mentorships", { handle, note }),
  mentorships: () => api.get("/merit/mentorships"),
  milestone: (id, milestone) => api.post(`/merit/mentorships/${id}/milestones`, { milestone }),
  concierge: () => api.get("/merit/concierge"),
  report: () => api.get("/merit/report"),
};

export const earningsAPI = {
  /** The caller's own opportunities & earnings. Counts and sums of stored rows — never estimates, never other people's data. */
  me: () => api.get("/earnings/me"),
};

// Seller-reported quotes. These are opportunities, not verified market prices.
export const marketOpportunitiesAPI = {
  list: (params = {}) => api.get("/market-opportunities", { params }),
  create: (body) => api.post("/market-opportunities", body),
  mine: (params = {}) => api.get("/market-opportunities/mine", { params }),
  metrics: () => api.get("/market-opportunities/metrics"),
  conversation: (roomId) => api.get(`/market-opportunities/conversations/${roomId}`),
  confirmSale: (roomId) => api.put(`/market-opportunities/conversations/${roomId}/sale`),
  withdrawSale: (roomId) => api.delete(`/market-opportunities/conversations/${roomId}/sale`),
  edit: (id, body) => api.put(`/market-opportunities/${id}`, body),
  renew: (id) => api.post(`/market-opportunities/${id}/renew`),
  status: (id, status) => api.put(`/market-opportunities/${id}/status`, { status }),
  enquiry: (id) => api.post(`/market-opportunities/${id}/enquiry`),
  close: (id) => api.delete(`/market-opportunities/${id}`),
};

export const creatorsAPI = {
  discover: (params) => api.get("/creators", { params: noEmpty(params) }),
};

export const campaignsAPI = {
  myInvitations: () => api.get("/campaigns/my-invitations"),
  invite: (id, handle) => api.post(`/campaigns/${encodeURIComponent(id)}/invitations`, { handle }),
  revise: (id, oid, body) => api.put(`/campaigns/${encodeURIComponent(id)}/offers/${encodeURIComponent(oid)}`, body),
  review: (id, oid, action, body) => api.post(`/campaigns/${encodeURIComponent(id)}/offers/${encodeURIComponent(oid)}/${action}`, body),
  browse: (offset = 0) => api.get("/campaigns", { params: { offset } }),
  myOffers: () => api.get("/campaigns/my-offers"),
  detail: (id) => api.get(`/campaigns/${encodeURIComponent(id)}`),
  create: (body) => api.post("/campaigns", body),
  offer: (id, body) => api.post(`/campaigns/${encodeURIComponent(id)}/offers`, body),
  close: (id) => api.post(`/campaigns/${encodeURIComponent(id)}/close`),
  action: (id, offerId, action) => api.post(`/campaigns/${encodeURIComponent(id)}/offers/${encodeURIComponent(offerId)}/${action}`),
};
