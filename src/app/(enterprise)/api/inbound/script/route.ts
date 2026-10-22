import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { collectUrl, sourceByKey } from "@/lib/enterprise/inbound/public";

export const dynamic = "force-dynamic";

const BODY = `(function(){
if (window.__hvInbound) return; window.__hvInbound = 1;
var K = __KEY__, E = __URL__, F = __FORMS__, Q = "_hv_inbound_q";
var SKIP = /pass(word)?|pwd|card|cvv|cvc|ccnum|expir|iban|account.?number|routing|ssn|social.?security|aadhaar|aadhar|pan.?(number|no)|otp|^pin$|secret|token|captcha|recaptcha|csrf|nonce/i;
var CONSENT = /consent|gdpr|agree|opt.?in|marketing|subscribe/i;
function uid(){ try { return crypto.randomUUID(); } catch (e) { return Date.now().toString(36) + Math.random().toString(36).slice(2, 12); } }
function load(){ try { return JSON.parse(localStorage.getItem(Q) || "[]"); } catch (e) { return []; } }
function store(q){ try { localStorage.setItem(Q, JSON.stringify(q.slice(-20))); } catch (e) {} }
function drop(id){ store(load().filter(function(x){ return x.eventId !== id; })); }
function keep(p){ var q = load(); if (!q.some(function(x){ return x.eventId === p.eventId; })) { p.tries = (p.tries || 0) + 1; q.push(p); store(q); } }
function send(p, retry){
  var b = JSON.stringify(p);
  if (!window.fetch) { try { navigator.sendBeacon(E, b); } catch (e) {} return; }
  fetch(E, { method: "POST", body: b, headers: { "Content-Type": "text/plain" }, keepalive: b.length < 60000, mode: "cors", credentials: "omit" })
    .then(function(r){ if (r.status >= 500 || r.status === 429) throw 0; if (p.eventId) drop(p.eventId); })
    .catch(function(){ if (p.type === "submit" && !retry) keep(p); });
}
function formId(f){ var a = ""; try { a = new URL(f.getAttribute("action") || "", location.href).pathname; } catch (e) {} return [f.id || "", f.getAttribute("name") || "", f.getAttribute("data-hv-form") || "", a].join("|"); }
function wanted(id){ if (!F.length) return true; var ids = id.toLowerCase().split("|"); for (var i = 0; i < ids.length; i++) { if (ids[i] && (F.indexOf(ids[i]) >= 0 || F.indexOf("#" + ids[i]) >= 0)) return true; } return false; }
function collect(f){
  var out = {}, consent = null, els = f.elements || [];
  for (var i = 0; i < els.length; i++) {
    var el = els[i], n = el.name || el.id, t = (el.type || "").toLowerCase();
    if (!n || el.disabled || el.hasAttribute("data-hv-ignore")) continue;
    if (t === "password" || t === "file" || t === "submit" || t === "button" || t === "reset" || t === "image") continue;
    if (/^cc-/.test(el.getAttribute("autocomplete") || "") || SKIP.test(n)) continue;
    if (t === "checkbox" || t === "radio") { if (t === "checkbox" && CONSENT.test(n)) consent = !!el.checked; if (!el.checked) continue; }
    var v = el.value;
    if (el.multiple && el.options) { v = []; for (var j = 0; j < el.options.length; j++) if (el.options[j].selected) v.push(el.options[j].value); v = v.join(", "); }
    if (v === "" || v == null) continue;
    if (/^\\d{13,19}$/.test(String(v).replace(/[\\s-]/g, ""))) continue;
    out[n] = out[n] ? out[n] + ", " + v : String(v).slice(0, 5000);
  }
  return { fields: out, consent: consent };
}
function page(){ return location.origin + location.pathname + (location.search.match(/utm_[a-z]+=/) ? location.search : ""); }
function submit(fields, form, consent){ if (!fields || !Object.keys(fields).length) return; send({ k: K, type: "submit", eventId: uid(), form: form || "", page: page(), fields: fields, consent: consent == null ? null : consent }); }
document.addEventListener("submit", function(ev){
  try { var f = ev.target; if (!f || f.tagName !== "FORM" || f.hasAttribute("data-hv-ignore")) return; var id = formId(f); if (!wanted(id)) return; var c = collect(f); submit(c.fields, id, c.consent); } catch (e) {}
}, true);
window.HarvinInbound = { track: function(fields, form, consent){ var id = String(form || ""); if (!wanted(id)) return; var c = {}; for (var k in fields) if (!SKIP.test(k)) c[k] = fields[k]; submit(c, id, consent); } };
try { var pending = load(); store([]); pending.forEach(function(p){ if ((p.tries || 0) < 5) { keep(p); send(p, true); } }); } catch (e) {}
try { if (!sessionStorage.getItem("_hv_ping")) { sessionStorage.setItem("_hv_ping", "1"); send({ k: K, type: "ping", page: page() }); } } catch (e) { send({ k: K, type: "ping", page: page() }); }
})();`;

export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("k") || "";
  await connectDB();
  const s = await sourceByKey(key, "snippet");
  const headers = { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" };
  if (!s) return new NextResponse(`console.warn("Harvin inbound: unknown site key");`, { status: 200, headers });
  const forms = (s.forms || []).map((f) => f.trim().toLowerCase()).filter(Boolean);
  const js = BODY.replace("__KEY__", JSON.stringify(s.key)).replace("__URL__", JSON.stringify(collectUrl())).replace("__FORMS__", JSON.stringify(forms));
  return new NextResponse(js, { status: 200, headers });
}
