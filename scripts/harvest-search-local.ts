/*
 * Standalone Harvest Search test page: no login, no main database. Runs only on this machine.
 *
 *   npx tsx scripts/harvest-search-local.ts        then open http://localhost:3100
 *
 * 1. Describe your business (and optionally your ICP); AI turns it into filters (lib/search/icp-interpret.ts).
 *    Needs GEMINI_API_KEY or ANTHROPIC_API_KEY in the shell or .env.local.
 * 3. "Score with Leadgen" scores the Solr results exactly like a Data Building New list (Leadgen score-and-leads
 *    + the same rules; build-runner.ts scoreRequestBody / scoreRules). Needs LEADGEN_API_KEY.
 * 2. Edit the filters and search: local Solr (SOLR_URL, default http://localhost:8983/solr) and/or the harvest
 *    MongoDB through an SSH tunnel (HARVEST_MONGO_URI from .env.local, host swapped for --mongo, default
 *    127.0.0.1:27018). Read-only on both. Binds to 127.0.0.1 only.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const PORT = Number(arg("port") || 3100);
const MONGO_HOST = arg("mongo") || "127.0.0.1:27018";
process.env.SOLR_URL ||= "http://localhost:8983/solr";
{
  const env = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split("\n");
  const val = (name: string) => { const l = env.find((x) => x.startsWith(`${name}=`)); return l ? l.slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : ""; };
  const uri = val("HARVEST_MONGO_URI");
  if (!uri) throw new Error("HARVEST_MONGO_URI not found in .env.local");
  const u = new URL(uri);
  u.host = MONGO_HOST;
  u.searchParams.set("directConnection", "true");
  u.searchParams.delete("replicaSet");
  process.env.HARVEST_MONGO_URI = u.toString();
  // AI keys for "describe your business": shell first, then .env.local.
  for (const k of ["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_RESEARCH_MODEL", "LEADGEN_API_KEY", "LEADGEN_API_URL"]) if (!process.env[k] && val(k)) process.env[k] = val(k);
}

type Filters = {
  terms?: string[]; boostTerms?: string[]; excludeTerms?: string[]; industries?: string[]; countries?: string[]; excludeCountries?: string[];
  avoidStaffIn?: string[]; empMin?: number | null; empMax?: number | null; revMin?: number | null; revMax?: number | null; tech?: string[]; excludeJunk?: boolean;
};

async function main() {
  const { criteriaFrom } = await import("../src/lib/search/harvest-criteria");
  const { searchSolr, solrCount } = await import("../src/lib/search/solr");
  const { searchMongo, exactCount } = await import("../src/lib/search/harvest-mongo");
  const { STANDARD_INDUSTRIES } = await import("../src/lib/enterprise/industries");
  const { countryCode } = await import("../src/lib/enterprise/countries");
  const { interpretIcp, icpInterpreterLive } = await import("../src/lib/search/icp-interpret");
  const { scoreRequestBody, scoreRules } = await import("../src/lib/enterprise/build-runner");
  const { startFlow, jobStatus, jobResults } = await import("../src/lib/enterprise/leadgen");
  const leadgenReady = () => !!(process.env.LEADGEN_API_KEY || "").trim();
  // Scoring jobs started from this page: what's needed to apply the New-list rules when the job finishes.
  const jobs = new Map<string, { icp: Parameters<typeof scoreRules>[0]; context: Parameters<typeof scoreRules>[1]; known: Map<string, Record<string, string>> }>();

  const codes = (v?: string[]) => Array.from(new Set((v || []).map((c) => (/^[A-Za-z]{2}$/.test(c.trim()) ? c.trim().toUpperCase() : countryCode(c) || "")).filter(Boolean)));
  // Page filters -> HarvestCriteria. Included locations go through criteriaFrom (country names, codes, regions).
  const toCriteria = (f: Filters) => ({
    ...criteriaFrom({ industries: f.industries, locations: f.countries, sizeMin: f.empMin ?? null, sizeMax: f.empMax ?? null, revenueMin: f.revMin ?? null, revenueMax: f.revMax ?? null, technologies: f.tech, categories: f.terms }),
    excludeCountries: codes(f.excludeCountries), avoidStaffIn: codes(f.avoidStaffIn), boostTerms: f.boostTerms || [], excludeTerms: f.excludeTerms || [], excludeJunk: f.excludeJunk !== false,
  });

  const server = http.createServer(async (req, res) => {
    const send = (code: number, type: string, body: string) => { res.writeHead(code, { "Content-Type": type }); res.end(body); };
    const json = async () => { let raw = ""; for await (const chunk of req) raw += chunk; return JSON.parse(raw || "{}") as Record<string, unknown>; };
    try {
      if (req.method === "GET" && (req.url === "/" || req.url?.startsWith("/?"))) return send(200, "text/html; charset=utf-8", PAGE.replace("__INDUSTRIES__", JSON.stringify(STANDARD_INDUSTRIES)));
      if (req.method === "GET" && req.url === "/status") {
        const solr = await solrCount().catch((e: Error) => `error: ${e.message}`);
        return send(200, "application/json", JSON.stringify({ solr, ai: icpInterpreterLive(), leadgen: leadgenReady() }));
      }
      if (req.method === "POST" && req.url === "/interpret") {
        const b = await json();
        return send(200, "application/json", JSON.stringify(await interpretIcp(String(b.business || ""), String(b.icp || ""), String(b.examples || "").split(/[\s,;]+/))));
      }
      if (req.method === "POST" && req.url === "/score") {
        if (!leadgenReady()) return send(400, "application/json", JSON.stringify({ error: "LEADGEN_API_KEY isn't set. Add it to .env.local (the same key the server uses) and restart this page." }));
        const b = await json();
        const f = (b.filters || {}) as Filters;
        const rows = (Array.isArray(b.companies) ? b.companies : []) as Array<{ name?: string; domain?: string; employees?: number | null; revenue?: string }>;
        const withDomain = rows.filter((r) => r.domain).slice(0, 200);
        if (!withDomain.length) return send(400, "application/json", JSON.stringify({ error: "None of these companies has a website domain, which Leadgen needs." }));
        // The page's inputs mapped onto a New list's ICP and Company Profile.
        const icp = {
          customerProfile: String(b.icp || "").trim() || undefined, industries: f.industries || [], locations: f.countries || [],
          sizeMin: f.empMin ?? null, sizeMax: f.empMax ?? null, revenueMin: f.revMin ?? null, revenueMax: f.revMax ?? null,
          technologies: f.tech || [], categories: f.terms || [],
        };
        const context = { overview: String(b.business || "").trim() || undefined, sellsTo: String(b.sellsTo || "").trim() || undefined };
        const body = scoreRequestBody(icp, context, String(b.companyName || "").trim(), withDomain.map((r) => ({ company_name: r.name || r.domain || "", domain: r.domain || "" })));
        const started = await startFlow("score-and-leads", body);
        if (!started.jobId) return send(started.busy ? 429 : 502, "application/json", JSON.stringify({ error: started.busy ? `Leadgen is busy: ${started.error}. Try again in a minute.` : started.error }));
        const known = new Map(withDomain.map((r) => [String(r.domain).toLowerCase(), { ...(typeof r.employees === "number" ? { employee_count: String(r.employees) } : {}), ...(r.revenue ? { annual_revenue: r.revenue } : {}) }]));
        jobs.set(started.jobId, { icp, context, known });
        return send(200, "application/json", JSON.stringify({ jobId: started.jobId, sent: withDomain.length, skipped: rows.length - withDomain.length }));
      }
      if (req.method === "GET" && req.url?.startsWith("/score/")) {
        const id = decodeURIComponent(req.url.slice("/score/".length));
        const job = jobs.get(id);
        if (!job) return send(404, "application/json", JSON.stringify({ error: "Unknown scoring job (was this page restarted?)." }));
        const st = await jobStatus(id);
        if (st.status === 404) { jobs.delete(id); return send(200, "application/json", JSON.stringify({ status: "error", error: "Leadgen lost the job (it restarted). Score again." })); }
        if (!st.ok || !st.json) return send(200, "application/json", JSON.stringify({ status: "processing", progress: "Waiting for Leadgen…" }));
        if (st.json.status === "processing") return send(200, "application/json", JSON.stringify({ status: "processing", progress: st.json.progress_message || "Scoring…" }));
        if (st.json.status === "error") { jobs.delete(id); return send(200, "application/json", JSON.stringify({ status: "error", error: st.json.message || "Leadgen reported an error." })); }
        const res = await jobResults(id);
        if (!res.ok || !res.json) return send(200, "application/json", JSON.stringify({ status: "processing", progress: "Fetching results…" }));
        const results = res.json.results?.length ? res.json.results : res.json.companies || [];
        const scores = await scoreRules(job.icp, job.context, results, job.known);
        jobs.delete(id);
        return send(200, "application/json", JSON.stringify({ status: "done", partial: st.json.status === "partial", scores }));
      }
      if (req.method === "POST" && (req.url === "/search" || req.url === "/count")) {
        const b = await json();
        const criteria = toCriteria((b.filters || {}) as Filters);
        if (req.url === "/count") return send(200, "application/json", JSON.stringify(await exactCount(criteria)));
        const offset = Math.max(0, Number(b.offset) || 0);
        const r = b.engine === "mongo" ? await searchMongo(criteria, offset, 50) : await searchSolr(criteria, offset, 50);
        return send(200, "application/json", JSON.stringify({ ...r, criteria }));
      }
      send(404, "text/plain", "Not found");
    } catch (e) {
      send(500, "application/json", JSON.stringify({ error: String(e instanceof Error ? e.message : e).replace(/\/\/[^@]*@/, "//***@") }));
    }
  });
  server.listen(PORT, "127.0.0.1", () => console.log(`Harvest Search test page: http://localhost:${PORT}  (Solr ${process.env.SOLR_URL}, MongoDB via ${MONGO_HOST}, AI ${icpInterpreterLive() ? "on" : "off: no GEMINI_API_KEY / ANTHROPIC_API_KEY"}, Leadgen scoring ${leadgenReady() ? "on" : "off: no LEADGEN_API_KEY"})`));
}

const PAGE = String.raw`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Harvest Search Test</title>
<style>
  :root { --bg:#f6f7f9; --card:#fff; --ink:#0f172a; --muted:#64748b; --line:#e2e8f0; --accent:#C94C1E; --warn:#b45309; --ok:#047857; }
  * { box-sizing: border-box; }
  body { margin:0; font:14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:var(--bg); color:var(--ink); }
  header { padding:14px 20px; background:var(--card); border-bottom:1px solid var(--line); display:flex; gap:12px; align-items:baseline; flex-wrap:wrap; }
  header h1 { font-size:16px; margin:0; } header span { color:var(--muted); font-size:12.5px; }
  main { padding:16px 20px; display:grid; gap:16px; max-width:1500px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:14px; }
  .card h2 { margin:0 0 4px; font-size:14px; } .card p.sub { margin:0 0 10px; color:var(--muted); font-size:12.5px; }
  .grid { display:grid; gap:12px; grid-template-columns:repeat(auto-fit,minmax(230px,1fr)); }
  .grid2 { display:grid; gap:12px; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); }
  label { display:grid; gap:4px; font-size:12px; font-weight:600; color:#334155; align-content:start; }
  label small { font-weight:400; color:var(--muted); }
  input, select, textarea { font:inherit; padding:7px 9px; border:1px solid #cbd5e1; border-radius:8px; background:#fff; color:var(--ink); width:100%; }
  textarea { min-height:40px; resize:vertical; }
  textarea.big { min-height:120px; }
  .row2 { display:flex; gap:6px; }
  .check { display:flex; gap:6px; align-items:center; font-weight:600; font-size:12px; }
  .check input { width:auto; }
  .actions { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-top:12px; }
  button { font:inherit; font-weight:600; padding:8px 14px; border-radius:8px; border:1px solid #cbd5e1; background:#fff; cursor:pointer; }
  button.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
  button:disabled { opacity:.5; cursor:default; }
  .summary { margin-top:10px; padding:10px 12px; border-radius:8px; background:#fff7ed; border:1px solid #fed7aa; font-size:13px; }
  .msg { font-size:12.5px; color:var(--muted); } .msg.err { color:#be123c; } .msg.ok { color:var(--ok); }
  .cols { display:grid; gap:16px; grid-template-columns:repeat(auto-fit,minmax(440px,1fr)); }
  .panel { background:var(--card); border:1px solid var(--line); border-radius:12px; overflow:hidden; min-width:0; }
  .panel h2 { margin:0; padding:10px 14px; font-size:14px; border-bottom:1px solid var(--line); display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; }
  .panel h2 span { font-weight:400; color:var(--muted); font-size:12.5px; }
  .note { padding:6px 14px; font-size:12px; color:var(--warn); }
  .err { padding:10px 14px; color:#be123c; font-size:13px; }
  .tbl { overflow-x:auto; }
  table { border-collapse:collapse; width:100%; font-size:12.5px; }
  th, td { text-align:left; padding:6px 10px; border-bottom:1px solid #f1f5f9; vertical-align:top; }
  th { background:#f8fafc; color:#475569; font-weight:600; }
  td.num { text-align:right; font-variant-numeric:tabular-nums; }
  td .kw { color:var(--muted); font-size:11.5px; }
  a { color:#1d4ed8; text-decoration:none; }
  .more { padding:10px 14px; display:flex; gap:8px; flex-wrap:wrap; }
  @media (max-width: 520px) { main { padding:12px 16px; } .cols, .grid2 { grid-template-columns:1fr; } }
</style></head>
<body>
<header><h1>Harvest Search Test</h1><span id="status">checking…</span><span>Local only · no login · read-only</span></header>
<main>
<section class="card">
  <h2>1. Describe your business</h2>
  <p class="sub">What your company sells and to whom. AI proposes filters for the companies that would buy it; you can edit them below before searching.</p>
  <div class="grid2">
    <label>Your company's business<textarea class="big" id="business" placeholder="e.g. We are a B2B outbound sales agency that helps global fintech companies enter India…"></textarea></label>
    <label>Your ICP <small>optional: who you want to sell to (size, regions, must-haves, who to avoid)</small><textarea class="big" id="icp" placeholder="e.g. Fintech companies HQ'd outside India with 20-500 employees, B2B, not yet selling in India…"></textarea></label>
  </div>
  <label style="margin-top:12px;display:block">Example customers <small>optional: websites of companies that are ideal buyers (your best customers), separated by commas or new lines; AI builds the filters so these match, and finds more like them</small><textarea id="examples" placeholder="e.g. smaaash.in, timezonegames.com, playarena.in"></textarea></label>
  <div class="grid" style="margin-top:12px">
    <label>Our company name <small>used when scoring, like the Company Profile</small><input id="companyName" placeholder="e.g. Thyleads"></label>
    <label>We sell to <small>scoring caps companies with another business model at 35</small><select id="sellsTo"><option value="">Any</option><option value="B2B">B2B companies</option><option value="B2C">B2C companies</option><option value="B2B2C">B2B2C companies</option><option value="B2B,B2B2C">B2B and B2B2C</option></select></label>
  </div>
  <div class="actions"><button class="primary" id="interpret" type="button">Find my customers</button><span class="msg" id="imsg"></span></div>
  <div class="summary" id="summary" hidden></div>
</section>

<form class="card" id="f">
  <h2>2. Filters</h2>
  <p class="sub">Comma-separated lists. Filled in by step 1, or type your own.</p>
  <div class="grid">
    <label>What they do <small>any one phrase is enough</small><textarea name="terms"></textarea></label>
    <label>Boost words <small>rank higher, not required</small><textarea name="boostTerms"></textarea></label>
    <label>Exclude words <small>leave out companies that are this</small><textarea name="excludeTerms"></textarea></label>
    <label>Industries <small>exact LinkedIn industries</small><textarea name="industries" list="ind"></textarea><datalist id="ind"></datalist></label>
    <label>HQ in <small>countries, codes or regions; empty = anywhere</small><input name="countries"></label>
    <label>HQ not in <small>countries or codes</small><input name="excludeCountries"></label>
    <label>Not much staff in <small>leave out companies with 10%+ of staff there (where known)</small><input name="avoidStaffIn"></label>
    <label>Employees <small>LinkedIn, min – max</small><span class="row2"><input name="empMin" type="number" min="0" placeholder="min"><input name="empMax" type="number" min="0" placeholder="max"></span></label>
    <label>Annual revenue <small>USD millions, min – max</small><span class="row2"><input name="revMin" type="number" min="0" step="any" placeholder="min $M"><input name="revMax" type="number" min="0" step="any" placeholder="max $M"></span></label>
    <label>Technologies <small>e.g. Shopify, Salesforce</small><input name="tech"></label>
    <label>Engine<select name="engine"><option value="solr">Solr</option><option value="mongo">MongoDB</option><option value="both">Both, side by side</option></select></label>
    <label class="check"><input type="checkbox" name="excludeJunk" checked> Hide placeholder pages ("Self", "Freelance"…)</label>
  </div>
  <div class="actions"><button class="primary" type="submit">Search</button><button type="button" id="clear">Clear</button></div>
</form>
<div class="cols" id="out"></div>
</main>
<script>
const INDUSTRIES = __INDUSTRIES__;
document.getElementById("ind").innerHTML = INDUSTRIES.map((i) => '<option value="' + i.replace(/"/g, "&quot;") + '">').join("");
const F = document.getElementById("f");
const list = (s) => String(s || "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const num = (s) => (s === "" || s == null ? null : Number(s));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (n) => (typeof n === "number" ? n.toLocaleString("en-IN") : "—");
let aiOn = false, leadgenOn = false;
fetch("status").then((r) => r.json()).then((j) => {
  aiOn = !!j.ai;
  leadgenOn = !!j.leadgen;
  document.getElementById("status").textContent = (typeof j.solr === "number" ? "Solr: " + fmt(j.solr) + " companies" : "Solr: " + j.solr) + " · AI: " + (j.ai ? "on" : "off (no API key)") + " · Leadgen scoring: " + (j.leadgen ? "on" : "off (no LEADGEN_API_KEY)");
  if (!j.ai) { document.getElementById("imsg").textContent = "AI is off: add GEMINI_API_KEY or ANTHROPIC_API_KEY to .env.local and restart this page. You can still fill the filters by hand."; }
});

function readFilters() {
  const f = new FormData(F);
  const m = (v) => (num(v) === null ? null : num(v) * 1e6);
  return { terms: list(f.get("terms")), boostTerms: list(f.get("boostTerms")), excludeTerms: list(f.get("excludeTerms")), industries: list(f.get("industries")),
    countries: list(f.get("countries")), excludeCountries: list(f.get("excludeCountries")), avoidStaffIn: list(f.get("avoidStaffIn")),
    empMin: num(f.get("empMin")), empMax: num(f.get("empMax")), revMin: m(f.get("revMin")), revMax: m(f.get("revMax")), tech: list(f.get("tech")), excludeJunk: f.get("excludeJunk") === "on" };
}
function fillFilters(c) {
  const set = (n, v) => { F.elements[n].value = v ?? ""; };
  set("terms", (c.terms || []).join(", ")); set("boostTerms", (c.boostTerms || []).join(", ")); set("excludeTerms", (c.excludeTerms || []).join(", "));
  set("industries", (c.industries || []).join(", ")); set("countries", (c.countries || []).join(", ")); set("excludeCountries", (c.excludeCountries || []).join(", "));
  set("avoidStaffIn", (c.avoidStaffIn || []).join(", ")); set("empMin", c.empMin); set("empMax", c.empMax);
  set("revMin", c.revMin != null ? c.revMin / 1e6 : ""); set("revMax", c.revMax != null ? c.revMax / 1e6 : ""); set("tech", (c.tech || []).join(", "));
  F.elements.excludeJunk.checked = c.excludeJunk !== false;
}
async function post(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: "HTTP " + r.status }));
  if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
  return j;
}

document.getElementById("interpret").addEventListener("click", async () => {
  const business = document.getElementById("business").value.trim();
  const icp = document.getElementById("icp").value.trim();
  const examples = document.getElementById("examples").value.trim();
  const msg = document.getElementById("imsg"), btn = document.getElementById("interpret"), sum = document.getElementById("summary");
  if (!business && !icp && !examples) { msg.className = "msg err"; msg.textContent = "Describe your business, your ICP or a few example customers first."; return; }
  btn.disabled = true; msg.className = "msg"; msg.textContent = "Thinking… (usually 10-30 s; up to 2 min if the AI is busy)"; sum.hidden = true;
  try {
    const j = await post("interpret", { business, icp, examples });
    if (j.error) { msg.className = "msg err"; msg.textContent = j.error; return; }
    fillFilters(j.criteria);
    const ex = j.examples || [];
    const exHtml = ex.length ? "<br><b>Examples:</b> " + ex.map((e) => e.found
      ? esc(e.domain) + " ✓ <small>(" + esc([e.name, e.industry, e.country, e.employees != null ? e.employees + " staff" : ""].filter(Boolean).join(" · ")) + ")</small>"
      : esc(e.domain) + " <small>(not in the database: AI used only the name)</small>").join(", ") : "";
    sum.hidden = !j.summary && !exHtml; sum.innerHTML = (j.summary ? "<b>Looking for:</b> " + esc(j.summary) : "") + exHtml;
    msg.className = "msg ok"; msg.textContent = "Filters filled in by " + j.provider + ". Edit them if needed; searching now.";
    search();
  } catch (e) { msg.className = "msg err"; msg.textContent = e.message; } finally { btn.disabled = false; }
});

let filters = null; const state = {};
async function run(engine, more) {
  const s = state[engine] || (state[engine] = { hits: [] });
  if (!more) { state[engine] = { hits: [], busy: true }; render(); } else { s.busy = true; render(); }
  try {
    const j = await post("search", { filters, engine, offset: more ? s.hits.length : 0 });
    const prev = more ? s.hits : [];
    state[engine] = { ...j, hits: prev.concat(j.hits), total: more ? s.total ?? j.total : j.total, atLeast: more ? s.atLeast : j.atLeast, busy: false };
    render();
    if (!more && engine === "mongo" && j.total === null) {
      state.mongo.counting = true; render();
      const c = await post("count", { filters }).catch((e) => ({ error: e.message }));
      Object.assign(state.mongo, { counting: false, total: c.total ?? state.mongo.total, countError: c.error }); render();
    }
  } catch (e) { state[engine] = { hits: [], error: e.message, busy: false }; render(); }
}
// Score the hits shown in a panel with Leadgen, like a New list. Scores are merged into the hits by domain.
async function score(engine) {
  const s = state[engine]; if (!s || !s.hits.length) return;
  const todo = s.hits.filter((h) => h.domain && h.scoreState == null);
  if (!todo.length) { s.scoreMsg = "All shown companies are already scored (or have no website)."; render(); return; }
  s.scoring = true; s.scoreMsg = "Starting Leadgen…"; render();
  try {
    const j = await post("score", { companies: todo.map((h) => ({ name: h.name, domain: h.domain, employees: h.employees, revenue: h.revenue })), filters,
      business: document.getElementById("business").value, icp: document.getElementById("icp").value, companyName: document.getElementById("companyName").value, sellsTo: document.getElementById("sellsTo").value });
    todo.forEach((h) => { h.scoreState = "pending"; });
    s.scoreMsg = "Leadgen is scoring " + j.sent + " companies" + (j.skipped ? " (" + j.skipped + " without a website skipped)" : "") + "…"; render();
    for (;;) {
      await new Promise((r) => setTimeout(r, 5000));
      const st = await fetch("score/" + encodeURIComponent(j.jobId)).then((r) => r.json());
      if (st.status === "processing") { s.scoreMsg = "Leadgen: " + (st.progress || "scoring…"); render(); continue; }
      if (st.status === "error") throw new Error(st.error);
      const by = new Map((st.scores || []).map((x) => [x.domain, x]));
      for (const h of todo) { const x = by.get(String(h.domain).toLowerCase()); h.scoreState = x ? "done" : "none"; if (x) Object.assign(h, { score: x.score, confidence: x.confidence, reason: x.reason, passed: x.passed, buyer: x.buyer, excluded: x.excluded }); }
      const passed = todo.filter((h) => h.passed).length;
      s.scoreMsg = "Scored " + by.size + " companies: " + passed + " passed (60+)" + (st.partial ? " · Leadgen finished partially" : "") + ".";
      break;
    }
  } catch (e) { todo.forEach((h) => { if (h.scoreState === "pending") h.scoreState = null; }); s.scoreMsg = "Scoring failed: " + e.message; }
  s.scoring = false; render();
}
function sortByScore(engine) { const s = state[engine]; s.hits.sort((a, b) => (b.score ?? -1) - (a.score ?? -1)); render(); }
function scoreCell(x) {
  if (x.scoreState === "pending") return '<span class="kw">scoring…</span>';
  if (x.score == null) return x.scoreState === "none" ? '<span class="kw">no score</span>' : "";
  const col = x.excluded || x.passed === false ? "#be123c" : x.score >= 85 ? "#047857" : x.score >= 70 ? "#15803d" : "#b45309";
  return '<b style="color:' + col + '">' + x.score + "</b>" + (x.confidence ? '<div class="kw">' + esc(x.confidence) + "</div>" : "");
}
function csv(hits) {
  const cols = ["name", "domain", "linkedinUrl", "industry", "employees", "revenue", "country", "city", "keywords", "score", "confidence", "passed", "reason", "excluded"];
  const q = (v) => '"' + String(Array.isArray(v) ? v.join("; ") : v ?? "").replace(/"/g, '""') + '"';
  return [cols.join(",")].concat(hits.map((h) => cols.map((c) => q(h[c])).join(","))).join("\n");
}
function panel(engine) {
  const s = state[engine]; if (!s) return "";
  const title = engine === "solr" ? "Solr" : "MongoDB";
  const total = s.total != null ? fmt(s.total) : s.atLeast ? fmt(s.atLeast) + "+" : "—";
  let h = '<section class="panel"><h2>' + title + (s.busy && !s.hits.length ? " · searching…" : "") + "<span>" + (s.hits.length || s.total != null ? total + " matches · showing " + fmt(s.hits.length) + (s.tookMs != null ? " · " + fmt(s.tookMs) + " ms" : "") : "") + (s.counting ? " · counting…" : "") + "</span></h2>";
  if (engine === "mongo" && filters && ((filters.boostTerms || []).length || (filters.excludeTerms || []).length || (filters.avoidStaffIn || []).length)) h += '<div class="note">MongoDB ignores boost words, exclude words, "not much staff in" and the placeholder filter (Solr only).</div>';
  if (s.error) h += '<div class="err">' + esc(s.error) + "</div>";
  const c = s.criteria;
  if (c && c.unknownLocations && c.unknownLocations.length) h += '<div class="note">Locations not recognised (skipped): ' + esc(c.unknownLocations.join(", ")) + "</div>";
  if (s.countError) h += '<div class="note">' + esc(s.countError) + "</div>";
  if (s.hits.length) {
    if (s.scoreMsg) h += '<div class="note">' + esc(s.scoreMsg) + "</div>";
    const scored = s.hits.some((x) => x.score != null || x.scoreState);
    h += '<div class="tbl"><table><thead><tr><th>#</th><th>Company</th>' + (scored ? '<th class="num">Score</th>' : "") + '<th>Industry</th><th class="num">Employees</th><th>Revenue</th><th>HQ</th></tr></thead><tbody>';
    s.hits.forEach((x, i) => {
      const site = x.domain ? '<a href="https://' + esc(x.domain) + '" target="_blank" rel="noopener">' + esc(x.domain) + "</a>" : "";
      const li = x.linkedinUrl ? ' · <a href="' + esc(x.linkedinUrl) + '" target="_blank" rel="noopener">LinkedIn</a>' : "";
      const kw = (x.keywords || []).slice(0, 6).join(", ");
      const why = x.excluded || x.reason ? '<div class="kw" style="color:#334155">' + esc(x.excluded ? "Excluded: " + x.excluded : x.reason) + "</div>" : "";
      h += "<tr><td>" + (i + 1) + "</td><td><b>" + esc(x.name) + "</b><br>" + site + li + (kw ? '<div class="kw">' + esc(kw) + "</div>" : "") + why + "</td>" + (scored ? '<td class="num">' + scoreCell(x) + "</td>" : "") + "<td>" + esc(x.industry) + '</td><td class="num">' + fmt(x.employees) + "</td><td>" + esc(x.revenue) + "</td><td>" + esc([x.city, x.country].filter(Boolean).join(", ")) + "</td></tr>";
    });
    h += "</tbody></table></div>";
    const more = s.total == null || s.hits.length < s.total;
    h += '<div class="more">' + (more ? '<button type="button" data-more="' + engine + '"' + (s.busy ? " disabled" : "") + ">" + (s.busy ? "Loading…" : "Load 50 more") + "</button>" : "")
      + '<button type="button" class="primary" data-score="' + engine + '"' + (s.scoring || !leadgenOn ? " disabled" : "") + ' title="' + (leadgenOn ? "Score the companies shown, like a Data Building New list (Leadgen)" : "Needs LEADGEN_API_KEY") + '">' + (s.scoring ? "Scoring…" : "Score with Leadgen") + "</button>"
      + (scored ? '<button type="button" data-sort="' + engine + '">Sort by score</button>' : "")
      + '<button type="button" data-csv="' + engine + '">Download CSV (' + fmt(s.hits.length) + ")</button></div>";
  } else if (!s.busy && !s.error) h += '<div class="err" style="color:var(--muted)">No matches.</div>';
  return h + "</section>";
}
function render() { document.getElementById("out").innerHTML = ["solr", "mongo"].map(panel).join(""); }
document.getElementById("out").addEventListener("click", (e) => {
  const b = e.target.closest("[data-more]"); if (b) return run(b.dataset.more, true);
  const sc = e.target.closest("[data-score]"); if (sc) return score(sc.dataset.score);
  const so = e.target.closest("[data-sort]"); if (so) return sortByScore(so.dataset.sort);
  const c = e.target.closest("[data-csv]");
  if (c) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv(state[c.dataset.csv].hits)], { type: "text/csv" })); a.download = "harvest-search-" + c.dataset.csv + ".csv"; a.click(); URL.revokeObjectURL(a.href); }
});
function search() {
  filters = readFilters();
  const engine = new FormData(F).get("engine");
  for (const k of Object.keys(state)) delete state[k];
  if (engine === "both") { run("solr"); run("mongo"); } else run(engine);
}
F.addEventListener("submit", (e) => { e.preventDefault(); search(); });
document.getElementById("clear").addEventListener("click", () => { F.reset(); document.getElementById("summary").hidden = true; for (const k of Object.keys(state)) delete state[k]; render(); });
</script>
</body></html>`;

main().catch((e) => { console.error(e); process.exit(1); });
