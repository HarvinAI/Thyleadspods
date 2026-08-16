// Shared shelf/persona/segment derivation for the template library.
//
// The campaign wizard's template picker shows the same left rail as the Templates
// tab, so both import from here — otherwise the two would drift and the same
// template would sit under a different category depending on where you opened it.

export type GroupableTemplate = {
  name: string;
  subject: string;
  tags?: string[];
  persona?: string;
  segment?: string;
};

// Persona/category rules — derive a "shelf" from the template's tags or name so
// the library groups templates the way a bookshelf groups books (e.g. CEO).
export const CATEGORY_RULES: Array<{ label: string; re: RegExp }> = [
  { label: "CEO", re: /\bceo\b|chief executive/i },
  { label: "Founder", re: /\bfounders?\b|co-?founder/i },
  { label: "CTO / Engineering", re: /\bcto\b|chief technology|engineering|vp eng|head of eng|\bdevelopers?\b/i },
  { label: "CFO / Finance", re: /\bcfo\b|chief financial|\bfinance\b|controller|\baccounts?\b/i },
  { label: "CMO / Marketing", re: /\bcmo\b|chief marketing|marketing|growth|demand gen|\bbrand\b/i },
  { label: "Sales / Revenue", re: /\bsales\b|revenue|\bcro\b|account exec|\bae\b|\bsdr\b|\bbdr\b|business development/i },
  { label: "Product", re: /\bproduct\b|\bcpo\b|\bpm\b/i },
  { label: "HR / People", re: /\bhr\b|human resource|people ops|\btalent\b|recruit|\bchro\b/i },
  { label: "Operations", re: /\boperations?\b|\bcoo\b|\bops\b|supply chain/i },
  { label: "IT / Security", re: /\bciso\b|\bcio\b|\bit\b|security|infosec/i },
  { label: "Leadership / C-Suite", re: /\bleadership|executive|c-?suite|\bvp\b|\bdirector\b|head of|\bmanager\b/i },
];

export const HIDDEN_LABEL = /smart\s*lead/i;

export function titleCaseTag(s: string): string {
  return s.trim().split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

export function personaFromText(text: string): string | null {
  for (const r of CATEGORY_RULES) if (r.re.test(text)) return r.label;
  return null;
}

export function firstMeaningfulTag(tags: string[] | undefined): string | null {
  const tag = (tags || []).map((x) => x.trim()).find((x) => x && !HIDDEN_LABEL.test(x));
  return tag || null;
}

export function shelfOf(t: GroupableTemplate): string {
  const tag = firstMeaningfulTag(t.tags);
  if (tag) return titleCaseTag(tag);
  return personaFromText(`${t.name} ${t.subject}`) || "General";
}

// Explicit persona/segment fields take priority; otherwise fall back to the
// heuristic shelf so older templates still slot somewhere sensible.
export function personaOf(t: GroupableTemplate): string {
  const p = (t.persona || "").trim();
  if (p && !HIDDEN_LABEL.test(p)) return titleCaseTag(p);
  return shelfOf(t);
}

export function segmentOf(t: GroupableTemplate): string {
  const s = (t.segment || "").trim();
  return s && !HIDDEN_LABEL.test(s) ? titleCaseTag(s) : "Unassigned";
}

export const isCatchAllShelf = (label: string) => /general|not linked|uncategor|unassigned|unfiled/i.test(label);

// Catch-all shelves sink to the bottom; everything else is ordered by size.
export function sortShelves<T>(entries: Array<[string, T[]]>): Array<[string, T[]]> {
  return [...entries].sort((a, b) => {
    const aLast = isCatchAllShelf(a[0]) ? 1 : 0;
    const bLast = isCatchAllShelf(b[0]) ? 1 : 0;
    if (aLast !== bLast) return aLast - bLast;
    return b[1].length - a[1].length || a[0].localeCompare(b[0]);
  });
}
