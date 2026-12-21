import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { EnterpriseActor } from "@/lib/enterprise/enterprise";
import { GET as buildsGet, POST as buildsPost } from "@/app/(enterprise)/api/data-building/builds/route";
import { GET as lookalikeGet, POST as lookalikePost } from "@/app/(enterprise)/api/data-building/lookalike/route";
import { GET as revealGet, POST as revealPost } from "@/app/(enterprise)/api/enterprise/reveal/route";
import { GET as dataGet, POST as dataPost } from "@/app/(enterprise)/api/data-building/route";
import { GET as watchlistsGet } from "@/app/(enterprise)/api/sdr/watchlists/route";
import { GET as signalsGet, POST as signalsPost } from "@/app/(enterprise)/api/enterprise/signals/route";
import { walletOf } from "@/lib/enterprise/reveal";
import { costOf } from "@/lib/enterprise/reveal-rules";
import { CREDIT_RATES, CREDIT_RULES_TEXT, LOOKALIKE_RATE_TEXT, PEOPLE_RATE_TEXT, SCORING_RATE_TEXT, lookalikeCredits, peopleCredits, scoringCredits } from "@/lib/enterprise/pricing";
import { DISCOVER_BATCH } from "@/lib/enterprise/build-runner";
import { callGet, callPost, type Called } from "@/lib/mcp/call";

type Ctx = { me: EnterpriseActor; origin: string };
type Out = { content: Array<{ type: "text"; text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean };

const BUILDS = "/api/data-building/builds";
const LOOKALIKE = "/api/data-building/lookalike";
const REVEAL = "/api/enterprise/reveal";
const DATA = "/api/data-building";
const EXCLUSION_TABS = { customers: "customer", existing: "existing", opportunities: "opportunity", dnc: "dnc", competitors: "competitor", rejected: "rejected" } as const;

const reply = (data: Record<string, unknown>, summary?: string): Out => ({
  content: [{ type: "text", text: summary ? `${summary}\n\n${JSON.stringify(data, null, 2)}` : JSON.stringify(data, null, 2) }],
  structuredContent: data,
});
const fail = (message: string): Out => ({ content: [{ type: "text", text: message }], isError: true });
const failed = (r: Called, fallback: string): Out => fail(String(r.data.error || r.data.message || fallback));

async function balanceOf(ctx: Ctx) {
  const w = await walletOf(ctx.me.companyId, ctx.me.email);
  return { balance: Math.floor(w.balance), freeReveals: w.freeReveals || 0 };
}

async function needsConfirm(ctx: Ctx, credits: number, what: string, extra: Record<string, unknown> = {}): Promise<Out> {
  const { balance, freeReveals } = await balanceOf(ctx);
  return reply(
    { confirmation_required: true, estimated_credits: credits, balance, free_reveals_left: freeReveals, ...extra },
    `${what} Estimated cost: up to ${credits.toLocaleString("en-US")} credit${credits === 1 ? "" : "s"} (balance ${balance.toLocaleString("en-US")}). Show this to the user, and only if they agree, call this tool again with the same arguments and confirm: true.`,
  );
}

const str = (v: unknown) => String(v ?? "").trim();
const cell = (f: unknown) => str((f as { value?: unknown } | undefined)?.value);

export function registerHarvinTools(server: McpServer, ctx: Ctx) {
  const actor = ctx.me.email;
  const get = (path: string, params: Record<string, string | number | undefined>, h = buildsGet) => callGet(h, ctx.origin, path, actor, params);
  const post = (path: string, body: Record<string, unknown>, h = buildsPost) => callPost(h, ctx.origin, path, actor, body);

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

  server.registerTool("harvin_preview_companies", {
    title: "Preview a company search",
    description: "Counts how many companies match industry, location and size filters and shows a few examples, without building a list. Free. Use it to refine filters before harvin_create_list.",
    inputSchema: {
      industries: z.array(z.string()).min(1).max(20).describe("LinkedIn-style industries, e.g. 'Software Development', 'Financial Services'"),
      locations: z.array(z.string()).max(30).optional().describe("Countries, states or cities where the company is based"),
      exclude_locations: z.array(z.string()).max(30).optional(),
      size_min: z.number().int().min(0).optional().describe("Minimum employees"),
      size_max: z.number().int().min(0).optional().describe("Maximum employees"),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async (a) => {
    const icp = { industries: a.industries, locations: a.locations || [], excludeLocations: a.exclude_locations || [], sizeMin: a.size_min, sizeMax: a.size_max };
    const r = await get(BUILDS, { view: "preview", icp: JSON.stringify(icp) });
    if (!r.ok) return failed(r, "Couldn't preview that search.");
    return reply({ total_matches: r.data.total, approximate: !!r.data.approx, examples: r.data.companies });
  });

  server.registerTool("harvin_preview_lookalikes", {
    title: "Preview look-alike companies",
    description: "Reads a company (what it sells and to whom) and shows a sample of similar companies, without building a list. Free. Use before harvin_create_list with lookalike_domain.",
    inputSchema: { domain: z.string().min(3).max(200).describe("Website of the company to find look-alikes of, e.g. 'wingify.com'") },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ domain }) => {
    const r = await post(LOOKALIKE, { domain }, lookalikePost);
    if (!r.ok) return failed(r, "Couldn't read that company.");
    const hit = (r.data.hit || {}) as Record<string, unknown>;
    const similar = (Array.isArray(hit.similar) ? hit.similar : []) as Array<Record<string, unknown>>;
    return reply({
      company: { name: hit.name, domain: hit.domain, industry: hit.industry },
      what_it_sells: hit.offerings, who_it_sells_to: hit.buyers, search_terms: hit.terms,
      similar_total: hit.similarTotal, similar_examples: similar.slice(0, 15).map((s) => ({ name: s.name, domain: s.domain, industry: s.industry, country: s.country })),
    });
  });

  server.registerTool("harvin_create_list", {
    title: "Build a list of companies and people",
    description: `Builds a new Harvin list: finds up to ${DISCOVER_BATCH.toLocaleString("en-US")} matching companies (by filters, or companies like a seed company), finds decision-makers with the given job titles, and optionally scores each company's fit. Runs in the background; check it with harvin_list_status. Spends credits, so the first call returns an estimate; call again with confirm: true after the user agrees.`,
    inputSchema: {
      name: z.string().max(120).optional().describe("List name"),
      industries: z.array(z.string()).max(20).optional().describe("Target industries. Required unless lookalike_domain is given."),
      lookalike_domain: z.string().max(200).optional().describe("Build from companies similar to this website instead of (or as well as) industries"),
      locations: z.array(z.string()).max(30).optional(),
      exclude_locations: z.array(z.string()).max(30).optional(),
      size_min: z.number().int().min(0).optional(),
      size_max: z.number().int().min(0).optional(),
      titles: z.array(z.string()).min(1).max(25).describe("Job titles of the people to find, e.g. ['CEO', 'Head of Marketing']"),
      people_per_company: z.number().int().min(1).max(10).optional(),
      target_sells_to: z.enum(["B2B", "B2C", "B2B2C", "both"]).optional().describe("Only needed if Harvin asks who your target companies sell to"),
      score_fit: z.boolean().optional().describe("Score each company against your Company Profile (extra credits). Default false."),
      confirm: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async (a) => {
    if (!(a.industries || []).length && !a.lookalike_domain) return fail("Give at least one industry or a lookalike_domain.");
    const lookalike = !!a.lookalike_domain;
    const scoring = a.score_fit === true;
    const estimate = (lookalike ? lookalikeCredits(DISCOVER_BATCH) : 0) + (scoring ? scoringCredits(DISCOVER_BATCH) : 0) + peopleCredits(DISCOVER_BATCH);
    if (!a.confirm) {
      return needsConfirm(ctx, estimate, `This builds a list of up to ${DISCOVER_BATCH.toLocaleString("en-US")} companies${lookalike ? ` similar to ${a.lookalike_domain}` : ""} and finds people with those titles. Finding people uses ${PEOPLE_RATE_TEXT} where people are found.${lookalike ? ` Look-alikes use ${LOOKALIKE_RATE_TEXT}.` : ""}${scoring ? ` Fit scoring uses ${SCORING_RATE_TEXT}.` : ""} Credits are only used for what is actually found.`);
    }
    let lookalikeIcp: Record<string, unknown> | undefined;
    if (lookalike) {
      const p = await post(LOOKALIKE, { domain: a.lookalike_domain }, lookalikePost);
      if (!p.ok) return failed(p, "Couldn't read the look-alike company.");
      const hit = (p.data.hit || {}) as Record<string, unknown>;
      lookalikeIcp = { domain: hit.domain || a.lookalike_domain, name: hit.name || "", terms: Array.isArray(hit.terms) ? hit.terms : [] };
    }
    const icp = {
      name: a.name || "", industries: a.industries || [], locations: a.locations || [], excludeLocations: a.exclude_locations || [],
      sizeMin: a.size_min, sizeMax: a.size_max, titles: a.titles, leadsPerAccount: a.people_per_company, ...(lookalikeIcp ? { lookalike: lookalikeIcp } : {}),
    };
    const r = await post(BUILDS, { action: "create", journey: "generate", icp, fields: { accounts: [], leads: [] }, scoring, sellsTo: a.target_sells_to === "both" ? "both" : a.target_sells_to || "" });
    if (!r.ok) return failed(r, "Couldn't start the list.");
    return reply({ list_id: r.data.id, estimated_minutes: r.data.estimateMinutes }, "The list is building. Check progress with harvin_list_status, then read it with harvin_list_companies and harvin_list_people.");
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

  server.registerTool("harvin_list_companies", {
    title: "Companies in a list",
    description: "Companies in a list, best fit first, with industry, size, location and fit score. Free.",
    inputSchema: { list_id: z.string().min(3).max(80), offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(200).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ list_id, offset, limit }) => {
    const r = await get(BUILDS, { view: "ranked", id: list_id });
    if (!r.ok) return failed(r, "Couldn't read that list.");
    const items = (Array.isArray(r.data.items) ? r.data.items : []) as Array<Record<string, unknown>>;
    const from = offset || 0, n = limit || 50;
    return reply({ total: items.length, offset: from, companies: items.slice(from, from + n) });
  });

  server.registerTool("harvin_list_people", {
    title: "People in a list",
    description: "People already found in a list (name, title, LinkedIn, company, and email/phone if revealed). Free.",
    inputSchema: { list_id: z.string().min(3).max(80), page: z.number().int().min(1).optional(), per_page: z.number().int().min(10).max(100).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ list_id, page, per_page }) => {
    const r = await get(BUILDS, { view: "leads", id: list_id, page: page || 1, per: per_page || 25 });
    if (!r.ok) return failed(r, "Couldn't read the people in that list.");
    const items = (Array.isArray(r.data.items) ? r.data.items : []) as Array<Record<string, unknown>>;
    const people = items.map((l) => {
      const f = (l.fields || {}) as Record<string, unknown>;
      return {
        name: str(l.name), title: cell(f.job_title), linkedin: cell(f.linkedin_url), company: str(l.accountName), domain: str(l.accountDomain),
        location: cell(f.location), email: cell(f.email), phone: cell(f.phone) || cell(f.mobile_phone),
      };
    });
    return reply({ total: r.data.total, page: r.data.page, pages: r.data.pages, people });
  });

  server.registerTool("harvin_find_people", {
    title: "Find people at companies",
    description: `Finds decision-makers with the given job titles at the companies you pass in, as a new list. Uses ${PEOPLE_RATE_TEXT} where people are found, however many; nothing for a company with no one found. First call returns the estimate; call again with confirm: true.`,
    inputSchema: {
      companies: z.array(z.object({ domain: z.string().min(3).max(200), name: z.string().max(200).optional() })).min(1).max(2000),
      titles: z.array(z.string()).min(1).max(25).describe("Job titles in priority order, e.g. ['CEO', 'Head of Sales']"),
      people_per_company: z.number().int().min(1).max(10).optional(),
      locations: z.array(z.string()).max(30).optional().describe("Only people based here"),
      list_name: z.string().max(100).optional(),
      confirm: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async (a) => {
    const n = new Set(a.companies.map((c) => c.domain.toLowerCase())).size;
    if (!a.confirm) return needsConfirm(ctx, peopleCredits(n), `This looks for ${a.titles.join(", ")} at ${n.toLocaleString("en-US")} compan${n === 1 ? "y" : "ies"}, ${PEOPLE_RATE_TEXT} where people are found.`);
    const r = await post(BUILDS, { action: "findPeople", name: a.list_name || "", items: a.companies.map((c) => ({ domain: c.domain, name: c.name || "" })), lead: { titles: a.titles, leadsPerAccount: a.people_per_company, leadLocations: a.locations || [] } });
    if (!r.ok) return failed(r, "Couldn't start the people search.");
    return reply({ list_id: r.data.id, companies: r.data.accounts, message: r.data.message }, "Searching. Check with harvin_list_status, then read the people with harvin_list_people.");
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

  server.registerTool("harvin_find_more_companies", {
    title: "Find more companies for a list",
    description: `Adds up to ${DISCOVER_BATCH.toLocaleString("en-US")} more matching companies to an existing list. Same credit rules as building it; first call returns the estimate, call again with confirm: true.`,
    inputSchema: { list_id: z.string().min(3).max(80), confirm: z.boolean().optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ list_id, confirm }) => {
    const run = await get(BUILDS, { view: "run", id: list_id });
    if (!run.ok) return failed(run, "Couldn't find that list.");
    const rd = (run.data.run || {}) as Record<string, unknown>;
    const estimate = ((rd.icp as Record<string, unknown> | undefined)?.lookalike ? lookalikeCredits(DISCOVER_BATCH) : 0) + (rd.scoring ? scoringCredits(DISCOVER_BATCH) : 0);
    if (!confirm) return needsConfirm(ctx, estimate, `This searches for up to ${DISCOVER_BATCH.toLocaleString("en-US")} more companies for “${str(rd.name)}”.`);
    const r = await post(BUILDS, { action: "findMore", id: list_id });
    if (!r.ok) return failed(r, "Couldn't start the search.");
    return reply({ ok: true, batch: r.data.batch, message: r.data.message });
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
