
const DEFAULT_CC = "91";

export function toE164(raw: string, defaultCc = DEFAULT_CC): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";

  const plus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";

  if (plus) return `+${digits}`;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+${defaultCc}${digits.slice(1)}`;
  if (digits.length === 10) return `+${defaultCc}${digits}`;
  if (digits.startsWith(defaultCc) && digits.length === defaultCc.length + 10) return `+${digits}`;
  return `+${digits}`;
}

export function looksDialable(raw: string): boolean {
  return toE164(raw).replace(/\D/g, "").length >= 10;
}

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
    if (digits.startsWith(cc) && digits.length - cc.length >= 6) {
      return { countryCode: `+${cc}`, national: digits.slice(cc.length) };
    }
  }
  return { countryCode: `+${defaultCc}`, national: digits };
}

export function pastedNumber(raw: string): string {
  let text = String(raw || "").trim();
  if (!text) return "";

  const uri = text.match(/(?:tel|callto|sip):\+?([0-9().\-\s]+)/i);
  if (uri) text = uri[1];

  text = text.split(/\b(?:ext|extn|extension|x)\b\.?\s*\d+/i)[0];

  const runs = text.match(/\+?[0-9][0-9().\-‐-―\s]*/g) || [];

  let best = "";
  let bestLen = 0;
  for (const run of runs) {
    const plus = run.trim().startsWith("+");
    const digits = run.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) continue;
    if (digits.length > bestLen) {
      bestLen = digits.length;
      best = (plus ? "+" : "") + digits;
    }
  }
  if (!best) return "";
  return toE164(best);
}
