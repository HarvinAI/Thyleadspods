import http from "node:http";
import https from "node:https";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const TARGET = new URL(process.env.TARGET || "https://portal-thyleads.com");
const ORIGIN_HOST = process.env.ORIGIN_HOST || "night-origin.internal";
const BUCKET = process.env.BUCKET || "";
const DIR = process.env.STORE_DIR || "";
const FORWARD_MS = Number(process.env.FORWARD_MS) || 25_000;
const MAX = 30 * 1024 * 1024;
const HOP = new Set(["host", "connection", "content-length", "transfer-encoding", "keep-alive", "upgrade", "expect", "accept-encoding", "te", "trailer"]);
const COVERED = /^(\/dashboard)?\/api\/(inbound\/(collect|script|hook\/[^/]+)|billing\/webhook|dialer\/webhook|heyreach\/webhook|inbox\/webhook\/[^/]+)\/?$/;

let token = { value: "", until: 0 };
async function auth() {
  if (Date.now() < token.until) return { Authorization: `Bearer ${token.value}` };
  const r = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token", { headers: { "Metadata-Flavor": "Google" } });
  if (!r.ok) throw new Error(`token ${r.status}`);
  const j = await r.json();
  token = { value: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 };
  return { Authorization: `Bearer ${token.value}` };
}

const API = "https://storage.googleapis.com";
const object = (name) => `${API}/storage/v1/b/${BUCKET}/o/${encodeURIComponent(name)}`;
async function gcs(url, init = {}) {
  const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), ...(await auth()) }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok && r.status !== 404) throw new Error(`storage ${r.status}`);
  return r;
}

const store = DIR ? {
  async put(name, text) { const f = path.join(DIR, name); await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, text); },
  async get(name) { return fs.readFile(path.join(DIR, name), "utf8").catch(() => null); },
  async del(name) { await fs.rm(path.join(DIR, name), { force: true }); },
  async list(prefix) { return (await fs.readdir(path.join(DIR, prefix)).catch(() => [])).sort().map((f) => prefix + f); },
} : {
  async put(name, text) { const r = await gcs(`${API}/upload/storage/v1/b/${BUCKET}/o?uploadType=media&name=${encodeURIComponent(name)}`, { method: "POST", body: text, headers: { "Content-Type": "text/plain; charset=utf-8" } }); if (!r.ok) throw new Error(`storage ${r.status}`); },
  async get(name) { const r = await gcs(`${object(name)}?alt=media`); return r.status === 404 ? null : r.text(); },
  async del(name) { await gcs(object(name), { method: "DELETE" }); },
  async list(prefix) {
    const out = [];
    let page = "";
    do {
      const r = await gcs(`${API}/storage/v1/b/${BUCKET}/o?prefix=${encodeURIComponent(prefix)}&fields=items(name),nextPageToken${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
      if (!r.ok) throw new Error(`storage ${r.status}`);
      const j = await r.json();
      out.push(...(j.items || []).map((x) => x.name));
      page = j.nextPageToken || "";
    } while (page);
    return out.sort();
  },
};

function forward({ method, url, headers, body }) {
  return new Promise((resolve, reject) => {
    const lib = TARGET.protocol === "https:" ? https : http;
    const req = lib.request({ hostname: TARGET.hostname, port: TARGET.port || undefined, servername: TARGET.hostname, method, path: url, headers: { ...headers, host: ORIGIN_HOST, "content-length": body.length } }, (res) => {
      const parts = [];
      res.on("data", (d) => parts.push(d));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
      res.on("error", reject);
    });
    const timer = setTimeout(() => req.destroy(new Error("timeout")), FORWARD_MS);
    req.on("close", () => clearTimeout(timer));
    req.on("error", reject);
    req.end(body);
  });
}

function read(req) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on("data", (d) => { size += d.length; if (size <= MAX) parts.push(d); });
    req.on("end", () => resolve(size > MAX ? null : Buffer.concat(parts)));
    req.on("aborted", () => reject(new Error("aborted")));
    req.on("error", reject);
  });
}

const cors = (req) => ({ "Access-Control-Allow-Origin": req.headers.origin || "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600", Vary: "Origin" });
const json = (res, status, body, extra = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...extra }); res.end(JSON.stringify(body)); };
const down = (r) => !r || r.status >= 500;
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 40);
const saved = new Map();
const HEAD = /var K = ("(?:[^"\\]|\\.)*"), E = ("(?:[^"\\]|\\.)*"), F = \[[^\]]*\]/;

async function script(url, live, res) {
  const key = url.searchParams.get("k") || "";
  const send = (js, age) => { res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": `public, max-age=${age}`, "Access-Control-Allow-Origin": "*" }); res.end(js); };
  if (!down(live)) {
    const js = live.body.toString("utf8");
    if (live.status === 200 && HEAD.test(js) && saved.get(key) !== hash(js)) {
      await Promise.all([store.put(`script/${hash(key)}.js`, js), store.put("script/latest.js", js)]).then(() => saved.set(key, hash(js))).catch((e) => console.error("script copy failed", e.message));
    }
    return send(js, 300);
  }
  const own = await store.get(`script/${hash(key)}.js`);
  if (own) return send(own, 300);
  const any = await store.get("script/latest.js");
  if (any && key) return send(any.replace(HEAD, (_, k, e) => `var K = ${JSON.stringify(key)}, E = ${e}, F = []`), 60);
  res.writeHead(503, { "Cache-Control": "no-store" });
  res.end();
}

let last = 0, seq = 0;
function stamp() {
  const now = Math.max(Date.now(), last);
  seq = now === last ? seq + 1 : 0;
  last = now;
  return `${String(now).padStart(15, "0")}-${String(seq).padStart(6, "0")}`;
}

let replaying = false;
export async function replay() {
  if (replaying) return { busy: true };
  replaying = true;
  const out = { sent: 0, waiting: 0, rejected: 0 };
  try {
    const names = await store.list("pending/");
    const until = Date.now() + 200_000;
    let misses = 0;
    for (const name of names) {
      if (misses >= 3 || Date.now() > until) { out.waiting++; continue; }
      const text = await store.get(name);
      if (text == null) continue;
      const item = JSON.parse(text);
      const r = await forward({ ...item, body: Buffer.from(item.body, "base64") }).catch(() => null);
      if (down(r) || r.status === 429 || r.status === 408) { misses++; out.waiting++; continue; }
      misses = 0;
      if (r.status >= 300) { await store.put(name.replace("pending/", "rejected/"), JSON.stringify({ ...item, answer: r.status })); out.rejected++; } else out.sent++;
      await store.del(name);
    }
  } finally { replaying = false; }
  if (out.sent || out.waiting || out.rejected) console.log("replay", JSON.stringify(out));
  return out;
}

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/_replay" && req.method === "POST") return json(res, 200, await replay());
    if (!COVERED.test(url.pathname)) return json(res, 404, { error: "Not found" });
    const body = await read(req);
    if (body === null) return json(res, 413, { ok: false, error: "Payload too large" });
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !HOP.has(k)));
    const item = { method: req.method, url: req.url, headers, body };
    const live = await forward(item).catch(() => null);
    if (req.method === "GET" && /\/inbound\/script\/?$/.test(url.pathname)) return await script(url, live, res);
    if (!down(live)) {
      const h = Object.fromEntries(Object.entries(live.headers).filter(([k]) => !HOP.has(k)));
      res.writeHead(live.status, h);
      return res.end(live.body);
    }
    const form = /\/inbound\/collect\/?$/.test(url.pathname);
    if (req.method === "OPTIONS") { res.writeHead(204, cors(req)); return res.end(); }
    if (req.method !== "POST") return json(res, 200, { ok: true });
    if (form) { try { if (JSON.parse(body.toString("utf8")).type === "ping") return json(res, 200, { ok: true }, cors(req)); } catch {} }
    const name = `pending/${stamp()}-${crypto.randomUUID()}.json`;
    await store.put(name, JSON.stringify({ method: "POST", url: req.url, headers, body: body.toString("base64"), at: new Date().toISOString() }));
    return json(res, 200, { ok: true, queued: true }, form ? cors(req) : {});
  } catch (e) {
    console.error("failed", e.message);
    if (!res.headersSent) json(res, 503, { ok: false, error: "Temporary error, retry" }, cors(req));
    else res.end();
  }
});

if (!BUCKET && !DIR) throw new Error("BUCKET is not set");
server.listen(Number(process.env.PORT) || 8080);
