const PHRASES: Array<[RegExp, string]> = [
  [/\bchief executive officer\b/g, "ceo"],
  [/\bchief technology officer\b/g, "cto"],
  [/\bchief financial officer\b/g, "cfo"],
  [/\bchief operating officer\b/g, "coo"],
  [/\bchief marketing officer\b/g, "cmo"],
  [/\bchief revenue officer\b/g, "cro"],
  [/\bchief product officer\b/g, "cpo"],
  [/\bchief information officer\b/g, "cio"],
  [/\bchief growth officer\b/g, "cgo"],
  [/\bchief business officer\b/g, "cbo"],
  [/\bchief data officer\b/g, "chief data officer"],
  [/\bchief human resources? officer\b/g, "chro"],
  [/\bchief people officer\b/g, "cpeo"],
  [/\bchief commercial officer\b/g, "cco"],
  [/\bchief digital officer\b/g, "chief digital officer"],
  [/\bvice[\s-]+president\b/g, "vp"],
  [/\bsenior vp\b/g, "svp"],
  [/\bexecutive vp\b/g, "evp"],
  [/\bco[\s-]?founder\b/g, "cofounder"],
  [/\bmanaging director\b/g, "md"],
  [/\bgeneral manager\b/g, "gm"],
  [/\be[\s-]?commerce\b/g, "ecommerce"],
  [/\bhr\b/g, "human resources"],
  [/\bsr\b/g, "senior"],
];

const QUALIFIERS = new Set(["global", "group", "senior", "regional", "country", "india", "apac", "emea", "us", "usa", "uk", "worldwide", "national", "interim", "acting", "founding"]);
const STOP = new Set(["of", "the", "for", "and", "&", "a", "an"]);
const BLOCK = /\b(assistant|intern|trainee|office of|chief of staff|ea to|pa to|to the|to group|to ceo|to cto|to cfo|to coo)\b/;

function norm(s: string): string {
  let t = ` ${String(s || "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}&+/,|\s.-]/gu, " ")} `;
  t = t.replace(/\./g, "");
  for (const [rx, to] of PHRASES) t = t.replace(rx, to);
  return t.replace(/\s+/g, " ").trim();
}

function words(s: string): string[] {
  return s.split(/\s+/).filter((w) => w && !STOP.has(w));
}

function segments(title: string): string[] {
  const t = norm(title).replace(/\s+(at|@)\s+.*$/, "");
  return t.split(/\s*(?:[|,/;]|\s-\s|–|—|&|\band\b|\+)\s*/).map((x) => x.trim()).filter(Boolean);
}

export function titleMatches(title: string, wanted: string[]): boolean {
  if (!wanted.length) return true;
  const raw = norm(title);
  if (!raw || BLOCK.test(raw)) return false;
  const segs = segments(title).map(words);
  return wanted.some((w) => {
    const target = words(norm(w));
    if (!target.length) return false;
    return segs.some((seg) => {
      const core = seg.filter((x) => !QUALIFIERS.has(x) || target.includes(x));
      return core.length === target.length && core.every((x, i) => x === target[i]);
    });
  });
}
