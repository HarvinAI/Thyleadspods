/**
 * Where a company is run from, what it has raised, and what it turns over.
 *
 * Read from the page the company publishes about itself, which is the only source a
 * browser extension has and a surprisingly good one: a company states its registered
 * address in its footer, its funding in its press coverage, and its scale in its about
 * page, because all three are things it wants known.
 *
 * Everything here reports what it found and how sure it is. A blank is an honest answer —
 * far better than a guess a researcher would have to go and check anyway, which is the
 * work they were trying to avoid.
 */

export type Firmographics = {
  headquarters: string;
  hqEvidence: string;
  funding: string;
  fundingEvidence: string;
  revenue: string;
  revenueEvidence: string;
};

/** The countries a researcher actually targets, and the things a page says when it is there. */
const COUNTRIES: Array<{ code: string; name: string; cues: RegExp; tld: RegExp; currency?: RegExp }> = [
  { code: "IN", name: "India", tld: /\.in$|\.co\.in$/i, currency: /₹|&#8377;|\bINR\b|\bRs\.?\s?\d/,
    cues: /\b(india|bengaluru|bangalore|mumbai|delhi|gurgaon|gurugram|noida|hyderabad|chennai|pune|kolkata|ahmedabad|jaipur|surat|indore|gst(in)?|cin\s*[:u]|maharashtra|karnataka|telangana|tamil nadu|haryana|gujarat)\b/i },
  { code: "US", name: "US", tld: /\.us$/i, currency: /\bUSD\b/,
    cues: /\b(united states|u\.s\.a?\.?|usa|new york|san francisco|los angeles|chicago|boston|seattle|austin|delaware|california|texas|florida|nevada|new jersey)\b/i },
  { code: "GB", name: "UK", tld: /\.uk$|\.co\.uk$/i, currency: /£|\bGBP\b/,
    cues: /\b(united kingdom|england|scotland|wales|london|manchester|birmingham|leeds|glasgow|edinburgh|bristol|companies house)\b/i },
  { code: "AE", name: "UAE", tld: /\.ae$/i, currency: /\bAED\b|د\.إ/,
    cues: /\b(united arab emirates|u\.a\.e\.?|dubai|abu dhabi|sharjah)\b/i },
  { code: "SG", name: "Singapore", tld: /\.sg$/i, currency: /\bSGD\b/, cues: /\bsingapore\b/i },
  { code: "AU", name: "Australia", tld: /\.au$|\.com\.au$/i, currency: /\bAUD\b/,
    cues: /\b(australia|sydney|melbourne|brisbane|perth|abn\s*\d)\b/i },
  { code: "CA", name: "Canada", tld: /\.ca$/i, currency: /\bCAD\b/, cues: /\b(canada|toronto|vancouver|montreal|ontario)\b/i },
];

export const GEO_OPTIONS = COUNTRIES.map((c) => ({ code: c.code, name: c.name }));

/**
 * Where the company is run from — not where it sells.
 *
 * The distinction is the whole point of asking. A global brand with an Indian head office
 * belongs to an India-targeted list and a global brand that merely ships to India does
 * not, so the signals here are the ones that follow a head office: a registered address, a
 * company-registration number, a country domain. Prices in rupees mean a storefront serving
 * India and are deliberately the weakest of them.
 */
export function detectHeadquarters(
  html: string,
  meta: Record<string, string>,
  domain: string,
  orgAddress = "",
  footerText = "",
): { country: string; evidence: string } {
  /**
   * Schema.org first, and on its own if it answers.
   *
   * A company that publishes addressCountry has stated its head office in machine-readable
   * form; nothing inferred from wording beats that. Reading it required pulling it out in
   * the page rather than from the HTML — it lives inside a script tag, and the footer that
   * carries the same information sits past the point where a large page gets truncated,
   * which is why three of four real sites came back with no country at all.
   */
  const ADDRESS_COUNTRY: Array<[RegExp, string]> = [
    [/\b(in|ind|india)\b/i, "India"], [/\b(us|usa|united states)\b/i, "US"],
    [/\b(gb|uk|united kingdom|england)\b/i, "UK"], [/\b(ae|uae|united arab emirates)\b/i, "UAE"],
    [/\b(sg|singapore)\b/i, "Singapore"], [/\b(au|australia)\b/i, "Australia"],
    [/\b(ca|canada)\b/i, "Canada"],
  ];
  if (orgAddress) {
    for (const [re, name] of ADDRESS_COUNTRY) {
      if (re.test(orgAddress)) return { country: name, evidence: `published address (${orgAddress.slice(0, 60)})` };
    }
  }

  const text = `${html} ${Object.values(meta || {}).join(" ")}`.toLowerCase();
  // Failing that, the footer — which is where a company puts its registered address, and
  // is now captured directly rather than hoped for at the end of the HTML.
  const tail = `${footerText} ${text.slice(-14000)}`.toLowerCase();

  const scored = COUNTRIES.map((c) => {
    let score = 0;
    const why: string[] = [];
    if (c.tld.test(domain)) { score += 4; why.push(`${domain.split(".").slice(-1)[0]} domain`); }
    const tailHits = (tail.match(new RegExp(c.cues, "gi")) || []).length;
    if (tailHits) { score += Math.min(4, tailHits * 2); why.push("address or registration details"); }
    const bodyHits = (text.match(new RegExp(c.cues, "gi")) || []).length;
    if (bodyHits > tailHits) { score += 1; why.push("mentioned on the page"); }
    if (c.currency && c.currency.test(text)) { score += 1; why.push("prices in local currency"); }
    return { c, score, why };
  }).sort((a, b) => b.score - a.score);

  const top = scored[0];
  // Two countries neck and neck is a company that trades in both and has not said which it
  // is run from. Saying nothing is the honest answer.
  if (!top || top.score < 3 || (scored[1] && top.score - scored[1].score < 2)) {
    return { country: "", evidence: "" };
  }
  return { country: top.c.name, evidence: top.why.join(", ") };
}

// A digit first: [\d.,]+ matches a bare ellipsis, which reported funding as "rs ...".
const MONEY = "(?:\\$|₹|£|€|usd|inr|rs\\.?|gbp|eur)\\s?(\\d[\\d.,]*)\\s?(k|m|bn?|billion|million|thousand|lakh|crore|cr)?";

function tidyMoney(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().replace(/\s?(cr|crore)\b/i, " crore").replace(/\s?bn\b/i, " billion");
}

/**
 * What the company says it has raised.
 *
 * Only ever what the page states, never inferred from size or sector. A funding figure a
 * researcher cannot trace back to a sentence is worse than no figure: they will check it
 * anyway, and now they have to check it against nothing.
 */
export function detectFunding(html: string): { amount: string; evidence: string } {
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const patterns = [
    new RegExp(`(?:raised|secured|closed|funding of|investment of|round of)\\s+(?:over\\s+|more than\\s+|upto\\s+|up to\\s+)?${MONEY}`, "i"),
    new RegExp(`${MONEY}\\s+(?:in\\s+)?(?:series\\s+[a-e]|seed|pre-seed|funding|round|investment)`, "i"),
    new RegExp(`total funding[^.]{0,40}?${MONEY}`, "i"),
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const at = text.indexOf(m[0]);
    return { amount: tidyMoney(m[0]), evidence: text.slice(Math.max(0, at - 60), at + m[0].length + 60).trim() };
  }
  return { amount: "", evidence: "" };
}

/** What the company says it turns over. Same rule: stated, or blank. */
export function detectRevenue(html: string): { amount: string; evidence: string } {
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const patterns = [
    new RegExp(`(?:annual\\s+)?(?:revenue|turnover|arr|gmv|run[- ]rate|topline)[^.]{0,30}?${MONEY}`, "i"),
    new RegExp(`${MONEY}\\s+(?:in\\s+)?(?:annual\\s+)?(?:revenue|turnover|arr|gmv)`, "i"),
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const at = text.indexOf(m[0]);
    return { amount: tidyMoney(m[0]), evidence: text.slice(Math.max(0, at - 60), at + m[0].length + 60).trim() };
  }
  return { amount: "", evidence: "" };
}

export function readFirmographics(
  html: string,
  meta: Record<string, string>,
  domain: string,
  orgAddress = "",
  footerText = "",
): Firmographics {
  const hq = detectHeadquarters(html || "", meta || {}, domain || "", orgAddress, footerText);
  const f = detectFunding(html || "");
  const r = detectRevenue(html || "");
  return {
    headquarters: hq.country,
    hqEvidence: hq.evidence,
    funding: f.amount,
    fundingEvidence: f.evidence,
    revenue: r.amount,
    revenueEvidence: r.evidence,
  };
}
