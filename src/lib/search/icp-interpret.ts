import { countryCode } from "@/lib/enterprise/countries";
import { STANDARD_INDUSTRIES } from "@/lib/enterprise/industries";
import { gemini, geminiReady } from "@/lib/enterprise/gemini";
import { isLlmLive, llm } from "@/lib/onboarding/llm";
import type { HarvestCriteria } from "@/lib/search/harvest-criteria";
import { normalizeDomain } from "@/lib/accounts-domain";
import { solrCompaniesByDomain, solrConfigured, type ExampleCompany } from "@/lib/search/solr";

// "Describe your business (and ICP)" -> harvest search criteria. The AI reads what the user's company sells
// and who it sells to, and proposes the companies that would BUY it (not companies like the user's own):
// what those companies do (text terms), industries, HQ countries to include/exclude, size, revenue, plus
// boost / exclude words. Everything is returned for the user to edit before searching.
// Uses the project's LLM helper (Gemini or Anthropic, whichever key is configured).

export type IcpInterpretation = {
  summary: string; // one or two sentences: who we're looking for, and why they'd buy
  criteria: HarvestCriteria;
  provider: string;
  usage?: { inputTokens: number; outputTokens: number }; // outputTokens includes the model's thinking tokens
  // Example customer domains the user gave: found = looked up in the search index (its profile was given to
  // the AI); not found = only the domain was given (the AI may still know the company).
  examples?: Array<{ domain: string; found: boolean; name?: string; industry?: string; country?: string; employees?: number | null }>;
  error?: string;
};

const SYSTEM = `You turn a company's description of its own business (and optional notes about its ideal customer profile) into a search over a database of companies, to find companies that would BUY its product or service.

Important: find the seller's customers, not companies similar to the seller. Example: an outbound sales agency for fintech companies should get fintech companies (payments, lending, banking software...) as results, not other sales agencies.

The database has, for each company: name, LinkedIn industry, HQ country, LinkedIn employee count, revenue range, and texts (about, specialties, website title, keywords). Text matching is on words and short phrases, so terms must be phrases companies use to describe THEMSELVES (e.g. "payment gateway", "core banking", "BNPL"), 1-3 words each, no long sentences.

Return ONLY a JSON object with these keys:
- "summary": 1-2 sentences, who the target companies are and why they'd buy.
- "terms": 8-25 short phrases describing what target companies do (any one matching is enough). Include common synonyms and sub-segments.
- "boostTerms": 0-10 phrases that make a target a better fit (ranked higher, not required), e.g. "b2b", "api", "enterprise".
- "excludeTerms": 0-10 phrases for companies that match the terms but are not buyers (e.g. competitors of the seller, or "bank" when only fintech vendors are wanted).
- "industries": 0-12 LinkedIn industries the targets are usually in. Use exact names from the list given. Leave empty if the terms are enough or targets span many industries.
- "countries": ISO-2 codes of HQ countries to INCLUDE (empty = anywhere).
- "excludeCountries": ISO-2 codes of HQ countries to EXCLUDE (e.g. the seller helps foreign companies enter India -> exclude "IN").
- "avoidStaffIn": ISO-2 codes where targets should NOT already have a big workforce (e.g. "IN" for companies not yet established in India). Empty if not relevant.
- "empMin", "empMax": LinkedIn employee range that fits (numbers or null). Think about who can afford and needs the service.
- "revMin", "revMax": annual revenue range in USD (numbers or null), only if the text implies one.

The seller may also list EXAMPLE CUSTOMERS: real companies it considers ideal buyers, with their profiles from the database when found. When given, they are the strongest signal: choose terms, industries, countries and size so that these example companies would match the search themselves, and the results are more companies like them. Use the words in their keywords, specialties and site texts. Make the employee range cover the examples (allow some room either side) unless the notes say otherwise. If the examples differ from each other, cover the common pattern, not one outlier. For examples without a profile, use what you know about that company, if anything. The summary should say what the examples have in common.`;

const list = (v: unknown, max: number) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, max) : []);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
const INDUSTRY_BY_LC = new Map(STANDARD_INDUSTRIES.map((i) => [i.toLowerCase(), i]));
const codes = (v: unknown) => Array.from(new Set(list(v, 60).map((c) => (/^[A-Za-z]{2}$/.test(c) ? c.toUpperCase() : countryCode(c) || "")).filter(Boolean)));

function parse(text: string): Record<string, unknown> {
  const t = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  return JSON.parse(start >= 0 && end > start ? t.slice(start, end + 1) : t) as Record<string, unknown>;
}

export const icpInterpreterLive = () => isLlmLive();

function exampleText(c: ExampleCompany): string {
  const parts = [
    `${c.name || c.domain} (${c.domain})`,
    c.industry && `industry: ${c.industry}`, c.country && `HQ: ${c.country}`,
    c.employees !== null ? `employees: ${c.employees}` : c.size && `size: ${c.size}`, c.revenue && `revenue: ${c.revenue}`,
    c.keywords.length && `keywords: ${c.keywords.join(", ")}`, c.specialties && `specialties: ${c.specialties}`,
    c.site && `website: ${c.site}`, c.about && `about: ${c.about}`,
  ];
  return `- ${parts.filter(Boolean).join(" | ")}`;
}

export async function interpretIcp(business: string, icp: string, exampleDomains: string[] = []): Promise<IcpInterpretation> {
  const empty: HarvestCriteria = { industries: [], countries: [], empMin: null, empMax: null, revMin: null, revMax: null, tech: [], terms: [], ignored: [], unknownLocations: [] };
  if (!isLlmLive()) {
    return { summary: "", criteria: empty, provider: "none", error: "No AI key configured (GEMINI_API_KEY or ANTHROPIC_API_KEY), so the description can't be turned into filters. Fill in the filters by hand." };
  }
  const domains = Array.from(new Set(exampleDomains.map(normalizeDomain).filter((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)))).slice(0, 25);
  const found = domains.length && solrConfigured() ? await solrCompaniesByDomain(domains).catch(() => []) : [];
  const byDomain = new Map(found.map((c) => [c.domain, c]));
  const missing = domains.filter((d) => !byDomain.has(d));
  const examples = domains.map((d) => { const c = byDomain.get(d); return c ? { domain: d, found: true, name: c.name, industry: c.industry, country: c.country, employees: c.employees } : { domain: d, found: false }; });
  const exampleBlock = domains.length ? `\n\nEXAMPLE CUSTOMERS (ideal buyers, given by the seller):\n${found.map(exampleText).join("\n")}${missing.length ? `${found.length ? "\n" : ""}Not in the database (domain only): ${missing.join(", ")}` : ""}` : "";
  const user = `LinkedIn industries you may use (exact names): ${STANDARD_INDUSTRIES.join(" | ")}

SELLER'S BUSINESS:
${business.trim().slice(0, 6000)}

${icp.trim() ? `IDEAL CUSTOMER NOTES FROM THE SELLER:\n${icp.trim().slice(0, 4000)}` : "No separate ICP notes: infer the ideal customer from the business description."}${exampleBlock}`;
  // The main model gets 60 s. If it is busy (503/429/overloaded) or doesn't answer in time, one retry on a
  // lighter, faster model (Gemini flash-lite, or Haiku when only Anthropic is configured), also 60 s, so the
  // page answers or fails within about 2 minutes instead of waiting minutes per attempt.
  let out = await llm({ system: SYSTEM, user, jsonOnly: true, maxTokens: 2000, mockOutput: "{}", model: "sonnet", timeoutMs: 60_000 });
  const retryable = () => !!out.error && /\b(503|529|429|500|502|504)\b|overload|high demand|unavailable|rate|timed? ?out|timeout|aborted/i.test(out.error);
  if (retryable()) {
    const first = out.error;
    if (geminiReady()) {
      const g = await gemini({ system: SYSTEM, user: `${user}\n\nReturn ONLY valid JSON. No prose, no markdown fences.`, maxTokens: 2000, search: false, json: true, model: "gemini-3.5-flash-lite", timeoutMs: 60_000 });
      out = g.error || !g.text
        ? { ...out, error: `${first}; the lighter model also failed: ${g.error || "empty answer"}` }
        : { text: g.text, provider: "gemini", model: g.model, isLive: true, inputTokens: g.inputTokens, outputTokens: g.outputTokens };
    } else {
      const h = await llm({ system: SYSTEM, user, jsonOnly: true, maxTokens: 2000, mockOutput: "{}", model: "haiku", timeoutMs: 60_000 });
      out = h.error ? { ...h, error: `${first}; the lighter model also failed: ${h.error}` } : h;
    }
  }
  if (out.error || !out.isLive) return { summary: "", criteria: empty, provider: out.provider, examples, error: `The AI call failed: ${out.error || "no answer"}` };
  let j: Record<string, unknown>;
  try { j = parse(out.text); } catch { return { summary: "", criteria: empty, provider: out.provider, examples, error: "The AI answer wasn't valid JSON. Try again." }; }

  const industries = list(j.industries, 12).map((i) => INDUSTRY_BY_LC.get(i.toLowerCase())).filter((i): i is string => !!i);
  let empMin = num(j.empMin), empMax = num(j.empMax);
  if (empMin !== null && empMax !== null && empMin > empMax) [empMin, empMax] = [empMax, empMin];
  let revMin = num(j.revMin), revMax = num(j.revMax);
  if (revMin !== null && revMax !== null && revMin > revMax) [revMin, revMax] = [revMax, revMin];
  return {
    summary: String(j.summary || "").slice(0, 600),
    provider: `${out.provider} (${out.model})`,
    usage: { inputTokens: out.inputTokens, outputTokens: out.outputTokens },
    examples,
    criteria: {
      ...empty,
      terms: list(j.terms, 30),
      boostTerms: list(j.boostTerms, 12),
      excludeTerms: list(j.excludeTerms, 12),
      industries,
      countries: codes(j.countries),
      excludeCountries: codes(j.excludeCountries),
      avoidStaffIn: codes(j.avoidStaffIn),
      empMin, empMax, revMin, revMax,
      excludeJunk: true,
    },
  };
}
