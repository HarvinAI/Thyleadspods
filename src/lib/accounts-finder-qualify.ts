import { connectDB } from "@/lib/mongodb";
import ProjectAccount from "@/lib/models/project-account";
import OnboardingIntakeV13 from "@/lib/models/onboarding/intake-v13";
import { resolveCategory } from "@/lib/accounts-finder-categories";

/**
 * Whether a company is in this client's market, and how strong the case is.
 *
 * A run returns everything it judged commercially interesting. That is not the same as
 * everything this client should approach: of 152 companies one run found, 78 were actually
 * in the client's category and the rest were perfectly good businesses selling something
 * else entirely. Sorting that out by hand is the work this is meant to remove.
 *
 * Three answers, not two. "Review" exists because an unknown category is not a refusal —
 * it is a page that did not say, and telling a researcher to go and look is more useful
 * than guessing on their behalf.
 */

export type Qualification = {
  status: "Qualified" | "Disqualified" | "Review";
  priority: "Tier 1" | "Tier 2" | "Tier 3" | "—";
  recommendation: string;
  rationale: string;
};

/**
 * "Beauty & Personal Care" and "beauty personal care" are the same category.
 *
 * The scanner writes the ampersand, the taxonomy does not, and expanding "&" to "and"
 * without then dropping it made the two disagree — every beauty company was refused for
 * not being in a beauty client's ICP. The categories module drops "and" for the same
 * reason and this must match it.
 */
const norm = (s: string) =>
  String(s || "").toLowerCase().replace(/&/g, " ").split(/[^a-z0-9]+/).filter((w) => w && w !== "and").join(" ");

/**
 * The categories this client's accounts actually sit in.
 *
 * Learned from their own book rather than declared, because the book is what they have
 * been selling to. Only categories with real weight count: one stray account in Food &
 * Beverage is not evidence that a beauty client wants snack brands.
 */
export async function clientIcpCategories(projectId: string): Promise<string[]> {
  await connectDB();
  const rows = await ProjectAccount.find({ projectId })
    .select("extras")
    .limit(4000)
    .lean<Array<{ extras?: Record<string, string> }>>();

  const counts = new Map<string, number>();
  for (const r of rows) {
    const ex = r.extras || {};
    const cat = String(ex.category_or_segment || ex.industry || "").trim();
    if (cat.length >= 3) counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  const total = Array.from(counts.values()).reduce((a, b) => a + b, 0);

  /**
   * A client with no accounts yet still has a market.
   *
   * Their book is the best evidence of what they sell to, and a new client has none — so
   * the onboarding form answers instead. Without this, the first client a run is ever used
   * for has an empty ICP and every company it finds is refused for not matching a list
   * that does not exist.
   */
  if (total === 0) {
    const intake = await OnboardingIntakeV13.findOne({ projectId })
      .select("answers")
      .lean<{ answers?: Record<string, unknown> } | null>();
    const answers = (intake?.answers || {}) as Record<string, unknown>;
    const stated: string[] = [];
    for (const key of ["primaryIndustries", "secondaryIndustries", "productSegment"]) {
      const v = answers[key];
      for (const item of Array.isArray(v) ? v : [v]) {
        const text = typeof item === "string" ? item
          : item && typeof item === "object" && "name" in (item as Record<string, unknown>)
            ? String((item as Record<string, unknown>).name ?? "") : "";
        const cat = resolveCategory(text);
        if (cat && !stated.includes(cat.label)) stated.push(cat.label);
      }
    }
    return stated;
  }

  // A category has to carry at least a twentieth of the book to be part of the ICP, and
  // the top eight are plenty — past that it is the long tail of one-offs.
  return Array.from(counts.entries())
    .filter(([, n]) => n / total >= 0.05)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([c]) => c);
}

type Evidence = {
  category: string;
  subCategory: string;
  d2cScore: number;
  relevanceScore: number;
  competitors: string[];
  commerce: string[];
  appPresence: string;
  standing: string;
};

export function qualify(ev: Evidence, icp: string[], clientName: string): Qualification {
  const icpNorm = icp.map(norm).filter(Boolean);
  const cat = norm(ev.category);

  const inIcp = cat.length > 0 && icpNorm.some((i) => i === cat || i.includes(cat) || cat.includes(i));
  const icpWords = icp.slice(0, 4).join(", ").toLowerCase();
  const who = clientName || "this client";

  // The evidence that makes a company worth a person's time, in the order it matters.
  const strong: string[] = [];
  if (ev.competitors.length) strong.push(`already pays for ${ev.competitors.join(", ")}`);
  if (ev.relevanceScore >= 40) strong.push(`strong engagement signals (${ev.relevanceScore})`);
  if (ev.d2cScore >= 60) strong.push(`reads clearly as a consumer brand (${ev.d2cScore})`);
  const supporting: string[] = [];
  if (ev.commerce.length) supporting.push(`sells online (${ev.commerce.slice(0, 2).join(", ").toLowerCase()})`);
  if (ev.appPresence && !/^no app/i.test(ev.appPresence)) supporting.push(`has an app (${ev.appPresence.toLowerCase()})`);
  if (ev.d2cScore >= 40 && ev.d2cScore < 60) supporting.push(`consumer-facing (${ev.d2cScore})`);

  if (!cat) {
    return {
      status: "Review",
      priority: "Tier 3",
      recommendation: "Verify official domain",
      rationale: "The page did not say what this company sells — confirm the official domain before deciding.",
    };
  }

  if (!inIcp) {
    return {
      status: "Disqualified",
      priority: "—",
      recommendation: "Exclude",
      rationale: icpWords
        ? `${ev.category} sits outside ${who}'s ICP (${icpWords}).`
        : `${ev.category} does not match this client's existing accounts.`,
    };
  }

  const where = ev.subCategory ? `${ev.category} — ${ev.subCategory}` : ev.category;

  if (strong.length >= 1) {
    return {
      status: "Qualified",
      priority: "Tier 1",
      recommendation: "Research buyer and personalize outreach",
      rationale: `In ${where}, and ${strong.join("; ")}.`,
    };
  }
  if (supporting.length >= 2) {
    return {
      status: "Qualified",
      priority: "Tier 2",
      recommendation: "Prospect after scale check",
      rationale: `In ${where}, and ${supporting.join("; ")} — worth a size check before outreach.`,
    };
  }
  return {
    status: "Qualified",
    priority: "Tier 3",
    recommendation: "Qualify before outreach",
    rationale: `Within ${where}, but the page gives limited evidence of a real use case${supporting.length ? ` beyond ${supporting[0]}` : ""}.`,
  };
}

/**
 * Whether a company is actually about the thing that was searched for.
 *
 * A run does not only open what the search returned — it mines the listicles for the
 * companies they name, and a listicle covering nine categories names companies from all
 * nine. So a search for skincare brands came back with a cannabis company, a furniture
 * company and a bakery: each was genuinely on the page that the skincare search found.
 *
 * Asking for a keyword should mean asking for that keyword. This is the check that makes
 * it so, and it is deliberately literal: it matches the words the researcher typed, not
 * what a taxonomy thinks they are near. Widening "skincare" to its category siblings would
 * re-admit haircare and fragrance, which is the drift being removed.
 */

// The scaffolding every query is built from, which says nothing about what was asked for.
const QUERY_NOISE = new Set([
  "top", "best", "leading", "biggest", "largest", "fastest", "growing", "new", "emerging",
  "brands", "brand", "companies", "company", "startups", "startup", "list", "lists",
  "d2c", "dtc", "direct", "consumer", "online", "ecommerce", "e-commerce",
  "in", "the", "and", "of", "for", "with", "using", "customers", "case", "studies",
  "india", "indian", "us", "usa", "uk", "uae", "singapore", "australia", "canada", "global",
  "retail", "services", "chains", "platforms", "sellers", "2024", "2025", "2026",
]);

/** The words in a query that carry its meaning. */
export function keywordTerms(query: string): string[] {
  return Array.from(
    new Set(
      String(query || "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !QUERY_NOISE.has(w) && !/^\d+$/.test(w)),
    ),
  );
}

/**
 * Does this page talk about what was searched for?
 *
 * Whole-word, and against what the company says about itself rather than its whole markup —
 * the same discipline the fit score needed after "art" inside "cart" matched every shop.
 *
 * A query with no meaningful words of its own — "top 200 d2c brands" is all scaffolding —
 * cannot gate anything, and says so rather than refusing every company it finds.
 */
export function matchesKeyword(text: string, query: string): { checked: boolean; matched: string[] } {
  const terms = keywordTerms(query);
  if (terms.length === 0) return { checked: false, matched: [] };

  const hay = String(text || "").toLowerCase();
  const matched = terms.filter((t) => {
    const safe = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // "skin care" written with a space is the same word as "skincare".
    const spaced = safe.length > 6 ? `${safe.slice(0, 4)}\\s?${safe.slice(4)}` : safe;
    return new RegExp(`(^|[^a-z0-9])${spaced}([^a-z0-9]|$)`, "i").test(hay);
  });
  return { checked: true, matched };
}
