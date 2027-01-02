import { countryCode } from "@/lib/enterprise/countries";
import { ENRICH_MENU } from "@/lib/enterprise/build-fields";
import { CREDIT_RATES, LOOKALIKE_RATE_TEXT, PEOPLE_RATE_TEXT, creditsLabel } from "@/lib/enterprise/pricing";
import { FIT_BANDS, SENIORITIES, SIZE_BANDS, searchIndustries, searchPlaces, searchTitles, type Filters, type OptionField } from "@/lib/mcp/filters";

export type Choice = { label: string; set?: Record<string, unknown>; note?: string };
export type Question = { id: string; question: string; about: string; choose: "one" | "many"; options: Choice[]; other: string; optional: boolean };

export const COMPANY_QUESTIONS = ["target", "company_size", "company_hq", "workforce_location", "show"] as const;
export const PEOPLE_QUESTIONS = ["job_titles", "people_per_company", "people_locations", "contact"] as const;

export type GuideArgs = Filters & { similar_to?: string; hint?: string; titles?: string[]; people_per_company?: number; people_locations?: string[]; contact?: string };

const many = (key: string, values: string[]): Choice[] => values.map((v) => ({ label: v, set: { [key]: [v] } }));

export function companyQuestions(a: GuideArgs, done: Set<string>, freePlan: boolean): Question[] {
  const has = (v?: unknown[]) => !!v?.length;
  const out: Question[] = [];
  if (!done.has("target") && !has(a.industries) && !a.similar_to && !a.name) {
    out.push({
      id: "target", question: "Which companies do you want?", choose: "many", optional: false,
      about: `Pick one or more industries, or name one company and Harvin finds companies like it. Searching by industry is free. A look-alike list uses ${LOOKALIKE_RATE_TEXT}${freePlan ? " and needs a paid plan; the preview is free" : ""}.`,
      options: [...many("industries", searchIndustries(a.hint || "", 10)), { label: "Companies similar to one I name", note: "Ask for its name or website and pass it as similar_to" }],
      other: "Any industry: harvin_options field=industries with a search word. A single company by name: pass name",
    });
  }
  if (!done.has("company_size") && a.size_min == null && a.size_max == null) {
    out.push({
      id: "company_size", question: "How big should the companies be?", choose: "one", optional: true, about: "Number of employees.",
      options: [{ label: "Any size" }, ...SIZE_BANDS.map(({ label, ...set }) => ({ label, set }))], other: "Any range: set size_min and size_max",
    });
  }
  if (!done.has("company_hq") && !has(a.locations) && !has(a.exclude_locations)) {
    out.push({
      id: "company_hq", question: "Where should the companies be headquartered?", choose: "many", optional: true, about: "Company HQ. Countries, states, cities or regions, to include or to leave out.",
      options: [{ label: "Anywhere" }, ...many("locations", searchPlaces("", false, 8))], other: "Any country, state or city in locations. To leave places out, use exclude_locations",
    });
  }
  if (!done.has("workforce_location") && !has(a.workforce_locations) && !has(a.exclude_workforce_locations)) {
    out.push({
      id: "workforce_location", question: "Does it matter where their team works?", choose: "many", optional: true,
      about: "Workforce location. With a company HQ as well, both must match: for example HQ in the United States with at least 20% of staff in India. If staff locations aren't known, the HQ country is used.",
      options: [{ label: "Doesn't matter" }, ...many("workforce_locations", searchPlaces("", true, 6))], other: "Any country in workforce_locations, with workforce_min_percent for the minimum share. To leave out, use exclude_workforce_locations",
    });
  }
  if (!done.has("show") && !a.show) {
    out.push({
      id: "show", question: "Which matches should Harvin show?", choose: "one", optional: true, about: "Net new companies aren't in any of your lists yet.",
      options: [{ label: "Total: every match", set: { show: "all" } }, { label: "Net new: not in my lists yet", set: { show: "net_new" } }, { label: "Saved: already in my lists", set: { show: "saved" } }], other: "",
    });
  }
  return out;
}

export function peopleQuestions(a: GuideArgs, done: Set<string>, freePlan: boolean, cap: number): Question[] {
  const out: Question[] = [];
  if (!done.has("job_titles") && !a.titles?.length) {
    out.push({
      id: "job_titles", question: "Which job titles should Harvin find?", choose: "many", optional: false,
      about: "Listed in search order: the first title is searched first. If a title isn't found at a company, Harvin finds the closest equivalent role.",
      options: many("titles", searchTitles(a.hint || "", 12)), other: "Any job title. Ideas for a team: harvin_options field=job_titles, e.g. query=marketing",
    });
  }
  if (!done.has("people_per_company") && !a.people_per_company) {
    out.push({
      id: "people_per_company", question: "How many people per company?", choose: "one", optional: true, about: `${PEOPLE_RATE_TEXT} where people are found, however many are found there. Up to ${cap} on your plan.`,
      options: [1, 2, 3, 5, 10].filter((n) => n <= cap).map((n) => ({ label: String(n), set: { people_per_company: n } })), other: `Any number from 1 to ${cap}`,
    });
  }
  if (!done.has("people_locations") && !a.people_locations?.length) {
    out.push({
      id: "people_locations", question: "Where should these people be based?", choose: "many", optional: true, about: "Countries only.",
      options: [{ label: "Anywhere" }, ...many("people_locations", searchPlaces("", true, 6))], other: "Any country",
    });
  }
  if (!done.has("contact") && !a.contact) {
    out.push({
      id: "contact", question: "Do you want contact details for them?", choose: "one", optional: true,
      about: `Revealed after the people are found, and charged only when found.${freePlan ? " Emails and phone numbers need a paid plan." : ""}`,
      options: [
        { label: "Names, titles and LinkedIn only", set: { contact: "none" } },
        { label: `Work emails (${creditsLabel(CREDIT_RATES.verifiedEmail)} each)`, set: { contact: "email" } },
        { label: `Phone numbers (${creditsLabel(CREDIT_RATES.phone)} each)`, set: { contact: "phone" } },
        { label: `Both (${creditsLabel(CREDIT_RATES.verifiedEmail + CREDIT_RATES.phone)} each)`, set: { contact: "both" } },
      ], other: "",
    });
  }
  return out;
}

export function optionsFor(field: OptionField, q: string, freePlan: boolean, cap: number): { about: string; use: string; options: Array<string | Record<string, unknown>> } {
  switch (field) {
    case "industries": return { about: "What the company does. A company matches if it is in any of the industries you pick. Use the names exactly as shown.", use: "industries", options: ["Any", ...searchIndustries(q, 25)] };
    case "locations": return { about: "Company HQ: where the company is headquartered. Countries, states, cities and regions, to include or leave out.", use: "locations or exclude_locations", options: searchPlaces(q, false, 25) };
    case "workforce_locations": return { about: "Countries where the company's employees work. If you also set a company HQ, both must match. Staff locations aren't known for every company; the HQ country is used for those.", use: "workforce_locations or exclude_workforce_locations, with workforce_min_percent (10 to 90)", options: searchPlaces(q, true, 25) };
    case "company_size": return { about: "Number of employees. Any range works; these are the usual bands.", use: "size_min and size_max", options: SIZE_BANDS };
    case "show": return { about: "Which matches to show.", use: "show", options: [{ value: "all", label: "Total: every match" }, { value: "net_new", label: "Net new: not in your lists yet" }, { value: "saved", label: "Saved: already in your lists" }] };
    case "score_fit": return { about: "Scores each company from 0 to 100 against your Company Profile (what you sell and who you win) and shows the best first. Free. More useful once the Company Profile is filled in.", use: "score_fit", options: [true, false].map((v) => ({ value: v })) };
    case "fit": return { about: "Fit bands, for picking companies from a scored search or list.", use: "fit", options: FIT_BANDS.map((b) => ({ ...b })) };
    case "job_titles": return { about: "Who to find at each company, in search order. Search by title or by team, such as marketing, finance, sales, IT, HR, product or procurement. Any other title works too.", use: "titles", options: searchTitles(q, 25) };
    case "people_locations": return { about: "Only people based in these countries. Leave empty for anywhere.", use: "people_locations", options: searchPlaces(q, true, 25).filter((x) => !!countryCode(x)) };
    case "people_per_company": return { about: `How many people to find at each company, up to ${cap} on your plan. The price is ${PEOPLE_RATE_TEXT} where people are found, however many.`, use: "people_per_company", options: [1, 2, 3, 5, 10].filter((n) => n <= cap).map((value) => ({ value })) };
    case "seniority": return { about: "Level of the person, worked out from the job title. For filtering people you already have.", use: "seniority in harvin_search_people", options: SENIORITIES };
    case "details": return { about: `Extra details Harvin can find for companies you select, charged only when found.${freePlan ? " Needs a paid plan." : ""}`, use: "details in harvin_add_details", options: ENRICH_MENU.map((c) => ({ value: c.key, label: c.label, about: c.hint, credits_per_company: c.price })) };
    case "contact": return { about: `Contact details for a person, charged only when found.${freePlan ? " Needs a paid plan." : ""}`, use: "kind in harvin_reveal_contact or harvin_reveal_contacts", options: [{ value: "email", label: "Verified work email", credits: CREDIT_RATES.verifiedEmail }, { value: "phone", label: "Phone number", credits: CREDIT_RATES.phone }] };
  }
}
