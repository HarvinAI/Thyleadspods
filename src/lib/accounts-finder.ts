import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import ProjectAccount from "@/lib/models/project-account";
import AccountsSheet from "@/lib/models/accounts-sheet";
import OnboardingIntakeV13 from "@/lib/models/onboarding/intake-v13";
import { normalizeDomain, rootKeyFor } from "@/lib/accounts-domain";
import { VENDORS, vendorKeyForName } from "@/lib/accounts-finder-vendors";
import { resolveCategory, type ConsumerCategory } from "@/lib/accounts-finder-categories";
import { scoreD2C, scoreRelevance } from "@/lib/accounts-finder-score";

export type PageEvidence = {
  url: string;
  title?: string;
  html?: string;
  meta?: Record<string, string>;
  jsGlobals?: Record<string, boolean>;
  scriptSrcs?: string[];
  networkUrls?: string[];
};

export type FinderSignal = { key: string; label: string; detail: string; strong?: boolean; support?: boolean };

export type FinderVerdict = {
  domain: string;
  company: string;
  standing: "new" | "existing" | "dnc";
  standingDetail: string;
  recommend: "add" | "skip";
  reasons: string[];
  commerce: FinderSignal[];
  engagement: FinderSignal[];
  analytics: FinderSignal[];
  fit: { score: number; matched: string[]; profileFrom: string };
  d2c: { score: number; band: string };
  relevance: { score: number; band: string; matched: string[] };
  industry: string;
  country: string;
};

const ENGAGEMENT: Record<string, string> = {
  clevertap: "CleverTap",
  moengage: "MoEngage",
  webengage: "WebEngage",
  klaviyo: "Klaviyo",
  intercom: "Intercom",
  hubspot: "HubSpot",
};

const COMMERCE: Record<string, string> = {
  shopify: "Shopify",
  stripe: "Stripe",
  razorpay: "Razorpay",
  payu: "PayU",
  cashfree: "Cashfree",
};

const ANALYTICS: Record<string, string> = {
  gtm: "Google Tag Manager",
  dataLayer: "GA / dataLayer",
  facebookPixel: "Meta Pixel",
  tiktokPixel: "TikTok Pixel",
  pinterest: "Pinterest Tag",
  hotjar: "Hotjar",
  clarity: "Microsoft Clarity",
  mixpanel: "Mixpanel",
  amplitude: "Amplitude",
  segment: "Segment",
};

function pick(globals: Record<string, boolean>, table: Record<string, string>, strong = false): FinderSignal[] {
  return Object.entries(table)
    .filter(([key]) => globals[key])
    .map(([key, label]) => ({ key, label, detail: `window.${key} present at runtime`, strong }));
}

function commerceFromHtml(html: string): FinderSignal[] {
  const out: FinderSignal[] = [];
  const text = html.toLowerCase();
  const probes: Array<[string, string, RegExp, boolean]> = [
    ["cart", "Cart", /\b(add to cart|shopping cart|my cart|view cart|added to (your )?cart)\b/, true],
    ["checkout", "Checkout", /\b(proceed to checkout|secure checkout|place order|proceed to pay|continue to payment)\b/, true],
    ["buy", "Buy control", /\b(buy now|shop now|add to bag|order now)\b/, true],
    ["shipping", "Shipping policy", /\b(free shipping|shipping policy|delivery charges|cash on delivery)\b/, false],
    ["returns", "Returns policy", /\b(return policy|returns? &amp; exchange|refund policy|easy returns)\b/, false],
    ["price", "Prices on page", /(₹|\$|£|€)\s?\d[\d,]*/, false],
  ];
  for (const [key, label, re, strong] of probes) {
    if (!re.test(text)) continue;
    const support = !strong && key !== "price";
    out.push({ key, label, detail: "found in the rendered page", strong, support });
  }
  return out;
}

function editorialOrAgency(html: string, meta: Record<string, string>, url: string): string {
  const text = html.toLowerCase();
  const path = (() => { try { return new URL(url).pathname.toLowerCase(); } catch { return ""; } })();

  if ((meta["og:type"] || "").toLowerCase() === "article") return "an article, not a company";
  if (/\/(blog|news|article|insights?|resources?|press|stories|story|posts?|guides?)\//.test(path)) return "a blog or news post";
  if (/\/20\d\d\/\d{1,2}\//.test(path)) return "a dated article";

  const agency = [
    /\b(digital marketing|seo|growth|branding|advertising|creative|design|development|staffing) agency\b/,
    /\bour (services|clients|portfolio|case studies)\b/,
    /\b(book a demo|get a quote|request a quote|schedule a call|free consultation)\b/,
    /\bwe help (brands|businesses|companies|startups)\b/,
    /\bcase stud(y|ies)\b/,
  ].filter((re) => re.test(text)).length;
  if (agency >= 2) return "an agency selling services, not a company to sell to";

  return "";
}

function hostOf(url: string): string {
  try {
    return normalizeDomain(new URL(url).hostname);
  } catch {
    return normalizeDomain(url);
  }
}

function companyFrom(ev: PageEvidence, domain: string): string {
  const meta = ev.meta || {};
  const candidate =
    meta["og:site_name"] ||
    meta["application-name"] ||
    (ev.title || "").split(/[|–—\-:]/)[0] ||
    "";
  const cleaned = candidate.trim().replace(/\s+/g, " ");
  if (cleaned && cleaned.length <= 60) return cleaned;
  const base = domain.split(".")[0] || domain;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

const GENERIC_TOKENS = new Set([
  "app", "apps", "art", "media", "portal", "online", "digital", "store", "shop", "retail",
  "tech", "technology", "services", "service", "products", "product", "business", "company",
  "platform", "solutions", "group", "brand", "brands", "other", "others", "general", "misc",
  "marketing", "community", "content", "customer", "customers", "mobile", "web", "data",
]);

function namesFrom(value: unknown): string[] {
  const out: string[] = [];
  for (const v of Array.isArray(value) ? value : [value]) {
    const raw =
      typeof v === "string" ? v
      : v && typeof v === "object" && "name" in (v as Record<string, unknown>) ? String((v as Record<string, unknown>).name ?? "")
      : "";
    const s = raw.trim().toLowerCase();
    if (s.length >= 4 && !GENERIC_TOKENS.has(s)) out.push(s);
  }
  return out;
}

type ClientProfile = {
  primary: Set<string>;
  secondary: Set<string>;
  never: Set<string>;
  from: string;
};

async function profileFor(projectId: string): Promise<ClientProfile> {
  const intake = await OnboardingIntakeV13.findOne({ projectId })
    .select("answers")
    .lean<{ answers?: Record<string, unknown> } | null>();
  const answers = (intake?.answers || {}) as Record<string, unknown>;

  const primary = new Set(namesFrom(answers.primaryIndustries));
  const secondary = new Set(namesFrom(answers.secondaryIndustries));
  const never = new Set(namesFrom(answers.neverIndustries));

  if (primary.size > 0 || secondary.size > 0 || never.size > 0) {
    return { primary, secondary, never, from: "onboarding form" };
  }

  const rows = await ProjectAccount.find({ projectId, verified: true })
    .select("extras")
    .limit(400)
    .lean<Array<{ extras?: Record<string, string> }>>();
  const learned = new Set<string>();
  for (const r of rows) {
    for (const [k, v] of Object.entries(r.extras || {})) {
      if (!/categor|segment|industr/i.test(k)) continue;
      const val = String(v ?? "").trim().toLowerCase();
      if (val.length >= 4 && !GENERIC_TOKENS.has(val)) learned.add(val);
    }
  }
  return {
    primary: learned,
    secondary: new Set(),
    never: new Set(),
    from: rows.length ? `${rows.length} verified accounts` : "no profile yet",
  };
}

export async function evaluatePage(
  projectId: string,
  ev: PageEvidence,
  clientName?: string,
): Promise<FinderVerdict> {
  await connectDB();

  const domain = hostOf(ev.url);
  const company = companyFrom(ev, domain);
  const globals = ev.jsGlobals || {};
  const html = ev.html || "";

  const loaded = [...(ev.scriptSrcs || []), ...(ev.networkUrls || [])].join(" ");
  const byUrl: FinderSignal[] = [];
  for (const [key, v] of Object.entries(VENDORS)) {
    if (v.url.test(loaded)) byUrl.push({ key, label: v.label, detail: "loaded on the live page", strong: true });
  }

  const commerce = [...pick(globals, COMMERCE, true), ...commerceFromHtml(html)];
  const strongCommerce = commerce.filter((c) => c.strong);
  const supportCommerce = commerce.filter((c) => c.support);
  const sells = strongCommerce.length >= 1 || supportCommerce.length >= 2;
  const editorial = editorialOrAgency(html, ev.meta || {}, ev.url);
  const engagementRaw = [...pick(globals, ENGAGEMENT), ...byUrl];
  const engagement = engagementRaw.filter((e, i) => engagementRaw.findIndex((x) => x.key === e.key) === i);

  const ownKey = vendorKeyForName(clientName || "");
  const runsOwn = ownKey ? engagement.find((e) => e.key === ownKey) : undefined;
  const competitors = engagement.filter((e) => e.key !== ownKey);
  const analytics = pick(globals, ANALYTICS);

  const root = rootKeyFor(domain) || domain;
  const SELECT = "domain company dnc junk verified leadDerived extras";
  type Acct = { domain?: string; company?: string; dnc?: boolean; junk?: boolean; verified?: boolean; leadDerived?: boolean; extras?: Record<string, string> };

  const [exact, sheet] = await Promise.all([
    ProjectAccount.findOne({ projectId, $or: [{ domain }, { acctKey: domain }] }).select(SELECT).lean<Acct | null>(),
    AccountsSheet.findOne({ projectId }).select("manualDnc junkDomains").lean<{ manualDnc?: string[]; junkDomains?: string[] } | null>(),
  ]);
  const labels = domain.split(".");
  const GENERIC_HOST = new Set(["shop", "store", "www", "app", "apps", "blog", "help", "support", "my", "web", "online", "info", "news", "mail", "go", "get", "try", "portal"]);
  const rootIsBrand = labels.length === 2 && root.length >= 3 && !GENERIC_HOST.has(root);

  const related = exact || !rootIsBrand
    ? null
    : await ProjectAccount.findOne({ projectId, rootKey: root }).select(SELECT).lean<Acct | null>();
  const existing = exact || related;

  const dncSet = new Set((sheet?.manualDnc || []).map((d) => normalizeDomain(d)).filter(Boolean));
  const dncRoots = new Set(Array.from(dncSet).map((d) => rootKeyFor(d) || d));
  const onDnc = dncSet.has(domain) || dncRoots.has(root) || !!existing?.dnc;

  const junkSet = new Set((sheet?.junkDomains || []).map((d) => normalizeDomain(d)).filter(Boolean));
  const isJunk = junkSet.has(domain) || !!existing?.junk;

  let standing: FinderVerdict["standing"] = "new";
  let standingDetail = "Not in this client's accounts yet.";
  if (onDnc) {
    standing = "dnc";
    standingDetail = "On this client's do-not-contact list.";
  } else if (existing) {
    standing = "existing";
    const how = existing.leadDerived ? "came in from a lead" : "was uploaded";
    standingDetail = exact
      ? (exact.verified ? `Already a verified account — ${how}.` : `Already in Data Building — ${how}.`)
      : `${related?.domain || root} is already an account — same company, ${how}.`;
  } else if (isJunk) {
    standing = "existing";
    standingDetail = "Already marked junk for this client.";
  }

  const profile = await profileFor(projectId);
  const haystack = [
    ev.title || "",
    ev.meta?.description || "",
    ev.meta?.["og:description"] || "",
    ev.meta?.keywords || "",
    ev.meta?.["og:site_name"] || "",
    html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "),
  ].join(" ").toLowerCase().replace(/\s+/g, " ");

  const hit = (set: Set<string>) =>
    Array.from(set)
      .filter((t) => new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(haystack))
      .slice(0, 5);

  const prominent = [ev.title || "", ev.meta?.description || "", ev.meta?.["og:description"] || ""].join(" ");
  const d2c = scoreD2C(haystack, prominent);
  const relevance = scoreRelevance(haystack, prominent);

  const matchedPrimary = hit(profile.primary);
  const matchedSecondary = hit(profile.secondary);
  const matchedNever = hit(profile.never);
  const matched = [...matchedPrimary, ...matchedSecondary];

  const weighted = matchedPrimary.length * 2 + matchedSecondary.length;
  const fitScore = profile.primary.size + profile.secondary.size === 0
    ? 0
    : Math.min(100, Math.round((weighted / 8) * 100));

  const reasons: string[] = [];
  let recommend: FinderVerdict["recommend"] = "skip";

  if (standing === "dnc") {
    reasons.push("On the DNC list — not to be contacted.");
  } else if (runsOwn) {
    reasons.push(`Already running ${runsOwn.label} — this is this client's own customer.`);
  } else if (matchedNever.length > 0) {
    reasons.push(`In an industry this client ruled out: ${matchedNever.join(", ")}.`);
  } else if (standing === "existing") {
    reasons.push("Already in this client's accounts.");
  } else if (editorial) {
    reasons.push(`This is ${editorial}.`);
  } else if (relevance.score >= 40 && competitors.length === 0 && !sells) {
    recommend = "add";
    const signals = relevance.matched.slice(0, 3).map((m) => m.signal.replace(/_/g, " ")).join(", ");
    reasons.push(`Needs engagement software — ${relevance.band.toLowerCase()} relevance (${relevance.score}): ${signals}.`);
    if (d2c.score >= 40) reasons.push(`Reads as a consumer company (${d2c.band.toLowerCase()}).`);
  } else if (competitors.length > 0 && d2c.score < 20 && relevance.score < 20) {
    reasons.push(`Runs ${competitors.map((c) => c.label).join(", ")}, but does not read as a company for this client — D2C ${d2c.score}, relevance ${relevance.score}.`);
  } else if (competitors.length > 0) {
    recommend = "add";
    reasons.push(`Pays for ${competitors.map((c) => c.label).join(", ")} — a competitor's customer.`);
    if (sells) reasons.push(`Sells online: ${(strongCommerce.length ? strongCommerce : supportCommerce).map((c) => c.label.toLowerCase()).join(", ")}.`);
    if (matched.length > 0) reasons.push(`Matches the client's profile on: ${matched.join(", ")}.`);
  } else if (!sells) {
    reasons.push(
      commerce.length > 0
        ? "Mentions prices or a policy page but has no cart, checkout or payment provider — not a storefront."
        : "No commerce signals — this does not look like a store.",
    );
  } else {
    recommend = "add";
    const shown = (strongCommerce.length ? strongCommerce : supportCommerce).map((c) => c.label.toLowerCase());
    reasons.push(`${shown.length} storefront signal${shown.length === 1 ? "" : "s"} on the live page: ${shown.join(", ")}.`);
    if (matched.length > 0) reasons.push(`Matches the client's profile on: ${matched.join(", ")}.`);
    if (analytics.length >= 2) reasons.push(`Measures its funnel (${analytics.length} analytics tools).`);
  }

  const extras = existing?.extras || {};
  return {
    domain,
    company: existing?.company || company,
    standing,
    standingDetail,
    recommend,
    reasons,
    commerce,
    engagement,
    analytics,
    fit: { score: fitScore, matched, profileFrom: profile.from },
    d2c: { score: d2c.score, band: d2c.band },
    relevance: { score: relevance.score, band: relevance.band, matched: relevance.matched.map((m) => m.signal.replace(/_/g, " ")) },
    industry: String(extras.category_or_segment || extras.industry || ""),
    country: String(extras.country || ""),
  };
}

export async function addFoundAccount(
  projectId: string,
  verdict: { domain: string; company: string; industry?: string; country?: string },
  actor: string,
): Promise<{ added: boolean; reason?: string }> {
  await connectDB();
  const domain = normalizeDomain(verdict.domain);
  if (!domain) return { added: false, reason: "No domain." };

  const project = await Project.findOne({ id: projectId }).select("id").lean<{ id: string } | null>();
  if (!project) return { added: false, reason: "Unknown project." };

  const sheet = await AccountsSheet.findOne({ projectId }).select("manualDnc").lean<{ manualDnc?: string[] } | null>();
  if ((sheet?.manualDnc || []).map((d) => normalizeDomain(d)).includes(domain)) {
    return { added: false, reason: "That domain is on the DNC list." };
  }

  const now = new Date();
  await ProjectAccount.updateOne(
    { projectId, acctKey: domain },
    {
      $set: {
        projectId,
        acctKey: domain,
        domain,
        rootKey: domain,
        company: verdict.company || domain,
        syncedAt: now,
      },
      $setOnInsert: {
        extras: {
          company_name: verdict.company || domain,
          domain,
          ...(verdict.industry ? { category_or_segment: verdict.industry } : {}),
          ...(verdict.country ? { country: verdict.country } : {}),
        },
        tags: ["accounts-finder"],
        dnc: false,
        junk: false,
        verified: false,
        leadCount: 0,
        leadList: [],
        score: 0,
        inSheet: false,
        leadDerived: false,
        importedAt: now,
        addedOn: now,
        addedBy: String(actor || "").toLowerCase(),
      },
    },
    { upsert: true },
  );
  return { added: true };
}

export async function suggestQueries(projectId: string): Promise<{ queries: string[]; from: string; country: string }> {
  await connectDB();
  const profile = await profileFor(projectId);
  const project = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string } | null>();

  const rows = await ProjectAccount.find({ projectId })
    .select("extras")
    .limit(1500)
    .lean<Array<{ extras?: Record<string, string> }>>();

  const segmentCount = new Map<string, number>();
  const countryCount = new Map<string, number>();
  for (const r of rows) {
    const ex = r.extras || {};
    const seg = String(ex.category_or_segment || ex.industry || "").trim().toLowerCase();
    if (seg.length >= 4 && !GENERIC_TOKENS.has(seg)) {
      segmentCount.set(seg, (segmentCount.get(seg) || 0) + 1);
    }
    const country = String(ex.country || "").trim();
    if (country.length >= 2) countryCount.set(country, (countryCount.get(country) || 0) + 1);
  }

  const top = (m: Map<string, number>, n: number) =>
    Array.from(m.entries()).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);

  const where = top(countryCount, 1)[0] || "";
  const segments = profile.primary.size > 0 && profile.from === "onboarding form"
    ? Array.from(profile.primary).slice(0, 10)
    : top(segmentCount, 10);

  const COMMERCE_WORDS = /(fashion|apparel|beauty|cosmetic|personal care|grocery|food|beverage|footwear|jewel|furniture|wellness|retail|ecommerce|e-commerce|d2c|consumer|lifestyle|fitness|travel|gifting|fragrance)/i;

  const resolved = new Map<string, ConsumerCategory>();
  const unresolved: string[] = [];
  for (const seg of segments) {
    const cat = resolveCategory(seg);
    if (cat) { if (!resolved.has(cat.key)) resolved.set(cat.key, cat); }
    else unresolved.push(seg);
  }

  const INDUSTRIAL_WORDS = /(mining|metals?|machinery|industrial|manufactur|oil|gas|energy|power|chemical|aerospace|defence|defense|construction|steel|cement|freight|logistics|procurement|engineering|fabrication|equipment|refinery|petro|infrastructure|utilities|mining)/i;
  const consumerHits = segments.filter((s) => resolveCategory(s) || COMMERCE_WORDS.test(s)).length;
  const industrialHits = segments.filter((s) => INDUSTRIAL_WORDS.test(s)).length;
  const sellsToConsumer = consumerHits > industrialHits;
  const noun = sellsToConsumer ? "brands" : "companies";
  const inWhere = where ? ` in ${where.toLowerCase()}` : "";

  const PHRASINGS = [
    "{t} consumer brands{w}",
    "top {t} brands{w}",
    "{t} DTC brands{w}",
    "{t} D2C brands{w}",
  ];

  const expand = (term: string, forms: string[] = PHRASINGS): string[] =>
    forms.map((v) => v.replace("{t}", term).replace("{w}", inWhere));

  const categoryQueries: string[] = [];
  if (sellsToConsumer) {
    const cats = Array.from(resolved.values());
    for (const c of cats) {
      const terms = c.terms.length ? c.terms : [c.label];
      categoryQueries.push(...expand(terms[0]));
      for (const t of terms.slice(1, 8)) categoryQueries.push(...expand(t, ["top {t} brands{w}"]));
      categoryQueries.push(`top ${c.label} retail and e-commerce brands${inWhere}`);
      categoryQueries.push(`top ${c.label} services and chains${inWhere}`);
    }
  }

  const deep = categoryQueries.length > 0
    ? []
    : sellsToConsumer
      ? [`top 200 d2c ${noun}${inWhere}`, `top 100 d2c ${noun}${inWhere}`, `d2c ${noun} list${inWhere}`]
      : [`top 200 ${noun}${inWhere}`, `list of ${noun}${inWhere}`];

  const ownKey = vendorKeyForName(project?.clientName || "");
  const PEERS = ["moengage", "webengage", "netcore", "wigzo", "contlo", "onesignal", "izooto", "insider", "braze", "klaviyo"];
  const rivals = ownKey
    ? PEERS.filter((k) => k !== ownKey).map((k) => VENDORS[k]?.label).filter(Boolean).slice(0, 6)
    : [];

  const queries = [
    ...rivals.map((r) => `brands using ${r}${inWhere}`),
    ...rivals.slice(0, 3).map((r) => `${r} customers case studies`),
    ...categoryQueries,
    ...deep,
    ...unresolved.slice(0, 4).map((s) => `top ${s} ${noun}${inWhere}`),
  ];

  return {
    queries: Array.from(new Set(queries)).slice(0, 32),
    from: segments.length ? `${rows.length} accounts${where ? `, mostly ${where}` : ""}` : "no profile yet",
    country: where,
  };
}

function nameKey(value: string): string {
  return value.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
}

export async function knownNames(projectId: string, names: string[]): Promise<string[]> {
  await connectDB();
  const rows = await ProjectAccount.find({ projectId })
    .select("domain company")
    .lean<Array<{ domain?: string; company?: string }>>();

  const have = new Set<string>();
  for (const r of rows) {
    if (r.company) have.add(nameKey(r.company));
    const domain = (r.domain || "").toLowerCase();
    if (!domain) continue;
    have.add(nameKey(domain));
    const stem = domain.split(".")[0];
    if (stem.length >= 4) have.add(nameKey(stem));
  }

  const sheet = await AccountsSheet.findOne({ projectId })
    .select("manualDnc junkDomains")
    .lean<{ manualDnc?: string[]; junkDomains?: string[] } | null>();
  for (const d of [...(sheet?.manualDnc || []), ...(sheet?.junkDomains || [])]) {
    const domain = normalizeDomain(d);
    if (!domain) continue;
    have.add(nameKey(domain));
    const stem = domain.split(".")[0];
    if (stem.length >= 4) have.add(nameKey(stem));
  }

  return names.filter((n) => {
    const key = nameKey(n);
    return key.length >= 3 && have.has(key);
  });
}
