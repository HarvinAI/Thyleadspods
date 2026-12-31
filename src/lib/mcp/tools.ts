import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { GET as buildsGet, POST as buildsPost } from "@/app/(enterprise)/api/data-building/builds/route";
import { GET as lookalikeGet, POST as lookalikePost } from "@/app/(enterprise)/api/data-building/lookalike/route";
import { GET as revealGet, POST as revealPost } from "@/app/(enterprise)/api/enterprise/reveal/route";
import { GET as dataGet, POST as dataPost } from "@/app/(enterprise)/api/data-building/route";
import { GET as watchlistsGet } from "@/app/(enterprise)/api/sdr/watchlists/route";
import { GET as signalsGet, POST as signalsPost } from "@/app/(enterprise)/api/enterprise/signals/route";
import { costOf } from "@/lib/enterprise/reveal-rules";
import { COMPANY_RATE_TEXT, CREDIT_RATES, CREDIT_RULES_TEXT, LOOKALIKE_RATE_TEXT, MAX_FIND_COMPANIES, companyCredits, lookalikeCredits } from "@/lib/enterprise/pricing";
import { DISCOVER_BATCH } from "@/lib/enterprise/build-runner";
import { POST as explorePost } from "@/app/(enterprise)/api/data-building/explore/route";
import { hasUnlimitedLookalikes } from "@/lib/enterprise/unlimited-lookalike";
import { callGet, callPost } from "@/lib/mcp/call";
import { FILTERS, bandOf, icpFrom } from "@/lib/mcp/filters";
import { balanceOf, cell, fail, failed, fmt, needsConfirm, recOf, reply, rowsOf, str, type Ctx } from "@/lib/mcp/reply";
import { registerWorkflowTools } from "@/lib/mcp/workflow";

const BUILDS = "/api/data-building/builds";
const LOOKALIKE = "/api/data-building/lookalike";
const EXPLORE = "/api/data-building/explore";
const REVEAL = "/api/enterprise/reveal";
const DATA = "/api/data-building";
const EXCLUSION_TABS = { customers: "customer", existing: "existing", opportunities: "opportunity", dnc: "dnc", competitors: "competitor", rejected: "rejected" } as const;

const words = (about: string) => z.array(z.string().max(120)).max(20).optional().describe(about);
const LOOKALIKE_EDITS = {
  sells: words("Look-alikes only: replaces what the company sells"),
  sells_to: words("Look-alikes only: replaces the kinds of customers it sells to"),
  search_terms: words("Look-alikes only: words its competitors use"),
  not_a_match: words("Look-alikes only: kinds of companies that look similar but aren't"),
  remove: z.array(z.string().max(200)).max(500).optional().describe("Look-alikes only: websites the user said aren't alike"),
};
const editsOf = (a: { sells?: string[]; sells_to?: string[]; search_terms?: string[]; not_a_match?: string[] }) => ({
  ...(a.sells ? { offerings: a.sells } : {}), ...(a.sells_to ? { buyers: a.sells_to } : {}), ...(a.search_terms ? { terms: a.search_terms } : {}), ...(a.not_a_match ? { avoid: a.not_a_match } : {}),
});

export function registerHarvinTools(server: McpServer, ctx: Ctx) {
  const actor = ctx.me.email;
  const get = (path: string, params: Record<string, string | number | undefined>, h = buildsGet) => callGet(h, ctx.origin, path, actor, params);
  const post = (path: string, body: Record<string, unknown>, h = buildsPost) => callPost(h, ctx.origin, path, actor, body);

  registerWorkflowTools(server, ctx);

  server.registerTool("harvin_whoami", {
    title: "Who am I",
    description: "Shows the Harvin account this connection acts as: person, company, plan, credit balance, saved Target Profiles and whether the Company Profile is filled in. Call this first.",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => {
    const r = await get(BUILDS, { view: "context" });
    if (!r.ok) return failed(r, "Couldn't read your account.");
    const plan = (r.data.plan || {}) as Record<string, unknown>;
    const ctxData = (r.data.context || {}) as Record<string, unknown>;
    const profiles = Array.isArray(r.data.profiles) ? (r.data.profiles as Array<Record<string, unknown>>) : [];
    return reply({
      person: { name: ctx.me.name, email: ctx.me.email, role: ctx.me.entRole },
      company: r.data.company,
      plan: { name: plan.name, tier: plan.tier, free: plan.free },
      credits: { balance: Math.floor(Number(plan.balance) || 0), free_reveals_left: plan.freeReveals || 0 },
      company_profile_filled: !!str(ctxData.overview),
      target_profiles: profiles.slice(0, 30).map((p) => ({ id: p.id, name: p.name })),
    });
  });

  server.registerTool("harvin_credits", {
    title: "Credit balance and prices",
    description: "Current Harvin credit balance and what each action costs.",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => reply({ ...(await balanceOf(ctx)), rates: CREDIT_RATES, rules: CREDIT_RULES_TEXT }));

  server.registerTool("harvin_find_company", {
    title: "Find a company",
    description: "Looks up a company in Harvin's database by name or website, e.g. to pick the seed for a look-alike list. Free.",
    inputSchema: { query: z.string().min(2).max(200).describe("Company name or website, e.g. 'Wingify' or 'wingify.com'") },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ query }) => {
    const r = await get(LOOKALIKE, { q: query }, lookalikeGet);
    if (!r.ok) return failed(r, "Couldn't search companies.");
    const hits = (Array.isArray(r.data.hits) ? r.data.hits : []) as Array<Record<string, unknown>>;
    return reply({ companies: hits.slice(0, 10).map((h) => ({ name: h.name, domain: h.domain, industry: h.industry, country: h.country, employees: h.employees ?? h.size })) });
  });

  server.registerTool("harvin_preview_lookalikes", {
    title: "Preview look-alike companies",
    description: "Reads a company (what it sells and to whom) and shows a sample of similar companies with the reason each one matches, without building a list. Free. The user can correct what it sells, who it sells to, the search terms or what is not a match, and remove companies that aren't alike; call again with those changes. Then build with harvin_create_list.",
    inputSchema: { domain: z.string().min(3).max(200).describe("Website of the company to find look-alikes of, e.g. 'wingify.com'"), ...LOOKALIKE_EDITS },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ domain, remove, ...edits }) => {
    const r = await post(LOOKALIKE, { domain, edits: editsOf(edits), removed: remove || [] }, lookalikePost);
    if (!r.ok) return failed(r, "Couldn't read that company.");
    const hit = recOf(r.data.hit);
    return reply({
      company: { name: hit.name, domain: hit.domain, industry: hit.industry, known_for: hit.knownFor, business_model: hit.businessModel },
      matching_on: { sells: hit.offerings, sells_to: hit.buyers, search_terms: hit.terms, not_a_match: hit.avoid },
      similar_total: hit.similarTotal, similar_examples: rowsOf(hit.similar).slice(0, 12).map((c) => ({ name: c.name, domain: c.domain, linkedin: c.linkedin, industry: c.industry, country: c.country, employees: c.employees, match: c.match, why: c.reason })),
      next_steps: [{ choice: "Build a list of companies like this", tool: "harvin_create_list", with: { lookalike_domain: hit.domain } }, { choice: "Save just these examples (free)", tool: "harvin_save_companies" }, { choice: "Change what it matches on", tool: "harvin_preview_lookalikes" }],
    });
  });

  server.registerTool("harvin_create_list", {
    title: "Build a big list",
    description: `Has Harvin build a list in the background: companies like a seed company, or every company matching filters, with no limit on how many. By filters it uses ${COMPANY_RATE_TEXT} added; look-alikes use ${LOOKALIKE_RATE_TEXT}. For up to 1,000 companies from filters, harvin_search_companies plus harvin_save_companies does the same for free, so offer that first. It adds companies only; find people afterwards with harvin_find_people. First call returns the cost; call again with confirm: true.`,
    inputSchema: {
      name: z.string().max(120).optional().describe("List name"),
      lookalike_domain: z.string().max(200).optional().describe("Build from companies similar to this website"),
      ...LOOKALIKE_EDITS,
      industries: FILTERS.industries, locations: FILTERS.locations, exclude_locations: FILTERS.exclude_locations, workforce_locations: FILTERS.workforce_locations, exclude_workforce_locations: FILTERS.exclude_workforce_locations,
      workforce_min_percent: FILTERS.workforce_min_percent, size_min: FILTERS.size_min, size_max: FILTERS.size_max,
      max_companies: z.number().int().min(1).max(MAX_FIND_COMPANIES).optional().describe("The most companies to add. Leave out to add every match"),
      target_sells_to: z.enum(["B2B", "B2C", "B2B2C", "both"]).optional().describe("Only needed if Harvin asks who your company sells to"),
      score_fit: z.boolean().optional().describe("Score each company against your Company Profile (free). Default true"),
      confirm: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async (a) => {
    if (!(a.industries || []).length && !a.lookalike_domain) return fail("Give at least one industry or a lookalike_domain.");
    const { icp: filters, problems } = icpFrom(a);
    if (problems.length) return fail(`Fix these first:\n- ${problems.join("\n- ")}`);
    const lookalike = !!a.lookalike_domain;
    let lookalikeIcp: Record<string, unknown> | undefined;
    let matches = 0;
    if (lookalike) {
      const p = await post(LOOKALIKE, { domain: a.lookalike_domain, edits: editsOf(a), removed: a.remove || [] }, lookalikePost);
      if (!p.ok) return failed(p, "Couldn't read the look-alike company.");
      const hit = recOf(p.data.hit);
      matches = Number(hit.similarTotal) || 0;
      lookalikeIcp = { domain: hit.domain || a.lookalike_domain, name: hit.name || "", terms: Array.isArray(hit.terms) ? hit.terms : [], edits: editsOf(a), removed: a.remove || [] };
    } else {
      const p = await post(EXPLORE, { action: "search", icp: filters, scope: "all", profileId: "own", offset: 0, per: 1 }, explorePost);
      if (!p.ok) return failed(p, "Couldn't count the matching companies.");
      matches = Number(p.data.total) || 0;
      if (!matches) return fail("No companies in the database match these filters. Offer to change or remove one.");
    }
    const most = matches ? Math.min(a.max_companies || matches, matches) : a.max_companies || 0;
    if (!most) return fail("Ask the user how many companies to add, then pass max_companies.");
    if (!a.confirm) {
      const free = lookalike && (await hasUnlimitedLookalikes(ctx.me.companyId));
      return needsConfirm(ctx, free ? 0 : lookalike ? lookalikeCredits(most) : companyCredits(most), `${matches ? `${fmt(matches)} companies match. ` : ""}This builds a list of up to ${fmt(most)} companies${lookalike ? ` similar to ${a.lookalike_domain}, using ${LOOKALIKE_RATE_TEXT}` : `, using ${COMPANY_RATE_TEXT} added`}.${a.score_fit === false ? "" : " Fit scoring is free and never leaves a company out."} People aren't included.`);
    }
    const icp = { ...filters, name: a.name?.trim() || (lookalikeIcp ? `Companies like ${str(lookalikeIcp.name) || str(lookalikeIcp.domain)}`.slice(0, 120) : ""), titles: [], ...(lookalikeIcp ? { lookalike: lookalikeIcp } : {}) };
    const r = await post(BUILDS, { action: "create", journey: "generate", leadMode: "selected", maxCompanies: most, icp, fields: { accounts: [], leads: [] }, scoring: a.score_fit !== false, sellsTo: a.target_sells_to || "" });
    if (!r.ok) return failed(r, "Couldn't start the list.");
    return reply({ list_id: r.data.id, matching_companies: matches, max_companies: most, estimated_minutes: r.data.estimateMinutes, next_steps: [{ choice: "Check progress", tool: "harvin_list_status" }, { choice: "Read the companies", tool: "harvin_list_companies" }, { choice: "Find people at them", tool: "harvin_guide", with: { stage: "people" } }] }, "The list is building. Check progress with harvin_list_status.");
  });

  server.registerTool("harvin_list_companies", {
    title: "Companies in a list",
    description: "Companies in a list, best fit first, with industry, size, location, fit score with the reason, and any extra details found. Free.",
    inputSchema: { list_id: z.string().min(3).max(80), fit: z.array(z.enum(["high", "medium", "low"])).max(3).optional().describe("Only these fit bands"), offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(200).optional().describe("Default 50") },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ list_id, fit, offset, limit }) => {
    const r = await get(BUILDS, { view: "ranked", id: list_id });
    if (!r.ok) return failed(r, "Couldn't read that list.");
    const items = rowsOf(r.data.items).filter((c) => !fit?.length || (typeof c.score === "number" && fit.includes(bandOf(c.score))));
    const from = offset || 0, page = items.slice(from, from + (limit || 50));
    const v = page.length ? await post(EXPLORE, { action: "values", domains: page.map((c) => c.domain) }, explorePost) : null;
    const values = recOf(v?.data.values);
    return reply({ total: items.length, offset: from, companies: page.map((c) => {
      const found = Object.fromEntries(Object.entries(recOf(values[str(c.domain)])).filter(([, x]) => recOf(x).value).map(([k, x]) => [k, recOf(x).value]));
      return { name: c.name, domain: c.domain, linkedin: c.linkedin, industry: c.industry, employees: c.employees, location: c.location, fit_score: c.score, ...(typeof c.score === "number" ? { fit: bandOf(c.score) } : {}), why: c.reason, people_searched: c.searched, ...(Object.keys(found).length ? { details: found } : {}) };
    }) });
  });

  server.registerTool("harvin_list_people", {
    title: "People in a list",
    description: "People found in a list: name, title, LinkedIn, company, location, and email or phone if revealed. Can be narrowed by title, seniority or which contact details they have. Free.",
    inputSchema: {
      list_id: z.string().min(3).max(80), search: z.string().max(120).optional(), titles: z.array(z.string().max(120)).max(25).optional(), seniority: z.array(z.string().max(40)).max(7).optional(),
      has: z.array(z.enum(["email", "phone", "linkedin", "noemail", "nophone"])).max(5).optional(), page: z.number().int().min(1).optional(), per_page: z.number().int().min(10).max(100).optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ list_id, search, titles, seniority, has, page, per_page }) => {
    const r = await get(BUILDS, { view: "leads", id: list_id, q: search, title: titles?.join("|"), seniority: seniority?.join("|"), has: has?.join("|"), page: page || 1, per: per_page || 25 });
    if (!r.ok) return failed(r, "Couldn't read the people in that list.");
    const people = rowsOf(r.data.items).map((l) => {
      const f = recOf(l.fields);
      return {
        name: str(l.name), title: cell(f.job_title), linkedin: cell(f.linkedin_url), company: str(l.accountName), domain: str(l.accountDomain),
        location: cell(f.person_location) || [cell(f.person_city), cell(f.person_country)].filter(Boolean).join(", "), email: cell(f.email), phone: cell(f.phone),
      };
    });
    return reply({ total: r.data.total, page: r.data.page, pages: r.data.pages, people });
  });

  server.registerTool("harvin_find_more_companies", {
    title: "Find more companies for a list",
    description: `Adds more matching companies to a list Harvin built with harvin_create_list. Same credit rules as building it; first call returns the cost, call again with confirm: true.`,
    inputSchema: { list_id: z.string().min(3).max(80), max_companies: z.number().int().min(1).max(MAX_FIND_COMPANIES).optional().describe(`The most to add. Default ${fmt(DISCOVER_BATCH)}`), confirm: z.boolean().optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ list_id, max_companies, confirm }) => {
    const run = await get(BUILDS, { view: "run", id: list_id });
    if (!run.ok) return failed(run, "Couldn't find that list.");
    const rd = recOf(run.data.run), more = max_companies || DISCOVER_BATCH;
    const lookalike = !!recOf(rd.icp).lookalike;
    const free = lookalike && (await hasUnlimitedLookalikes(ctx.me.companyId));
    if (!confirm) return needsConfirm(ctx, free ? 0 : lookalike ? lookalikeCredits(more) : companyCredits(more), `This adds up to ${fmt(more)} more companies to “${str(rd.name)}”, using ${lookalike ? LOOKALIKE_RATE_TEXT : `${COMPANY_RATE_TEXT} added`}.`);
    const r = await post(BUILDS, { action: "findMore", id: list_id, maxCompanies: more });
    if (!r.ok) return failed(r, "Couldn't start the search.");
    return reply({ ok: true, batch: r.data.batch, message: `Finding up to ${fmt(more)} more companies.` });
  });

  server.registerTool("harvin_lists", {
    title: "My lists",
    description: "Recent Harvin lists in this workspace with their status and size. Free.",
    inputSchema: { limit: z.number().int().min(1).max(100).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ limit }) => {
    const r = await get(BUILDS, { view: "list", limit: limit || 20 });
    if (!r.ok) return failed(r, "Couldn't load your lists.");
    const runs = (Array.isArray(r.data.runs) ? r.data.runs : []) as Array<Record<string, unknown>>;
    return reply({ lists: runs.map((x) => ({ id: x.id, name: x.name, status: x.status, saved: x.saved, created_by: x.actorName, companies: (x.counts as Record<string, unknown> | undefined)?.resultAccounts, people: (x.counts as Record<string, unknown> | undefined)?.leadsFound })) });
  });

  server.registerTool("harvin_list_status", {
    title: "List progress",
    description: "Progress of a list that is building: status, steps and counts. Free.",
    inputSchema: { list_id: z.string().min(3).max(80) },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ list_id }) => {
    const r = await get(BUILDS, { view: "run", id: list_id });
    if (!r.ok) return failed(r, "Couldn't find that list.");
    const run = (r.data.run || {}) as Record<string, unknown>;
    return reply({ id: run.id, name: run.name, status: run.status, message: run.message, steps: run.stages, counts: run.counts, saved: run.saved });
  });

  server.registerTool("harvin_reveal_contact", {
    title: "Reveal a work email or phone",
    description: `Finds a person's verified work email (${CREDIT_RATES.verifiedEmail} credit) or phone number (${CREDIT_RATES.phone} credits). Credits are only used when found; invalid contacts are refunded. Give a LinkedIn URL, or name plus company website. First call returns the cost; call again with confirm: true.`,
    inputSchema: {
      kind: z.enum(["email", "phone"]),
      name: z.string().max(200).optional(), linkedin: z.string().max(300).optional(), title: z.string().max(200).optional(),
      company: z.string().max(200).optional(), domain: z.string().max(200).optional(),
      list_id: z.string().max(80).optional().describe("Save the result into this list's workspace"),
      confirm: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async (a) => {
    if (!a.linkedin && !(a.name && (a.domain || a.company))) return fail("Give a LinkedIn URL, or a name plus company website.");
    if (!a.confirm) return needsConfirm(ctx, costOf(a.kind), `Revealing a ${a.kind === "phone" ? "phone number" : "work email"} for ${a.name || a.linkedin}. Free reveals are used first if you have any.`);
    let projectId = "";
    if (a.list_id) { const run = await get(BUILDS, { view: "run", id: a.list_id }); projectId = str(((run.data.run || {}) as Record<string, unknown>).projectId); }
    const r = await post(REVEAL, { kind: a.kind, projectId, contact: { name: a.name, linkedin: a.linkedin, title: a.title, company: a.company, domain: a.domain } }, revealPost);
    if (!r.ok) return failed(r, "Couldn't reveal that contact.");
    const d = r.data;
    const pending = d.status === "pending";
    return reply({ status: d.status, value: d.value || "", credits_used: d.credits ?? 0, balance: d.balance, key: d.key, message: d.message || "" },
      pending ? "Still searching. Call harvin_reveal_status with this key in a minute or two." : undefined);
  });

  server.registerTool("harvin_reveal_status", {
    title: "Check pending reveals",
    description: "Results of reveals that were still searching, by the key harvin_reveal_contact returned. Free.",
    inputSchema: { keys: z.array(z.string().min(3).max(300)).min(1).max(100) },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ keys }) => {
    const r = await get(REVEAL, { keys: keys.join(",") }, revealGet);
    if (!r.ok) return failed(r, "Couldn't check those reveals.");
    return reply({ revealed: r.data.revealed, balance: Math.floor(Number((r.data.wallet as Record<string, unknown> | undefined)?.balance) || 0) });
  });

  server.registerTool("harvin_save_list", {
    title: "Save a list",
    description: "Saves a list under a name so it appears in the user's Harvin lists. Free.",
    inputSchema: { list_id: z.string().min(3).max(80), name: z.string().min(1).max(120) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ list_id, name }) => {
    const r = await post(BUILDS, { action: "save", id: list_id, name });
    return r.ok ? reply({ ok: true, message: r.data.message }) : failed(r, "Couldn't save the list.");
  });

  server.registerTool("harvin_stop_list", {
    title: "Stop a list that is building",
    description: "Stops a list that is still building. Everything found so far is kept as a draft. Free.",
    inputSchema: { list_id: z.string().min(3).max(80) },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ list_id }) => {
    const r = await post(BUILDS, { action: "cancel", id: list_id });
    return r.ok ? reply({ ok: true }) : failed(r, "Couldn't stop the list.");
  });

  server.registerTool("harvin_exclusions", {
    title: "Exclusions",
    description: "Companies Harvin keeps out of new lists: active customers, existing domains, open opportunities, Do Not Contact, competitors and rejected companies. Free.",
    inputSchema: { tab: z.enum(["customers", "existing", "opportunities", "dnc", "competitors", "rejected"]).optional(), limit: z.number().int().min(1).max(100).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ tab, limit }) => {
    const r = await get(DATA, { view: "exclusions", tab: tab || "customers", per: limit || 100 }, dataGet);
    if (!r.ok) return failed(r, "Couldn't load exclusions.");
    const rows = (Array.isArray(r.data.items) ? r.data.items : []) as Array<Record<string, unknown>>;
    return reply({ counts: r.data.counts, tab: tab || "customers", total: r.data.total, companies: rows.slice(0, limit || 100).map((x) => ({ name: x.name, domain: x.domain, source: x.source })) });
  });

  server.registerTool("harvin_add_exclusions", {
    title: "Add companies to exclusions",
    description: "Adds company websites to an exclusion list so they never appear in new lists (e.g. current customers or Do Not Contact). Free.",
    inputSchema: {
      list: z.enum(["customers", "existing", "opportunities", "dnc", "competitors"]).describe("Which exclusion list"),
      domains: z.array(z.string().min(3).max(200)).min(1).max(1000).describe("Company websites, e.g. ['acme.com']"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ list, domains }) => {
    const r = await post(DATA, { action: "addExclusions", kind: EXCLUSION_TABS[list], entries: domains }, dataPost);
    return r.ok ? reply({ ok: true, added: r.data.added, message: r.data.message }) : failed(r, "Couldn't add those companies.");
  });

  server.registerTool("harvin_watchlists", {
    title: "Watchlists",
    description: "The user's Harvin watchlists (saved sets of accounts or people) with their size. Free.",
    inputSchema: { type: z.enum(["accounts", "people"]).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ type }) => {
    const r = await get("/api/sdr/watchlists", { type, limit: 100 }, watchlistsGet);
    if (!r.ok) return failed(r, "Couldn't load watchlists.");
    const rows = (Array.isArray(r.data.watchlists) ? r.data.watchlists : []) as Array<Record<string, unknown>>;
    return reply({ total: r.data.total, watchlists: rows.map((w) => ({ id: w.id, name: w.name, type: w.listType, size: w.count, description: w.description, updated: w.updatedAt, owner: w.createdBy })) });
  });

  server.registerTool("harvin_company_signals", {
    title: "Company signals already found",
    description: "Buying signals (funding, hiring, launches, leadership changes, news) Harvin has already found for these companies. Free; to find new ones, use harvin_monitor_company.",
    inputSchema: { domains: z.array(z.string().min(3).max(200)).min(1).max(100) },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ domains }) => {
    const r = await get("/api/enterprise/signals", { domains: domains.join(",") }, signalsGet);
    return r.ok ? reply({ companies: r.data.revealed }) : failed(r, "Couldn't load signals.");
  });

  server.registerTool("harvin_monitor_company", {
    title: "Find and monitor a company's signals",
    description: `Finds recent buying signals for a company now and keeps watching it. Uses ${CREDIT_RATES.signalMonitorMonth} credits per month while monitored. First call returns the cost; call again with confirm: true.`,
    inputSchema: { domain: z.string().min(3).max(200), name: z.string().max(200).optional(), stop: z.boolean().optional().describe("Stop monitoring instead"), confirm: z.boolean().optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  }, async ({ domain, name, stop, confirm }) => {
    if (stop) {
      const r = await post("/api/enterprise/signals", { action: "stop", domain }, signalsPost);
      return r.ok ? reply({ ok: true, message: r.data.message || "Stopped monitoring." }) : failed(r, "Couldn't stop monitoring.");
    }
    if (!confirm) return needsConfirm(ctx, CREDIT_RATES.signalMonitorMonth, `This finds signals for ${domain} now and monitors it monthly.`);
    const r = await post("/api/enterprise/signals", { domain, name: name || "" }, signalsPost);
    if (!r.ok) return failed(r, "Couldn't find signals for that company.");
    return reply({ status: r.data.status, signals: r.data.signals, credits_used: r.data.credits, balance: r.data.balance, message: r.data.message });
  });
}
