import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import ProjectAccount from "@/lib/models/project-account";
import AccountsSheet from "@/lib/models/accounts-sheet";
import OnboardingIntakeV13 from "@/lib/models/onboarding/intake-v13";
import { normalizeDomain, rootKeyFor } from "@/lib/accounts-domain";
import { VENDORS, vendorKeyForName } from "@/lib/accounts-finder-vendors";
import { resolveCategory, type ConsumerCategory } from "@/lib/accounts-finder-categories";
import { scoreD2C, scoreRelevance } from "@/lib/accounts-finder-score";

/**
 * Deciding whether a page is worth adding as an account.
 *
 * The crawler answers "is this a D2C company" from text. This answers a narrower and more
 * useful question — "is this a company THIS client should be talking to, that they are not
 * already talking to" — which needs three things the page cannot tell you: what they
 * already have, who they have ruled out, and what their good accounts look like.
 *
 * The evidence comes from a real browser, so the platform, payment and engagement
 * fingerprints are the runtime ones. Those are the honest signals: a storefront declares
 * its stack by loading it, not by describing it.
 */

export type PageEvidence = {
  url: string;
  title?: string;
  html?: string;
  meta?: Record<string, string>;
  jsGlobals?: Record<string, boolean>;
  scriptSrcs?: string[];
  networkUrls?: string[];
};

/**
 * `strong` separates evidence of a storefront from evidence of a page that mentions money.
 * A funding article says "₹100 crore" and a marketing agency publishes a price list; only
 * one of the two has a checkout.
 */
export type FinderSignal = { key: string; label: string; detail: string; strong?: boolean; support?: boolean };

export type FinderVerdict = {
  domain: string;
  company: string;
  /**
   * Where this domain already stands with the client.
   *
   * "dnc" outranks "existing" because it is the stronger instruction: an account can be
   * both, and being told not to contact someone matters more than already having them.
   */
  standing: "new" | "existing" | "dnc";
  standingDetail: string;
  recommend: "add" | "skip";
  reasons: string[];
  commerce: FinderSignal[];
  engagement: FinderSignal[];
  analytics: FinderSignal[];
  fit: { score: number; matched: string[]; profileFrom: string };
  /** How much this reads as a consumer company selling direct. */
  d2c: { score: number; band: string };
  /** How much it reads as a company that needs engagement software. */
  relevance: { score: number; band: string; matched: string[] };
  industry: string;
  country: string;
};

/** Engagement platforms. Finding one means the company already buys this category. */
const ENGAGEMENT: Record<string, string> = {
  clevertap: "CleverTap",
  moengage: "MoEngage",
  webengage: "WebEngage",
  klaviyo: "Klaviyo",
  intercom: "Intercom",
  hubspot: "HubSpot",
};

/** Selling online. Any one of these is supporting evidence, never proof on its own. */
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

/**
 * Cart and checkout wording, which a storefront has and an article about storefronts does
 * not. Every pattern here was tightened after a run returned seven news and agency sites:
 * a bare currency amount is the language of funding coverage, and "checkout" on its own
 * catches every blog that writes "checkout our latest post".
 */
function commerceFromHtml(html: string): FinderSignal[] {
  const out: FinderSignal[] = [];
  const text = html.toLowerCase();
  const probes: Array<[string, string, RegExp, boolean]> = [
    ["cart", "Cart", /\b(add to cart|shopping cart|my cart|view cart|added to (your )?cart)\b/, true],
    ["checkout", "Checkout", /\b(proceed to checkout|secure checkout|place order|proceed to pay|continue to payment)\b/, true],
    ["buy", "Buy control", /\b(buy now|shop now|add to bag|order now)\b/, true],
    // Supporting, not conclusive. A news site that sells subscriptions publishes a refund
    // policy, and that alone was enough to recommend it.
    ["shipping", "Shipping policy", /\b(free shipping|shipping policy|delivery charges|cash on delivery)\b/, false],
    ["returns", "Returns policy", /\b(return policy|returns? &amp; exchange|refund policy|easy returns)\b/, false],
    // Kept, but never enough on its own — this is the one that let the articles through.
    ["price", "Prices on page", /(₹|\$|£|€)\s?\d[\d,]*/, false],
  ];
  for (const [key, label, re, strong] of probes) {
    if (!re.test(text)) continue;
    const support = !strong && key !== "price";
    out.push({ key, label, detail: "found in the rendered page", strong, support });
  }
  return out;
}

/**
 * Pages that write about companies, or sell services to them.
 *
 * Not a list of domains — the web has an unbounded supply of small agencies and niche
 * trade sites, and naming them one by one never finishes. These are the things such a page
 * says about itself that a shop never does.
 */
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

/** Answers are free-form: a value may be a string, a list, or a list of {name, reason}. */
/**
 * Words too common to mean anything.
 *
 * A client's account list contains segments like "app" and "media", and looking for those
 * in a page's text matches nearly everything. They are dropped rather than scored: a
 * match that every page produces is not evidence.
 */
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
    // Four characters minimum, and nothing from the generic list: below that a token
    // stops describing an industry and starts describing the internet.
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

/**
 * What this client wants, and what they have ruled out.
 *
 * Read from the onboarding form first, which is where a client states it: primary and
 * secondary industries they want, and the ones they never want. That last list is the
 * reason this cannot be a simple similarity score — "never" is an instruction, and an
 * account matching it should be refused however commercial the page looks.
 *
 * Most forms are started and not finished, so blank answers fall through to the client's
 * existing verified accounts. An empirical profile is a fair substitute and arguably the
 * more honest one: it describes who they actually work with rather than who they once
 * said they wanted.
 */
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

  // A payment SDK loaded at runtime is as strong as a cart: nobody embeds Razorpay to
  // write about it.
  /**
   * Which marketing platform this company is paying for.
   *
   * Read from the URLs the page actually loaded, not from a global, because a global is
   * only set once the SDK finishes initialising and a tag that is merely present is proof
   * enough. This is the single most valuable fact on the page: a company already running a
   * competitor has the budget, the use case and a renewal date.
   */
  const loaded = [...(ev.scriptSrcs || []), ...(ev.networkUrls || [])].join(" ");
  const byUrl: FinderSignal[] = [];
  for (const [key, v] of Object.entries(VENDORS)) {
    if (v.url.test(loaded)) byUrl.push({ key, label: v.label, detail: "loaded on the live page", strong: true });
  }

  const commerce = [...pick(globals, COMMERCE, true), ...commerceFromHtml(html)];
  const strongCommerce = commerce.filter((c) => c.strong);
  const supportCommerce = commerce.filter((c) => c.support);
  // A cart, a checkout or a payment provider settles it. Failing that, two supporting
  // signals together will do — a shop whose cart only exists once JavaScript runs still
  // publishes both its shipping and its returns terms.
  const sells = strongCommerce.length >= 1 || supportCommerce.length >= 2;
  const editorial = editorialOrAgency(html, ev.meta || {}, ev.url);
  const engagementRaw = [...pick(globals, ENGAGEMENT), ...byUrl];
  const engagement = engagementRaw.filter((e, i) => engagementRaw.findIndex((x) => x.key === e.key) === i);

  // The client's own product. A company running it is already their customer, and
  // recommending it as a prospect is the most embarrassing thing this can do.
  const ownKey = vendorKeyForName(clientName || "");
  const runsOwn = ownKey ? engagement.find((e) => e.key === ownKey) : undefined;
  const competitors = engagement.filter((e) => e.key !== ownKey);
  const analytics = pick(globals, ANALYTICS);

  /**
   * What the client already knows about this domain.
   *
   * Every account in Data Building counts, however it got there: uploaded from a sheet or
   * invented from a lead. They are one collection, and a company the client already has is
   * not a find — the researcher does not care which door it came in through, only that
   * opening it again wastes their afternoon.
   *
   * Matched on the root as well as the exact host, because gap.com and
   * bananarepublic.gap.com are one company to this app and it groups accounts that way.
   */
  const root = rootKeyFor(domain) || domain;
  const SELECT = "domain company dnc junk verified leadDerived extras";
  type Acct = { domain?: string; company?: string; dnc?: boolean; junk?: boolean; verified?: boolean; leadDerived?: boolean; extras?: Record<string, string> };

  const [exact, sheet] = await Promise.all([
    ProjectAccount.findOne({ projectId, $or: [{ domain }, { acctKey: domain }] }).select(SELECT).lean<Acct | null>(),
    AccountsSheet.findOne({ projectId }).select("manualDnc junkDomains").lean<{ manualDnc?: string[]; junkDomains?: string[] } | null>(),
  ]);
  /**
   * The same brand at a different address — mamaearth.in when mamaearth.com is already an
   * account — is worth catching, and rootKey is how this app groups those.
   *
   * But rootKey is the FIRST LABEL of a domain, not its registrable part: shop.mamaearth.in
   * and shop.cookdtv.com both reduce to "shop", and bananarepublic.gap.com reduces to
   * "bananarepublic" rather than "gap". So it is only asked for a bare brand.tld, where the
   * first label IS the brand, and never for a generic one — otherwise every storefront on a
   * shop. subdomain is reported as a company the client already has.
   */
  const labels = domain.split(".");
  const GENERIC_HOST = new Set(["shop", "store", "www", "app", "apps", "blog", "help", "support", "my", "web", "online", "info", "news", "mail", "go", "get", "try", "portal"]);
  const rootIsBrand = labels.length === 2 && root.length >= 3 && !GENERIC_HOST.has(root);

  // Only when this exact host is unknown is a relative worth looking for. Asking for both
  // at once and taking whichever the database answered with first described the wrong row:
  // an uploaded account came back labelled as one a lead invented.
  const related = exact || !rootIsBrand
    ? null
    : await ProjectAccount.findOne({ projectId, rootKey: root }).select(SELECT).lean<Acct | null>();
  const existing = exact || related;

  // The uploaded list and the per-account flag are separate facts and either one is an
  // instruction not to contact. The list is much the larger of the two: most domains on it
  // were never imported as accounts at all.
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
    // Said out loud, because "already an account" and "already an account somebody's lead
    // invented" look very different to a researcher deciding whether to trust it.
    const how = existing.leadDerived ? "came in from a lead" : "was uploaded";
    standingDetail = exact
      ? (exact.verified ? `Already a verified account — ${how}.` : `Already in Data Building — ${how}.`)
      : `${related?.domain || root} is already an account — same company, ${how}.`;
  } else if (isJunk) {
    standing = "existing";
    standingDetail = "Already marked junk for this client.";
  }

  // ── fit against the client's profile ──
  const profile = await profileFor(projectId);
  /**
   * What the page says about itself, not every byte it is made of.
   *
   * Matching against raw HTML matches script URLs, class names and framework noise —
   * which is how a clothing store came back as a match for "jewelry" and "art". The
   * description, the title and the visible text are where a company states its business.
   */
  const haystack = [
    ev.title || "",
    ev.meta?.description || "",
    ev.meta?.["og:description"] || "",
    ev.meta?.keywords || "",
    ev.meta?.["og:site_name"] || "",
    html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "),
  ].join(" ").toLowerCase().replace(/\s+/g, " ");

  /**
   * Whole words only.
   *
   * Substring matching put "art" inside "cart" and "start", so every storefront in the
   * world matched an "art" segment. A boundary check is the difference between a fit
   * score that means something and one that is always high.
   */
  const hit = (set: Set<string>) =>
    Array.from(set)
      .filter((t) => new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(haystack))
      .slice(0, 5);

  /**
   * The crawler's two scores, over this page.
   *
   * They answer different questions and are kept apart deliberately: a meditation app is a
   * poor D2C match and an excellent engagement prospect, and counting carts can only ever
   * see the first half of that.
   */
  const prominent = [ev.title || "", ev.meta?.description || "", ev.meta?.["og:description"] || ""].join(" ");
  const d2c = scoreD2C(haystack, prominent);
  const relevance = scoreRelevance(haystack, prominent);

  const matchedPrimary = hit(profile.primary);
  const matchedSecondary = hit(profile.secondary);
  const matchedNever = hit(profile.never);
  const matched = [...matchedPrimary, ...matchedSecondary];

  // Primary counts double: it is what the client asked for, secondary is what they will
  // accept. A page matching nothing scores zero rather than being penalised — most pages
  // simply do not name their industry.
  // Four strong matches is a confident yes; one is a hint. Dividing by eight puts a single
  // primary match at a quarter and keeps the top of the scale for pages that really do
  // look like this client's book, rather than saturating on the first two words.
  const weighted = matchedPrimary.length * 2 + matchedSecondary.length;
  const fitScore = profile.primary.size + profile.secondary.size === 0
    ? 0
    : Math.min(100, Math.round((weighted / 8) * 100));

  // ── the verdict ──
  const reasons: string[] = [];
  let recommend: FinderVerdict["recommend"] = "skip";

  if (standing === "dnc") {
    reasons.push("On the DNC list — not to be contacted.");
  } else if (runsOwn) {
    reasons.push(`Already running ${runsOwn.label} — this is this client's own customer.`);
  } else if (matchedNever.length > 0) {
    // An industry the client explicitly ruled out during onboarding. This outranks every
    // commercial signal on the page: they have already answered this question.
    reasons.push(`In an industry this client ruled out: ${matchedNever.join(", ")}.`);
  } else if (standing === "existing") {
    reasons.push("Already in this client's accounts.");
  } else if (editorial) {
    // Checked before commerce, because these pages do carry commerce-shaped words: a
    // funding story quotes revenue, an agency publishes a price list.
    reasons.push(`This is ${editorial}.`);
  } else if (relevance.score >= 40 && competitors.length === 0 && !sells) {
    // Worth adding on the strength of what the company needs, with no storefront and no
    // rival tag to go on. This is how an app company qualifies: it has accounts, push,
    // personalisation and a loyalty programme, and never a cart.
    recommend = "add";
    // .matched is {signal, term, weight}; joining it raw prints [object Object], which is
    // the second time that has reached a user-visible string in this file.
    const signals = relevance.matched.slice(0, 3).map((m) => m.signal.replace(/_/g, " ")).join(", ");
    reasons.push(`Needs engagement software — ${relevance.band.toLowerCase()} relevance (${relevance.score}): ${signals}.`);
    if (d2c.score >= 40) reasons.push(`Reads as a consumer company (${d2c.band.toLowerCase()}).`);
  } else if (competitors.length > 0 && d2c.score < 20 && relevance.score < 20) {
    // A rival's tag is not enough on its own. A news site runs MoEngage for its own
    // newsletter and Segment for its own analytics, and inc42 was being recommended to a
    // client who sells to consumer brands on exactly that basis. The classifier already
    // knows better — it scored that page 10 for D2C and 0 for relevance — so the tag has
    // to be corroborated by the company looking like one worth selling to.
    reasons.push(`Runs ${competitors.map((c) => c.label).join(", ")}, but does not read as a company for this client — D2C ${d2c.score}, relevance ${relevance.score}.`);
  } else if (competitors.length > 0) {
    // Enough on its own, without a storefront. A company paying for MoEngage has an app
    // and an engagement budget whether or not it sells anything from its homepage, and
    // requiring a cart on top of that was losing exactly the prospects worth having.
    recommend = "add";
    reasons.push(`Pays for ${competitors.map((c) => c.label).join(", ")} — a competitor's customer.`);
    if (sells) reasons.push(`Sells online: ${(strongCommerce.length ? strongCommerce : supportCommerce).map((c) => c.label.toLowerCase()).join(", ")}.`);
    if (matched.length > 0) reasons.push(`Matches the client's profile on: ${matched.join(", ")}.`);
  } else if (!sells) {
    // One signal is never enough, and a price is not a checkout. Seven of eight results in
    // a real run were news and agency pages that cleared a looser bar than this one.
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

/** Add the domain to this client's Data Building as an account found by the extension. */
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
    // Checked again here, not only at evaluate time: the two are separate requests and
    // the list can change between them.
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
        // Found by browsing, not uploaded from a sheet — inSheet false keeps the
        // "uploaded" view honest about where the client's data came from.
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

/**
 * What to type into a search engine to find more companies like this client's good ones.
 *
 * The researcher's own method, written down: they search "top d2c brands in india", read
 * the listicles that come back, and open the brands named in them. The only part worth
 * automating is the guessing — which words describe this client's book — and that is
 * already known from their accounts and their stated ICP.
 *
 * Returned as editable suggestions rather than applied silently. A researcher knows their
 * market better than a frequency count does, and the good queries are often the ones that
 * name a trend the data has not caught up with yet.
 */
export async function suggestQueries(projectId: string): Promise<{ queries: string[]; from: string; country: string }> {
  await connectDB();
  const profile = await profileFor(projectId);
  const project = await Project.findOne({ id: projectId }).select("clientName").lean<{ clientName?: string } | null>();

  const rows = await ProjectAccount.find({ projectId })
    .select("extras")
    .limit(1500)
    .lean<Array<{ extras?: Record<string, string> }>>();

  // Frequency matters here in a way it does not for scoring: a segment two accounts share
  // is a coincidence, one forty accounts share is the client's market.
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
  // Ten rather than four: the narrow segments are the ones that reach companies a broad
  // "top brands" list never names.
  const segments = profile.primary.size > 0 && profile.from === "onboarding form"
    ? Array.from(profile.primary).slice(0, 10)
    : top(segmentCount, 10);

  /**
   * Whether this client sells to consumer brands or to industry.
   *
   * It decides both the noun and the seed queries, because handing an industrial
   * procurement client "top d2c brands" sends the whole run looking in the wrong market.
   */
  const COMMERCE_WORDS = /(fashion|apparel|beauty|cosmetic|personal care|grocery|food|beverage|footwear|jewel|furniture|wellness|retail|ecommerce|e-commerce|d2c|consumer|lifestyle|fitness|travel|gifting|fragrance)/i;

  /**
   * Resolve the client's own segments to taxonomy categories.
   *
   * A segment arrives as whatever the client's sheet called it, and a search engine does
   * not think in taxonomy labels: "top Beauty & Personal Care brands" returns trade-press
   * definitions, "top skincare brands" returns brands. Resolving first means every way of
   * writing a segment produces the same, better search.
   *
   * Segments that resolve to nothing are still asked about verbatim — a client's own word
   * for their market is worth more than a taxonomy that has not heard of it.
   */
  const resolved = new Map<string, ConsumerCategory>();
  const unresolved: string[] = [];
  for (const seg of segments) {
    const cat = resolveCategory(seg);
    if (cat) { if (!resolved.has(cat.key)) resolved.set(cat.key, cat); }
    else unresolved.push(seg);
  }

  /**
   * Which market this client actually sells into, weighed rather than guessed.
   *
   * The consumer taxonomy will always find something: an industrial procurement client
   * whose book covers automotive parts and industrial nutrition resolved two categories
   * and flipped the entire run to "top d2c brands" and "car accessories DTC brands". The
   * words that give it away are the ones the consumer taxonomy has no interest in, so both
   * sides are counted and the larger wins.
   */
  const INDUSTRIAL_WORDS = /(mining|metals?|machinery|industrial|manufactur|oil|gas|energy|power|chemical|aerospace|defence|defense|construction|steel|cement|freight|logistics|procurement|engineering|fabrication|equipment|refinery|petro|infrastructure|utilities|mining)/i;
  const consumerHits = segments.filter((s) => resolveCategory(s) || COMMERCE_WORDS.test(s)).length;
  const industrialHits = segments.filter((s) => INDUSTRIAL_WORDS.test(s)).length;
  const sellsToConsumer = consumerHits > industrialHits;
  const noun = sellsToConsumer ? "brands" : "companies";
  const inWhere = where ? ` in ${where.toLowerCase()}` : "";

  /**
   * Phrasings, in the order they earn their place.
   *
   * Measured on a real run of 152 companies rather than chosen: a category term returns
   * companies in the client's market 57-100% of the time, and a generic "d2c brands" query
   * 0-43%. Three generic queries produced 59 companies of which 16 were in the market;
   * seven category queries produced 67 of which 51 were. The generic ones are not a wider
   * net, they are a different pond.
   */
  const PHRASINGS = [
    "{t} consumer brands{w}",   // 77% in market
    "top {t} brands{w}",        // 76%
    "{t} DTC brands{w}",        // 75%
    "{t} D2C brands{w}",        // 57%
  ];

  const expand = (term: string, forms: string[] = PHRASINGS): string[] =>
    forms.map((v) => v.replace("{t}", term).replace("{w}", inWhere));

  /**
   * The taxonomy's own terms, and as many as it has.
   *
   * A category label is not a phrase anybody writes an article about; its terms are.
   * Beauty & Personal Care carries ten of them — skincare, haircare, fragrance, grooming —
   * and each reaches a different set of companies, so taking only the first two left most
   * of the client's market unasked about.
   */
  const categoryQueries: string[] = [];
  if (sellsToConsumer) {
    const cats = Array.from(resolved.values());
    for (const c of cats) {
      const terms = c.terms.length ? c.terms : [c.label];
      // The first term in every phrasing, the rest in the one that performs best.
      categoryQueries.push(...expand(terms[0]));
      for (const t of terms.slice(1, 8)) categoryQueries.push(...expand(t, ["top {t} brands{w}"]));
      // The retail and services edges of a category, which a brand-only query never
      // reaches — both were worth about 69% when a researcher added them by hand.
      categoryQueries.push(`top ${c.label} retail and e-commerce brands${inWhere}`);
      categoryQueries.push(`top ${c.label} services and chains${inWhere}`);
    }
  }

  /**
   * The broad net, used only when there is nothing narrower to cast.
   *
   * "top 200 d2c brands" returned eight companies on a real run and none of them were in
   * the client's market. It is what to ask when the client's own accounts have not said
   * what their market is — never a supplement to knowing.
   */
  const deep = categoryQueries.length > 0
    ? []
    : sellsToConsumer
      ? [`top 200 d2c ${noun}${inWhere}`, `top 100 d2c ${noun}${inWhere}`, `d2c ${noun} list${inWhere}`]
      : [`top 200 ${noun}${inWhere}`, `list of ${noun}${inWhere}`];

  /**
   * When the client sells the software, their competitors publish the prospect list.
   *
   * A company already paying for MoEngage has the budget, the use case and a renewal date,
   * and is not yet this client's customer.
   */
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
    // Passed back so looking a company up by name can say which country it means. "Snitch"
    // is a men's fashion label in India and several other things everywhere else.
    country: where,
  };
}

/** "The Souled Store" and thesouledstore.com are the same thing said two ways. */
function nameKey(value: string): string {
  return value.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
}

/**
 * Which of these companies the client already has.
 *
 * Asked before going to look for a company's website, because finding it costs two tabs —
 * one to search for the site, one to open and judge it — and a client with three thousand
 * accounts already owns most of the famous names a "top brands" search returns. Thirteen
 * of the first twenty checked were already theirs.
 *
 * Matching is by name rather than by domain, which is the whole point: the domain is the
 * thing not yet known. A company is counted as known if its name matches an account's
 * company name or the memorable part of its domain.
 */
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
    // "mamaearth.in" and "mamaearth.ca" are one brand asked about once.
    const stem = domain.split(".")[0];
    if (stem.length >= 4) have.add(nameKey(stem));
  }

  // The two lists that say "not this one" even when no account exists for it.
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
