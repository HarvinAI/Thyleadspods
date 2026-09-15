export const DEMO_PROJECT_ID = "demo-acme";

/**
 * The demo client by name rather than by id.
 *
 * The dialer is scoped by client name, not project id, so the usual test cannot answer
 * for it.
 */
export function isDemoClientName(name: string | null | undefined): boolean {
  return String(name || "").trim().toLowerCase() === CLIENT_NAME.toLowerCase();
}

export function isDemoProject(projectId: string | null | undefined): boolean {
  return (projectId || "").trim() === DEMO_PROJECT_ID;
}

const CLIENT_NAME = "Acme Demo";
const CLIENT_ID = "DEMO-001";

type DemoAccount = { domain: string; company: string; category: string; sub: string; geo: string; mau: string; emp: string; tags?: string[] };

const ACCOUNTS: DemoAccount[] = [
  { domain: "northwind.io", company: "Northwind Analytics", category: "SaaS & B2B", sub: "Product Analytics", geo: "North America", mau: "1240000", emp: "210", tags: ["High Priority"] },
  { domain: "globex.com", company: "Globex Cloud", category: "SaaS & B2B", sub: "Cloud Infrastructure", geo: "Europe", mau: "840000", emp: "540" },
  { domain: "initech.io", company: "Initech Systems", category: "FinTech", sub: "Payments", geo: "North America", mau: "2100000", emp: "330", tags: ["High Priority", "Warm"] },
  { domain: "umbrellahealth.com", company: "Umbrella Health", category: "HealthTech", sub: "Telemedicine", geo: "North America", mau: "560000", emp: "120" },
  { domain: "starkrobotics.ai", company: "Stark Robotics", category: "Robotics", sub: "Industrial Automation", geo: "North America", mau: "95000", emp: "85" },
  { domain: "soylent.co", company: "Soylent Foods", category: "Food & Beverage", sub: "D2C", geo: "North America", mau: "430000", emp: "60" },
  { domain: "hooli.com", company: "Hooli", category: "Consumer Tech", sub: "Search & Platforms", geo: "Global", mau: "12400000", emp: "4800", tags: ["Enterprise"] },
  { domain: "piedpiper.com", company: "Pied Piper", category: "Developer Tools", sub: "Data Infrastructure", geo: "North America", mau: "320000", emp: "45" },
  { domain: "vandelay.co", company: "Vandelay Imports", category: "Logistics", sub: "Freight & Shipping", geo: "North America", mau: "75000", emp: "150" },
  { domain: "wonka.com", company: "Wonka Industries", category: "CPG", sub: "Confectionery", geo: "Global", mau: "6800000", emp: "2200" },
];

type DemoLead = { dom: string; first: string; last: string; title: string };

const LEADS: DemoLead[] = [
  { dom: "northwind.io", first: "Maya", last: "Chen", title: "VP Marketing" },
  { dom: "northwind.io", first: "Daniel", last: "Okoro", title: "Head of Growth" },
  { dom: "northwind.io", first: "Priya", last: "Raman", title: "Director of Demand Gen" },
  { dom: "globex.com", first: "Lena", last: "Muller", title: "Director of Demand Gen" },
  { dom: "globex.com", first: "Tomas", last: "Novak", title: "VP Sales" },
  { dom: "initech.io", first: "Samir", last: "Patel", title: "Chief Revenue Officer" },
  { dom: "initech.io", first: "Erin", last: "Walsh", title: "Head of Partnerships" },
  { dom: "initech.io", first: "Carlos", last: "Mendez", title: "Growth Lead" },
  { dom: "umbrellahealth.com", first: "Dana", last: "Kim", title: "VP Product" },
  { dom: "umbrellahealth.com", first: "Robert", last: "Hayes", title: "Director of Operations" },
  { dom: "starkrobotics.ai", first: "Aisha", last: "Bello", title: "Head of Marketing" },
  { dom: "starkrobotics.ai", first: "Igor", last: "Petrov", title: "VP Engineering" },
  { dom: "soylent.co", first: "Nina", last: "Alvarez", title: "Brand Director" },
  { dom: "soylent.co", first: "Greg", last: "Tan", title: "Ecommerce Lead" },
  { dom: "hooli.com", first: "Janet", last: "Cole", title: "Senior Director, Demand" },
  { dom: "hooli.com", first: "Owen", last: "Drake", title: "VP Growth Marketing" },
  { dom: "hooli.com", first: "Sophia", last: "Russo", title: "Head of Lifecycle" },
  { dom: "piedpiper.com", first: "Bertram", last: "Gilfoyle", title: "Head of Platform" },
  { dom: "piedpiper.com", first: "Monica", last: "Hall", title: "VP Business Dev" },
  { dom: "vandelay.co", first: "Art", last: "Vandelay", title: "Founder & CEO" },
  { dom: "vandelay.co", first: "Helen", last: "Frost", title: "Operations Director" },
  { dom: "wonka.com", first: "Veruca", last: "Salt", title: "VP Brand" },
  { dom: "wonka.com", first: "Charlie", last: "Bucket", title: "Director of Innovation" },
  { dom: "wonka.com", first: "Augustus", last: "Gloop", title: "Head of Retail" },
];

function leadId(i: number): string { return `dl-${String(i + 1).padStart(3, "0")}`; }
function leadName(l: DemoLead): string { return `${l.first} ${l.last}`; }
function leadEmail(l: DemoLead): string { return `${l.first}.${l.last}`.toLowerCase() + "@" + l.dom; }

function leadsForDomain(domain: string): Array<{ id: string; name: string; title: string }> {
  return LEADS.map((l, i) => ({ l, i })).filter(({ l }) => l.dom === domain).map(({ l, i }) => ({ id: leadId(i), name: leadName(l), title: l.title }));
}

const ACCOUNT_COLUMNS = [
  { key: "domain", label: "Domain", type: "text", needles: [], system: true, custom: false, sourceHeader: "" },
  { key: "company", label: "Company", type: "text", needles: [], system: true, custom: false, sourceHeader: "" },
  { key: "category", label: "Category", type: "text", needles: [], system: false, custom: false, sourceHeader: "Category" },
  { key: "sub_category", label: "Sub Category", type: "text", needles: [], system: false, custom: false, sourceHeader: "Sub Category" },
  { key: "geography", label: "Geography", type: "text", needles: [], system: false, custom: false, sourceHeader: "Geography" },
  { key: "mau", label: "MAU", type: "number", needles: [], system: false, custom: false, sourceHeader: "MAU" },
  { key: "employee_size", label: "Employee Size", type: "text", needles: [], system: false, custom: false, sourceHeader: "Employees" },
];

export function demoAccountsList() {
  const groups = ACCOUNTS.map((a) => {
    const extras = { category: a.category, sub_category: a.sub, geography: a.geo, mau: a.mau, employee_size: a.emp };
    const leadList = leadsForDomain(a.domain);
    const tags = a.tags || [];
    return {
      rootKey: a.domain.split(".")[0],
      displayDomain: a.domain,
      company: a.company,
      domains: [{ domain: a.domain, company: a.company, extras, leadCount: leadList.length, leadList, tags }],
      extras,
      leads: leadList.length,
      leadList,
      tags,
    };
  });
  return {
    projectId: DEMO_PROJECT_ID,
    clientName: CLIENT_NAME,
    clientId: CLIENT_ID,
    groups,
    totals: { uploaded: 7000, dnc: 0, net: 7000, uniqueDomains: 7000, manualDnc: 0, manualDncMatched: 0, leads: 15000 },
    manualDnc: [],
    manualDncUpdatedAt: null,
    manualDncUpdatedBy: "",
    originalFileName: "acme_demo_accounts.xlsx",
    uploadedBy: "demo@thyleads.com",
    updatedAt: "2026-05-20T10:00:00.000Z",
    source: "google-sheet",
    googleSheet: null,
    columns: ACCOUNT_COLUMNS,
    syncedNow: false,
    syncError: "",
  };
}

const LEAD_COLUMNS = [
  { key: "full_name", label: "Full Name", type: "text", needles: [], system: false, custom: false, sourceHeader: "Full Name" },
  { key: "job_title", label: "Title", type: "text", needles: [], system: false, custom: false, sourceHeader: "Title" },
  { key: "company_name", label: "Company", type: "text", needles: [], system: false, custom: false, sourceHeader: "Company" },
  { key: "email", label: "Email", type: "text", needles: [], system: false, custom: false, sourceHeader: "Email" },
  { key: "website", label: "Website", type: "url", needles: [], system: false, custom: false, sourceHeader: "Website" },
  { key: "contact_linkedin", label: "LinkedIn", type: "url", needles: [], system: false, custom: false, sourceHeader: "LinkedIn" },
];

// Demo leads are imported over the fortnight before the sheet's last update, so the
// "Date Imported" column and the date filters have a realistic spread to work with
// rather than one timestamp repeated 15,000 times.
const DEMO_IMPORT_START = Date.parse("2026-05-06T09:00:00.000Z");
const DEMO_IMPORT_DAY_MS = 24 * 60 * 60 * 1000;
function demoImportedAt(seed: number): string {
  return new Date(DEMO_IMPORT_START + (Math.abs(seed) % 14) * DEMO_IMPORT_DAY_MS).toISOString();
}

export function demoLeadsList() {
  const curated = LEADS.map((l, i) => {
    const acc = ACCOUNTS.find((a) => a.domain === l.dom);
    const verified = VERIFIED_DOMAINS.has(l.dom);
    return {
      id: leadId(i),
      leadCode: leadId(i),
      accountCode: "",
      accountDomain: l.dom,
      extras: {
        full_name: leadName(l),
        first_name: l.first,
        last_name: l.last,
        job_title: l.title,
        company_name: acc?.company || l.dom,
        email: leadEmail(l),
        website: l.dom,
        contact_linkedin: `https://www.linkedin.com/in/${l.first.toLowerCase()}-${l.last.toLowerCase()}`,
      },
      leadVerified: verified,
      accountVerified: verified,
      leadDnc: false,
      inboxDnc: false,
      accountDnc: false,
      addedAt: demoImportedAt(i),
      stage: "icp_in_progress",
      replyStatus: null as string | null,
      inCampaign: false,
      campaignName: "",
      campaigns: [] as string[],
    };
  });
  const rows = [...curated, ...bigLeadRows()];
  const stageCounts: Record<string, number> = {};
  for (const r of rows) {
    const s = r.stage || "icp_in_progress";
    stageCounts[s] = (stageCounts[s] || 0) + 1;
  }
  stageCounts.dnc = rows.filter((r) => r.leadDnc || r.inboxDnc || r.accountDnc).length;
  stageCounts.net_new = rows.filter((r) =>
    !r.leadVerified && !(r.leadDnc || r.inboxDnc || r.accountDnc) && (r.stage || "icp_in_progress") !== "junk",
  ).length;
  const verifiedAccounts = demoAccountItems().filter((a) => a.verified && !a.dnc && !a.junk).length;
  return {
    projectId: DEMO_PROJECT_ID,
    clientName: CLIENT_NAME,
    clientId: CLIENT_ID,
    rows,
    totals: { uploaded: rows.length },
    stageCounts,
    verifiedAccounts,
    originalFileName: "acme_demo_leads.xlsx",
    uploadedBy: "demo@thyleads.com",
    updatedAt: "2026-05-20T10:00:00.000Z",
    source: "google-sheet",
    googleSheet: null,
    columns: LEAD_COLUMNS,
    hiddenDefaultKeys: [],
    syncedNow: false,
    syncError: "",
  };
}

type NewsCat = "funding" | "hiring" | "layoff" | "scaling" | "acquisition" | "product" | "other";
type DemoNews = { dom: string; items: Array<{ title: string; source: string; snippet: string; category: NewsCat; days: number }> };

const NEWS: DemoNews[] = [
  { dom: "northwind.io", items: [
    { title: "Northwind Analytics raises $45M Series C to expand product analytics suite", source: "TechCrunch", snippet: "The round was led by Accel with participation from existing investors.", category: "funding", days: 4 },
    { title: "Northwind hiring 30+ across GTM as it pushes into enterprise", source: "LinkedIn News", snippet: "New roles span sales, marketing, and customer success.", category: "hiring", days: 11 },
  ] },
  { dom: "initech.io", items: [
    { title: "Initech Systems launches instant settlement for cross-border payments", source: "Finextra", snippet: "The new rails cut settlement times from days to seconds.", category: "product", days: 2 },
    { title: "Initech acquires fraud-detection startup Sentinel", source: "PYMNTS", snippet: "The deal strengthens Initech's risk stack.", category: "acquisition", days: 18 },
  ] },
  { dom: "hooli.com", items: [
    { title: "Hooli announces new AI search platform at annual conference", source: "The Verge", snippet: "Executives demoed a redesigned consumer search experience.", category: "product", days: 6 },
    { title: "Hooli scaling data-center footprint across three new regions", source: "Reuters", snippet: "Capacity expansion to support AI workloads.", category: "scaling", days: 9 },
  ] },
  { dom: "umbrellahealth.com", items: [
    { title: "Umbrella Health expands telemedicine into 12 new states", source: "MobiHealthNews", snippet: "The rollout follows strong patient demand.", category: "scaling", days: 7 },
  ] },
  { dom: "starkrobotics.ai", items: [
    { title: "Stark Robotics unveils next-gen warehouse automation arm", source: "IEEE Spectrum", snippet: "The system targets mid-market fulfillment centers.", category: "product", days: 13 },
  ] },
  { dom: "globex.com", items: [
    { title: "Globex Cloud closes $80M growth round", source: "Bloomberg", snippet: "Funds will accelerate European data-center buildout.", category: "funding", days: 21 },
  ] },
];

const NEWS_SOURCES = ["TechCrunch", "Inc42", "Entrackr", "ET Tech", "YourStory", "Bloomberg", "Reuters", "Business Wire", "Moneycontrol", "VCCircle"];
const INVESTORS = ["Accel", "Sequoia", "Tiger Global", "Lightspeed", "Peak XV", "Nexus Venture Partners", "Elevation Capital"];
const REGIONS = ["Southeast Asia", "the Middle East", "Europe", "North America", "the UK & Ireland"];
const ROLES = ["Chief Revenue Officer", "VP of Engineering", "Chief Marketing Officer", "Head of Sales", "Chief Product Officer"];

function strHash(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h;
}

function genNewsItems(domain: string, company: string): DemoNews["items"] {
  const h = strHash(domain);
  const at = <T,>(arr: T[], salt: number) => arr[(h + salt) % arr.length];
  const amt = [120, 85, 60, 45, 33, 25, 18, 12][h % 8];
  const series = ["A", "B", "C", "D"][h % 4];
  const acqAmt = [40, 25, 15][h % 3];
  const users = [2, 5, 10, 18][h % 4];
  const pct = [6, 8, 10][h % 3];

  const funding = { title: `${company} raises $${amt}M Series ${series} led by ${at(INVESTORS, 2)}`, source: at(NEWS_SOURCES, 4), snippet: `${company} will use the fresh capital to expand its platform and grow the team across new markets.`, category: "funding" as NewsCat, days: (h % 6) + 1 };
  const rest: DemoNews["items"] = [
    { title: `${company} appoints a new ${at(ROLES, 3)}`, source: at(NEWS_SOURCES, 5), snippet: `The veteran leader joins ${company} to drive its next phase of go-to-market expansion.`, category: "hiring", days: (h % 9) + 3 },
    { title: `${company} expands operations to ${at(REGIONS, 1)}`, source: at(NEWS_SOURCES, 6), snippet: `${company} opens new offices amid strong customer demand in the region.`, category: "scaling", days: (h % 12) + 4 },
    { title: `${company} launches an enterprise tier with advanced governance`, source: at(NEWS_SOURCES, 7), snippet: `The new tier targets regulated industries with SSO, audit logs and data residency controls.`, category: "product", days: (h % 10) + 2 },
    { title: `${company} crosses ${users}M monthly active users`, source: at(NEWS_SOURCES, 8), snippet: `A milestone for ${company} after a strong year of organic growth.`, category: "scaling", days: (h % 14) + 6 },
    { title: `${company} acquires an analytics startup for $${acqAmt}M`, source: at(NEWS_SOURCES, 9), snippet: `The all-cash deal adds a real-time analytics engine and a small engineering team.`, category: "acquisition", days: (h % 20) + 7 },
    { title: `${company} ships an AI assistant across its core platform`, source: at(NEWS_SOURCES, 0), snippet: `${company} brings generative AI to everyday customer workflows.`, category: "product", days: (h % 8) + 2 },
    { title: `${company} restructures, trims ${pct}% of roles to sharpen focus`, source: at(NEWS_SOURCES, 1), snippet: `${company} cites a sharper focus on profitability heading into the next fiscal year.`, category: "layoff", days: (h % 16) + 9 },
  ];
  const count = 3 + (h % 3);
  const start = h % rest.length;
  const out: DemoNews["items"] = [funding];
  for (let i = 0; i < rest.length && out.length < count; i++) out.push(rest[(start + i) % rest.length]);
  return out;
}

export function demoNewsForDomain(domain: string, company: string) {
  const known = NEWS.find((n) => n.dom === domain);
  const raw = known ? known.items : genNewsItems(domain, company);
  const now = Date.now();
  return raw.map((it) => ({
    title: it.title,
    url: `https://news.example.com/${domain.split(".")[0]}/${encodeURIComponent(it.title.slice(0, 24))}`,
    source: it.source,
    snippet: it.snippet,
    publishedAt: new Date(now - it.days * 86_400_000).toISOString(),
    category: it.category,
    score: 95 - it.days,
  }));
}

export function demoAccountCampaigns(domain: string): Array<{ id: string; name: string; status: string; leadCount: number }> {
  const h = strHash(domain);
  const pool = [
    { id: "demo-camp-q2-push", name: "Q2 Expansion Push", status: "active" },
    { id: "demo-camp-icp-launch", name: "ICP Launch — Enterprise", status: "active" },
    { id: "demo-camp-retention", name: "Retention Drip — Lapsed Trials", status: "paused" },
  ];
  const n = 1 + (h % 2);
  const start = h % pool.length;
  const out: Array<{ id: string; name: string; status: string; leadCount: number }> = [];
  for (let i = 0; i < n; i++) { const c = pool[(start + i) % pool.length]; out.push({ ...c, leadCount: 2 + ((h + i) % 5) }); }
  return out;
}

export function demoIntelligence() {
  const accounts = ACCOUNTS.map((a) => {
    const items = demoNewsForDomain(a.domain, a.company);
    return {
      domain: a.domain,
      company: a.company,
      industry: a.category,
      geo: a.geo,
      items,
      fetchedAt: new Date().toISOString(),
      stale: false,
      error: "",
    };
  });
  const categoryCounts: Record<string, number> = {};
  for (const acc of accounts) for (const it of acc.items) categoryCounts[it.category] = (categoryCounts[it.category] || 0) + 1;
  const withNews = accounts.filter((a) => a.items.length > 0).length;
  return {
    projectId: DEMO_PROJECT_ID,
    configured: true,
    providers: ["serpapi"],
    accounts,
    totals: { accounts: accounts.length, withNews, stale: 0 },
    categoryCounts,
  };
}

const DEMO_CAMPAIGN_IDS = [9001, 9002, 9003, 9004, 9005, 9006, 9007, 9008, 9009];

const DEMO_CAMPAIGN_NAMES: Record<number, string> = {
  9001: "Acme · SaaS Founders Q2",
  9002: "Acme · FinTech Decision Makers",
  9003: "Acme · Enterprise Expansion",
  9004: "Acme · HealthTech Outreach",
  9005: "Acme · D2C Growth Leaders",
  9006: "Acme · Robotics & Automation",
  9007: "Acme · EdTech Founders",
  9008: "Acme · Logistics & Supply Chain",
  9009: "Acme · Mobility Decision Makers",
};

export function demoInbox(campaignParam: string, q: string) {
  const cats = ["Interested", "Meeting Request", "Not Interested", "Follow-up", "Referral"];
  const base = [
    { lead: LEADS[0], cat: "Interested", subj: "Re: Quick idea for Northwind's Q3 pipeline", preview: "This is timely — we're actively looking at this. Can you share a bit more?", days: 0, read: false },
    { lead: LEADS[5], cat: "Meeting Request", subj: "Re: 15 min next week?", preview: "Sure, Thursday afternoon works. Send an invite for 3pm ET.", days: 1, read: false },
    { lead: LEADS[14], cat: "Interested", subj: "Re: Helping Hooli's lifecycle team", preview: "Interesting. Looping in our lifecycle lead — let's set something up.", days: 1, read: true },
    { lead: LEADS[8], cat: "Follow-up", subj: "Re: Telemedicine expansion", preview: "Circling back after our last note — what does onboarding look like?", days: 2, read: true },
    { lead: LEADS[3], cat: "Referral", subj: "Re: Demand gen at Globex", preview: "I'm not the right person, but you should talk to our VP Sales, Tomas.", days: 3, read: true },
    { lead: LEADS[10], cat: "Meeting Request", subj: "Re: Automation rollout", preview: "Let's chat. Are you free early next week?", days: 3, read: false },
    { lead: LEADS[19], cat: "Not Interested", subj: "Re: Imports & exports outreach", preview: "Appreciate it, but we're all set for now.", days: 4, read: true },
    { lead: LEADS[12], cat: "Interested", subj: "Re: D2C growth for Soylent", preview: "Yes — send over a one-pager and some case studies.", days: 5, read: true },
    { lead: LEADS[21], cat: "Follow-up", subj: "Re: Brand partnership idea", preview: "Saw your note, will review with the team and revert.", days: 6, read: true },
  ];
  const N = DEMO_CAMPAIGN_IDS.length;
  let threads = base.map((t, i) => {
    const idx = LEADS.indexOf(t.lead);
    const acc = ACCOUNTS.find((a) => a.domain === t.lead.dom);
    const campaignId = DEMO_CAMPAIGN_IDS[i % N];
    return {
      // threadKey MUST be `${leadId}:${campaignId}` — the inbox splits on ":" to
      // open the thread, so a non-standard key breaks message loading.
      threadKey: `${5000 + idx}:${campaignId}`,
      leadId: 5000 + idx,
      campaignId,
      campaignName: DEMO_CAMPAIGN_NAMES[campaignId],
      leadFirstName: t.lead.first,
      leadLastName: t.lead.last,
      leadEmail: leadEmail(t.lead),
      leadCompany: acc?.company || t.lead.dom,
      leadTitle: t.lead.title,
      category: t.cat,
      replyCount: 1 + (i % 3),
      lastReplyAt: new Date(Date.parse("2026-05-29T09:00:00.000Z") - t.days * 86_400_000).toISOString(),
      lastReplyPreview: t.preview,
      lastReplySubject: t.subj,
      locallyReadAt: t.read ? "2026-05-29T09:30:00.000Z" : null,
    };
  });
  if (campaignParam !== "all") {
    const one = Number(campaignParam);
    if (Number.isFinite(one)) threads = threads.filter((t) => t.campaignId === one);
  }
  if (q) {
    const needle = q.toLowerCase();
    threads = threads.filter((t) => `${t.leadFirstName} ${t.leadLastName} ${t.leadEmail} ${t.leadCompany} ${t.campaignName} ${t.lastReplySubject}`.toLowerCase().includes(needle));
  }
  const campaignsAgg = DEMO_CAMPAIGN_IDS.map((id, i) => ({ id, name: DEMO_CAMPAIGN_NAMES[id], count: base.filter((_, bi) => DEMO_CAMPAIGN_IDS[bi % N] === id).length }));
  return {
    threads,
    total: threads.length,
    unreadCount: threads.filter((t) => !t.locallyReadAt).length,
    campaigns: campaignsAgg,
    campaignIds: DEMO_CAMPAIGN_IDS,
    clientName: CLIENT_NAME,
    availableCategories: cats.map((c, i) => ({ id: i + 1, name: c, description: "" })),
  };
}

function warmup(status: string, dailySent: number, totalSent: number, pct: number, complete: boolean) {
  return {
    status, dailySent, totalSent, totalSpam: 0, reputation: pct >= 95 ? "Excellent" : "Good",
    targetPerDay: 40, dailyRampup: 3, startDate: "2026-04-01", daysActive: 58,
    estimatedCompletion: complete ? null : "2026-06-05", daysRemaining: complete ? 0 : 7, progressPct: pct, isComplete: complete,
  };
}

const DEMO_CAMPAIGNS_META = [
  { id: 9001, name: "Acme · SaaS Founders Q2", status: "ACTIVE" },
  { id: 9002, name: "Acme · FinTech Decision Makers", status: "ACTIVE" },
  { id: 9003, name: "Acme · Enterprise Expansion", status: "ACTIVE" },
  { id: 9004, name: "Acme · HealthTech Outreach", status: "ACTIVE" },
  { id: 9005, name: "Acme · D2C Growth Leaders", status: "ACTIVE" },
  { id: 9006, name: "Acme · Robotics & Automation", status: "PAUSED" },
  { id: 9007, name: "Acme · EdTech Founders", status: "ACTIVE" },
  { id: 9008, name: "Acme · Logistics & Supply Chain", status: "ACTIVE" },
  { id: 9009, name: "Acme · Mobility Decision Makers", status: "PAUSED" },
];

export function demoMailboxes() {
  const noBan = { banned: false, provider: null as null, reason: "" };
  const defs = [
    { fromName: "Alex Rivera", email: "alex@outreach-acme.com", host: "smtp.google.com", sent: 38, limit: 40, wu: warmup("active", 38, 1240, 96, false), assigned: [9001] },
    { fromName: "Jordan Lee", email: "jordan@outreach-acme.com", host: "smtp.google.com", sent: 40, limit: 40, wu: warmup("completed", 0, 2100, 100, true), assigned: [9001, 9002] },
    { fromName: "Sam Carter", email: "sam@mail-acme.com", host: "smtp.office365.com", sent: 35, limit: 40, wu: warmup("active", 35, 980, 88, false), assigned: [9002] },
    { fromName: "Riley Brooks", email: "riley@mail-acme.com", host: "smtp.office365.com", sent: 40, limit: 40, wu: warmup("completed", 0, 1860, 100, true), assigned: [9003, 9004] },
    { fromName: "Casey Morgan", email: "casey@send-acme.com", host: "smtp.google.com", sent: 22, limit: 40, wu: warmup("active", 22, 410, 64, false), assigned: [9005] },
    { fromName: "Taylor Quinn", email: "taylor@send-acme.com", host: "smtp.google.com", sent: 40, limit: 40, wu: warmup("completed", 0, 2240, 100, true), assigned: [9006, 9001] },
  ];
  const mailboxes = defs.map((d, i) => {
    const domain = d.email.split("@")[1];
    const provider = d.host.includes("google") ? "google" : "microsoft";
    return {
      id: 7000 + i,
      fromName: d.fromName,
      fromEmail: d.email,
      username: d.email,
      domain,
      smtpHost: d.host,
      dailySent: d.sent,
      dailyLimit: d.limit,
      smtpOk: true,
      imapOk: true,
      warmupStatus: d.wu.status,
      warmupDailySent: d.wu.dailySent,
      warmupTotalSent: d.wu.totalSent,
      warmup: d.wu,
      ban: noBan,
      issues: [],
      campaigns: d.assigned.map((cid) => { const c = DEMO_CAMPAIGNS_META.find((x) => x.id === cid)!; return { id: c.id, name: c.name, status: c.status }; }),
      provider,
    };
  });
  const domainsMap = new Map<string, { domain: string; mailboxCount: number; dailyCapacity: number; dailySent: number; servers: Set<string>; healthy: number; issues: number }>();
  const serversMap = new Map<string, { server: string; mailboxCount: number; dailyCapacity: number; dailySent: number; domains: Set<string>; healthy: number; issues: number }>();
  for (const m of mailboxes) {
    const d = domainsMap.get(m.domain) || { domain: m.domain, mailboxCount: 0, dailyCapacity: 0, dailySent: 0, servers: new Set<string>(), healthy: 0, issues: 0 };
    d.mailboxCount++; d.dailyCapacity += m.dailyLimit; d.dailySent += m.dailySent; d.servers.add(m.smtpHost); d.healthy++;
    domainsMap.set(m.domain, d);
    const s = serversMap.get(m.smtpHost) || { server: m.smtpHost, mailboxCount: 0, dailyCapacity: 0, dailySent: 0, domains: new Set<string>(), healthy: 0, issues: 0 };
    s.mailboxCount++; s.dailyCapacity += m.dailyLimit; s.dailySent += m.dailySent; s.domains.add(m.domain); s.healthy++;
    serversMap.set(m.smtpHost, s);
  }
  const domains = Array.from(domainsMap.values()).map((d) => ({ ...d, servers: Array.from(d.servers) }));
  const servers = Array.from(serversMap.values()).map((s) => ({ ...s, domains: Array.from(s.domains) }));
  const warmupActive = mailboxes.filter((m) => !m.warmup.isComplete).length;
  return {
    configured: true,
    mailboxes,
    domains,
    servers,
    campaigns: DEMO_CAMPAIGNS_META,
    totals: {
      mailboxes: mailboxes.length, domains: domains.length, servers: servers.length,
      healthy: mailboxes.length, issues: 0, attention: 0,
      warmupActive, warmupComplete: mailboxes.length - warmupActive,
      banned: 0, bannedGoogle: 0, bannedMicrosoft: 0, unassigned: 0,
      dailyCapacity: mailboxes.reduce((s, m) => s + m.dailyLimit, 0),
      dailySent: mailboxes.reduce((s, m) => s + m.dailySent, 0),
    },
    warming: false,
    fetchedAt: "2026-05-29T08:00:00.000Z",
  };
}

export function demoSmartleadCampaignsList() {
  return { campaigns: demoCampaigns().campaigns };
}

export function demoClientCampaigns() {
  const steps = (s: string) => [
    { step: 1, delayDays: 0, subject: s, body: "Hi {{first_name}},\n\nNoticed {{company}} is scaling fast — wanted to share a quick idea relevant to your team.\n\nWorth a short chat?" },
    { step: 2, delayDays: 3, subject: "Re: " + s, body: "Following up in case this slipped — happy to send a one-pager if useful." },
    { step: 3, delayDays: 5, subject: "One more thought", body: "Last note from me — if timing's off, just say the word and I'll circle back next quarter." },
  ];
  let seq = 0;
  const mk = (id: string, name: string, status: string, sid: number, leads: number, meetings: number, angle: string, subj: string) => ({
    id, projectId: DEMO_PROJECT_ID, clientName: CLIENT_NAME, name, ...demoMonthYear(seq++ % 3), status, owner: "demo@thyleads.com",
    description: "Outbound motion targeting decision makers in the ICP.", targetLeads: leads, targetMeetings: meetings, targetSignups: 0,
    angles: [angle, "Peer social proof", "Speed-to-value"], workingNotes: "Subject line A/B is winning on opens.", notWorkingNotes: "",
    smartleadCampaignId: sid, sequenceSteps: steps(subj), createdBy: "demo@thyleads.com", archived: false, createdAt: demoIso(60),
  });
  return { campaigns: [
    mk("dc-1", "Acme · SaaS Founders Q2", "active", 9001, 1200, 40, "Pipeline efficiency", "Quick idea for {{company}}'s pipeline"),
    mk("dc-2", "Acme · FinTech Decision Makers", "active", 9002, 820, 28, "Compliance + speed", "Cutting settlement time at {{company}}"),
    mk("dc-3", "Acme · Enterprise Expansion", "active", 9003, 460, 15, "Land and expand", "Scaling {{company}} without adding headcount"),
    mk("dc-4", "Acme · HealthTech Outreach", "active", 9004, 540, 18, "Patient outcomes", "A faster onboarding idea for {{company}}"),
    mk("dc-5", "Acme · D2C Growth Leaders", "active", 9005, 690, 22, "Repeat purchase", "Lifting repeat rate at {{company}}"),
    mk("dc-6", "Acme · Robotics & Automation", "paused", 9006, 280, 9, "Throughput gains", "Cutting cycle time at {{company}}"),
    mk("dc-7", "Acme · EdTech Founders", "active", 9007, 620, 20, "Learning outcomes", "Boosting course completion at {{company}}"),
    mk("dc-8", "Acme · Logistics & Supply Chain", "active", 9008, 510, 17, "Cost per shipment", "Cutting freight cost at {{company}}"),
    mk("dc-9", "Acme · Mobility Decision Makers", "paused", 9009, 340, 11, "Fleet utilisation", "Lifting fleet uptime at {{company}}"),
  ] };
}

/**
 * Demo dates are relative, never fixed.
 *
 * A demo dated "May 2026" is obviously stale by September and reads as an abandoned
 * account rather than a live one — and the campaign list is filtered and sorted by these,
 * so a stale date can hide the data outright.
 */
function demoIso(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  d.setHours(10, 0, 0, 0);
  return d.toISOString();
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Spreads the demo campaigns across this month and the two before it. */
function demoMonthYear(offset: number): { month: string; year: number } {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - offset);
  return { month: MONTHS[d.getMonth()], year: d.getFullYear() };
}

export function demoCampaigns() {
  const rows = [
    { id: 9001, name: "Acme · SaaS Founders Q2", status: "ACTIVE", sent: 4820, replies: 286, unique: 241, positive: 96, bounces: 71, unsub: 18, leads: 1200 },
    { id: 9002, name: "Acme · FinTech Decision Makers", status: "ACTIVE", sent: 3110, replies: 158, unique: 142, positive: 54, bounces: 44, unsub: 11, leads: 820 },
    { id: 9003, name: "Acme · Enterprise Expansion", status: "ACTIVE", sent: 1640, replies: 73, unique: 67, positive: 22, bounces: 19, unsub: 6, leads: 460 },
    { id: 9004, name: "Acme · HealthTech Outreach", status: "ACTIVE", sent: 2240, replies: 121, unique: 110, positive: 38, bounces: 28, unsub: 9, leads: 540 },
    { id: 9005, name: "Acme · D2C Growth Leaders", status: "ACTIVE", sent: 2980, replies: 174, unique: 158, positive: 61, bounces: 33, unsub: 12, leads: 690 },
    { id: 9006, name: "Acme · Robotics & Automation", status: "PAUSED", sent: 980, replies: 41, unique: 38, positive: 13, bounces: 12, unsub: 4, leads: 280 },
    { id: 9007, name: "Acme · EdTech Founders", status: "ACTIVE", sent: 2640, replies: 149, unique: 134, positive: 52, bounces: 30, unsub: 10, leads: 620 },
    { id: 9008, name: "Acme · Logistics & Supply Chain", status: "ACTIVE", sent: 2120, replies: 108, unique: 97, positive: 35, bounces: 25, unsub: 8, leads: 510 },
    { id: 9009, name: "Acme · Mobility Decision Makers", status: "PAUSED", sent: 1180, replies: 52, unique: 47, positive: 16, bounces: 14, unsub: 5, leads: 340 },
  ];
  const campaigns = rows.map((r) => ({
    campaign_id: r.id, id: r.id, name: r.name, status: r.status,
    sent_count: r.sent, reply_count: r.replies, unique_reply_count: r.unique, positive_reply_count: r.positive,
    bounce_count: r.bounces, unsubscribed_count: r.unsub, open_count: Math.round(r.sent * 0.42), click_count: Math.round(r.sent * 0.11),
    // The card divides sent by this. Without it every campaign reads "4,820 / 0 leads"
    // and 0% contacted, which is the one number a prospect actually looks at.
    total_count: Math.round(r.sent * 1.18),
    lead_count: r.leads, created_at: demoIso(150),
  }));
  const sum = (k: keyof typeof rows[number]) => rows.reduce((s, r) => s + (r[k] as number), 0);
  const sent = sum("sent"), replies = sum("replies"), uniqueReplies = sum("unique"), positiveReplies = sum("positive"), bounces = sum("bounces"), unsubscribes = sum("unsub");
  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
  return {
    campaigns,
    totals: {
      sent, replies, uniqueReplies, positiveReplies, bounces, unsubscribes,
      replyRate: pct(replies, sent), uniqueReplyRate: pct(uniqueReplies, sent), positiveReplyRate: pct(positiveReplies, sent),
      bounceRate: pct(bounces, sent), unsubscribeRate: pct(unsubscribes, sent),
    },
    configured: true,
    source: "demo",
    clientName: CLIENT_NAME,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Extended demo data — fully populates every tab for the sales/demo walkthrough.
// ─────────────────────────────────────────────────────────────────────────────

function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const SIGNAL_FROM_CAT: Record<string, string> = {
  funding: "funding", acquisition: "funding", hiring: "hiring", scaling: "expansion", layoff: "firing", product: "", other: "",
};

const VERIFIED_DOMAINS = new Set(["northwind.io", "initech.io", "hooli.com", "umbrellahealth.com", "globex.com", "wonka.com"]);

type DemoAccountItem = {
  domain: string; company: string; rootKey: string;
  extras: Record<string, string>;
  tags: string[]; leadCount: number; leadList: Array<{ id: string; name: string; title: string }>;
  score: number; signalScore: number;
  signals: Record<string, { detected: boolean; strength: number; recencyDays: number | null; count: number; evidence: string[] }>;
  signalsRefreshedAt: string; addedOn: string; verified: boolean; dnc: boolean; junk: boolean;
  campaignIds: number[]; campaignNames: string[]; inCampaignAt: string | null;
};

function curatedAccountItems(): DemoAccountItem[] {
  return ACCOUNTS.map((a) => {
    const news = demoNewsForDomain(a.domain, a.company);
    const extras = { category: a.category, sub_category: a.sub, geography: a.geo, mau: a.mau, employee_size: a.emp };
    const leadList = leadsForDomain(a.domain);
    const h = strHash(a.domain);
    const score = 42 + (h % 58);
    const signals: Record<string, { detected: boolean; strength: number; recencyDays: number | null; count: number; evidence: string[] }> = {
      funding: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
      hiring: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
      bulkHiring: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
      expansion: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
      firing: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
    };
    for (const it of news) {
      const key = SIGNAL_FROM_CAT[it.category];
      if (!key || !signals[key]) continue;
      const recency = Math.max(0, Math.round((Date.now() - Date.parse(it.publishedAt)) / 86_400_000));
      signals[key].detected = true;
      signals[key].count += 1;
      signals[key].strength = Math.max(signals[key].strength, it.score);
      signals[key].recencyDays = signals[key].recencyDays == null ? recency : Math.min(signals[key].recencyDays!, recency);
      signals[key].evidence.push(it.title);
    }
    const detectedCount = Object.values(signals).filter((s) => s.detected).length;
    const signalScore = Math.min(98, 30 + detectedCount * 14 + (h % 12));
    const camps = demoAccountCampaigns(a.domain);
    return {
      domain: a.domain,
      company: a.company,
      rootKey: a.domain.split(".")[0],
      extras,
      tags: a.tags || [],
      leadCount: leadList.length,
      leadList,
      score,
      signalScore,
      signals,
      signalsRefreshedAt: new Date().toISOString(),
      addedOn: "2026-05-18T10:00:00.000Z",
      verified: VERIFIED_DOMAINS.has(a.domain),
      dnc: false,
      junk: false,
      campaignIds: camps.map((_, i) => DEMO_CAMPAIGN_IDS[i % DEMO_CAMPAIGN_IDS.length]),
      campaignNames: camps.map((c) => c.name),
      inCampaignAt: camps.length ? "2026-05-10T10:00:00.000Z" : null,
    };
  });
}

// ── Large synthetic Data-Building / Verified-DB pool (~7k accounts, ~15k leads) ──
const BIG_A = ["Nimbus", "Vertex", "Lumina", "Cobalt", "Zephyr", "Quanta", "Apex", "Orbit", "Nova", "Pulse", "Ember", "Cipher", "Helix", "Onyx", "Vivid", "Drift", "Forge", "Glide", "Halo", "Ionic", "Juno", "Kinetic", "Lattice", "Mosaic", "Nexa", "Optic", "Polar", "Quill", "Ridge", "Solstice", "Tundra", "Umbra", "Verve", "Wisp", "Xenon", "Yonder", "Zenith", "Arcadia", "Bloom", "Crest", "Delta", "Echo", "Flux", "Grove", "Haven", "Indigo", "Jolt", "Krate", "Lumen", "Minted", "Nestor", "Otter", "Prism", "Quartz", "Rover", "Sable", "Tempo", "Ultra", "Vault", "Wavelet"];
const BIG_B = ["Labs", "Systems", "Technologies", "Networks", "Analytics", "Cloud", "Robotics", "Health", "Retail", "Foods", "Logistics", "Digital", "Ventures", "Works", "Commerce", "Mobility", "Media", "Capital", "Studios", "Dynamics", "Solutions", "Brands", "Group", "Soft", "Data", "Hub", "Pay", "Cart", "Kart", "Mart", "Bazaar", "Wear", "Living", "Fresh", "Care", "Wheels", "Energy", "Apps", "Edge", "Grid"];
const BIG_TLDS = [".com", ".io", ".in", ".co", ".ai", ".tech", ".store"];
const BIG_CATS = ["SaaS & B2B", "FinTech", "HealthTech", "Robotics", "Consumer Tech", "Logistics", "CPG", "Developer Tools", "E-commerce", "D2C", "EdTech", "Mobility", "Food & Beverage"];
const BIG_GEOS = ["North America", "Europe", "APAC", "India", "Middle East", "Latin America", "Southeast Asia", "UK & Ireland", "Global"];
const BIG_FIRST = ["Aarav", "Diya", "Vihaan", "Ananya", "Arjun", "Saanvi", "Reyansh", "Aadhya", "Krishna", "Pari", "Ishaan", "Myra", "Kabir", "Anika", "Vivaan", "Riya", "Aditya", "Navya", "Rohan", "Kiara", "Dev", "Sara", "Yash", "Tara", "Karthik", "Meera", "Aryan", "Nisha", "Veer", "Zara"];
const BIG_LAST = ["Sharma", "Verma", "Iyer", "Nair", "Reddy", "Gupta", "Patel", "Singh", "Mehta", "Rao", "Bose", "Khanna", "Malhotra", "Desai", "Chopra", "Sethi", "Pillai", "Agarwal", "Menon", "Khan", "Joshi", "Bhat", "Kulkarni", "Das", "Roy", "Banerjee", "Mukherjee", "Naidu", "Shetty", "Kapoor"];
const BIG_TITLES = ["Founder & CEO", "Co-Founder", "CTO", "CMO", "CFO", "COO", "VP Sales", "VP Marketing", "Head of Growth", "Head of Product", "Director of Ops", "Head of Engineering", "VP Engineering", "Head of Partnerships", "CRO", "Head of Marketing", "Product Lead", "Head of Strategy", "VP Product", "Head of Revenue"];
const BIG_ACCOUNTS_N = 6990;
const BIG_STEMS = BIG_A.length * BIG_B.length;
const SIG_KEYS = ["funding", "hiring", "bulkHiring", "expansion", "firing"] as const;

function bigAccountMeta(i: number) {
  const stem = i % BIG_STEMS;
  const tld = BIG_TLDS[Math.floor(i / BIG_STEMS) % BIG_TLDS.length];
  const a = BIG_A[stem % BIG_A.length];
  const b = BIG_B[Math.floor(stem / BIG_A.length) % BIG_B.length];
  const company = `${a} ${b}`;
  const domain = `${a}${b}`.toLowerCase() + tld;
  const h = strHash(domain);
  const verified = (i % 1000) < 908;
  const leadCount = 2 + (i % 7 === 0 ? 1 : 0);
  return { i, domain, company, h, verified, leadCount, cat: BIG_CATS[h % BIG_CATS.length], geo: BIG_GEOS[(h >> 3) % BIG_GEOS.length] };
}

let _bigAccountItems: DemoAccountItem[] | null = null;
function bigAccountItems(): DemoAccountItem[] {
  if (_bigAccountItems) return _bigAccountItems;
  const out: DemoAccountItem[] = [];
  for (let i = 0; i < BIG_ACCOUNTS_N; i++) {
    const m = bigAccountMeta(i);
    const signals: Record<string, { detected: boolean; strength: number; recencyDays: number | null; count: number; evidence: string[] }> = {
      funding: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
      hiring: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
      bulkHiring: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
      expansion: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
      firing: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
    };
    const nsig = m.h % 4;
    for (let k = 0; k < nsig; k++) {
      const key = SIG_KEYS[(m.h + k * 2) % SIG_KEYS.length];
      signals[key] = { detected: true, strength: 50 + ((m.h + k * 7) % 45), recencyDays: 1 + ((m.h + k * 3) % 25), count: 1 + ((m.h + k) % 2), evidence: [] };
    }
    const detectedCount = Object.values(signals).filter((s) => s.detected).length;
    const inCamp = m.h % 4 === 0;
    out.push({
      domain: m.domain,
      company: m.company,
      rootKey: m.domain.split(".")[0],
      extras: { category: m.cat, sub_category: "", geography: m.geo, mau: String(50000 + (m.h % 4_000_000)), employee_size: String(20 + (m.h % 4800)) },
      tags: m.verified ? ["Verified"] : [],
      leadCount: m.leadCount,
      leadList: [],
      score: 42 + (m.h % 58),
      signalScore: Math.min(98, 30 + detectedCount * 14 + (m.h % 12)),
      signals,
      signalsRefreshedAt: "2026-06-15T10:00:00.000Z",
      addedOn: "2026-05-18T10:00:00.000Z",
      verified: m.verified,
      dnc: false,
      junk: false,
      campaignIds: inCamp ? [DEMO_CAMPAIGN_IDS[m.h % DEMO_CAMPAIGN_IDS.length]] : [],
      campaignNames: inCamp ? [DEMO_CAMPAIGN_NAMES[DEMO_CAMPAIGN_IDS[m.h % DEMO_CAMPAIGN_IDS.length]]] : [],
      inCampaignAt: inCamp ? "2026-05-10T10:00:00.000Z" : null,
    });
  }
  _bigAccountItems = out;
  return out;
}

let _allAccountItems: DemoAccountItem[] | null = null;
export function demoAccountItems(): DemoAccountItem[] {
  if (_allAccountItems) return _allAccountItems;
  _allAccountItems = [...curatedAccountItems(), ...bigAccountItems()];
  return _allAccountItems;
}

type DemoLeadRow = {
  id: string; leadCode: string; accountCode: string; accountDomain: string;
  extras: Record<string, string>;
  leadVerified: boolean; accountVerified: boolean; leadDnc: boolean; inboxDnc: boolean; accountDnc: boolean;
  stage: string; replyStatus: string | null; inCampaign: boolean; campaignName: string; campaigns: string[];
  /** First-import time, so the leads table's "Date Imported" column has something to show. */
  addedAt: string;
};

let _bigLeadRows: DemoLeadRow[] | null = null;
function bigLeadRows(): DemoLeadRow[] {
  if (_bigLeadRows) return _bigLeadRows;
  const out: DemoLeadRow[] = [];
  let idx = 0;
  for (let i = 0; i < BIG_ACCOUNTS_N; i++) {
    const m = bigAccountMeta(i);
    for (let li = 0; li < m.leadCount; li++) {
      const h2 = strHash(m.domain + ":" + li);
      const first = BIG_FIRST[h2 % BIG_FIRST.length];
      const last = BIG_LAST[(Math.floor(h2 / 7)) % BIG_LAST.length];
      const title = BIG_TITLES[(Math.floor(h2 / 31)) % BIG_TITLES.length];
      const email = `${first}.${last}`.toLowerCase() + "@" + m.domain;
      const leadVerified = m.verified && (h2 % 100 < 73);
      const inCampaign = h2 % 6 === 0;
      let stage: string;
      if (!m.verified) {
        stage = "unverified_icp";
      } else {
        const r = h2 % 100;
        stage = r < 30 ? "icp_in_progress" : r < 55 ? "email_enrichment" : r < 75 ? "email_verified" : r < 95 ? "final" : "junk";
      }
      idx++;
      out.push({
        id: `dl-g-${idx}`, leadCode: `dl-g-${idx}`, accountCode: "", accountDomain: m.domain,
        extras: {
          full_name: `${first} ${last}`, first_name: first, last_name: last, job_title: title,
          company_name: m.company, email, website: m.domain,
          contact_linkedin: `https://www.linkedin.com/in/${first.toLowerCase()}-${last.toLowerCase()}`,
        },
        leadVerified, accountVerified: m.verified, leadDnc: false, inboxDnc: false, accountDnc: false,
        stage, replyStatus: null, inCampaign, addedAt: demoImportedAt(h2),
        campaignName: inCampaign ? DEMO_CAMPAIGN_NAMES[DEMO_CAMPAIGN_IDS[h2 % DEMO_CAMPAIGN_IDS.length]] : "",
        campaigns: inCampaign ? [DEMO_CAMPAIGN_NAMES[DEMO_CAMPAIGN_IDS[h2 % DEMO_CAMPAIGN_IDS.length]]] : [],
      });
    }
  }
  _bigLeadRows = out;
  return out;
}

const DEMO_WATCHLISTS = [
  { id: "demo-wl-1", name: "Hot — Funding signals", domains: ["northwind.io", "initech.io", "globex.com"], createdAt: "2026-06-02T10:00:00.000Z" },
  { id: "demo-wl-2", name: "Enterprise targets", domains: ["hooli.com", "wonka.com"], createdAt: "2026-06-03T10:00:00.000Z" },
  { id: "demo-wl-3", name: "Q3 expansion shortlist", domains: ["umbrellahealth.com", "starkrobotics.ai", "piedpiper.com"], createdAt: "2026-06-04T10:00:00.000Z" },
  { id: "demo-wl-4", name: "Hiring surge — GTM roles", domains: ["northwind.io", "globex.com", "soylent.co", "piedpiper.com"], createdAt: "2026-06-05T10:00:00.000Z" },
  { id: "demo-wl-5", name: "FinTech decision makers", domains: ["initech.io", "globex.com"], createdAt: "2026-06-06T10:00:00.000Z" },
  { id: "demo-wl-6", name: "HealthTech ICP", domains: ["umbrellahealth.com", "hooli.com"], createdAt: "2026-06-07T10:00:00.000Z" },
  { id: "demo-wl-7", name: "D2C growth leaders", domains: ["soylent.co", "wonka.com", "vandelay.co"], createdAt: "2026-06-08T10:00:00.000Z" },
  { id: "demo-wl-8", name: "Robotics & automation", domains: ["starkrobotics.ai", "piedpiper.com"], createdAt: "2026-06-09T10:00:00.000Z" },
  { id: "demo-wl-9", name: "Re-engage — lapsed", domains: ["vandelay.co", "soylent.co"], createdAt: "2026-06-10T10:00:00.000Z" },
  { id: "demo-wl-10", name: "Warm intros available", domains: ["initech.io", "hooli.com", "northwind.io"], createdAt: "2026-06-11T10:00:00.000Z" },
  { id: "demo-wl-11", name: "APAC expansion", domains: ["globex.com", "wonka.com"], createdAt: "2026-06-12T10:00:00.000Z" },
  { id: "demo-wl-12", name: "Top 5 by signal score", domains: ["northwind.io", "initech.io", "hooli.com", "umbrellahealth.com", "globex.com"], createdAt: "2026-06-13T10:00:00.000Z" },
  { id: "demo-wl-13", name: "Layoff watch — timing", domains: ["vandelay.co", "starkrobotics.ai"], createdAt: "2026-06-14T10:00:00.000Z" },
  { id: "demo-wl-14", name: "Series B+ shortlist", domains: ["northwind.io", "piedpiper.com", "initech.io"], createdAt: "2026-06-15T10:00:00.000Z" },
  { id: "demo-wl-15", name: "Event follow-ups", domains: ["hooli.com", "soylent.co", "wonka.com"], createdAt: "2026-06-16T10:00:00.000Z" },
  { id: "demo-wl-16", name: "Q3 net-new targets", domains: ["umbrellahealth.com", "vandelay.co", "starkrobotics.ai", "globex.com"], createdAt: "2026-06-17T10:00:00.000Z" },
];

export function demoWatchlists() {
  return {
    watchlists: DEMO_WATCHLISTS.map((w) => ({
      id: w.id, name: w.name, createdBy: "demo@thyleads.com", count: w.domains.length, createdAt: w.createdAt,
    })),
  };
}

export function demoWatchlistDomains(id: string): string[] {
  return DEMO_WATCHLISTS.find((w) => w.id === id)?.domains || [];
}

export function demoTemplateRows() {
  const camps = demoCampaigns().campaigns;
  const defs = [
    { name: "SaaS Founder — Pipeline idea", subject: "Quick idea for {{company}}'s pipeline", body: "<div>Hi {{first_name}},</div><div><br></div><div>Noticed {{company}} is scaling fast — we help similar teams add 20-30% more pipeline without extra headcount.</div><div><br></div><div>Worth a quick 15 min?</div><div><br></div><div>Best,</div><div>Alex</div>", camp: 0, status: "active", tags: ["founder", "icp-a"], sent: 4820, positive: 96, replies: 286 },
    { name: "FinTech — Settlement speed", subject: "Cutting settlement time at {{company}}", body: "<div>Hi {{first_name}},</div><div><br></div><div>Teams like {{company}} are cutting settlement from days to seconds. Happy to share how.</div><div><br></div><div>Open to a chat?</div>", camp: 1, status: "active", tags: ["fintech"], sent: 3110, positive: 54, replies: 158 },
    { name: "Enterprise — Land & expand", subject: "Scaling {{company}} without adding headcount", body: "<div>Hi {{first_name}},</div><div><br></div><div>A quick thought on how {{company}} can expand coverage without growing the team.</div>", camp: 2, status: "paused", tags: ["enterprise"], sent: 1640, positive: 22, replies: 73 },
    { name: "Re-engage — Lapsed trials", subject: "Still exploring this, {{first_name}}?", body: "<div>Hi {{first_name}},</div><div><br></div><div>Circling back — should I keep you in the loop or close this out?</div>", camp: 0, status: "active", tags: ["nurture"], sent: 980, positive: 31, replies: 88 },
    { name: "Referral ask", subject: "Quick favour, {{first_name}}", body: "<div>Hi {{first_name}},</div><div><br></div><div>If this isn't for you, who's the right person on your team?</div>", camp: 1, status: "active", tags: ["referral"], sent: 640, positive: 12, replies: 40 },
    { name: "Case study drop", subject: "How a {{company}} peer grew 25%", body: "<div>Hi {{first_name}},</div><div><br></div><div>Sharing a short case study from a company much like {{company}}.</div>", camp: 2, status: "paused", tags: ["proof"], sent: 1180, positive: 18, replies: 54 },
  ];
  return defs.map((d, i) => {
    const c = camps[d.camp];
    const sent = d.sent, positive = d.positive, replies = d.replies;
    const positiveRate = sent ? Math.round((positive / sent) * 1000) / 10 : 0;
    const replyRate = sent ? Math.round((replies / sent) * 1000) / 10 : 0;
    const temperature = positiveRate >= 5 ? "hot" : positiveRate >= 2 ? "mild" : "cold";
    return {
      id: `demo-tpl-${i + 1}`,
      name: d.name,
      subject: d.subject,
      body: d.body,
      description: "Used across the demo Acme outbound motion.",
      tags: d.tags,
      status: d.status as "active" | "paused" | "draft",
      linkedCampaignIds: [c.campaign_id],
      linkedCampaigns: [{ id: c.campaign_id, name: c.name, status: (c.status || "").toLowerCase(), sent, positive }],
      stats: { sent, positive, replies, positiveRate, replyRate },
      temperature,
      anyCampaignActive: d.status === "active",
      lifecycle: (d.status === "paused" ? "past" : "running") as "running" | "past" | "managed",
      source: "smartlead-import" as const,
    };
  });
}

export function demoThread(leadId: number, campaignId: number) {
  const idx = Math.max(0, leadId - 5000);
  const lead = LEADS[idx % LEADS.length];
  const acc = ACCOUNTS.find((a) => a.domain === lead.dom);
  const mailbox = "alex@outreach-acme.com";
  const le = leadEmail(lead);
  const subj = `Quick idea for ${acc?.company || lead.dom}'s pipeline`;
  const t0 = Date.parse("2026-05-26T10:12:00.000Z");
  const t1 = Date.parse("2026-05-27T15:40:00.000Z");
  const messages = [
    {
      messageId: `demo-msg-${leadId}-1`, leadId, campaignId,
      time: new Date(t0).toISOString(), createdAt: new Date(t0).toISOString(),
      type: "SENT", subject: subj, fromEmail: mailbox, toEmail: le,
      body: `<div>Hi ${lead.first},</div><div><br></div><div>Noticed ${acc?.company || lead.dom} is scaling fast — we help teams like yours add meaningful pipeline without extra headcount. Worth a quick 15 minutes?</div><div><br></div><div>Best,</div><div>Alex</div>`,
    },
    {
      messageId: `demo-msg-${leadId}-2`, leadId, campaignId,
      time: new Date(t1).toISOString(), createdAt: new Date(t1).toISOString(),
      type: "REPLY", subject: `Re: ${subj}`, fromEmail: le, toEmail: mailbox,
      body: `<div>Hi Alex,</div><div><br></div><div>This is timely — we're actively looking at this right now. Could you share a bit more and a couple of relevant case studies?</div><div><br></div><div>Thanks,</div><div>${lead.first}</div>`,
    },
  ];
  return { thread: null, messages };
}

export function demoReport(range = "30d") {
  const days = ({ "7d": 7, "14d": 14, "30d": 30, "90d": 90 } as Record<string, number>)[range] || 30;
  const camps = demoCampaigns();
  const t = camps.totals;
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const from = new Date(now.getTime() - (days - 1) * 86_400_000);

  const isoDates: string[] = [], labels: string[] = [], sent: number[] = [], opens: number[] = [], replies: number[] = [], meetings: number[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000);
    isoDates.push(isoDay(d));
    labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
    const dow = d.getDay();
    const wk = dow === 0 || dow === 6 ? 0.25 : 1;
    const s = Math.round((180 + (strHash(isoDay(d)) % 120)) * wk);
    sent.push(s);
    opens.push(Math.round(s * 0.42));
    replies.push(Math.round(s * 0.058));
    meetings.push(strHash(isoDay(d)) % 7 === 0 ? 2 : strHash(isoDay(d)) % 3 === 0 ? 1 : 0);
  }
  const trend = { labels, isoDates, sent, opens, replies, meetings };
  // weekly rollup
  const wLabels: string[] = [], wSent: number[] = [], wOpens: number[] = [], wReplies: number[] = [], wMeet: number[] = [];
  for (let i = 0; i < isoDates.length; i++) {
    const w = Math.floor(i / 7);
    if (!wLabels[w]) { wLabels[w] = `W${w + 1}`; wSent[w] = 0; wOpens[w] = 0; wReplies[w] = 0; wMeet[w] = 0; }
    wSent[w] += sent[i]; wOpens[w] += opens[i]; wReplies[w] += replies[i]; wMeet[w] += meetings[i];
  }
  const weeklyTrend = { labels: wLabels, sent: wSent, opens: wOpens, replies: wReplies, meetings: wMeet };

  const meetingsBooked = 47, completed = 19, scheduled = 14, pipeline = 8, signupInit = 4, signupDone = 2;

  const campaignsFull = camps.campaigns.map((c) => ({
    id: `dc-${c.campaign_id}`, smartleadId: String(c.campaign_id), name: c.name, projectId: DEMO_PROJECT_ID, status: (c.status || "").toLowerCase(),
    sent: c.sent_count, opens: c.open_count, replies: c.unique_reply_count, positive: c.positive_reply_count, bounces: c.bounce_count, unsubs: c.unsubscribed_count,
    openRate: c.sent_count ? Math.round((c.open_count / c.sent_count) * 1000) / 10 : 0,
    replyRate: c.sent_count ? Math.round((c.unique_reply_count / c.sent_count) * 1000) / 10 : 0,
    positiveRate: c.sent_count ? Math.round((c.positive_reply_count / c.sent_count) * 1000) / 10 : 0,
    angles: ["Pipeline efficiency", "Peer social proof"],
  }));
  const topCampaigns = campaignsFull.map((c) => ({ id: c.id, name: c.name, projectId: DEMO_PROJECT_ID, sent: c.sent, replies: c.replies, replyRate: c.replyRate, positive: c.positive, positiveRate: c.positiveRate, angles: c.angles })).sort((a, b) => b.replyRate - a.replyRate);
  const topAngles = [
    { angle: "Pipeline efficiency", sent: 5200, replies: 312, positive: 104, replyRate: 6.0, positiveRate: 2.0 },
    { angle: "Peer social proof", sent: 3100, replies: 158, positive: 62, replyRate: 5.1, positiveRate: 2.0 },
    { angle: "Speed-to-value", sent: 1800, replies: 79, positive: 28, replyRate: 4.4, positiveRate: 1.6 },
  ];

  const industries = Array.from(new Set(ACCOUNTS.map((a) => a.category)));
  const locations = Array.from(new Set(ACCOUNTS.map((a) => a.geo)));
  const accountsBreakdown = {
    total: ACCOUNTS.length,
    byBand: { high: 3, good: 4, needs: 2, low: 1, none: 0 },
    byIndustry: industries.map((label) => ({ label, value: ACCOUNTS.filter((a) => a.category === label).length })),
    byLocation: locations.map((label) => ({ label, value: ACCOUNTS.filter((a) => a.geo === label).length })),
    top: ACCOUNTS.slice(0, 6).map((a) => ({ domain: a.domain, company: a.company, industry: a.category, location: a.geo, finalScore: 50 + (strHash(a.domain) % 50), projectId: DEMO_PROJECT_ID })),
  };

  const personasMap = new Map<string, string[]>();
  for (const l of LEADS) {
    const key = l.title.split(" ")[0];
    if (!personasMap.has(key)) personasMap.set(key, []);
    personasMap.get(key)!.push(l.title);
  }
  const personas = Array.from(personasMap.entries()).map(([key, titles]) => ({ key, label: key, count: titles.length, sampleTitles: Array.from(new Set(titles)).slice(0, 3) })).sort((a, b) => b.count - a.count).slice(0, 8);

  const companyCounts = new Map<string, number>();
  for (const l of LEADS) { const c = ACCOUNTS.find((a) => a.domain === l.dom)?.company || l.dom; companyCounts.set(c, (companyCounts.get(c) || 0) + 1); }
  const leadsByCompany = Array.from(companyCounts.entries()).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 12);

  const meetStatuses = ["done", "scheduled", "pipeline", "signupCompleted", "done", "scheduled", "noShow", "done"];
  const meetingsList = meetStatuses.map((status, i) => ({ projectId: DEMO_PROJECT_ID, company: ACCOUNTS[i % ACCOUNTS.length].company, status, date: isoDay(new Date(now.getTime() - i * 3 * 86_400_000)) }));

  const byHour = Array.from({ length: 24 }, (_, h) => (h >= 9 && h <= 17 ? 4 + ((h * 7) % 9) : (h % 5)));
  const byDow = [3, 14, 18, 16, 12, 6, 2];
  const replyTiming = { byHour, byDayOfWeek: byDow, avgLatencyHours: 6.4, totalReplies: t.replies, bestHour: 10, bestDay: 2, sources: { smartleadReplies: t.replies, meetings: meetingsBooked } };

  return {
    projectId: DEMO_PROJECT_ID,
    projectName: CLIENT_NAME,
    range,
    days,
    from: isoDay(from),
    to: isoDay(now),
    kpis: {
      emailsSent: t.sent, openRate: 42.0, replyRate: t.replyRate, positiveReplyRate: t.positiveReplyRate, meetingsBooked, pipelineGenerated: pipeline,
    },
    trend,
    weeklyTrend,
    repliesByOutcome: [
      { label: "Positive", value: t.positiveReplies, color: "#10b981" },
      { label: "Other Replies", value: Math.max(0, t.replies - t.positiveReplies), color: "#94a3b8" },
      { label: "Bounced", value: t.bounces, color: "#ef4444" },
      { label: "Unsubscribed", value: t.unsubscribes, color: "#f59e0b" },
    ],
    meetingsByOutcome: [
      { label: "Completed", value: completed, color: "#10b981" },
      { label: "Scheduled", value: scheduled, color: "#0ea5e9" },
      { label: "Pipeline", value: pipeline, color: "#8b5cf6" },
      { label: "Signup Completed", value: signupDone, color: "#22c55e" },
    ],
    atAGlance: { activeCampaigns: 2, totalAccounts: ACCOUNTS.length, totalLeads: LEADS.length, emailsInPipeline: 1923, bounced: t.bounces, unsubscribed: t.unsubscribes },
    topCampaigns,
    topAngles,
    campaignsFull,
    accountsBreakdown,
    leadsFunnel: { totalLeads: LEADS.length, sent: t.sent, opened: Math.round(t.sent * 0.42), replied: t.replies, positive: t.positiveReplies, meetings: meetingsBooked },
    leadsByCompany,
    personas,
    meetingsList,
    meetingsConversion: { booked: meetingsBooked, completed, signupInitiated: signupInit, signupCompleted: signupDone, firstTransaction: 1 },
    stories: [
      { step: 1, campaigns: 3, sentEstimate: t.sent, subjects: [{ subject: "Quick idea for {{company}}'s pipeline", campaign: "Acme · SaaS Founders Q2" }] },
      { step: 2, campaigns: 3, sentEstimate: Math.round(t.sent * 0.6), subjects: [{ subject: "Re: Quick idea", campaign: "Acme · SaaS Founders Q2" }] },
      { step: 3, campaigns: 2, sentEstimate: Math.round(t.sent * 0.3), subjects: [{ subject: "One more thought", campaign: "Acme · FinTech Decision Makers" }] },
    ],
    members: [
      { rep: "Alex Rivera", meetings: 26, completed: 11, scheduled: 8, pipeline: 5, signupCompleted: 1, firstTransaction: 1, noShow: 1, notInterested: 4, completionRate: 42, conversionRate: 9 },
      { rep: "Jordan Lee", meetings: 21, completed: 8, scheduled: 6, pipeline: 3, signupCompleted: 1, firstTransaction: 0, noShow: 2, notInterested: 5, completionRate: 38, conversionRate: 7 },
    ],
    replyTiming,
    topSubjects: [
      { subject: "Quick idea for {{company}}'s pipeline", sent: 4820, opened: 2024, replied: 286, openRate: 42.0, replyRate: 5.9, campaigns: ["Acme · SaaS Founders Q2"] },
      { subject: "Cutting settlement time at {{company}}", sent: 3110, opened: 1300, replied: 158, openRate: 41.8, replyRate: 5.1, campaigns: ["Acme · FinTech Decision Makers"] },
    ],
    smartleadConfigured: true,
    campaignsTracked: camps.campaigns.length,
    campaignsTotal: camps.campaigns.length,
    truncated: false,
    clientNameFilter: null,
    availableClients: [],
    timingByIndustry: [],
    timingByPersona: [],
    winningPlays: [
      { projectId: DEMO_PROJECT_ID, clientName: CLIENT_NAME, persona: "VP Marketing", responses: 41, bestHour: 10, bestDay: 2, recommendedSubject: "Quick idea for {{company}}'s pipeline", recommendedSubjectCampaign: "Acme · SaaS Founders Q2", recommendedSubjectReplyRate: 5.9, confidence: "high" },
    ],
  };
}

export function demoCampaignDetail(id: number) {
  const row = demoCampaigns().campaigns.find((c) => c.campaign_id === id);
  const cc = demoClientCampaigns().campaigns.find((c) => c.smartleadCampaignId === id);
  const name = DEMO_CAMPAIGN_NAMES[id] || row?.name || `Campaign ${id}`;
  const status = (DEMO_CAMPAIGNS_META.find((m) => m.id === id)?.status || "ACTIVE");
  const sent = row?.sent_count || 0;
  const analytics = {
    sent_count: sent,
    open_count: Math.round(sent * 0.46),
    unique_open_count: Math.round(sent * 0.42),
    click_count: Math.round(sent * 0.12),
    unique_click_count: Math.round(sent * 0.1),
    reply_count: row?.reply_count || 0,
    unique_reply_count: row?.unique_reply_count || 0,
    positive_reply_count: row?.positive_reply_count || 0,
    bounce_count: row?.bounce_count || 0,
    unsubscribed_count: row?.unsubscribed_count || 0,
    total_count: row?.lead_count || 0,
  };
  const sequences = (cc?.sequenceSteps || []).map((s, i) => ({
    id: id * 10 + i,
    seq_number: s.step,
    seq_delay_details: { delay_in_days: s.delayDays },
    seq_variants: [{ variant_label: "A", subject: s.subject, email_body: `<div>${(s.body || "").replace(/\n/g, "</div><div>")}</div>` }],
    subject: s.subject,
    email_body: `<div>${(s.body || "").replace(/\n/g, "</div><div>")}</div>`,
  }));
  const mbx = demoMailboxes().mailboxes.filter((m) => m.campaigns.some((c) => c.id === id));
  const accounts = (mbx.length ? mbx : demoMailboxes().mailboxes.slice(0, 2)).map((m) => ({
    id: m.id, from_name: m.fromName, from_email: m.fromEmail, daily_sent_count: m.dailySent, message_per_day: m.dailyLimit,
  }));
  return {
    campaign: { id, name, status, created_at: "2026-04-02T10:00:00.000Z", start_date: "2026-04-03T00:00:00.000Z" },
    analytics,
    sequences,
    accounts,
  };
}

export function isDemoCampaignLocalId(id: string | null | undefined): boolean {
  return /^dc-\d+$/.test((id || "").trim());
}

function demoSidFromLocalId(id: string): number {
  return 9000 + (Number(id.replace(/^dc-/, "")) || 0);
}

// ── Rich pools so every campaign tab fills the screen (no blank space) ──
const DM_FIRST = ["Maya", "Daniel", "Priya", "Lena", "Tomas", "Samir", "Erin", "Carlos", "Dana", "Robert", "Aisha", "Igor", "Nina", "Greg", "Janet", "Owen", "Sophia", "Bertram", "Monica", "Helen", "Veruca", "Charlie", "Augustus", "Noah", "Olivia", "Liam", "Emma", "Ethan", "Ava", "Mason", "Isabella", "Lucas", "Mia", "Henry", "Amelia", "Leo", "Harper", "Jack", "Ella", "Ryan"];
const DM_LAST = ["Chen", "Okoro", "Raman", "Muller", "Novak", "Patel", "Walsh", "Mendez", "Kim", "Hayes", "Bello", "Petrov", "Alvarez", "Tan", "Cole", "Drake", "Russo", "Gilfoyle", "Hall", "Frost", "Salt", "Bucket", "Gloop", "Reyes", "Park", "Singh", "Costa", "Nguyen", "Brooks", "Ward", "Hughes", "Foster", "Bennett", "Murphy", "Diaz", "Stone", "Hart", "Wells", "Lowe", "Cruz"];
const DM_TITLE = ["VP Marketing", "Head of Growth", "Director of Demand Gen", "VP Sales", "Chief Revenue Officer", "Head of Partnerships", "Growth Lead", "VP Product", "Director of Operations", "Head of Marketing", "VP Engineering", "Brand Director", "Ecommerce Lead", "Senior Director, Demand", "Head of Lifecycle", "VP Business Dev", "Founder & CEO", "COO", "CMO", "Head of RevOps"];

type PoolCompany = { domain: string; company: string; category: string; geo: string };
const COMPANY_POOL: PoolCompany[] = [
  ...ACCOUNTS.map((a) => ({ domain: a.domain, company: a.company, category: a.category, geo: a.geo })),
  { domain: "acmecorp.io", company: "Acme Corp", category: "SaaS & B2B", geo: "North America" },
  { domain: "cyberdyne.ai", company: "Cyberdyne Systems", category: "Robotics", geo: "North America" },
  { domain: "massivedynamic.com", company: "Massive Dynamic", category: "Consumer Tech", geo: "Global" },
  { domain: "tyrell.co", company: "Tyrell Corp", category: "Developer Tools", geo: "Europe" },
  { domain: "aperture.io", company: "Aperture Labs", category: "SaaS & B2B", geo: "North America" },
  { domain: "blackmesa.com", company: "Black Mesa", category: "HealthTech", geo: "North America" },
  { domain: "nakatomi.co", company: "Nakatomi Trading", category: "FinTech", geo: "APAC" },
  { domain: "wayneenterprises.com", company: "Wayne Enterprises", category: "CPG", geo: "Global" },
  { domain: "oscorp.io", company: "Oscorp Industries", category: "Robotics", geo: "North America" },
  { domain: "lexcorp.com", company: "LexCorp", category: "Consumer Tech", geo: "North America" },
  { domain: "gringotts.co", company: "Gringotts Capital", category: "FinTech", geo: "Europe" },
  { domain: "duff.com", company: "Duff Beverages", category: "Food & Beverage", geo: "North America" },
  { domain: "prestige.io", company: "Prestige Worldwide", category: "SaaS & B2B", geo: "North America" },
  { domain: "monarch.co", company: "Monarch Logistics", category: "Logistics", geo: "Europe" },
  { domain: "zorin.com", company: "Zorin Industries", category: "Robotics", geo: "Global" },
  { domain: "abstergo.io", company: "Abstergo Health", category: "HealthTech", geo: "North America" },
  { domain: "veridian.com", company: "Veridian Dynamics", category: "CPG", geo: "Global" },
  { domain: "cyberlife.ai", company: "CyberLife", category: "Consumer Tech", geo: "APAC" },
  { domain: "encom.io", company: "ENCOM", category: "Developer Tools", geo: "North America" },
  { domain: "rekall.co", company: "Rekall", category: "Consumer Tech", geo: "North America" },
  { domain: "weyland.com", company: "Weyland Corp", category: "Robotics", geo: "Global" },
  { domain: "spectre.io", company: "Spectre Analytics", category: "SaaS & B2B", geo: "Europe" },
];

const SIGNAL_ALL = ["funding", "hiring", "bulkHiring", "expansion", "firing"] as const;
const SIGNAL_EVIDENCE: Record<string, string[]> = {
  funding: ["Raised $42M Series B led by Sequoia", "Closed an $18M growth round", "Announced $120M Series C", "Secured $9M seed extension"],
  hiring: ["Posted 14 new GTM roles this month", "Hiring across sales & marketing", "Opened 9 revenue-team roles", "Actively recruiting a new VP Sales"],
  bulkHiring: ["Scaling the SDR team by 30+", "Bulk-hiring for a new region launch", "Onboarding 50+ reps this quarter", "Doubling the field team headcount"],
  expansion: ["Opening a new EMEA headquarters", "Expanding into APAC markets", "Launched in 3 new regions", "Announced a US East-coast office"],
  firing: ["Restructured the operations team", "Reduced support headcount", "Consolidated two business units", "Streamlined middle management"],
};

function demoSignalsFor(domain: string): Record<string, { detected: boolean; strength: number; recencyDays: number | null; count: number; evidence: string[] }> {
  const h = strHash(domain);
  const signals: Record<string, { detected: boolean; strength: number; recencyDays: number | null; count: number; evidence: string[] }> = {
    funding: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
    hiring: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
    bulkHiring: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
    expansion: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
    firing: { detected: false, strength: 0, recencyDays: null, count: 0, evidence: [] },
  };
  const count = 1 + (h % 3);
  for (let i = 0; i < count; i++) {
    const k = SIGNAL_ALL[(h + i * 2) % SIGNAL_ALL.length];
    const ev = SIGNAL_EVIDENCE[k];
    signals[k] = {
      detected: true, strength: 55 + ((h + i * 7) % 40), recencyDays: 2 + ((h + i * 3) % 20),
      count: 1 + ((h + i) % 2), evidence: [ev[(h + i) % ev.length]],
    };
  }
  return signals;
}

function demoCampaignAccountsRich(sid: number) {
  const offset = sid - 9001;
  const per = 12;
  const start = (offset * 5) % COMPANY_POOL.length;
  return Array.from({ length: per }, (_, i) => {
    const c = COMPANY_POOL[(start + i) % COMPANY_POOL.length];
    const h = strHash(c.domain + sid);
    const signals = demoSignalsFor(c.domain);
    const detectedCount = Object.values(signals).filter((s) => s.detected).length;
    const signalScore = Math.min(98, 34 + detectedCount * 16 + (h % 14));
    return {
      domain: c.domain, company: c.company, category: c.category, geo: c.geo,
      signalScore, signals, leadCount: 3 + (h % 4),
    };
  });
}

function demoLeadsForSid(sid: number) {
  const items = demoCampaignAccountsRich(sid);
  const statusCycle = ["Positive Reply", "Replied", "In sequence", "Opened", "Meeting Booked", "In sequence", "Replied", "In sequence"];
  const leads: Array<{ email: string; firstName: string; lastName: string; company: string; title: string; status: string; lastRepliedAt: string | null; repliedCount: number; domain: string }> = [];
  items.forEach((acc) => {
    const n = acc.leadCount;
    for (let li = 0; li < n; li++) {
      const h = strHash(acc.domain + sid + ":" + li);
      const first = DM_FIRST[h % DM_FIRST.length];
      const last = DM_LAST[(Math.floor(h / 7)) % DM_LAST.length];
      const title = DM_TITLE[(Math.floor(h / 31)) % DM_TITLE.length];
      const status = statusCycle[(Math.floor(h / 3)) % statusCycle.length];
      const replied = /repl|positiv|meet/i.test(status);
      leads.push({
        email: `${first}.${last}`.toLowerCase() + "@" + acc.domain,
        firstName: first, lastName: last, company: acc.company, title, status,
        lastRepliedAt: replied ? new Date(Date.parse("2026-05-28T10:00:00.000Z") - (h % 9) * 86_400_000).toISOString() : null,
        repliedCount: replied ? 1 + (h % 3) : 0, domain: acc.domain,
      });
    }
  });
  return { items, leads };
}

function demoSendersForSid(sid: number) {
  const offset = sid - 9001;
  const sendDomains = ["outreach-acme.com", "mail-acme.com", "send-acme.com", "go-acme.com", "reach-acme.com"];
  const count = 10;
  return Array.from({ length: count }, (_, i) => {
    const h = strHash("sender" + sid + i);
    const first = DM_FIRST[(h + offset) % DM_FIRST.length];
    const last = DM_LAST[(Math.floor(h / 5) + offset) % DM_LAST.length];
    const dom = sendDomains[i % sendDomains.length];
    const complete = h % 3 === 0;
    const dailyLimit = 40;
    const dailySent = complete ? 38 + (h % 3) : 18 + (h % 20);
    const rep = h % 5 === 0 ? "Good" : "Excellent";
    return {
      fromName: `${first} ${last}`, fromEmail: `${first}.${last}`.toLowerCase() + "@" + dom,
      dailyLimit, dailySent: Math.min(dailyLimit, dailySent), minTimeGap: 6 + (h % 6),
      smtpOk: true, imapOk: true, warmupStatus: complete ? "completed" : "active",
      warmupReputation: rep, blocked: false, issue: "",
    };
  });
}

export function demoCampaignIntel(id: string, rangeDays: number) {
  const sid = demoSidFromLocalId(id);
  const cc = demoClientCampaigns().campaigns.find((c) => c.id === id) || demoClientCampaigns().campaigns[0];
  const detail = demoCampaignDetail(sid);
  const a = detail.analytics;
  const meetingsBooked = Math.round(a.positive_reply_count * 0.55);
  const signups = Math.round(meetingsBooked * 0.3);
  const noShow = Math.max(1, Math.round(meetingsBooked * 0.12));
  const notInterested = Math.max(1, Math.round(a.unique_reply_count * 0.18));

  const now = new Date(); now.setHours(0, 0, 0, 0);
  const labels: string[] = [], isoDates: string[] = [], sent: number[] = [], opens: number[] = [], replies: number[] = [], meetings: number[] = [];
  const perDay = Math.max(1, Math.round(a.sent_count / 30));
  for (let i = rangeDays - 1; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000);
    isoDates.push(isoDay(d));
    labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
    const dow = d.getDay();
    const wk = dow === 0 || dow === 6 ? 0.25 : 1;
    const s = Math.round(perDay * wk * (0.8 + (strHash(isoDay(d) + id) % 40) / 100));
    sent.push(s);
    opens.push(Math.round(s * 0.42));
    replies.push(Math.round(s * 0.06));
    meetings.push(strHash(isoDay(d) + id) % 6 === 0 ? 1 : 0);
  }
  const trend = { rangeDays, labels, isoDates, sent, opens, replies, meetings };

  const { leads } = demoLeadsForSid(sid);
  const mStatuses = ["done", "scheduled", "done", "pipeline", "scheduled", "done", "pipeline", "scheduled"];
  const recentMeetings = leads.slice(0, 8).map((l, i) => ({
    id: `dm-${id}-${i}`, meetingId: `MTG-${1000 + strHash(l.email) % 9000}`,
    companyName: l.company, contactName: `${l.firstName} ${l.lastName}`,
    meetingStatus: mStatuses[i % mStatuses.length],
    meetingDate: isoDay(new Date(now.getTime() - i * 2 * 86_400_000)),
    meetingTime: `${10 + i}:00`,
  }));

  return {
    campaign: cc,
    smartleadAnalytics: { ...a, campaign_status: detail.campaign.status },
    smartleadSequences: demoSequencesForSid(sid),
    syncing: false,
    derived: { meetingsBooked, signups, noShow, notInterested, recentMeetings, trend },
  };
}

export function demoCampaignSmartleadDetail(id: string) {
  const sid = demoSidFromLocalId(id);
  const detail = demoCampaignDetail(sid);
  return { configured: true, syncing: false, analytics: detail.analytics, emailAccounts: demoSendersForSid(sid), schedule: null };
}

const DEMO_SEQ_TEMPLATES = [
  { delayDays: 0, subject: "Quick idea for {{company}}'s pipeline", body: "Hi {{first_name}},\n\nNoticed {{company}} is scaling fast — we help teams like yours add meaningful pipeline without extra headcount.\n\nWorth a quick 15 minutes this week?\n\nBest,\nAlex" },
  { delayDays: 3, subject: "Re: Quick idea for {{company}}", body: "Hi {{first_name}},\n\nFollowing up in case this slipped — happy to send a one-pager on how peers in your space are running this.\n\nOpen to a short call?" },
  { delayDays: 4, subject: "How {{company}}'s peers are doing it", body: "Hi {{first_name}},\n\nSharing a quick case study: a similar team lifted reply rates 38% in one quarter using this exact motion.\n\nWant me to walk you through it?" },
  { delayDays: 5, subject: "One more thought for {{company}}", body: "Hi {{first_name}},\n\nLast note from me for now — if timing's off, just say the word and I'll circle back next quarter.\n\nEither way, here's the playbook teams are using right now." },
  { delayDays: 6, subject: "Closing the loop", body: "Hi {{first_name}},\n\nClosing the loop here. If pipeline efficiency is on your radar for next quarter, I'd love to help.\n\nReply 'later' and I'll reach back at a better time." },
];

function demoSequencesForSid(sid: number) {
  return DEMO_SEQ_TEMPLATES.map((t, i) => ({ step: i + 1, delayDays: t.delayDays, subject: t.subject, body: t.body }));
}

export function demoCampaignSeqBreakup(id: string) {
  const sid = demoSidFromLocalId(id);
  const detail = demoCampaignDetail(sid);
  const a = detail.analytics;
  const stepCount = DEMO_SEQ_TEMPLATES.length;
  const sequenceBreakup = Array.from({ length: stepCount }, (_, i) => {
    const decay = 1 - i * 0.22;
    const s = Math.max(0, Math.round((a.sent_count / stepCount) * decay));
    return {
      step: i + 1, sent: s, opened: Math.round(s * 0.42), clicked: Math.round(s * 0.11),
      replied: Math.round(s * 0.06), bounced: Math.round((a.bounce_count / stepCount) * decay),
      unsubscribed: Math.round((a.unsubscribed_count / stepCount) * decay),
    };
  });
  return { configured: true, syncing: false, sequenceBreakup, statsSampled: false };
}

export function demoCampaignAudience(id: string) {
  const sid = demoSidFromLocalId(id);
  const { items, leads } = demoLeadsForSid(sid);
  const accounts = items.map((a) => ({
    domain: a.domain, company: a.company, signalScore: a.signalScore, signals: a.signals, leadCount: a.leadCount,
  }));
  const withSignals = accounts.filter((a) => (a.signalScore || 0) > 0).length;
  return {
    configured: true, syncing: false,
    totalLeads: leads.length, leadsShown: leads.length, leads, accounts,
    coverage: { accountsInCampaign: accounts.length, accountsMatched: accounts.length, accountsWithSignals: withSignals, leadsTotal: leads.length },
  };
}
