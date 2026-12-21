/**
 * The only payment promises a listing may carry (P1 of
 * docs/market-read-sharkninja.md). Codes, not free text: the chip a buyer
 * sees is exactly the promise the seller ticked. Money always moves directly
 * between the two of them — `pay_in_3` is a seller-declared plan, never
 * platform credit.
 */
export const PAYMENT_METHODS = [
  { value: "mpesa_paybill", label: "M-Pesa Paybill" },
  { value: "mpesa_till", label: "M-Pesa Till" },
  { value: "cash", label: "Cash" },
  { value: "bank", label: "Bank transfer" },
  { value: "card", label: "Card" },
  { value: "pay_in_3", label: "Pay in 3 — ask the seller" },
];

export const paymentLabel = (code) =>
  PAYMENT_METHODS.find((m) => m.value === code)?.label || code;
