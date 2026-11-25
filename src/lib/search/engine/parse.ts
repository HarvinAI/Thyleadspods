import { COUNTRIES } from "@/lib/enterprise/countries";
import { REGION_COUNTRIES } from "@/lib/search/harvest-criteria";
import { DECISION_MAKERS } from "@/lib/search/engine/text";
import type { Filters } from "@/lib/search/engine/types";

export type Chip = { kind: "lookalike" | "country" | "staff" | "employees" | "revenue" | "founded" | "tech" | "text" | "people" | "ignored" | "subsidiaries"; label: string };
export type ParsedQuery = {
  text: string[];
  semantic: string;
  filters: Filters;
  people: { titles: string[]; seniorities: string[]; perCompany: number } | null;
  chips: Chip[];
  ignored: string[];
  nameLike: boolean;
  lookalike: string;
};

const DEMONYMS: Record<string, string> = {
  indian: "IN", american: "US", british: "GB", german: "DE", french: "FR", canadian: "CA", australian: "AU", singaporean: "SG", emirati: "AE",
  dutch: "NL", spanish: "ES", italian: "IT", japanese: "JP", brazilian: "BR", mexican: "MX", swedish: "SE", israeli: "IL", irish: "IE", swiss: "CH",
  saudi: "SA", indonesian: "ID", nigerian: "NG", kenyan: "KE", "south african": "ZA", korean: "KR", chinese: "CN", polish: "PL", turkish: "TR",
};
const ALIASES: Record<string, string> = { usa: "US", "u.s.": "US", "u.s.a.": "US", us: "US", america: "US", uk: "GB", "u.k.": "GB", britain: "GB", england: "GB", uae: "AE", dubai: "AE", ksa: "SA", bharat: "IN" };
const DISTINCT_TECH = ["aws", "amazon web services", "google cloud", "gcp", "azure", "salesforce", "hubspot", "shopify", "magento", "woocommerce", "stripe", "razorpay", "kubernetes", "snowflake", "databricks", "zendesk", "intercom", "freshdesk", "marketo", "segment", "mixpanel", "amplitude", "klaviyo", "twilio", "okta", "auth0", "mongodb", "postgresql", "datadog", "sentry", "netsuite", "workday", "sap", "oracle", "wordpress", "webflow", "react", "next.js", "angular", "vue.js", "cloudflare", "akamai", "clevertap", "moengage", "webengage", "zoho", "freshworks"];
const TECH_ALIAS: Record<string, string[]> = { aws: ["amazon web services", "aws"], gcp: ["google cloud", "gcp"], "amazon web services": ["amazon web services", "aws"] };

const TITLE_WORDS: Array<[RegExp, string]> = [
  [/\bctos?\b|chief technology officers?/i, "cto"], [/\bceos?\b|chief executive officers?/i, "ceo"], [/\bcfos?\b|chief financial officers?/i, "cfo"],
  [/\bcmos?\b|chief marketing officers?/i, "cmo"], [/\bcoos?\b|chief operating officers?/i, "coo"], [/\bcios?\b|chief information officers?/i, "cio"],
  [/\bcisos?\b|chief information security officers?/i, "ciso"], [/\bcros?\b|chief revenue officers?/i, "cro"], [/\bcpos?\b|chief product officers?/i, "cpo"],
  [/\bfounders?\b|co-?founders?/i, "founder"], [/\bvps? (of )?([a-z]+)/i, "vp"], [/\bheads? of ([a-z ]+?)(?=,| and |$)/i, "head"], [/\bdirectors? (of )?([a-z]+)/i, "director"],
  [/\b(engineering|sales|marketing|hr|finance|product|growth|it|security|operations) (leaders?|heads?|managers?)\b/i, "lead"],
];

const FILLER = /\b(find|show|show me|get|give me|list|list of|search|search for|looking for|i want|i need|all|some|any|companies|company|businesses|business|firms|firm|organisations|organizations|startups?|that|which|who|are|is|have|has|having|with|their|and|or|the|a|an|of|in|based|headquartered|located|from|for|me|please|recently|recent|new|top|best)\b/gi;

const num = (s: string): number => {
  const t = s.toLowerCase().replace(/[, ]/g, "");
  const m = t.match(/^\$?(\d+(?:\.\d+)?)(k|m|mn|million|b|bn|billion)?\+?$/);
  if (!m) return NaN;
  const v = Number(m[1]);
  const u = m[2] || "";
  return u === "k" ? v * 1e3 : u.startsWith("m") ? v * 1e6 : u.startsWith("b") ? v * 1e9 : v;
};

function cut(s: string, rx: RegExp): { s: string; m: RegExpMatchArray | null } {
  const m = s.match(rx);
  if (!m) return { s, m: null };
  return { s: s.replace(m[0], " , "), m };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function parseQuery(input: string, techVocab: string[] = []): ParsedQuery {
  let s = ` ${String(input || "").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim()} `;
  const filters: Filters = {};
  const chips: Chip[] = [];
  const ignored: string[] = [];
  let people: ParsedQuery["people"] = null;

  let lookalike = "";
  const lk = s.match(/\b(?:companies\s|businesses\s)?(?:like|similar to|lookalikes? (?:of|for)|competitors (?:of|to)|alternatives to|peers of)\s([a-z0-9][a-z0-9 .&'-]{1,60}?)(?=,|$| in | with | using | that | which | along | and their )/i);
  if (lk) { lookalike = lk[1].trim(); s = s.replace(lk[0], " , "); chips.push({ kind: "lookalike", label: `Similar to ${lookalike}` }); }

  const pm = s.match(/\b(along with|together with|with their|and their|plus their|including their|and the|and)\s+((?:[a-z-]+\s){0,3}?(?:ctos?|ceos?|cfos?|cmos?|coos?|cios?|cisos?|cros?|cpos?|founders?|co-?founders?|decision[- ]makers?|leaders(?:hip)?|executives?|vps?|heads? of|directors?|people|contacts?|employees who)\b.*)$/i);
  if (pm) {
    const part = pm[2];
    s = s.slice(0, pm.index) + " ";
    const titles: string[] = [];
    for (const [rx, t] of TITLE_WORDS) {
      const m = part.match(rx);
      if (!m) continue;
      if (t === "vp" || t === "director") titles.push(m[2] ? `${t} ${m[2]}` : t);
      else if (t === "head") titles.push(`head of ${m[1].trim()}`);
      else if (t === "lead") titles.push(m[0].toLowerCase());
      else titles.push(t);
    }
    const dm = /decision[- ]makers?|leaders(hip)?|executives?|senior/i.test(part);
    people = { titles: Array.from(new Set(titles)), seniorities: dm ? DECISION_MAKERS : [], perCompany: 5 };
    chips.push({ kind: "people", label: [...people.titles.map((t) => t.toUpperCase().length <= 4 ? t.toUpperCase() : t), dm ? "decision makers" : ""].filter(Boolean).join(", ") || "contacts" });
  }

  let r = cut(s, /\b(?:with |having |of )?(\d[\d,.]*\s?k?)\s?(?:-|to|and)\s?(\d[\d,.]*\s?k?)\s?(?:employees|people|staff|headcount|emp)\b/i);
  if (r.m) { s = r.s; filters.empMin = num(r.m[1]); filters.empMax = num(r.m[2]); }
  else {
    r = cut(s, /\b(?:with )?(more than|over|above|at least|min(?:imum)?)\s(\d[\d,.]*\s?k?)\+?\s?(?:employees|people|staff)\b/i);
    if (r.m) { s = r.s; filters.empMin = num(r.m[2]) + (/at least|min/i.test(r.m[1]) ? 0 : 1); }
    r = cut(s, /\b(?:with )?(less than|under|below|fewer than|up to|at most|max(?:imum)?)\s(\d[\d,.]*\s?k?)\s?(?:employees|people|staff)\b/i);
    if (r.m) { s = r.s; filters.empMax = num(r.m[2]) - (/up to|at most|max/i.test(r.m[1]) ? 0 : 1); }
    r = cut(s, /\b(\d[\d,.]*\s?k?)\+\s?(?:employees|people|staff)\b/i);
    if (r.m) { s = r.s; filters.empMin = num(r.m[1]); }
  }
  if (filters.empMin != null || filters.empMax != null) chips.push({ kind: "employees", label: `${filters.empMin ?? 0}${filters.empMax != null ? `–${filters.empMax}` : "+"} employees` });

  r = cut(s, /\b(?:revenue|arr|turnover)\s(?:of\s|between\s)?(\$?\d[\d.]*\s?(?:k|m|mn|million|b|bn|billion)?)\s?(?:-|to|and)\s?(\$?\d[\d.]*\s?(?:k|m|mn|million|b|bn|billion)?)\b|\b(\$\d[\d.]*\s?(?:k|m|mn|million|b|bn|billion)?)\s?(?:-|to)\s?(\$?\d[\d.]*\s?(?:k|m|mn|million|b|bn|billion)?)\s(?:in\s)?(?:revenue|arr|turnover)\b/i);
  if (r.m) { s = r.s; filters.revMin = num(r.m[1] || r.m[3]); filters.revMax = num(r.m[2] || r.m[4]); chips.push({ kind: "revenue", label: `Revenue ${r.m[1] || r.m[3]}–${r.m[2] || r.m[4]}` }); }
  else {
    r = cut(s, /\b(?:revenue|arr|turnover)\s(?:of\s)?(over|above|more than|at least|under|below|less than)\s(\$?\d[\d.]*\s?(?:k|m|mn|million|b|bn|billion)?)\b/i);
    if (r.m) { s = r.s; const v = num(r.m[2]); if (/over|above|more|least/i.test(r.m[1])) filters.revMin = v; else filters.revMax = v; chips.push({ kind: "revenue", label: `Revenue ${r.m[1]} ${r.m[2]}` }); }
  }

  r = cut(s, /\bfounded\s(after|since|before|in)\s(\d{4})\b/i);
  if (r.m) {
    s = r.s; const y = Number(r.m[2]);
    if (/after/i.test(r.m[1])) filters.foundedMin = y + 1; else if (/since/i.test(r.m[1])) filters.foundedMin = y; else if (/before/i.test(r.m[1])) filters.foundedMax = y - 1; else { filters.foundedMin = y; filters.foundedMax = y; }
    chips.push({ kind: "founded", label: `Founded ${r.m[1]} ${y}` });
  }
  r = cut(s, /\b(?:founded\s)?(?:in\s)?the\s?last\s(\d+)\syears?\b/i);
  if (r.m && /found/i.test(r.m[0])) { s = r.s; filters.foundedMin = new Date().getFullYear() - Number(r.m[1]); chips.push({ kind: "founded", label: `Founded in the last ${r.m[1]} years` }); }

  r = cut(s, /\b(?:that\s(?:have\s|has\s)?)?(?:recently\s)?(?:raised|closed)\s(?:a\s)?(?:funding|round|money|capital|seed|series\s[a-e])[a-z ]*?(?=,|$| and | with | using )|\b(?:recently\s)?funded\b|\bseries\s[a-e]\b|\bvc[- ]backed\b|\bventure[- ]backed\b/i);
  if (r.m) { s = r.s; ignored.push("Funding (the search index has no funding data yet)"); chips.push({ kind: "ignored", label: "Funding: no data yet" }); }

  if (/\b(no|exclude|without|not)\s(subsidiaries|subsidiary|child companies)\b|\bparent companies only\b|\bheadquarters only\b/i.test(s)) {
    s = s.replace(/\b(no|exclude|without|not)\s(subsidiaries|subsidiary|child companies)\b|\bparent companies only\b|\bheadquarters only\b/i, " , ");
    filters.hideSubsidiaries = true; chips.push({ kind: "subsidiaries", label: "No subsidiaries" });
  }

  const staff = new Set<string>();
  r = cut(s, /\b(?:with\s)?(?:a\s)?(?:team|teams|staff|employees|office|offices)\s(?:in|based in)\s([a-z .&]+?)(?=,|$| and | with | using | that )/i);
  if (r.m) {
    const name = r.m[1].trim().toLowerCase();
    const cc = COUNTRIES.find((c) => c.name.toLowerCase() === name)?.code || ALIASES[name] || "";
    if (cc) { s = r.s; staff.add(cc); }
  }
  if (staff.size) { filters.staffCountries = [...staff]; chips.push({ kind: "staff", label: `Team in ${[...staff].join(", ")}` }); }

  const countries = new Set<string>();
  const low = () => s.toLowerCase();
  for (const [region, list] of Object.entries(REGION_COUNTRIES)) {
    const rx = new RegExp(`\\b(?:in |across |from )?${esc(region)}\\b`, "i");
    if (rx.test(low())) { list.forEach((c) => countries.add(c)); s = s.replace(rx, " , "); chips.push({ kind: "country", label: region.replace(/\b\w/g, (x) => x.toUpperCase()) }); }
  }
  const names = [...COUNTRIES.map((c) => [c.name.toLowerCase(), c.code] as const), ...Object.entries(ALIASES), ...Object.entries(DEMONYMS)].sort((a, b) => b[0].length - a[0].length);
  for (const [name, code] of names) {
    const rx = name.length <= 3 ? new RegExp(`(?:\\b(?:in|from|based in|headquartered in)\\s(?:the\\s)?)${esc(name)}\\b`, "i") : new RegExp(`(?:\\b(?:in|from|based in|headquartered in)\\s)?\\b${esc(name)}\\b`, "i");
    if (rx.test(s)) { countries.add(code); s = s.replace(rx, " , "); }
  }
  if (countries.size) {
    filters.countries = [...countries];
    if (countries.size <= 6) chips.push({ kind: "country", label: filters.countries.map((c) => COUNTRIES.find((x) => x.code === c)?.name || c).join(", ") });
  }

  const vocab = new Map<string, string>();
  for (const t of techVocab) vocab.set(t.toLowerCase(), t);
  const tech = new Set<string>();
  const cue = /\b(?:using|uses|use|built (?:on|with)|running(?: on)?|runs on|powered by|hosted on|on top of|customers of|users of|tech stack(?: includes)?|stack)\s([^,]+?)(?=,|$| that | which | with | and that | along )/gi;
  let m: RegExpExecArray | null;
  const cueParts: string[] = [];
  let anyMode = false;
  while ((m = cue.exec(s))) cueParts.push(m[0]);
  for (const part of cueParts) {
    const list = part.replace(/^\s*(?:using|uses|use|built (?:on|with)|running(?: on)?|runs on|powered by|hosted on|on top of|customers of|users of|tech stack(?: includes)?|stack)\s/i, "").split(/\s*(?:,|\/|\bor\b|\band\b|&)\s*/i);
    let used = false;
    if (/\bor\b|\//i.test(part)) anyMode = true;
    for (const raw of list) {
      const t = raw.trim().toLowerCase();
      if (!t) continue;
      const hit = vocab.get(t) || DISTINCT_TECH.find((d) => d === t);
      if (hit) { tech.add(vocab.get(t) || hit); used = true; }
    }
    if (used) s = s.replace(part, " , ");
  }
  const shortQuery = String(input || "").trim().split(/\s+/).length <= 2;
  for (const d of shortQuery ? [] : DISTINCT_TECH) {
    const rx = new RegExp(`\\b${esc(d)}\\b`, "i");
    if (rx.test(s)) { tech.add(vocab.get(d) || (d.length <= 4 ? d.toUpperCase() : d.replace(/\b[a-z]/g, (x) => x.toUpperCase()))); s = s.replace(rx, " , "); }
  }
  if (tech.size) {
    const resolved = [...tech].map((t) => { const alias = TECH_ALIAS[t.toLowerCase()]; return alias ? (alias.map((a) => vocab.get(a)).find(Boolean) || t) : t; });
    const list = Array.from(new Set(resolved));
    if (anyMode && list.length > 1) { filters.techAny = list; chips.push({ kind: "tech", label: `Uses ${list.join(" or ")}` }); }
    else { filters.techAll = list; chips.push({ kind: "tech", label: `Uses ${list.join(" + ")}` }); }
  }

  const rest = s.replace(FILLER, " ").replace(/[^a-z0-9.+#&\- ,]/gi, " ").split(/\s*,\s*/).map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x && x.length > 1 && !/^(and|or|with|the|to|-)$/i.test(x));
  const phrases = Array.from(new Set(rest.map((x) => x.toLowerCase())));
  const text: string[] = [];
  for (const p of phrases) {
    text.push(p);
    const words = p.split(" ").filter((w) => w.length > 2);
    if (words.length > 1) for (const w of words) text.push(w);
  }
  const semantic = phrases.join(", ");
  if (phrases.length) chips.unshift({ kind: "text", label: phrases.join(", ") });
  const nameLike = !lookalike && !Object.keys(filters).length && !people && phrases.length === 1 && phrases[0].split(" ").length <= 4 && String(input).trim().split(/\s+/).length <= 4;
  return { text: Array.from(new Set(text)), semantic, filters, people, chips, ignored, nameLike, lookalike };
}
