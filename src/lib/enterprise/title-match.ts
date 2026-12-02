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

type Dept = "executive" | "finance" | "technology" | "marketing" | "sales" | "operations" | "people" | "product" | "data" | "legal" | "customer" | "security" | "design" | "strategy";

const DEPTS: Array<[Dept, RegExp]> = [
  ["finance", /\b(cfo|finance|financial|accounting|accounts|accountant|controller|comptroller|treasury|treasurer|fp ?& ?a|tax|audit|payroll|investor relations)\b/],
  ["security", /\b(ciso|security|infosec|cyber ?security|cybersecurity)\b/],
  ["data", /\b(chief data officer|data|analytics|bi|business intelligence|machine learning|ml|ai)\b/],
  ["technology", /\b(cto|cio|technology|technical|tech|engineering|engineer|it|information technology|software|platform|infrastructure|devops|cloud|architecture|systems)\b/],
  ["product", /\b(cpo|product)\b/],
  ["design", /\b(design|ux|ui|creative)\b/],
  ["marketing", /\b(cmo|marketing|brand|growth|demand gen(eration)?|digital marketing|communications|content|seo|performance marketing|pr|public relations)\b/],
  ["sales", /\b(cro|cco|cbo|sales|revenue|business development|bd|commercial|partnerships?|alliances|account management|key accounts?|channel)\b/],
  ["customer", /\b(customer success|customer experience|cx|customer support|support|service delivery|client services)\b/],
  ["people", /\b(chro|cpeo|human resources|people|talent|recruiting|recruitment|hiring|culture|learning and development|l&d)\b/],
  ["legal", /\b(general counsel|legal|compliance|counsel|regulatory|risk)\b/],
  ["operations", /\b(coo|operations|ops|supply chain|logistics|procurement|purchasing|manufacturing|production|plant|quality|facilities|fulfil?ment|warehouse)\b/],
  ["strategy", /\b(strategy|strategic|transformation|corporate development|cso)\b/],
  ["executive", /\b(ceo|cofounder|founder|owner|president|md|gm|chairman|chairperson|proprietor|principal|partner|director general)\b/],
];

function deptOf(t: string): Dept | "" {
  for (const [d, rx] of DEPTS) if (rx.test(t)) return d;
  return "";
}

function levelOf(t: string): number {
  if (/\b(ceo|cofounder|founder|owner|chairman|chairperson|proprietor)\b/.test(t)) return 8;
  if (/\b(cfo|cto|cio|cmo|cro|coo|cpo|cco|cbo|cgo|chro|cpeo|ciso|cso)\b|\bchief\b/.test(t)) return 7;
  if (/\bpresident\b/.test(t) && !/\bvp\b/.test(t)) return 7;
  if (/\b(evp|svp)\b/.test(t)) return 6;
  if (/\b(vp|head|md|gm|general counsel|partner)\b/.test(t)) return 5;
  if (/\bdirector\b/.test(t)) return 4;
  if (/\b(manager|lead|principal)\b/.test(t)) return 3;
  return 1;
}

export type TitleFit = { ok: boolean; kind: "exact" | "senior" | ""; rank: number };

export function titleFit(title: string, wanted: string[]): TitleFit {
  if (!wanted.length) return { ok: true, kind: "exact", rank: 0 };
  const raw = norm(title);
  if (!raw || BLOCK.test(raw)) return { ok: false, kind: "", rank: -1 };
  for (let i = 0; i < wanted.length; i++) if (titleMatches(title, [wanted[i]])) return { ok: true, kind: "exact", rank: i };
  const segs = segments(title);
  for (let i = 0; i < wanted.length; i++) {
    const w = norm(wanted[i]);
    const wd = deptOf(w);
    if (!wd) continue;
    const wl = levelOf(w);
    for (const seg of segs) {
      const sd: Dept | "" = deptOf(seg) || (wd === "executive" ? "" : deptOf(raw));
      if (sd !== wd) continue;
      if (levelOf(seg) >= wl && levelOf(seg) >= 3) return { ok: true, kind: "senior", rank: wanted.length + i };
    }
  }
  return { ok: false, kind: "", rank: -1 };
}
