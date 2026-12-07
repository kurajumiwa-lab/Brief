import api from "@/lib/api";

const base = "/commercial";
const ref = (value) => encodeURIComponent(String(value ?? "").trim());

const noEmpty = (value) =>
  Object.fromEntries(Object.entries(value || {}).filter(([, v]) => v !== "" && v !== null && v !== undefined));

/**
 * Soko, the commercial network.
 *
 * The open list, one listing and a shared link are readable without an
 * account — the server answers them for a stranger, and the bearer token this
 * client attaches is simply ignored when there is none. Everything that writes
 * needs a member, and the server says so with a 401 the screen can turn into
 * a sign-in link.
 *
 * No endpoint here moves money. A price is a statement, and a licence records
 * what two people agreed.
 */
export const sokoAPI = {
  // ── reading ──
  browse: (params) => api.get(`${base}/listings`, { params: noEmpty(params) }),
  mine: () => api.get(`${base}/listings/mine`),
  detail: (idOrReference) => api.get(`${base}/listings/${ref(idOrReference)}`),
  openShare: (code) => api.get(`${base}/s/${ref(code)}`),
  track: (code) => api.get(`${base}/t/${ref(code)}`),
  intelligence: (params) => api.get(`${base}/intelligence`, { params: noEmpty(params) }),

  // ── the owner's desk ──
  create: (body) => api.post(`${base}/listings`, body),
  update: (idOrReference, body) => api.patch(`${base}/listings/${ref(idOrReference)}`, body),
  publish: (idOrReference) => api.post(`${base}/listings/${ref(idOrReference)}/publish`),
  pause: (idOrReference) => api.post(`${base}/listings/${ref(idOrReference)}/pause`),
  withdraw: (idOrReference) => api.post(`${base}/listings/${ref(idOrReference)}/withdraw`),
  soldOut: (idOrReference) => api.post(`${base}/listings/${ref(idOrReference)}/sold-out`),
  exportListing: (idOrReference) => api.get(`${base}/listings/${ref(idOrReference)}/export`, { responseType: "blob" }),
  exportAll: () => api.get(`${base}/export`, { responseType: "blob" }),

  // ── shares ──
  share: (idOrReference, body) => api.post(`${base}/listings/${ref(idOrReference)}/share`, body),
  withdrawShare: (code) => api.post(`${base}/shares/${ref(code)}/withdraw`),

  // ── enquiries ──
  enquire: (idOrReference, body) => api.post(`${base}/listings/${ref(idOrReference)}/enquiries`, body),
  myEnquiries: () => api.get(`${base}/enquiries/mine`),
  respond: (enquiryId, reply) => api.post(`${base}/enquiries/${ref(enquiryId)}/respond`, { reply }),
  convert: (enquiryId) => api.post(`${base}/enquiries/${ref(enquiryId)}/convert`),
  close: (enquiryId) => api.post(`${base}/enquiries/${ref(enquiryId)}/close`),

  // ── reports ──
  report: (idOrReference, body) => api.post(`${base}/listings/${ref(idOrReference)}/report`, body),

  // ── licences ──
  proposeLicence: (idOrReference, body) => api.post(`${base}/listings/${ref(idOrReference)}/licences`, body),
  myLicences: () => api.get(`${base}/licences/mine`),
  licence: (licenceId) => api.get(`${base}/licences/${ref(licenceId)}`),
  acceptLicence: (licenceId) => api.post(`${base}/licences/${ref(licenceId)}/accept`),
  declineLicence: (licenceId) => api.post(`${base}/licences/${ref(licenceId)}/decline`),
  withdrawProposal: (licenceId) => api.post(`${base}/licences/${ref(licenceId)}/withdraw-proposal`),
  requestWithdrawal: (licenceId) => api.post(`${base}/licences/${ref(licenceId)}/request-withdrawal`),
  confirmWithdrawal: (licenceId) => api.post(`${base}/licences/${ref(licenceId)}/confirm-withdrawal`),
  recordPayment: (licenceId, status, note = "") =>
    api.post(`${base}/licences/${ref(licenceId)}/payment`, { status, note }),
  recordResults: (licenceId, results) => api.post(`${base}/licences/${ref(licenceId)}/results`, { results }),
};

/**
 * Save a CSV the server sent as a blob, under the name the server gave it.
 * A download that silently does nothing is worse than an error message.
 */
export function saveCsv(response, fallbackName = "soko.csv") {
  const disposition = response?.headers?.["content-disposition"] || "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const url = URL.createObjectURL(response.data);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = match ? match[1] : fallbackName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
