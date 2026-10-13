export type IcpCategory = {
  key: string;
  label: string;
  titles: string[];
  suggested: string[];
  pattern: RegExp;
};

export const ICP_CATEGORIES: IcpCategory[] = [
  {
    key: "founder", label: "Founder / CEO / MD",
    titles: ["Founder", "Co-Founder", "CEO", "Chief Executive Officer", "Managing Director", "President"],
    suggested: ["Owner", "Executive Director", "Country Head", "General Manager", "Partner"],
    pattern: /\b(founder|co ?founder|ceo|chief executive|managing director|md|president|owner)\b/,
  },
  {
    key: "cto", label: "CTO / Engineering",
    titles: ["Chief Technology Officer", "CTO", "VP Engineering", "Head of Engineering", "Director of Engineering", "Head of Infrastructure", "VP Product", "Engineering Manager", "Head of Platform", "DevOps Lead"],
    suggested: ["Principal Engineer", "Staff Engineer", "Head of Data", "Head of AI/ML", "VP Technology", "Director of Product", "Head of Security", "Infrastructure Manager", "Site Reliability Engineer", "Cloud Architect"],
    pattern: /\b(cto|chief technology|engineering|engineer|devops|infrastructure|platform|architect|technology)\b/,
  },
  {
    key: "cfo", label: "CFO / Finance",
    titles: ["Chief Financial Officer", "CFO", "VP Finance", "Head of Finance", "Finance Director", "Financial Controller"],
    suggested: ["Finance Manager", "Treasurer", "Head of Accounts", "FP&A Head", "Controller"],
    pattern: /\b(cfo|chief financial|finance|financial|treasur|controller|accounts)\b/,
  },
  {
    key: "procurement", label: "Procurement / Sourcing",
    titles: ["Chief Procurement Officer", "Head of Procurement", "Procurement Manager", "Head of Sourcing", "Purchase Head"],
    suggested: ["Category Manager", "Sourcing Manager", "VP Supply Chain", "Purchase Manager", "Vendor Manager"],
    pattern: /\b(procurement|sourcing|purchase|purchasing|supply chain|vendor|category manager|buyer)\b/,
  },
  {
    key: "operations", label: "Operations / Plant",
    titles: ["COO", "Chief Operating Officer", "VP Operations", "Head of Operations", "Plant Head", "Plant Manager"],
    suggested: ["Operations Manager", "Factory Manager", "Works Manager", "Production Head", "Manufacturing Director"],
    pattern: /\b(coo|chief operating|operations|plant|factory|works|production|manufacturing)\b/,
  },
  {
    key: "sales", label: "Sales / Revenue",
    titles: ["Chief Revenue Officer", "CRO", "VP Sales", "Head of Sales", "Sales Director"],
    suggested: ["Head of Business Development", "Sales Manager", "Head of Partnerships", "Account Director", "Head of Revenue"],
    pattern: /\b(cro|chief revenue|sales|revenue|business development|partnerships|commercial)\b/,
  },
  {
    key: "marketing", label: "Marketing",
    titles: ["CMO", "Chief Marketing Officer", "VP Marketing", "Head of Marketing", "Marketing Director"],
    suggested: ["Head of Growth", "Brand Manager", "Demand Generation Manager", "Marketing Manager", "Head of Brand"],
    pattern: /\b(cmo|chief marketing|marketing|growth|brand|demand gen)\b/,
  },
  {
    key: "it", label: "IT / Digital",
    titles: ["CIO", "Chief Information Officer", "Chief Digital Officer", "Head of IT", "IT Director"],
    suggested: ["IT Manager", "Head of Digital Transformation", "CISO", "IT Infrastructure Head", "ERP Head"],
    pattern: /\b(cio|chief information|chief digital|cdo|it|information technology|digital|ciso|erp)\b/,
  },
  {
    key: "hr", label: "HR / People",
    titles: ["CHRO", "Chief People Officer", "VP People", "Head of HR", "HR Director"],
    suggested: ["HR Manager", "Head of Talent Acquisition", "HR Business Partner", "Talent Acquisition Manager", "People Operations Lead"],
    pattern: /\b(chro|chief people|hr|human resources|people|talent)\b/,
  },
  {
    key: "product", label: "Product",
    titles: ["Chief Product Officer", "VP Product", "Head of Product", "Director of Product"],
    suggested: ["Product Manager", "Group Product Manager", "Product Lead", "Senior Product Manager"],
    pattern: /\b(cpo|chief product|product)\b/,
  },
  {
    key: "quality", label: "Quality / EHS",
    titles: ["Head of Quality", "Quality Director", "Quality Manager", "EHS Head"],
    suggested: ["QA Manager", "HSE Manager", "Safety Manager", "Compliance Head", "Quality Assurance Lead"],
    pattern: /\b(quality|qa|qc|ehs|hse|safety|compliance)\b/,
  },
];

export const ALL_KNOWN_TITLES: string[] = Array.from(new Set(ICP_CATEGORIES.flatMap((c) => [...c.titles, ...c.suggested])));

export type Icp = { categories: string[]; titles: string[]; refs: string[] };

const SYNONYMS: Array<[RegExp, string]> = [
  [/\bchief technology officer\b/g, "cto"],
  [/\bchief executive officer\b/g, "ceo"],
  [/\bchief financial officer\b/g, "cfo"],
  [/\bchief operating officer\b/g, "coo"],
  [/\bchief marketing officer\b/g, "cmo"],
  [/\bchief information officer\b/g, "cio"],
  [/\bchief revenue officer\b/g, "cro"],
  [/\bchief product officer\b/g, "cpo"],
  [/\bchief people officer\b/g, "chro"],
  [/\bchief human resources officer\b/g, "chro"],
  [/\bchief information security officer\b/g, "ciso"],
  [/\bvice president\b/g, "vp"],
  [/\bsvp\b/g, "vp"],
  [/\bevp\b/g, "vp"],
  [/\bsr\b/g, "senior"],
  [/\bdir\b/g, "director"],
  [/\bmgr\b/g, "manager"],
  [/\bco founder\b/g, "cofounder"],
  [/\bhuman resources\b/g, "hr"],
  [/\binformation technology\b/g, "it"],
];

const STOP = new Set(["of", "the", "and", "for", "a", "an", "in", "at"]);

export function normTitle(raw: string): string {
  let s = ` ${String(raw || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9/]+/g, " ").replace(/\//g, " ")} `;
  for (const [re, to] of SYNONYMS) s = s.replace(re, to);
  return s.split(/\s+/).filter((w) => w && !STOP.has(w)).join(" ");
}

export function titleMatches(leadTitle: string, icpTitles: string[]): string {
  const lead = ` ${normTitle(leadTitle)} `;
  if (!lead.trim()) return "";
  for (const t of icpTitles) {
    const n = normTitle(t);
    if (n && lead.includes(` ${n} `)) return t;
  }
  return "";
}

export function categoryOfTitle(leadTitle: string, keys: string[]): string {
  const n = normTitle(leadTitle);
  for (const c of ICP_CATEGORIES) if (keys.includes(c.key) && c.pattern.test(n)) return c.key;
  return "";
}

export function matchesIcp(leadTitle: string, icp: Pick<Icp, "categories" | "titles">): boolean {
  if (icp.titles.length > 0) return !!titleMatches(leadTitle, icp.titles);
  if (icp.categories.length > 0) return !!categoryOfTitle(leadTitle, icp.categories);
  return false;
}

export function seniorityOf(title: string): string {
  const n = ` ${normTitle(title)} `;
  if (/ (founder|cofounder|owner|ceo|cto|cfo|coo|cmo|cio|cro|cpo|chro|ciso|chief|president|managing director|md) /.test(n)) return "C-Level";
  if (/ vp /.test(n)) return "VP";
  if (/ head /.test(n)) return "Head";
  if (/ director /.test(n)) return "Director";
  if (/ (manager|lead|principal|staff|architect) /.test(n)) return "Manager";
  return "Other";
}

export const SENIORITY_ORDER = ["C-Level", "VP", "Head", "Director", "Manager", "Other"];
