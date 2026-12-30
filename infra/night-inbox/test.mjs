import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const dir = await fs.mkdtemp(path.join(os.tmpdir(), "night-inbox-"));
Object.assign(process.env, { TARGET: "http://127.0.0.1:18081", STORE_DIR: dir, PORT: "18080", FORWARD_MS: "700" });
const got = [];
let mode = "up";
const JS = (k) => `(function(){\nvar K = ${JSON.stringify(k)}, E = "https://p/api/inbound/collect", F = ["contact"], Q = "q";})();`;
const handler = (req, res) => {
  const parts = [];
  req.on("data", (d) => parts.push(d)).on("end", () => {
    if (mode === "hang") return;
    if (mode === "500") { res.writeHead(502); return res.end(); }
    const u = new URL(req.url, "http://x");
    if (u.pathname.endsWith("/script")) return res.end(JS(u.searchParams.get("k")));
    if (req.headers["x-razorpay-signature"] === "bad") { res.writeHead(400); return res.end(); }
    got.push({ url: req.url, headers: req.headers, body: Buffer.concat(parts) });
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "https://a.com" });
    res.end('{"ok":true,"live":true}');
  });
};
let app;
const up = () => new Promise((r) => { app = http.createServer(handler).listen(18081, r); });
const stop = () => new Promise((r) => { app.closeAllConnections(); app.close(r); });
await up();
const { server } = await import("./server.mjs");
const U = "http://127.0.0.1:18080";
const post = (p, body, headers = {}) => fetch(U + p, { method: "POST", body, headers });
const pending = async () => (await fs.readdir(path.join(dir, "pending")).catch(() => [])).length;
let n = 0;
const ok = (name) => { n++; console.log("ok", name); };

let r = await post("/api/inbound/collect", '{"type":"submit"}');
assert.equal((await r.json()).live, true); assert.equal(await pending(), 0); ok("daytime goes straight to the app");
r = await fetch(`${U}/api/inbound/script?k=one`); assert.equal(await r.text(), JS("one")); ok("form script passes through");
got.length = 0;
await stop();

const raw = crypto.randomBytes(2_000_000);
r = await post("/dashboard/api/billing/webhook", raw, { "x-razorpay-signature": "good", "x-razorpay-event-id": "e1" });
assert.equal(r.status, 200); ok("payment notice accepted while off");
r = await post("/api/inbound/collect", '{"type":"submit","n":2}', { origin: "https://a.com", "x-forwarded-for": "9.9.9.9" });
assert.equal(r.headers.get("access-control-allow-origin"), "https://a.com"); ok("form lead accepted while off, browser allowed");
await post("/api/inbox/webhook/smartlead?secret=s", '{"n":3}'); await post("/api/heyreach/webhook", '{"n":4}'); await post("/api/dialer/webhook", '{"n":5}', { "frejun-signature": "z" }); await post("/api/inbound/hook/abc", "a=6&b=%20", { "content-type": "application/x-www-form-urlencoded" }); await post("/api/inbox/webhook/instantly", '{"n":7}');
await post("/api/billing/webhook", "{}", { "x-razorpay-signature": "bad" });
assert.equal(await pending(), 8); ok("every incoming address is stored");
r = await post("/api/inbound/collect", '{"type":"ping"}'); assert.equal(r.status, 200); assert.equal(await pending(), 8);
r = await fetch(`${U}/api/inbound/collect`, { method: "OPTIONS", headers: { origin: "https://a.com" } }); assert.equal(r.status, 204); ok("browser pre-check answered while off");
r = await fetch(`${U}/api/inbound/script?k=one`); assert.equal(await r.text(), JS("one"));
r = await fetch(`${U}/api/inbound/script?k=new`); const s = await r.text(); assert.ok(s.includes('var K = "new"') && s.includes("F = []") && s.includes("https://p/api/inbound/collect")); ok("form script still served while off");
r = await post("/api/users", "{}"); assert.equal(r.status, 404); ok("other addresses refused");
assert.equal((await (await post("/_replay")).json()).waiting, 8); assert.equal(await pending(), 8); ok("nothing dropped if the app is still off");

mode = "500"; await up();
await post("/_replay"); assert.equal(await pending(), 8); ok("nothing dropped while the app is starting");
mode = "hang"; await post("/api/heyreach/webhook", '{"n":8}'); assert.equal(await pending(), 9); ok("a hanging app is stored too");
mode = "up";
r = await (await post("/_replay")).json();
assert.deepEqual(r, { sent: 8, waiting: 0, rejected: 1 }); assert.equal(await pending(), 0); ok("all delivered in the morning, refused one kept aside");
assert.ok(got[0].body.equals(raw)); assert.equal(got[0].headers["x-razorpay-signature"], "good"); assert.equal(got[0].headers.host, "night-origin.internal");
assert.equal(got[1].headers["x-forwarded-for"], "9.9.9.9"); assert.equal(got[2].url, "/api/inbox/webhook/smartlead?secret=s");
assert.deepEqual(got.slice(1).map((g) => String(g.body).match(/\d/)[0]), ["2", "3", "4", "5", "6", "7", "8"]); ok("order, bytes, signatures and sender address unchanged");
assert.equal((await fs.readdir(path.join(dir, "rejected"))).length, 1);
await fs.rm(path.join(dir, "pending"), { recursive: true }); await fs.writeFile(path.join(dir, "pending"), "x"); await stop();
r = await post("/api/heyreach/webhook", "{}"); assert.equal(r.status, 503); ok("if storing fails the sender is told to retry");
server.close(); await fs.rm(dir, { recursive: true });
console.log(`${n} passed`);
process.exit(0);
