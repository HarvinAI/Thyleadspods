// SignalHire People Search test page (local only, no login).
//   node scripts/signalhire-test.mjs            then open http://localhost:4545
// The API key comes from SIGNALHIRE_API_KEY (environment, .env.local or .env), or is typed into the page.
// The page calls this server, which forwards to https://www.signalhire.com/api/v1 (SignalHire does not allow
// browser calls, and this keeps the key off the network tab of other sites). Not part of the Next.js app.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const PORT = Number(process.env.PORT) || 4545;
const MONGO_HOST = process.env.MONGO_HOST || "127.0.0.1:27018"; // SSH tunnel to the harvest DB
const BASE = "https://www.signalhire.com/api/v1";

function envVal(name) {
  if (process.env[name]) return process.env[name].trim();
  for (const f of [".env.local", ".env"]) {
    try {
      const m = fs.readFileSync(path.join(process.cwd(), f), "utf8").match(new RegExp("^\\s*" + name + "\\s*=\\s*[\"']?([^\"'\\r\\n]+)", "m"));
      if (m) return m[1].trim();
    } catch { /* no file */ }
  }
  return "";
}
const envKey = () => envVal("SIGNALHIRE_API_KEY") || envVal("SIGNAL_HIRE_API_KEY");

// Companies from the harvest DB (master_companies), through the local SSH tunnel.
let mongo = null;
async function masterCompanies() {
  if (!mongo) {
    const uri = envVal("HARVEST_MONGO_URI");
    if (!uri) throw new Error("HARVEST_MONGO_URI not found in .env.local");
    const u = new URL(uri);
    u.host = MONGO_HOST;
    u.searchParams.set("directConnection", "true");
    u.searchParams.delete("replicaSet");
    const { MongoClient } = await import("mongodb");
    mongo = new MongoClient(u.toString(), { serverSelectionTimeoutMS: 8000 });
    try { await mongo.connect(); } catch (e) { mongo = null; throw new Error("Can't reach the harvest DB at " + MONGO_HOST + " (is the SSH tunnel open?): " + e.message); }
  }
  return mongo.db().collection("master_companies");
}
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Companies headquartered in `country` with more than `empMore` (and, if given, fewer than `empLess`) employees on LinkedIn.
function companyQuery(f) {
  const q = {};
  const country = String(f.country || "").trim().toUpperCase();
  if (country) q["hq.countryCode"] = country;
  q.employeesOnLinkedin = { $gt: Math.max(0, Number(f.empMore) || 0) };
  if (Number(f.empLess) > 0) q.employeesOnLinkedin.$lt = Number(f.empLess);
  return q;
}
async function countCompanies(f) {
  return (await masterCompanies()).countDocuments(companyQuery(f), { maxTimeMS: 30_000 });
}
async function findCompanies(f) {
  const q = companyQuery(f);
  const limit = Math.max(1, Math.min(10_000, Number(f.limit) || 50));
  const skip = Math.max(0, Number(f.skip) || 0);
  const docs = await (await masterCompanies()).find(q, { projection: { name: 1, domain: 1, linkedinUrl: 1, employeesOnLinkedin: 1, industry: 1, "hq.city": 1 } })
    .sort({ employeesOnLinkedin: -1, _id: 1 }).skip(skip).limit(limit).maxTimeMS(30_000).toArray();
  return docs.filter((d) => d.name).map((d) => ({ name: d.name, domain: d.domain || "", linkedinUrl: d.linkedinUrl || "", employees: d.employeesOnLinkedin ?? null, industry: d.industry || "", city: d.hq?.city || "" }));
}

async function forward(method, url, key, body) {
  const r = await fetch(BASE + url, {
    method,
    headers: { apikey: key, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json;
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  return { status: r.status, creditsLeft: r.headers.get("x-credits-left"), json };
}

// Daily usage, kept in scripts/.signalhire-usage.json (git-ignored): new searches, scroll pages, profiles returned,
// and the counts when SignalHire first answered 402 (daily quota used up) that day.
const USAGE_FILE = path.join(path.dirname(new URL(import.meta.url).pathname), ".signalhire-usage.json");
const readUsage = () => { try { return JSON.parse(fs.readFileSync(USAGE_FILE, "utf8")); } catch { return {}; } };
function track(kind, result) {
  const all = readUsage();
  const day = new Date().toISOString().slice(0, 10);
  const u = all[day] || (all[day] = { searches: 0, scrolls: 0, profiles: 0, quotaHitAt: null });
  if (result.status === 200) {
    u[kind]++;
    u.profiles += (result.json?.profiles || []).length;
  } else if (result.status === 402 && !u.quotaHitAt) {
    u.quotaHitAt = { time: new Date().toISOString(), searches: u.searches, scrolls: u.scrolls, profiles: u.profiles };
  }
  fs.writeFileSync(USAGE_FILE, JSON.stringify(all, null, 2));
  console.log(day, kind, result.status, JSON.stringify(u));
  return result;
}

const send = (res, status, obj) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(PAGE);
    }
    if (req.method === "GET" && req.url === "/api/config") return send(res, 200, { envKey: !!envKey() });
    if (req.method === "GET" && req.url === "/api/usage") return send(res, 200, readUsage());
    if (req.method !== "POST" || !req.url.startsWith("/api/")) return send(res, 404, { error: "Not found" });

    let raw = "";
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : {};
    if (req.url === "/api/companies") return send(res, 200, { companies: await findCompanies(body) });
    if (req.url === "/api/companies/count") return send(res, 200, { count: await countCompanies(body) });
    const key = String(body.key || "").trim() || envKey();
    if (!key) return send(res, 400, { error: "No API key. Set SIGNAL_HIRE_API_KEY in .env.local or type it in the page." });

    if (req.url === "/api/credits") {
      const [std, noContacts] = await Promise.all([forward("GET", "/credits", key), forward("GET", "/credits?withoutContacts=true", key)]);
      return send(res, 200, { standard: std, withoutContacts: noContacts });
    }
    if (req.url === "/api/search") return send(res, 200, track("searches", await forward("POST", "/candidate/searchByQuery", key, body.query)));
    if (req.url === "/api/scroll") return send(res, 200, track("scrolls", await forward("POST", `/candidate/scrollSearch/${encodeURIComponent(body.requestId)}`, key, { scrollId: body.scrollId })));
    // Contacts, synchronous (withoutWaterfall): a callback URL can't reach a local machine. Uses credits per found person.
    if (req.url === "/api/contacts") return send(res, 200, await forward("POST", "/candidate/search", key, { items: body.items, withoutWaterfall: true }));
    return send(res, 404, { error: "Not found" });
  } catch (e) {
    return send(res, 500, { error: e instanceof Error ? e.message : String(e) });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`SignalHire test page: http://localhost:${PORT}  (API key from env: ${envKey() ? "yes" : "no"})`));

const PAGE = String.raw`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>SignalHire People Search test</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  *{box-sizing:border-box} body{margin:0;font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;color:#1e293b;background:#f8fafc}
  main{max-width:1200px;margin:0 auto;padding:24px}
  h1{font-size:20px;margin:0 0 4px} .muted{color:#64748b;font-size:12.5px}
  .card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:18px;margin-top:16px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:14px} @media(max-width:800px){.grid{grid-template-columns:1fr}}
  label{display:block;font-size:12px;font-weight:600;color:#475569;margin-bottom:4px}
  textarea,input,select{width:100%;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;font:inherit;background:#fff}
  textarea{min-height:170px;resize:vertical;font-family:ui-monospace,Menlo,monospace;font-size:12.5px}
  .row{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}
  .row>div{min-width:140px}
  button{height:34px;padding:0 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;font:inherit;font-weight:600;cursor:pointer}
  button.primary{background:#8B2E3A;border-color:#8B2E3A;color:#fff} button:disabled{opacity:.5;cursor:default}
  table{width:100%;border-collapse:collapse;font-size:12.5px} th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #f1f5f9;vertical-align:top}
  th{font-size:11.5px;color:#64748b;font-weight:600;position:sticky;top:0;background:#fff}
  .tbl{max-height:560px;overflow:auto;border:1px solid #f1f5f9;border-radius:8px;margin-top:10px}
  .pill{display:inline-block;padding:1px 8px;border-radius:99px;font-size:11.5px;font-weight:600}
  .ok{background:#ecfdf5;color:#047857} .bad{background:#fff1f2;color:#be123c} .run{background:#eff6ff;color:#1d4ed8} .wait{background:#f1f5f9;color:#64748b}
  .err{color:#be123c} code{font-size:12px;background:#f1f5f9;padding:1px 4px;border-radius:4px}
  pre{white-space:pre-wrap;font-size:11.5px;background:#0f172a;color:#e2e8f0;padding:10px;border-radius:8px;max-height:260px;overflow:auto}
</style></head>
<body><main>
  <h1>SignalHire People Search test</h1>
  <p class="muted">Local test page. Searches cost no credits but count against your daily search quota (searches and profiles returned are counted separately). At most 3 searches run at once. "Get contacts" uses credits for each person found.</p>

  <div class="card">
    <div class="row">
      <div style="flex:1;min-width:280px"><label>API key <span id="envNote" class="muted"></span></label><input id="key" type="password" placeholder="Leave empty to use SIGNAL_HIRE_API_KEY from .env.local"></div>
      <div><button id="creditsBtn">Check credits</button></div>
      <div id="credits" class="muted" style="padding-bottom:8px"></div>
      <div id="usage" class="muted" style="padding-bottom:8px;flex-basis:100%"></div>
    </div>
  </div>

  <div class="card">
    <b>Load companies from the database</b> <span class="muted">harvest DB · master_companies · biggest first</span>
    <div class="row" style="margin-top:10px">
      <div style="width:150px"><label>HQ country (2-letter code)</label><input id="dbCountry" value="IN" maxlength="2"></div>
      <div style="width:160px"><label>Employees more than</label><input id="dbMore" type="number" min="0" value="500"></div>
      <div style="width:160px"><label>Employees less than</label><input id="dbLess" type="number" min="0" placeholder="no limit"></div>
      <div style="padding-bottom:8px;min-width:200px"><b id="dbCount">…</b> <span class="muted">companies match</span></div>
      <div style="width:110px"><label>How many to load</label><input id="dbLimit" type="number" min="1" max="10000" value="20"></div>
      <div style="width:90px"><label>Skip</label><input id="dbSkip" type="number" min="0" value="0"></div>
      <div style="width:130px"><label>Into the list</label><select id="dbMode"><option value="replace">Replace</option><option value="append">Add</option></select></div>
      <div><button id="dbBtn">Load companies</button></div>
    </div>
    <p id="dbNote" class="muted" style="margin:8px 0 0"></p>
  </div>

  <div class="card">
    <div class="grid">
      <div><label>Companies (one per line)</label><textarea id="companies" placeholder="Infosys&#10;Tata Consultancy Services&#10;HDFC Bank"></textarea></div>
      <div><label>Titles (one per line)</label><textarea id="titles" placeholder="CFO&#10;Chief Financial Officer&#10;Head of Finance&#10;Finance Controller"></textarea></div>
    </div>
    <div class="row" style="margin-top:12px">
      <div style="width:200px"><label>Location (optional)</label><input id="location" value="India" placeholder="e.g. India, Bangalore"></div>
      <div style="width:160px"><label>Title match</label><select id="titleField"><option value="currentTitle">Current title</option><option value="currentPastTitle">Current or past title</option></select></div>
      <div style="width:170px"><label>Company match</label><select id="companyField"><option value="currentCompany">Current company</option><option value="currentPastCompany">Current or past company</option></select></div>
      <div style="width:150px"><label>Exact phrases</label><select id="exact"><option value="1">Yes ("Head of Finance")</option><option value="0">No (words)</option></select></div>
      <div style="width:150px"><label>Max people per company</label><input id="maxPer" type="number" min="1" max="5000" value="100"></div>
      <div style="width:120px"><label>Parallel searches</label><select id="par"><option>1</option><option>2</option><option selected>3</option></select></div>
      <div style="flex:1"></div>
      <div><button id="stopBtn" disabled>Stop</button></div>
      <div><button id="runBtn" class="primary">Search</button></div>
    </div>
    <p class="muted" style="margin:10px 0 0">One search per company: <code id="preview">currentCompany: "…" AND currentTitle: ("…" OR "…")</code></p>
  </div>

  <div class="card">
    <div class="row" style="align-items:center">
      <b id="summary">No search yet</b><div style="flex:1"></div>
      <button id="contactsBtn" disabled title="Synchronous lookup (withoutWaterfall): SignalHire's own data only. Uses credits per person found.">Get contacts for selected</button>
      <button id="csvBtn" disabled>Download CSV</button>
    </div>
    <div class="tbl"><table><thead><tr><th>Company</th><th>Status</th><th>Matches</th><th>Fetched</th><th>Searches</th><th>Note</th></tr></thead><tbody id="companyRows"></tbody></table></div>
    <div class="tbl"><table><thead><tr><th><input type="checkbox" id="all"></th><th>#</th><th>Name</th><th>Title</th><th>Company (current)</th><th>Searched company</th><th>Location</th><th>Emails</th><th>Phones</th><th>LinkedIn</th><th>uid</th></tr></thead><tbody id="peopleRows"></tbody></table></div>
    <details style="margin-top:10px"><summary class="muted">Last raw response</summary><pre id="raw"></pre></details>
  </div>
</main>
<script>
const $ = (id) => document.getElementById(id);
const lines = (id) => [...new Set($(id).value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))];
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const term = (t, exact) => exact ? '"' + t.replace(/"/g, "") + '"' : (/\s/.test(t) ? "(" + t.replace(/[()"]/g, "") + ")" : t);
let companies = [], people = [], stop = false, running = false;
const dbMeta = new Map(); // company name (lower case) -> { domain, linkedinUrl, employees, industry }

const dbFilters = () => ({ country: $("dbCountry").value, empMore: $("dbMore").value, empLess: $("dbLess").value });
let countTimer = null;
async function refreshCount() {
  $("dbCount").textContent = "…";
  try {
    const r = await fetch("/api/companies/count", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dbFilters()) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
    $("dbCount").textContent = j.count.toLocaleString("en-IN");
  } catch (e) { $("dbCount").innerHTML = '<span class="err">' + esc(e.message) + "</span>"; }
}
["dbCountry", "dbMore", "dbLess"].forEach((id) => $(id).addEventListener("input", () => { clearTimeout(countTimer); countTimer = setTimeout(refreshCount, 400); }));
refreshCount();

$("dbBtn").onclick = async () => {
  $("dbBtn").disabled = true; $("dbNote").textContent = "Loading…";
  try {
    const f = { ...dbFilters(), limit: $("dbLimit").value, skip: $("dbSkip").value };
    const r = await fetch("/api/companies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
    for (const c of j.companies) dbMeta.set(c.name.toLowerCase(), c);
    const names = j.companies.map((c) => c.name);
    const before = $("dbMode").value === "append" ? lines("companies") : [];
    $("companies").value = [...new Set([...before, ...names])].join("\n");
    updatePreview();
    const big = j.companies[0], small = j.companies[j.companies.length - 1];
    $("dbNote").textContent = j.companies.length ? "Loaded " + j.companies.length + " companies (" + big.employees.toLocaleString("en-IN") + " down to " + small.employees.toLocaleString("en-IN") + " employees). Next ones: set Skip to " + (Number(f.skip || 0) + j.companies.length) + ". Each company is 1 search from your daily SignalHire quota." : "No companies match.";
  } catch (e) { $("dbNote").innerHTML = '<span class="err">' + esc(e.message) + "</span>"; }
  $("dbBtn").disabled = false;
};

fetch("/api/config").then((r) => r.json()).then((c) => { $("envNote").textContent = c.envKey ? "(found in env)" : "(not in env: type it here)"; });
async function showUsage() {
  const all = await (await fetch("/api/usage")).json();
  const u = all[new Date().toISOString().slice(0, 10)];
  $("usage").textContent = u ? "Today (UTC): " + u.searches + " searches, " + u.scrolls + " more pages, " + u.profiles + " profiles" + (u.quotaHitAt ? " · quota ran out after " + u.quotaHitAt.searches + " searches / " + u.quotaHitAt.profiles + " profiles" : "") : "Today (UTC): no searches yet";
}
showUsage();

async function api(url, payload) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: $("key").value, ...payload }) });
  const j = await r.json();
  if (j.json !== undefined || j.standard) $("raw").textContent = JSON.stringify(j, null, 2).slice(0, 20000);
  if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
  return j;
}
const sfErr = (res) => res.json?.error || res.json?.message || (res.json?.errors ? JSON.stringify(res.json.errors) : "") || res.json?.raw || "";

function buildQuery(company) {
  const exact = $("exact").value === "1";
  const titles = lines("titles");
  const q = { [$("companyField").value]: term(company, true), size: 100 };
  if (titles.length) q[$("titleField").value] = titles.length === 1 ? term(titles[0], exact) : "(" + titles.map((t) => term(t, exact)).join(" OR ") + ")";
  const loc = $("location").value.trim();
  if (loc) q.location = loc;
  return q;
}
function updatePreview() {
  const c = lines("companies")[0] || "…";
  const q = buildQuery(c); delete q.size;
  $("preview").textContent = JSON.stringify(q);
}
["companies", "titles", "location", "titleField", "companyField", "exact"].forEach((id) => $(id).addEventListener("input", updatePreview));
updatePreview();

$("creditsBtn").onclick = async () => {
  $("credits").textContent = "Checking…";
  try {
    const j = await api("/api/credits");
    const a = j.standard, b = j.withoutContacts;
    $("credits").innerHTML = a.status === 200 ? "Credits: <b>" + esc(a.json.credits) + "</b> · without-contacts credits: <b>" + esc(b.status === 200 ? b.json.credits : "—") + "</b>" : '<span class="err">' + a.status + " " + esc(sfErr(a)) + "</span>";
  } catch (e) { $("credits").innerHTML = '<span class="err">' + esc(e.message) + "</span>"; }
};

function render() {
  const pill = { waiting: "wait", running: "run", done: "ok", error: "bad", stopped: "wait" };
  $("companyRows").innerHTML = companies.map((c) => "<tr><td>" + esc(c.name) + '</td><td><span class="pill ' + pill[c.status] + '">' + c.status + "</span></td><td>" + (c.total ?? "—") + "</td><td>" + c.fetched + "</td><td>" + c.searches + '</td><td class="' + (c.status === "error" ? "err" : "muted") + '">' + esc(c.note) + "</td></tr>").join("");
  $("peopleRows").innerHTML = people.map((p, i) => {
    const cur = (p.experience || [])[0] || {};
    const emails = (p.contacts || []).filter((x) => x.type === "email").map((x) => x.value + (x.subType ? " (" + x.subType + ")" : "")).join("<br>");
    const phones = (p.contacts || []).filter((x) => x.type === "phone").map((x) => x.value + (x.subType ? " (" + x.subType + ")" : "")).join("<br>");
    return '<tr><td><input type="checkbox" data-i="' + i + '"' + (p.sel ? " checked" : "") + "></td><td>" + (i + 1) + "</td><td>" + esc(p.fullName) + "</td><td>" + esc(cur.title) + "</td><td>" + esc(cur.company) + "</td><td>" + esc(p.searched) + "</td><td>" + esc(p.location) + "</td><td>" + (p.contactStatus && !emails ? '<span class="muted">' + esc(p.contactStatus) + "</span>" : esc(emails).replace(/&lt;br&gt;/g, "<br>")) + "</td><td>" + esc(phones).replace(/&lt;br&gt;/g, "<br>") + "</td><td>" + (p.linkedin ? '<a href="' + esc(p.linkedin) + '" target="_blank">open</a>' : "") + '</td><td class="muted">' + esc(p.uid) + "</td></tr>";
  }).join("");
  const total = companies.reduce((a, c) => a + (c.total || 0), 0);
  const searches = companies.reduce((a, c) => a + c.searches, 0);
  $("summary").textContent = companies.length ? people.length + " people from " + companies.filter((c) => c.status === "done").length + "/" + companies.length + " companies · " + total + " matches in all · " + searches + " search calls" : "No search yet";
  $("csvBtn").disabled = !people.length;
  $("contactsBtn").disabled = running || !people.some((p) => p.sel);
}
$("peopleRows").addEventListener("change", (e) => { const i = e.target.dataset.i; if (i != null) { people[i].sel = e.target.checked; render(); } });
$("all").onchange = (e) => { people.forEach((p) => (p.sel = e.target.checked)); render(); };

async function searchCompany(c) {
  const maxPer = Math.max(1, Number($("maxPer").value) || 100);
  c.status = "running"; render();
  const seen = new Set();
  try {
    let res = await api("/api/search", { query: buildQuery(c.name) });
    c.searches++;
    while (true) {
      if (res.status !== 200) {
        c.status = "error";
        c.note = res.status + " " + (res.status === 402 ? "daily search quota used up. " : res.status === 429 ? "too many at once. " : res.status === 404 ? "scroll expired. " : "") + sfErr(res);
        return res.status;
      }
      const j = res.json;
      c.total = j.total ?? c.total;
      for (const p of j.profiles || []) {
        if (seen.has(p.uid) || c.fetched >= maxPer) continue;
        seen.add(p.uid); c.fetched++;
        people.push({ ...p, searched: c.name });
      }
      render();
      if (!j.scrollId || c.fetched >= maxPer || stop) break;
      // Next page right away: a scrollId expires 15 seconds after the last call.
      res = await api("/api/scroll", { requestId: j.requestId, scrollId: j.scrollId });
      c.searches++;
    }
    c.status = stop && c.fetched < (c.total || 0) && c.fetched < maxPer ? "stopped" : "done";
    c.note = c.total > c.fetched ? (c.fetched >= maxPer ? "stopped at max per company" : "") : "";
  } catch (e) { c.status = "error"; c.note = e.message; }
  render();
  return 200;
}

$("runBtn").onclick = async () => {
  const names = lines("companies");
  if (!names.length) return alert("Add at least one company.");
  if (!lines("titles").length && !confirm("No titles: this finds everyone at these companies. Go on?")) return;
  companies = names.map((name) => ({ name, status: "waiting", total: null, fetched: 0, searches: 0, note: "" }));
  people = []; stop = false; running = true;
  $("runBtn").disabled = true; $("stopBtn").disabled = false; render();
  let i = 0, quotaHit = false;
  const worker = async () => {
    while (!stop && !quotaHit && i < companies.length) {
      const c = companies[i++];
      const code = await searchCompany(c);
      if (code === 402) quotaHit = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(Number($("par").value), companies.length) }, worker));
  companies.filter((c) => c.status === "waiting").forEach((c) => { c.status = "stopped"; c.note = quotaHit ? "not searched: quota used up" : "not searched"; });
  running = false; $("runBtn").disabled = false; $("stopBtn").disabled = true; render(); showUsage();
};
$("stopBtn").onclick = () => { stop = true; $("stopBtn").disabled = true; };

$("contactsBtn").onclick = async () => {
  const sel = people.filter((p) => p.sel && p.uid);
  if (!confirm("Look up contacts for " + sel.length + " people? Each person found uses 1 SignalHire credit (not-found costs nothing).")) return;
  running = true; render();
  try {
    for (let k = 0; k < sel.length; k += 100) {
      const chunk = sel.slice(k, k + 100);
      const res = await api("/api/contacts", { items: chunk.map((p) => p.uid) });
      if (res.status !== 200) { alert("Contacts: " + res.status + " " + sfErr(res)); break; }
      for (const r of Array.isArray(res.json) ? res.json : []) {
        const p = chunk.find((x) => x.uid === r.item);
        if (!p) continue;
        p.contactStatus = r.status;
        if (r.candidate) {
          p.contacts = r.candidate.contacts || [];
          p.linkedin = (r.candidate.social || []).find((s) => s.type === "li")?.link || p.linkedin;
        }
      }
      render();
      if (res.creditsLeft != null) $("credits").innerHTML = "Credits left: <b>" + esc(res.creditsLeft) + "</b>";
    }
  } catch (e) { alert(e.message); }
  running = false; render();
};

$("csvBtn").onclick = () => {
  const cell = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
  const rows = [["searched_company", "company_domain", "company_linkedin", "company_employees", "full_name", "title", "current_company", "location", "emails", "phones", "linkedin", "uid", "skills"]];
  for (const p of people) {
    const cur = (p.experience || [])[0] || {};
    const m = dbMeta.get(String(p.searched).toLowerCase()) || {};
    const by = (t) => (p.contacts || []).filter((x) => x.type === t).map((x) => x.value).join("; ");
    rows.push([p.searched, m.domain, m.linkedinUrl, m.employees, p.fullName, cur.title, cur.company, p.location, by("email"), by("phone"), p.linkedin, p.uid, (p.skills || []).join("; ")]);
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv" }));
  a.download = "signalhire-people.csv"; a.click();
};
</script>
</body></html>`;
