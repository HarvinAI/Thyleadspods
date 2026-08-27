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

/**
 * The calling platform wants a number in two pieces.
 *
 * Contact lists take `country_code` and `contact` separately — the national number with
 * the code stripped off — and reject a whole E.164 string with
 * `Invalid data - ['contact', 'country_code']`, which names the two fields it wanted and
 * not the one it was given.
 *
 * Splitting is done by longest-match against the country codes we actually dial rather
 * than by assuming two digits: +1 is one digit and +971 is three, and guessing wrong
 * moves a digit between the code and the number, which still looks like a valid number.
 */
const COUNTRY_CODES = [
  "1", "7", "20", "27", "30", "31", "32", "33", "34", "36", "39", "40", "41", "43", "44",
  "45", "46", "47", "48", "49", "51", "52", "53", "54", "55", "56", "57", "58", "60", "61",
  "62", "63", "64", "65", "66", "81", "82", "84", "86", "90", "91", "92", "93", "94", "95",
  "98", "212", "213", "216", "218", "220", "234", "251", "254", "255", "256", "260", "263",
  "351", "352", "353", "354", "355", "358", "359", "370", "371", "372", "380", "381", "385",
  "386", "420", "421", "506", "507", "509", "590", "591", "593", "595", "598", "673", "674",
  "675", "676", "679", "680", "852", "853", "855", "856", "880", "886", "960", "961", "962",
  "963", "964", "965", "966", "967", "968", "970", "971", "972", "973", "974", "975", "976",
  "977", "992", "993", "994", "995", "996", "998",
].sort((a, b) => b.length - a.length);

export function splitE164(raw: string, defaultCc = DEFAULT_CC): { countryCode: string; national: string } {
  const digits = toE164(raw, defaultCc).replace(/\D/g, "");
  if (!digits) return { countryCode: `+${defaultCc}`, national: "" };
  for (const cc of COUNTRY_CODES) {
    // A code only counts if enough number is left over to be a number.
    if (digits.startsWith(cc) && digits.length - cc.length >= 6) {
      return { countryCode: `+${cc}`, national: digits.slice(cc.length) };
    }
  }
  return { countryCode: `+${defaultCc}`, national: digits };
}

/**
 * Pull a dialable number out of whatever was pasted.
 *
 * People do not paste clean numbers. They paste "+91 98765 43210", "(080) 4123-4567",
 * "tel:+919876543210", a signature block line reading "Mob: 98765 43210", or a whole
 * row copied out of a spreadsheet. `toE164` cannot be handed any of that directly: it
 * strips every non-digit from the entire string, so "2nd floor, 98765 43210" becomes
 * 29876543210 — a plausible-looking number that is not the one on the clipboard.
 *
 * So the runs of number-ish characters are found first and the best one is chosen, rather
 * than flattening the whole string and hoping. "Best" is the longest run that still has a
 * sane digit count, which is what picks the phone number out of a line that also carries a
 * floor number, a date or an employee id.
 */
export function pastedNumber(raw: string): string {
  let text = String(raw || "").trim();
  if (!text) return "";

  // tel: and callto: links carry the number after the scheme; everything before it is noise.
  const uri = text.match(/(?:tel|callto|sip):\+?([0-9().\-\s]+)/i);
  if (uri) text = uri[1];

  // Anything after an extension marker belongs to the switchboard, not to the number we
  // dial — "+91 80 4123 4567 ext. 219" is one number and one extension, not a long number.
  text = text.split(/\b(?:ext|extn|extension|x)\b\.?\s*\d+/i)[0];

  // A run is an optional +, then digits with the separators people actually type between
  // them. Anything else ends the run.
  const runs = text.match(/\+?[0-9][0-9().\-‐-―\s]*/g) || [];

  let best = "";
  let bestLen = 0;
  for (const run of runs) {
    const plus = run.trim().startsWith("+");
    const digits = run.replace(/\D/g, "");
    // 7 is a local landline with no area code; beyond 15 it is not a phone number, it is
    // an order id or two numbers that ran together.
    if (digits.length < 7 || digits.length > 15) continue;
    if (digits.length > bestLen) {
      bestLen = digits.length;
      best = (plus ? "+" : "") + digits;
    }
  }
  if (!best) return "";
  return toE164(best);
}
