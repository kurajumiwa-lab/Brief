/**
 * THE INVITE CODE A DEVICE CARRIES.
 *
 * An affiliate link is opened by a stranger, so the claim cannot be written to
 * an account that does not exist yet. It is remembered on the device instead,
 * and attached at the first moment there is somebody to attach it to: after a
 * sign-up, or when a signed-in visitor confirms on the invitation page.
 *
 * This is deliberately a code and nothing else. No cookie of browsing history,
 * no last-click fingerprint: one string, cleared once it has been used, so the
 * same visitor is never counted twice.
 */
import { referralAPI } from "@/lib/api";

const STORAGE_KEY = "wasta-affiliate-code";

export function rememberAffiliateCode(code) {
  if (typeof window === "undefined" || !code) return;
  try {
    localStorage.setItem(STORAGE_KEY, String(code).trim().toUpperCase());
  } catch {
    /* private mode: the link still works for this visit, it just is not kept */
  }
}

export function storedAffiliateCode() {
  if (typeof window === "undefined") return "";
  try {
    return localStorage.getItem(STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function forgetAffiliateCode() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* nothing to clear */
  }
}

/** Attach the device's stored code to the signed-in account, once. */
export async function claimStoredAffiliateCode() {
  const code = storedAffiliateCode();
  if (!code) return null;
  try {
    const { data } = await referralAPI.attributeAffiliate(code);
    forgetAffiliateCode();
    return data;
  } catch {
    // A bad or exhausted code must never block a sign-in. Leave it stored so a
    // later attempt (or a different code) can still land.
    return null;
  }
}
