const HONORIFIC = /^(?:dr|mr|mrs|ms|miss|mx|prof|professor|er|engr|engg|eng|ca|cs|cma|cfa|adv|advocate|capt|captain|col|colonel|maj|major|lt|gen|sir|madam|smt|shri|sri|shree|kumari|km|hon|rev|fr|sh|ar|ir|ing|phd)\.?$/i;
const CREDENTIAL = /^(?:mba|phd|ph\.d|md|ms|msc|bsc|ba|ma|bba|bcom|mcom|btech|mtech|be|me|ca|cs|cma|cfa|cpa|pmp|frm|acca|aca|fca|csm|cspo|shrm|sphr|phr|jd|llb|llm|dds|rn|cissp|cism|ceh|itil|six\s?sigma|pgdm|pgp|mbbs|ms\(?)\.?$/i;
const SMALL = new Set(["de", "da", "di", "del", "van", "von", "der", "den", "la", "le", "bin", "binti", "al", "el"]);

function titleWord(w: string): string {
  if (!w) return w;
  if (/[a-z]/.test(w) && /[A-Z]/.test(w.slice(1))) return w;
  if (w.length <= 2 && w === w.toUpperCase() && /[A-Z]/.test(w)) return w;
  const lower = w.toLowerCase();
  if (SMALL.has(lower)) return lower;
  return lower.replace(/(^|[-'’])([a-zÀ-ɏ])/g, (_m, p: string, c: string) => p + c.toUpperCase());
}

export function cleanPersonName(raw: string): string {
  let s = String(raw || "").normalize("NFKC").replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}]/gu, " ");
  s = s.replace(/\((?:he|she|they)\/[^)]*\)/gi, " ").replace(/\([^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " ");
  s = s.split(/\s[|•·–—]\s|\s-\s/)[0];
  s = s.split(",")[0];
  s = s.replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  let parts = s.split(" ").filter(Boolean);
  while (parts.length > 1 && HONORIFIC.test(parts[0])) parts = parts.slice(1);
  while (parts.length > 1 && CREDENTIAL.test(parts[parts.length - 1].replace(/[.,]+$/, ""))) parts = parts.slice(0, -1);
  parts = parts.map((p) => p.replace(/^[.,;:]+|[.,;:]+$/g, "")).filter(Boolean);
  const mixed = parts.some((p) => /[a-z]/.test(p)) && parts.some((p) => /[A-Z]/.test(p));
  const out = parts.map((p) => (mixed && p !== p.toLowerCase() && p !== p.toUpperCase() ? p : titleWord(p)));
  if (out.length) out[0] = out[0].charAt(0).toUpperCase() + out[0].slice(1);
  return out.join(" ").trim() || String(raw || "").trim();
}

export function splitPersonName(raw: string): { full: string; first: string; last: string } {
  const full = cleanPersonName(raw);
  const parts = full.split(" ").filter(Boolean);
  return { full, first: parts[0] || "", last: parts.length > 1 ? parts.slice(1).join(" ") : "" };
}

const LEGAL_ANYWHERE = "(?:private\\s+limited|pvt\\.?\\s*ltd\\.?|pvt\\.?|pte\\.?\\s*ltd\\.?|pty\\.?\\s*ltd\\.?|co\\.?,?\\s*ltd\\.?|ltd\\.?|limited|l\\.?l\\.?c\\.?|l\\.?l\\.?p\\.?|inc\\.?|incorporated|corp\\.?|corporation|gmbh|plc|sdn\\.?\\s*bhd\\.?|s\\.a\\.s\\.?|s\\.r\\.l\\.?|s\\.p\\.a\\.?|b\\.v\\.?|n\\.v\\.?|\\(opc\\)|opc)";
const LEGAL_TAIL = "(?:ag|ab|oy|as|a/s|aps|kk|k\\.k\\.|sa|s\\.a\\.|sas|srl|spa|bv|nv|lp|l\\.p\\.|co\\.?)";
const CUT = new RegExp(`(?:^|[\\s,(])${LEGAL_ANYWHERE}(?=$|[\\s,).&])`, "i");
const TAIL = new RegExp(`[\\s,]+${LEGAL_TAIL}\\.?$`, "i");

const SLUG_LEGAL = /(?:^|[-_])(?:pvt|private|ltd|limited|llp|llc|inc|corp|opc|gmbh|plc)(?=$|[-_])/i;

function caseCompany(s: string): string {
  const letters = s.replace(/[^A-Za-z]/g, "");
  if (!letters) return s;
  const allLower = letters === letters.toLowerCase();
  const allUpper = letters === letters.toUpperCase();
  if (!allLower && !allUpper) return s;
  return s.split(" ").map((w) => {
    if (!/^[A-Za-z][A-Za-z'’&]*$/.test(w)) return w;
    if (allUpper && w.length <= 4) return w;
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }).join(" ");
}

export function cleanCompanyName(raw: string): string {
  let original = String(raw || "").normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!original) return "";
  if (!/\s/.test(original) && /[-_]/.test(original) && ((original.match(/[-_]/g) || []).length >= 2 || SLUG_LEGAL.test(original))) original = original.replace(/[-_]+/g, " ").trim();
  let s = original;
  const head = s.split(/\s[|·•–—:]\s|\s-\s|:\s/)[0].trim();
  if (head.length >= 2) s = head;
  for (let i = 0; i < 3; i++) {
    const before = s;
    s = s.replace(/\s*(?:\([^()]*\)|\[[^[\]]*\])\s*$/, "").trim();
    if (s === before) break;
  }
  if (s.length < 2) s = original;
  const m = CUT.exec(s);
  if (m && m.index > 0) s = s.slice(0, m.index);
  s = s.replace(/\s*\((?:india|usa|us|uk|singapore|uae|global|international|formerly[^)]*)\)\s*$/i, "");
  for (let i = 0; i < 3; i++) {
    const before = s;
    s = s.replace(TAIL, "").replace(/[\s,.&-]+$/, "").trim();
    if (s === before) break;
  }
  s = s.replace(/[\s,.&-]+$/, "").trim();
  return caseCompany(s.length >= 2 ? s : original);
}
