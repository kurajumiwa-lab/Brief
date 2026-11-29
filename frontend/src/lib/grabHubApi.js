import api from "@/lib/api";
const base = "/grabhub/offers";
export const grabHubAPI = {
  offers: (view, area, offset) => api.get(base, { params: { view, area, offset } }),
  publish: (body) => api.post(base, body),
  share: (id) => api.post(`${base}/${id}/link`),
  retire: (id) => api.post(`${base}/${id}/retire-link`),
  publicCard: (code) => api.get(`/grabhub/public/${encodeURIComponent(code)}`),
  ledger: (id, offset) => api.get(`${base}/${id}/ledger`, { params: { offset } }),
  record: (id, body) => api.post(`${base}/${id}/results`, body),
  reverse: (id, rid, reason) => api.post(`${base}/${id}/results/${rid}/reverse`, { reason }),
  close: (id) => api.post(`${base}/${id}/close`),
};
