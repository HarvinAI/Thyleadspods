import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { POST as techPost } from "@/app/api/accounts/tech/route";
import { GET as buildsGet, POST as buildsPost } from "@/app/(enterprise)/api/data-building/builds/route";
import { GET as exploreGet, POST as explorePost } from "@/app/(enterprise)/api/data-building/explore/route";
import { GET as dataGet } from "@/app/(enterprise)/api/data-building/route";
import { POST as revealPost } from "@/app/(enterprise)/api/enterprise/reveal/route";
import { GET as signalsGet } from "@/app/(enterprise)/api/enterprise/signals/route";
import { POST as watchlistsPost } from "@/app/(enterprise)/api/sdr/watchlists/route";
import { PATCH as watchlistPatch } from "@/app/(enterprise)/api/sdr/watchlists/[id]/route";
import { ENRICH_MENU } from "@/lib/enterprise/build-fields";
import { dbHref } from "@/lib/enterprise/db-nav";
import { chargeExport, chargeLeadExport } from "@/lib/enterprise/export-credits";
import { isFreePlan, requireFeature } from "@/lib/enterprise/free-plan";
import { CREDIT_RATES, EXPORT_RATE_TEXT, FREE_LEADS_PER_COMPANY, MAX_LEADS_PER_COMPANY, PEOPLE_RATE_TEXT, peopleCredits } from "@/lib/enterprise/pricing";
import { costOf } from "@/lib/enterprise/reveal-rules";
import { csvOf } from "@/lib/enterprise/sdr-book";
import { callGet, callPatch, callPost, type Called } from "@/lib/mcp/call";
import { DETAIL_KEYS, FILTERS, FiltersObject, OPTION_FIELDS, bandOf, icpFrom, peopleCountries, scopeOf, type Filters } from "@/lib/mcp/filters";
import { COMPANY_QUESTIONS, PEOPLE_QUESTIONS, companyQuestions, optionsFor, peopleQuestions } from "@/lib/mcp/guide";
import { cell, companiesText, fail, failed, fmt, needsConfirm, plural, recOf, reply, rowsOf, str, type Ctx, type Out, type Row } from "@/lib/mcp/reply";

const BUILDS = "/api/data-building/builds";
const EXPLORE = "/api/data-building/explore";
const DATA = "/api/data-building";
const REVEAL = "/api/enterprise/reveal";
const WATCHLISTS = "/api/sdr/watchlists";
const MAX_PICK = 2000;
const REVEAL_PAGE = 5;
const EXPORT_PAGE = 200;

const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const companyList = z.array(z.object({ domain: z.string().min(3).max(200), name: z.string().max(200).optional() })).min(1).max(MAX_PICK);

const PICK = {
  companies: companyList.optional().describe("Companies picked by hand, by website"),
  list_id: z.string().max(80).optional().describe("Or: take companies from this saved list"),
  search: FiltersObject.optional().describe("Or: take companies from a search, with the same filters used in harvin_search_companies"),
  top: z.number().int().min(1).max(MAX_PICK).optional().describe("With list_id or search: only the first N, in the order shown"),
  fit: z.array(z.enum(["high", "medium", "low"])).max(3).optional().describe("With list_id or search: only these fit bands"),
};
type Pick = { companies?: Array<{ domain: string; name?: string }>; list_id?: string; search?: Filters; top?: number; fit?: Array<"high" | "medium" | "low"> };
type Picked = { items: Array<{ domain: string; name: string; score?: number }>; from: string };

export const isOut = (v: unknown): v is Out => !!v && typeof v === "object" && Array.isArray((v as Out).content);

async function searchApi(ctx: Ctx, f: Filters, extra: Row): Promise<Called | Out> {
  const { icp, problems } = icpFrom(f);
  if (problems.length) return fail(`Fix these filters first, then search again:\n- ${problems.join("\n- ")}`);
  return callPost(explorePost, ctx.origin, EXPLORE, ctx.me.email, {
    action: "search", icp, scope: scopeOf(f.show), q: f.name || "", listId: f.show === "saved" ? (f.list_ids || []).join(",") : "", profileId: "own", score: f.score_fit === true, ...extra,
  });
}

export async function resolvePick(ctx: Ctx, a: Pick): Promise<Picked | Out> {
  const given = [a.companies, a.list_id, a.search].filter(Boolean).length;
  if (given !== 1) return fail("Say which companies: pass exactly one of companies, list_id or search.");
  const cut = (items: Picked["items"]) => {
    const seen = new Set<string>();
    const wanted = items.filter((c) => c.domain && !seen.has(c.domain) && seen.add(c.domain) && (!a.fit?.length || (c.score !== undefined && a.fit.includes(bandOf(c.score)))));
    return wanted.slice(0, a.top || MAX_PICK);
  };
  if (a.companies) return { items: cut(a.companies.map((c) => ({ domain: c.domain.trim().toLowerCase(), name: str(c.name) }))), from: "the companies given" };
  if (a.list_id) {
    const r = await callGet(buildsGet, ctx.origin, BUILDS, ctx.me.email, { view: "ranked", id: a.list_id });
    if (!r.ok) return failed(r, "Couldn't read that list.");
    const all = rowsOf(r.data.items);
    const items = cut(all.map((x) => ({ domain: str(x.domain), name: str(x.name), ...(typeof x.score === "number" ? { score: x.score } : {}) })));
    return items.length ? { items, from: `${items.length < all.length ? `the ${fmt(all.length)} in ` : ""}“${str(recOf(r.data.run).name) || "that list"}”` } : fail("No companies in that list match.");
  }
  const scored = a.search!.score_fit === true || !!a.fit?.length;
  const r = await searchApi(ctx, { ...a.search!, score_fit: scored }, { offset: 0, per: 2 });
  if (isOut(r)) return r;
  if (!r.ok) return failed(r, "Couldn't run that search.");
  const items = cut(rowsOf(r.data.fits).map((x) => ({ domain: str(x.domain), name: str(x.name), ...(scored ? { score: Number(x.score) || 0 } : {}) })));
  return items.length ? { items, from: Number(r.data.total) > items.length ? `the ${fmt(Number(r.data.total))} matches` : "that search" } : fail("No companies match that search.");
}

async function planOf(ctx: Ctx) {
  const free = await isFreePlan(ctx.me.companyId);
  return { free, cap: free ? FREE_LEADS_PER_COMPANY : MAX_LEADS_PER_COMPANY };
}

const link = (ctx: Ctx, tab: string, extra: Record<string, string> = {}) => `${ctx.site}/dashboard${dbHref(tab, extra)}`;

type Person = { name: string; title: string; company: string; domain: string; linkedin: string; location: string; email: string; phone: string; list_id?: string };

const leadPerson = (l: Row, listId: string): Person => {
  const f = recOf(l.fields);
  return {
    name: str(l.name), title: cell(f.job_title), company: str(l.accountName), domain: str(l.accountDomain), linkedin: cell(f.linkedin_url),
    location: cell(f.person_location) || [cell(f.person_city), cell(f.person_country)].filter(Boolean).join(", "), email: cell(f.email), phone: cell(f.phone), list_id: listId,
  };
};
const bookPerson = (l: Row): Person => ({
  name: str(l.name), title: str(l.title), company: str(l.accountName), domain: str(l.accountDomain), linkedin: str(l.linkedin), location: str(l.location), email: str(l.email), phone: str(l.phone),
});

const PEOPLE_FILTERS = {
  search: z.string().max(120).optional().describe("Name, title, email or company contains this"),
  list_ids: z.array(z.string().max(80)).max(50).optional().describe("Only people at companies in these lists. Leave out for all lists"),
  titles: z.array(z.string().max(120)).max(25).optional().describe("Job title contains any of these"),
  seniority: z.array(z.string().max(40)).max(7).optional().describe("C-Level, Founder, VP, Head, Director, Manager, Individual Contributor"),
  countries: z.array(z.string().max(80)).max(30).optional().describe("As shown in the countries of the options this tool returns"),
  cities: z.array(z.string().max(80)).max(30).optional(),
  states: z.array(z.string().max(80)).max(30).optional(),
  company: z.string().max(120).optional().describe("Company name or website contains this"),
  industries: z.array(z.string().max(120)).max(20).optional().describe("Industry of the person's company"),
  company_size_min: z.number().int().min(0).optional(),
  company_size_max: z.number().int().min(0).optional(),
  fit_min: z.number().int().min(0).max(100).optional().describe("Company fit score at least this"),
  has: z.array(z.enum(["email", "phone", "linkedin", "noemail", "nophone"])).max(5).optional().describe("Contact details the person must have, or must not have yet"),
};
type PeopleFilters = z.infer<z.ZodObject<typeof PEOPLE_FILTERS>>;

const peopleParams = (a: PeopleFilters) => ({
  view: "dbleads", segment: "all", q: a.search, lists: a.list_ids?.join(","), title: a.titles?.join("|"), seniority: a.seniority?.join("|"), country: a.countries?.join("|"), city: a.cities?.join("|"), state: a.states?.join("|"),
  company: a.company, acctIndustry: a.industries?.join("|"), sizeMin: a.company_size_min, sizeMax: a.company_size_max, fitMin: a.fit_min, has: a.has?.join("|"),
});

export function registerWorkflowTools(server: McpServer, ctx: Ctx) {
  const actor = ctx.me.email;
  const get = (path: string, params: Record<string, string | number | undefined>, h: Parameters<typeof callGet>[0]) => callGet(h, ctx.origin, path, actor, params);
  const post = (path: string, body: Row, h: Parameters<typeof callPost>[0]) => callPost(h, ctx.origin, path, actor, body);

  server.registerTool("harvin_guide", {
    title: "Guided search: what to ask next",
    description: "Start here when someone wants leads, companies or people. Returns the same questions the Harvin website asks, each with its choices, plus how many companies match so far. Pass what the user already told you, ask them the questions that come back with the choices shown, then call again with their answers until ready is true. Put the id of any question the user skips or answers with 'any' in skipped. Free.",
    inputSchema: {
      stage: z.enum(["companies", "people"]).optional().describe("companies = choose which companies (first). people = choose who to find at them (after the companies are chosen)"),
      hint: z.string().max(120).optional().describe("A word from the user's request to tailor the choices, e.g. 'fintech' for industries or 'marketing' for job titles"),
      ...FILTERS,
      similar_to: z.string().max(200).optional().describe("Website of a company to find look-alikes of"),
      titles: z.array(z.string().max(120)).max(25).optional().describe("People stage: job titles in search order"),
      people_per_company: z.number().int().min(1).max(MAX_LEADS_PER_COMPANY).optional(),
      people_locations: z.array(z.string().max(80)).max(30).optional(),
      contact: z.enum(["none", "email", "phone", "both"]).optional(),
      skipped: z.array(z.enum([...COMPANY_QUESTIONS, ...PEOPLE_QUESTIONS])).max(12).optional().describe("Questions the user skipped or answered with 'any'"),
    },
    annotations: READ,
  }, async (a) => {
    const done = new Set<string>(a.skipped || []);
    const plan = await planOf(ctx);
    const how = "Ask the user these questions with the choices shown. If your app can show pickable choices, use it. Otherwise list them as numbered choices. They can pick, type their own answer, skip, or ask what something means (harvin_options explains every filter). Don't answer for them.";
    if (a.stage === "people") {
      const questions = peopleQuestions(a, done, plan.free, plan.cap);
      const places = peopleCountries(a.people_locations);
      if (places.unknown.length) return fail(`People location takes countries only. Not a country: ${places.unknown.join(", ")}.`);
      const ready = !!a.titles?.length && !questions.length;
      return reply({
        stage: "people", ready, questions,
        ...(ready ? { next: { tool: "harvin_find_people", with: { titles: a.titles, people_per_company: a.people_per_company, locations: a.people_locations }, also: "Add list_id, search or companies to say where. It shows the cost first.", then: a.contact && a.contact !== "none" ? `When the list is ready, reveal ${a.contact === "both" ? "emails and phone numbers" : a.contact === "phone" ? "phone numbers" : "emails"} with harvin_reveal_contacts.` : "When the list is ready, read it with harvin_list_people." } } : {}),
      }, ready ? "Everything needed to find people is set." : how);
    }
    const { problems } = icpFrom(a);
    if (problems.length) return fail(`Check these with the user:\n- ${problems.join("\n- ")}`);
    const questions = companyQuestions(a, done, plan.free);
    const started = !!(a.industries?.length || a.locations?.length || a.exclude_locations?.length || a.workforce_locations?.length || a.exclude_workforce_locations?.length || a.name || a.size_min != null || a.size_max != null);
    let matches: Row | undefined;
    if (started && !a.similar_to) {
      const r = await searchApi(ctx, { ...a, score_fit: false }, { offset: 0, per: 1 });
      if (!isOut(r) && r.ok) { const c = recOf(r.data.counts); matches = { total: c.all, net_new: c.new, saved: c.saved, approximate: !!r.data.approx }; }
    }
    const ready = !questions.length;
    const filters = Object.fromEntries((Object.keys(FILTERS) as Array<keyof Filters>).filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
    return reply({
      stage: "companies", ready, ...(matches ? { matches_so_far: matches } : {}), filters_so_far: { ...filters, ...(a.similar_to ? { similar_to: a.similar_to } : {}) }, questions,
      ...(ready ? {
        next: a.similar_to
          ? { tool: "harvin_preview_lookalikes", with: { domain: a.similar_to }, then: "Show the examples, then build the list with harvin_create_list and lookalike_domain. It shows the cost first." }
          : { tool: "harvin_search_companies", with: filters, then: "Show the companies, then ask what to do next from next_steps." },
      } : {}),
    }, ready ? "Everything needed to search is set." : how);
  });

  server.registerTool("harvin_options", {
    title: "Choices and meaning of any filter",
    description: "Explains one filter or choice and lists what can be picked, optionally narrowed by a search word. Use it whenever the user asks what an option means or what they can choose, and to find the exact name of an industry, place or job title. Free.",
    inputSchema: { field: z.enum(OPTION_FIELDS), query: z.string().max(120).optional().describe("Search word, e.g. 'fintech', 'Pune', 'marketing'") },
    annotations: READ,
  }, async ({ field, query }) => {
    const plan = await planOf(ctx);
    const o = optionsFor(field, query || "", plan.free, plan.cap);
    return reply({ field, meaning: o.about, pass_as: o.use, options: o.options, ...(o.options.length ? {} : { note: "Nothing matches that word. Try another one." }) });
  });

  server.registerTool("harvin_search_companies", {
    title: "Search companies",
    description: "Searches the whole Harvin company database with the same filters as the website, and returns the companies with totals for all, net new and saved. Set score_fit to rank them against the user's Company Profile. Free. If the user's request leaves the main filters open, call harvin_guide first and ask them.",
    inputSchema: { ...FILTERS, page: z.number().int().min(1).optional().describe("Every match can be reached by page"), per_page: z.number().int().min(5).max(50).optional().describe("Default 25") },
    annotations: READ,
  }, async ({ page, per_page, ...f }) => {
    const per = per_page || 25, no = page || 1;
    const r = await searchApi(ctx, f, { offset: (no - 1) * per, per });
    if (isOut(r)) return r;
    if (!r.ok) return failed(r, "Couldn't search companies right now.");
    const counts = recOf(r.data.counts), scores = recOf(r.data.scores), ratings = recOf(r.data.ratings), cards = recOf(r.data.cards);
    const fits = rowsOf(r.data.fits);
    const total = Number(r.data.total) || 0, reach = Math.min(total, Number(r.data.ranked) || 0, r.data.limit == null ? Infinity : Number(r.data.limit));
    const companies = rowsOf(r.data.hits).map((h) => {
      const d = str(h.domain), s = recOf(scores[d]), c = recOf(cards[d]);
      return {
        name: h.name, domain: d, linkedin: h.linkedinUrl, industry: h.industry, type: h.type || c.type || "", employees: h.employees ?? h.size, hq: [h.city, h.country].filter(Boolean).join(", "), founded: h.foundedYear ?? c.foundedYear ?? null,
        ...(typeof s.score === "number" ? { fit_score: s.score, fit: bandOf(s.score), why: s.reason } : {}), ...(ratings[d] ? { your_rating: ratings[d] } : {}),
      };
    });
    return reply({
      totals: { total: counts.all, net_new: counts.new, saved: counts.saved, approximate: !!r.data.approx }, showing: f.show || "all", page: no, pages: Math.max(1, Math.ceil(reach / per)), companies,
      ...(f.score_fit && fits.length ? { fit_counts: Object.fromEntries((["high", "medium", "low"] as const).map((b) => [b, fits.filter((x) => bandOf(Number(x.score) || 0) === b).length])) } : {}),
      ...(r.data.limit != null && Number(r.data.limit) < total ? { plan_limit: `The Free plan shows ${r.data.limit} companies per search. Paid plans show every match.` } : reach < total ? { note: `${fmt(reach)} of these can be opened here. Build a list with harvin_create_list to get every match.` } : {}),
      next_steps: companies.length ? [
        ...(f.score_fit ? [] : [{ choice: "Score them against my Company Profile, best first (free)", tool: "harvin_search_companies", with: { score_fit: true } }]),
        { choice: total > 1000 ? "Save up to the first 1,000 to a list (free)" : "Save some or all of them to a list (free)", tool: "harvin_save_companies" },
        ...(total > 1000 ? [{ choice: `Build a list with all ${fmt(total)} matches (free)`, tool: "harvin_create_list" }] : []),
        { choice: `Find people at them (${PEOPLE_RATE_TEXT} where people are found)`, tool: "harvin_guide", with: { stage: "people" } },
        { choice: "Add details such as website traffic, funding stage or revenue", tool: "harvin_add_details" },
        { choice: "Open one company: about, fit, people, signals, technologies (free)", tool: "harvin_company_details" },
        { choice: "Add them to a watchlist (free)", tool: "harvin_add_to_watchlist" },
        { choice: "Change the filters", tool: "harvin_guide" },
      ] : [{ choice: "Change or remove a filter", tool: "harvin_guide" }],
    }, companies.length ? "Show these companies, then offer the user the next_steps as choices." : "No companies match. Offer to remove or change a filter.");
  });

  server.registerTool("harvin_company_details", {
    title: "One company in full",
    description: "Everything Harvin knows about one company: what it does, size, HQ, technologies, fit score with the reason, people already found there, extra details and buying signals found so far. Free. Set scan_technologies to scan its website now.",
    inputSchema: { domain: z.string().min(3).max(200), scan_technologies: z.boolean().optional().describe("Scan the website for the tools it uses. Takes up to a minute") },
    annotations: { ...READ, openWorldHint: true },
  }, async ({ domain, scan_technologies }) => {
    const [c, score, people, values, signals, tech] = await Promise.all([
      get(EXPLORE, { view: "company", domain }, exploreGet), post(EXPLORE, { action: "score", domains: [domain], icp: {}, profileId: "own" }, explorePost), get(EXPLORE, { view: "people", domain }, exploreGet),
      post(EXPLORE, { action: "values", domains: [domain] }, explorePost), get("/api/enterprise/signals", { domains: domain }, signalsGet), scan_technologies ? post("/api/accounts/tech", { domain, force: true }, techPost) : null,
    ]);
    if (!c.ok && !rowsOf(people.data.people).length) return failed(c, "Couldn't load this company.");
    const co = recOf(c.data.company), key = str(co.domain) || domain.toLowerCase();
    const s = recOf(recOf(score.data.scores)[key]);
    const found = recOf(recOf(values.data.values)[key]);
    return reply({
      company: { name: co.name, domain: key, linkedin: co.linkedinUrl, industry: co.industry, type: co.type, employees: co.employees ?? co.size, founded: co.foundedYear, hq: co.hq, about: str(co.about || co.siteDescription).slice(0, 1200), specialties: co.specialties, technologies: co.tech, parent: co.parent },
      ...(typeof s.score === "number" ? { fit: { score: s.score, band: bandOf(s.score), why: s.reason } } : {}), your_rating: c.data.rating || null,
      details: Object.fromEntries(Object.entries(found).map(([k, v]) => [k, recOf(v).value || recOf(v).state])),
      people: rowsOf(people.data.people).slice(0, 50).map((p) => ({ name: p.name, title: p.title, linkedin: p.linkedin, email: p.email, phone: p.phone })), finding_people_now: !!people.data.running,
      signals: signals.ok ? signals.data.revealed : [],
      ...(tech ? { scanned_technologies: tech.ok ? rowsOf(tech.data.technologies).map((t) => ({ name: t.name, category: t.category })) : str(tech.data.error), ...(tech.data.message ? { scan_note: tech.data.message } : {}) } : {}),
      next_steps: [{ choice: "Find people here", tool: "harvin_find_people" }, { choice: "Find companies like this one", tool: "harvin_preview_lookalikes" }, { choice: "Find new buying signals and keep watching", tool: "harvin_monitor_company" }, { choice: "Save it to a list", tool: "harvin_save_companies" }],
    });
  });

  server.registerTool("harvin_rate_company", {
    title: "Set your own fit rating",
    description: "Marks a company as high, medium, low or no fit for the whole team, as on the website. rating=clear removes it. Free.",
    inputSchema: { domain: z.string().min(3).max(200), name: z.string().max(200).optional(), rating: z.enum(["high", "medium", "low", "no", "clear"]) },
    annotations: { ...WRITE, idempotentHint: true },
  }, async ({ domain, name, rating }) => {
    const r = await post(EXPLORE, { action: "rate", domain, name: name || "", rating: rating === "clear" ? "" : rating }, explorePost);
    return r.ok ? reply({ ok: true, rating: r.data.rating }) : failed(r, "Couldn't save that rating.");
  });

  server.registerTool("harvin_save_companies", {
    title: "Save companies to a list",
    description: "Saves companies to a new list, or adds them to an existing one. Pick them by hand, or take the top N or the fit bands from a search. Companies on the exclusion list are skipped. Free. Ask the user which companies and what to call the list.",
    inputSchema: { ...PICK, new_list_name: z.string().min(1).max(120).optional(), add_to_list_id: z.string().max(80).optional().describe("Add to this existing list instead of a new one") },
    annotations: WRITE,
  }, async ({ new_list_name, add_to_list_id, ...pick }) => {
    if (!new_list_name && !add_to_list_id) return fail("Ask the user for a name for the new list, or which existing list to add to (harvin_lists).");
    const p = await resolvePick(ctx, pick);
    if (isOut(p)) return p;
    const r = await post(BUILDS, { action: "saveCompanies", companyProfileId: "own", ...(add_to_list_id ? { id: add_to_list_id } : { name: new_list_name }), items: p.items }, buildsPost);
    if (!r.ok) return failed(r, "Couldn't save these companies.");
    const id = str(r.data.id);
    return reply({
      list_id: id, name: r.data.name, added: r.data.added, already_there: r.data.already, skipped_by_exclusions: r.data.skipped, open_in_harvin: link(ctx, "builds", { list: id }),
      next_steps: [{ choice: "Find people at these companies", tool: "harvin_guide", with: { stage: "people" }, then: "harvin_find_people with this list_id" }, { choice: "Add details", tool: "harvin_add_details" }, { choice: "Export the companies", tool: "harvin_export" }],
    }, `${str(r.data.message)} Use this list_id for the next steps so the same companies are used.`);
  });

  server.registerTool("harvin_remove_from_list", {
    title: "Remove companies from a list",
    description: "Takes companies out of a list. The rest of the list stays. Free.",
    inputSchema: { list_id: z.string().min(3).max(80), domains: z.array(z.string().min(3).max(200)).min(1).max(2000) },
    annotations: { ...WRITE, destructiveHint: true },
  }, async ({ list_id, domains }) => {
    const r = await post(BUILDS, { action: "removeCompanies", id: list_id, domains }, buildsPost);
    return r.ok ? reply({ ok: true, removed: r.data.removed, message: r.data.message }) : failed(r, "Couldn't remove these companies.");
  });

  server.registerTool("harvin_add_to_watchlist", {
    title: "Add to a watchlist",
    description: "Adds companies, or people, to an existing watchlist or a new one. Free.",
    inputSchema: {
      watchlist_id: z.string().max(80).optional().describe("From harvin_watchlists"), new_watchlist_name: z.string().min(1).max(120).optional(), ...PICK,
      people: z.array(z.object({ name: z.string().max(200), title: z.string().max(200).optional(), company: z.string().max(200).optional(), domain: z.string().max(200).optional(), linkedin: z.string().max(300).optional(), email: z.string().max(200).optional(), phone: z.string().max(60).optional(), location: z.string().max(200).optional() })).min(1).max(500).optional().describe("People instead of companies"),
    },
    annotations: WRITE,
  }, async ({ watchlist_id, new_watchlist_name, people, ...pick }) => {
    if (!watchlist_id === !new_watchlist_name) return fail("Pass either watchlist_id or new_watchlist_name.");
    let what: Row;
    if (people) what = { people: people.map((p) => ({ name: p.name, title: p.title || "", company: p.company || "", companyDomain: p.domain || "", linkedin: p.linkedin || "", email: p.email || "", phone: p.phone || "", location: p.location || "" })) };
    else {
      const p = await resolvePick(ctx, pick);
      if (isOut(p)) return p;
      what = { companies: p.items.map((c) => ({ domain: c.domain, name: c.name || c.domain })) };
    }
    const r = watchlist_id ? await callPatch(watchlistPatch, ctx.origin, WATCHLISTS, watchlist_id, actor, what) : await post(WATCHLISTS, { name: new_watchlist_name, listType: people ? "people" : "accounts", ...what }, watchlistsPost);
    return r.ok ? reply({ ok: true, watchlist_id: r.data.id || watchlist_id, name: r.data.name, ...(r.data.added === undefined ? {} : { added: r.data.added }), size: r.data.count }) : failed(r, "Couldn't update that watchlist.");
  });

  server.registerTool("harvin_add_details", {
    title: "Add details to companies",
    description: `Finds extra details for companies you pick: ${ENRICH_MENU.map((c) => `${c.label.toLowerCase()} (${c.price ? `${c.price} credits` : "free"})`).join(", ")}. Charged per company only when found. First call returns the cost; call again with confirm: true. Read the results with harvin_details_status.`,
    inputSchema: { ...PICK, details: z.array(z.enum(DETAIL_KEYS as [string, ...string[]])).min(1).max(DETAIL_KEYS.length), confirm: z.boolean().optional() },
    annotations: WRITE,
  }, async ({ details, confirm, ...pick }) => {
    const p = await resolvePick(ctx, pick);
    if (isOut(p)) return p;
    const columns = ENRICH_MENU.filter((c) => details.includes(c.key));
    const each = columns.reduce((n, c) => n + c.price, 0), labels = columns.map((c) => c.label.toLowerCase()).join(", ");
    if (!confirm) {
      const locked = await requireFeature(ctx.me.companyId, "enrichColumn");
      if (locked) return fail(str(((await locked.json().catch(() => ({}))) as Row).error) || "Adding details isn't included in this plan.");
      return needsConfirm(ctx, each * p.items.length, `This looks up ${labels} for ${companiesText(p.items.length)} from ${p.from}, charged only for what is found.`, { companies: p.items.length, credits_per_company: each });
    }
    const r = await post(BUILDS, { action: "enrichAccounts", columns: columns.map((c) => c.key), items: p.items.map((c) => ({ domain: c.domain, name: c.name })) }, buildsPost);
    if (!r.ok) return failed(r, "Couldn't start adding these details.");
    return reply({ job_id: r.data.id, companies: r.data.accounts, details: r.data.columns, domains: p.items.slice(0, 200).map((c) => c.domain) }, "Looking these up now. Read them with harvin_details_status and these domains in a minute or two.");
  });

  server.registerTool("harvin_details_status", {
    title: "Read added details",
    description: "Extra details found so far for companies: website traffic, store count, funding stage, technologies, annual revenue. Shows which are still being looked up. Free.",
    inputSchema: { domains: z.array(z.string().min(3).max(200)).min(1).max(200) },
    annotations: READ,
  }, async ({ domains }) => {
    const r = await post(EXPLORE, { action: "values", domains }, explorePost);
    return r.ok ? reply({ companies: r.data.values }) : failed(r, "Couldn't read these details.");
  });

  server.registerTool("harvin_find_people", {
    title: "Find people at companies",
    description: `Finds decision-makers with the given job titles, as a new list. Say where with one of: list_id, search, or companies. Uses ${PEOPLE_RATE_TEXT} where people are found, however many; nothing where no one is found. If the user hasn't said which titles, call harvin_guide with stage=people first. First call returns the cost; call again with confirm: true.`,
    inputSchema: {
      ...PICK,
      titles: z.array(z.string().min(1).max(120)).min(1).max(25).describe("Job titles in search order, e.g. ['CEO', 'Head of Sales']"),
      people_per_company: z.number().int().min(1).max(MAX_LEADS_PER_COMPANY).optional().describe("Default 3"),
      locations: z.array(z.string().max(80)).max(30).optional().describe("Only people based in these countries"),
      list_name: z.string().max(100).optional(),
      confirm: z.boolean().optional(),
    },
    annotations: WRITE,
  }, async ({ titles, people_per_company, locations, list_name, confirm, ...pick }) => {
    const places = peopleCountries(locations);
    if (places.unknown.length) return fail(`People location takes countries only. Not a country: ${places.unknown.join(", ")}.`);
    const p = await resolvePick(ctx, pick);
    if (isOut(p)) return p;
    const plan = await planOf(ctx);
    const each = Math.min(people_per_company || 3, plan.cap), n = p.items.length;
    if (!confirm) return needsConfirm(ctx, peopleCredits(n), `This looks for ${titles.join(", ")} at ${companiesText(n)} from ${p.from}, up to ${each} people each${places.codes.length ? `, based in ${locations!.join(", ")}` : ""}. It uses ${PEOPLE_RATE_TEXT} where people are found.`, { companies: n, up_to_people: n * each });
    const first = p.items[0].name || p.items[0].domain;
    const name = list_name || (n > 1 ? `${first.slice(0, 60)} and ${fmt(n - 1)} more` : first);
    const r = await post(BUILDS, { action: "findPeople", name, items: p.items.map((c) => ({ domain: c.domain, name: c.name })), lead: { titles, leadsPerAccount: each, leadLocations: places.codes } }, buildsPost);
    if (!r.ok) return failed(r, "Couldn't start the people search.");
    const id = str(r.data.id);
    return reply({
      list_id: id, companies: r.data.accounts, open_in_harvin: link(ctx, "builds", { list: id, view: "people" }),
      next_steps: [{ choice: "Check progress", tool: "harvin_list_status" }, { choice: "Read the people", tool: "harvin_list_people" }, { choice: "Reveal emails or phone numbers", tool: "harvin_reveal_contacts" }, { choice: "Export them", tool: "harvin_export" }],
    }, `${str(r.data.message)} Check harvin_list_status, then read them with harvin_list_people.`);
  });

  server.registerTool("harvin_search_people", {
    title: "Search people you already have",
    description: "Searches everyone found or saved across the user's lists, with the same filters as the People view on the website: title, seniority, place, company, size, fit and which contact details they have. Also returns the choices available for each filter. Free. To find new people, use harvin_find_people.",
    inputSchema: { ...PEOPLE_FILTERS, page: z.number().int().min(1).optional(), per_page: z.number().int().min(5).max(100).optional() },
    annotations: READ,
  }, async ({ page, per_page, ...f }) => {
    const r = await get(DATA, { ...peopleParams(f), page: page || 1, per: per_page || 25 }, dataGet);
    if (!r.ok) return failed(r, "Couldn't search people.");
    const o = recOf(r.data.options);
    const top = (k: string) => rowsOf(o[k]).slice(0, 12).map((x) => ({ value: x.value, count: x.count }));
    return reply({
      total: r.data.total, page: r.data.page, pages: r.data.pages, people: rowsOf(r.data.items).map(bookPerson),
      options: { seniority: top("seniority"), countries: top("countries"), states: top("states"), cities: top("cities"), industries: top("industries") },
      next_steps: [{ choice: "Narrow these down", tool: "harvin_search_people" }, { choice: "Reveal emails or phone numbers", tool: "harvin_reveal_contacts" }, { choice: "Export them", tool: "harvin_export" }, { choice: "Find new people", tool: "harvin_find_people" }],
    });
  });

  server.registerTool("harvin_reveal_contacts", {
    title: "Reveal emails or phones for several people",
    description: `Finds verified work emails (${CREDIT_RATES.verifiedEmail} credit each) or phone numbers (${CREDIT_RATES.phone} credits each) for people you pass in, or for everyone in a list. Charged only when found; people already revealed cost nothing. First call returns the cost; call again with confirm: true. Works through ${REVEAL_PAGE} people per call: keep calling with next_page until it is empty or the user's limit is reached.`,
    inputSchema: {
      kind: z.enum(["email", "phone"]),
      people: z.array(z.object({ name: z.string().max(200).optional(), linkedin: z.string().max(300).optional(), title: z.string().max(200).optional(), company: z.string().max(200).optional(), domain: z.string().max(200).optional(), list_id: z.string().max(80).optional() })).min(1).max(REVEAL_PAGE).optional(),
      list_id: z.string().max(80).optional().describe("Or: everyone in this list"),
      page: z.number().int().min(1).optional().describe("With list_id: next_page from the last call"),
      confirm: z.boolean().optional(),
    },
    annotations: { ...WRITE, openWorldHint: true },
  }, async ({ kind, people, list_id, page, confirm }) => {
    if (!people === !list_id) return fail("Pass either people or list_id.");
    const word = kind === "phone" ? "phone numbers" : "work emails";
    const plan = await planOf(ctx);
    if (plan.free) return fail("Emails and phone numbers aren't included on the free plan. Upgrade to Starter or above to reveal them.");
    let batch: Array<Partial<Person>> = people || [], next = 0;
    if (list_id) {
      const no = page || 1;
      const r = await get(BUILDS, { view: "leads", id: list_id, page: no, per: REVEAL_PAGE }, buildsGet);
      if (!r.ok) return failed(r, "Couldn't read the people in that list.");
      if (!confirm) {
        const m = await get(BUILDS, { view: "leads", id: list_id, page: 1, per: REVEAL_PAGE, has: kind === "phone" ? "nophone" : "noemail" }, buildsGet);
        if (!m.ok) return failed(m, "Couldn't read the people in that list.");
        const missing = Number(m.data.total) || 0;
        if (!missing) return reply({ people: r.data.total, missing: 0 }, `Everyone in this list already has ${kind === "phone" ? "a phone number" : "an email"}, or the list has no people yet.`);
        return needsConfirm(ctx, costOf(kind) * missing, `This looks for ${word} for ${plural(missing, "person", "people")} in this list, charged only when found.`, { people: missing, note: "The user can also choose a smaller number, or pick people by hand." });
      }
      batch = no > Number(r.data.pages) ? [] : rowsOf(r.data.items).map((l) => leadPerson(l, list_id)).filter((p) => !(kind === "phone" ? p.phone : p.email));
      next = no < Number(r.data.pages) ? no + 1 : 0;
    } else if (!confirm) return needsConfirm(ctx, costOf(kind) * batch.length, `This looks for ${word} for ${plural(batch.length, "person", "people")}, charged only when found.`);
    const seen = new Set<string>();
    batch = batch.filter((p) => { const k = (p.linkedin || `${p.name || ""}|${p.domain || p.company || ""}`).trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[/?#]+$/, ""); return !seen.has(k) && !!seen.add(k); });
    const projects = new Map<string, string>();
    for (const id of new Set(batch.map((p) => p.list_id || "").filter(Boolean))) {
      const run = await get(BUILDS, { view: "run", id }, buildsGet);
      projects.set(id, str(recOf(run.data.run).projectId));
    }
    const results: Row[] = [];
    let stopped = "", at = 0;
    const work = async () => {
      while (at < batch.length && !stopped) {
        const p = batch[at++];
        if (!p.linkedin && !(p.name && (p.domain || p.company))) { results.push({ name: p.name, status: "error", message: "Needs a LinkedIn URL, or a name plus company website." }); continue; }
        const r = await post(REVEAL, { kind, projectId: projects.get(p.list_id || "") || "", contact: { name: p.name, linkedin: p.linkedin, title: p.title, company: p.company, domain: p.domain } }, revealPost);
        const status = str(r.data.status) || (r.ok ? "error" : "failed");
        if (status === "no_credits" || status === "locked") stopped = str(r.data.message || r.data.error);
        results.push({ name: p.name, company: p.company || p.domain, status, value: r.data.value || "", credits_used: r.ok && status === "revealed" ? r.data.credits ?? 0 : 0, key: r.data.key, ...(status === "revealed" ? {} : { message: r.data.message || r.data.error || "" }) });
      }
    };
    await Promise.all(Array.from({ length: REVEAL_PAGE }, work));
    const used = results.reduce((n, r) => n + (Number(r.credits_used) || 0), 0);
    return reply({ results, credits_used: used, next_page: stopped ? null : next || null, ...(stopped ? { stopped } : {}) },
      stopped ? `Stopped: ${stopped}` : [results.some((r) => r.status === "pending") ? "Some are still being searched. Check them with harvin_reveal_status and their keys in a minute or two." : "", next ? `More people are left. Call again with page: ${next} and confirm: true, unless the user set a smaller limit.` : ""].filter(Boolean).join(" ") || undefined);
  });

  server.registerTool("harvin_export", {
    title: "Export leads as CSV",
    description: `Returns people or companies as CSV text the user can save as a file: people in a list or matching the people filters, or companies in a list. Up to ${EXPORT_PAGE} rows per call; use page for the rest. People use no credits. Companies Harvin found use ${EXPORT_RATE_TEXT}, charged once; the first call returns the cost, call again with confirm: true.`,
    inputSchema: { what: z.enum(["people", "companies"]), list_id: z.string().max(80).optional().describe("Needed for companies. For people, leave out to export across lists with filters"), filters: z.object(PEOPLE_FILTERS).optional().describe("For people without list_id"), page: z.number().int().min(1).optional(), confirm: z.boolean().optional() },
    annotations: READ,
  }, async ({ what, list_id, filters, page, confirm }) => {
    const locked = await requireFeature(ctx.me.companyId, "csvExport");
    if (locked) return fail(str(((await locked.json().catch(() => ({}))) as Row).error) || "CSV export isn't included in this plan.");
    const no = page || 1;
    if (what === "companies") {
      if (!list_id) return fail("Pass the list_id to export its companies.");
      const r = await get(BUILDS, { view: "ranked", id: list_id }, buildsGet);
      if (!r.ok) return failed(r, "Couldn't read that list.");
      const all = rowsOf(r.data.items), rows = all.slice((no - 1) * EXPORT_PAGE, no * EXPORT_PAGE);
      if (!rows.length) return fail("There are no companies to export on this page.");
      const paid = await chargeExport(ctx.me.companyId, actor, rows.map((c) => ({ domain: str(c.domain), company: str(c.name), leads: [] })), { source: `List: ${str(recOf(r.data.run).name)} (AI assistant)`, confirmed: !!confirm });
      if (paid.denied) {
        const no402 = (await paid.denied.json().catch(() => ({}))) as Row;
        if (no402.code === "confirm_export") return needsConfirm(ctx, Number(no402.need) || 0, `This exports ${companiesText(rows.length)}, using ${EXPORT_RATE_TEXT} not exported before.`);
        return fail(str(no402.error) || "Couldn't export.");
      }
      const csv = csvOf(["Company", "Website", "Industry", "Employees", "Location", "Funding", "Revenue", "LinkedIn", "Fit score", "Fit reason"], rows.map((c) => [c.name, c.domain, c.industry, c.employees, c.location, c.funding, c.revenue, c.linkedin, c.score, c.reason].map((v) => (v == null ? "" : str(v)))));
      return csvOut(csv, rows.length, all.length, no, link(ctx, "builds", { list: list_id }));
    }
    const per = 100, start = (no - 1) * (EXPORT_PAGE / per) + 1;
    const people: Person[] = [];
    let total = 0;
    for (let i = start; i < start + EXPORT_PAGE / per; i++) {
      const r = list_id ? await get(BUILDS, { view: "leads", id: list_id, page: i, per }, buildsGet) : await get(DATA, { ...peopleParams(filters || {}), page: i, per }, dataGet);
      if (!r.ok) return failed(r, "Couldn't read these people.");
      total = Number(r.data.total) || 0;
      if (i <= (Number(r.data.pages) || 1)) people.push(...rowsOf(r.data.items).map((l) => (list_id ? leadPerson(l, list_id) : bookPerson(l))));
      if (i >= (Number(r.data.pages) || 1)) break;
    }
    if (!people.length) return fail("There are no people to export on this page.");
    const paid = await chargeLeadExport(ctx.me.companyId, actor, people.map((p) => ({ linkedin: p.linkedin, name: p.name, domain: p.domain, company: p.company, email: p.email, phone: p.phone })), { source: "AI assistant" });
    if (paid.denied) return fail(str(((await paid.denied.json().catch(() => ({}))) as Row).error) || "Couldn't export.");
    const csv = csvOf(["Name", "Job title", "Company", "Website", "LinkedIn", "Location", "Email", "Phone"], people.filter((_, i) => paid.keep[i]).map((p) => [p.name, p.title, p.company, p.domain, p.linkedin, p.location, p.email, p.phone]));
    return csvOut(csv, people.length, total, no, link(ctx, "builds", list_id ? { list: list_id, view: "people" } : { view: "people" }));
  });
}

function csvOut(csv: string, rows: number, total: number, page: number, open: string): Out {
  const pages = Math.max(1, Math.ceil(total / EXPORT_PAGE));
  return {
    content: [{ type: "text", text: `${fmt(rows)} of ${fmt(total)} rows${pages > 1 ? `, page ${page} of ${pages}` : ""}. Give this to the user as a .csv file or a table. They can also export it at ${open}\n\n${csv}` }],
    structuredContent: { rows, total, page, pages, next_page: page < pages ? page + 1 : null, open_in_harvin: open, csv },
  };
}
