import { KNOWN_PREFIX } from "@orgroot/doctor/secrets";

const MACHINE_TOKEN = /orgr_mt_[0-9A-Za-z]{20,}/;
// user:password@ in a URL, unless the password is already masked ("FAKE****" or "****").
const URL_PASSWORD = /:\/\/[^\s/:@]{0,256}:(?![^\s/@*]{0,4}\*{4}@)[^\s/@]{1,1024}@/;

/**
 * Does any string in this value hold an unmasked secret? Defence in depth: Doctor masks before sending,
 * and a report that still matches is refused, not stored. Uses Doctor's own patterns plus machine tokens
 * and URL passwords. Returns only yes or no, so a match can't end up in a log.
 */
export function hasSecret(value: unknown): boolean {
  if (typeof value === "string") return KNOWN_PREFIX.test(value) || MACHINE_TOKEN.test(value) || URL_PASSWORD.test(value);
  if (Array.isArray(value)) return value.some(hasSecret);
  if (typeof value === "object" && value !== null) return Object.entries(value).some(([k, v]) => hasSecret(k) || hasSecret(v));
  return false;
}
