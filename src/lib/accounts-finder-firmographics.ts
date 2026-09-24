
export type Firmographics = {
  headquarters: string;
  hqEvidence: string;
  funding: string;
  fundingEvidence: string;
  revenue: string;
  revenueEvidence: string;
};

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

export function detectHeadquarters(
  html: string,
  meta: Record<string, string>,
  domain: string,
  orgAddress = "",
  footerText = "",
): { country: string; evidence: string } {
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
  if (!top || top.score < 3 || (scored[1] && top.score - scored[1].score < 2)) {
    return { country: "", evidence: "" };
  }
  return { country: top.c.name, evidence: top.why.join(", ") };
}

const MONEY = "(?:\\$|₹|£|€|usd|inr|rs\\.?|gbp|eur)\\s?(\\d[\\d.,]*)\\s?(k|m|bn?|billion|million|thousand|lakh|crore|cr)?";

function tidyMoney(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().replace(/\s?(cr|crore)\b/i, " crore").replace(/\s?bn\b/i, " billion");
}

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
