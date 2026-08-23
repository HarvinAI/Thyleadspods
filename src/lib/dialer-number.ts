/**
 * Turn what somebody typed into what the calling platform will accept.
 *
 * The softphone validates with libphonenumber's `parseAndKeepRawInput` and passes no
 * region, which throws on anything that does not start with "+". So a number tapped into
 * a keypad — ten digits, no country code, exactly what a person would enter — is rejected
 * before it reaches the network, and the only signal is a generic failure.
 *
 * The default is India: the account's virtual numbers are +91 and the platform documents
 * VoIP destinations as Indian-only, so assuming anything else would be inventing a
 * problem nobody has.
 */

const DEFAULT_CC = "91";

export function toE164(raw: string, defaultCc = DEFAULT_CC): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";

  // Keep a leading + and drop every other non-digit: people type spaces, dashes and
  // brackets, and none of them mean anything here.
  const plus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";

  if (plus) return `+${digits}`;
  // 00 is the other way of writing +, still common on printed stationery.
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  // A domestic number written with its trunk prefix.
  if (digits.length === 11 && digits.startsWith("0")) return `+${defaultCc}${digits.slice(1)}`;
  if (digits.length === 10) return `+${defaultCc}${digits}`;
  // Already carries the country code, just without the plus.
  if (digits.startsWith(defaultCc) && digits.length === defaultCc.length + 10) return `+${digits}`;
  return `+${digits}`;
}

/** Enough of a number to be worth dialling — not a validity claim, just a floor. */
export function looksDialable(raw: string): boolean {
  return toE164(raw).replace(/\D/g, "").length >= 10;
}
