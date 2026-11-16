// Pulls the high-signal text out of a homepage for keyword enrichment (lib/enterprise/keywords.ts). Runs in the
// detector worker thread (detect-thread.js) because it walks the full HTML, which can be several MB.
// Only fields companies write to describe themselves are kept; body copy, footers and scripts are ignored.
// Everything is capped so a company stores ~1-2 KB.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', hellip: "...", trade: "", reg: "", copy: "" };
function decode(s) {
  return String(s || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : " ";
    }
    const v = ENTITIES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}
const clean = (s, max = 300) => decode(String(s || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, max);
const uniq = (arr, max) => {
  const seen = new Set();
  const out = [];
  for (const v of arr) {
    const k = v.toLowerCase();
    if (!v || seen.has(k)) continue;
    seen.add(k);
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
};

function attr(tag, name) {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : "";
}

function metaMap(head) {
  const out = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const key = (attr(tag, "name") || attr(tag, "property") || attr(tag, "itemprop")).toLowerCase();
    if (!key) continue;
    const content = attr(tag, "content");
    if (content && !out[key]) out[key] = clean(content, 400);
  }
  return out;
}

// schema.org JSON-LD: descriptions, slogans, product/service names, topics. Walks @graph and nested objects.
function jsonLd(html) {
  const desc = [];
  const names = [];
  const types = [];
  const topics = [];
  const visit = (o, depth) => {
    if (!o || typeof o !== "object" || depth > 6) return;
    if (Array.isArray(o)) { for (const x of o) visit(x, depth + 1); return; }
    const t = [].concat(o["@type"] || []).map((x) => String(x).replace(/([a-z])([A-Z])/g, "$1 $2")); // FinancialProduct -> Financial Product
    types.push(...t);
    if (typeof o.description === "string") desc.push(clean(o.description, 400));
    if (typeof o.slogan === "string") desc.push(clean(o.slogan, 200));
    if (/Product|Service|SoftwareApplication|Offer|Course/i.test(t.join(" ")) && typeof o.name === "string") names.push(clean(o.name, 80));
    for (const k of ["knowsAbout", "keywords", "serviceType", "category", "applicationCategory"]) {
      const v = o[k];
      if (typeof v === "string") topics.push(...v.split(/[,;|]/).map((x) => clean(x.replace(/([a-z])([A-Z])/g, "$1 $2"), 80)));
      else if (Array.isArray(v)) topics.push(...v.filter((x) => typeof x === "string").map((x) => clean(x, 80)));
    }
    for (const k of Object.keys(o)) if (o[k] && typeof o[k] === "object") visit(o[k], depth + 1);
  };
  const rx = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  let n = 0;
  while ((m = rx.exec(html)) && n++ < 10) {
    try { visit(JSON.parse(m[1].trim()), 0); } catch { /* malformed JSON-LD is common; skip it */ }
  }
  return { ldDescription: uniq(desc.filter(Boolean), 3).join(" | ").slice(0, 600), ldNames: uniq(names, 15), ldTypes: uniq(types, 8), ldTopics: uniq(topics.filter(Boolean), 20) };
}

// Menu labels say what a company sells and to whom (Products / Solutions / Industries). Taken from <nav> and
// <header> anchors; generic labels are filtered later in keywords.ts.
function navLabels(body) {
  const blocks = [...(body.match(/<nav\b[\s\S]*?<\/nav>/gi) || []), ...(body.match(/<header\b[\s\S]*?<\/header>/gi) || [])].slice(0, 6);
  const labels = [];
  for (const b of blocks) {
    for (const a of b.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || []) {
      const text = clean(a, 60);
      if (text.length >= 3 && text.length <= 50 && /\p{L}/u.test(text)) labels.push(text);
    }
  }
  return uniq(labels, 40);
}

function headings(body) {
  const out = [];
  for (const level of [1, 2, 3]) {
    const rx = new RegExp(`<h${level}\\b[^>]*>([\\s\\S]*?)<\\/h${level}>`, "gi");
    let m;
    while ((m = rx.exec(body))) {
      const text = clean(m[1], 160);
      if (text.length >= 3 && /\p{L}/u.test(text)) out.push({ level, text });
      if (out.length >= 40) break;
    }
  }
  return out;
}

const PARKED = /domain (is )?for sale|buy this domain|this domain (name )?(may be|is) for sale|parked (free|domain)|domain parking|sedo\.com|godaddy\.com\/domainsearch|hugedomains|dan\.com/i;

function extractSite(html) {
  const s = String(html || "");
  const headMatch = s.match(/<head[\s>][\s\S]*?<\/head>/i);
  const head = headMatch ? headMatch[0] : s.slice(0, 200000);
  // Drop scripts/styles/svg/noscript before reading the body; inline JSON and CSS are noise and slow regexes down.
  const body = (headMatch ? s.slice(headMatch.index + headMatch[0].length) : s)
    .replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi, " ")
    .slice(0, 1_500_000);
  const meta = metaMap(head);
  const title = clean((head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1], 200);
  const ld = jsonLd(s);
  const hs = headings(body);
  const site = {
    title,
    description: meta.description || "",
    ogTitle: meta["og:title"] || "",
    ogDescription: meta["og:description"] || meta["twitter:description"] || "",
    siteName: meta["og:site_name"] || meta["application-name"] || "",
    metaKeywords: uniq((meta.keywords || "").split(/[,;|]/).map((x) => clean(x, 60)).filter((x) => x.length >= 3), 20),
    lang: clean(attr((s.match(/<html\b[^>]*>/i) || [""])[0], "lang"), 10).toLowerCase(),
    h1: uniq(hs.filter((h) => h.level === 1).map((h) => h.text), 5),
    h2: uniq(hs.filter((h) => h.level === 2).map((h) => h.text), 15),
    h3: uniq(hs.filter((h) => h.level === 3).map((h) => h.text), 15),
    nav: navLabels(body),
    ...ld,
  };
  site.parked = PARKED.test(`${title} ${site.description} ${site.h1.join(" ")}`) || PARKED.test(s.slice(0, 20000));
  return site;
}

module.exports = { extractSite };
