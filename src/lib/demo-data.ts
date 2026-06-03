export const DEMO_PROJECT_ID = "demo-acme";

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
  const totalLeads = groups.reduce((s, g) => s + g.leads, 0);
  return {
    projectId: DEMO_PROJECT_ID,
    clientName: CLIENT_NAME,
    clientId: CLIENT_ID,
    groups,
    totals: { uploaded: ACCOUNTS.length, dnc: 0, net: ACCOUNTS.length, uniqueDomains: ACCOUNTS.length, manualDnc: 0, manualDncMatched: 0, leads: totalLeads },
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

export function demoLeadsList() {
  const rows = LEADS.map((l, i) => {
    const acc = ACCOUNTS.find((a) => a.domain === l.dom);
    return {
      id: leadId(i),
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
    };
  });
  return {
    projectId: DEMO_PROJECT_ID,
    clientName: CLIENT_NAME,
    clientId: CLIENT_ID,
    rows,
    totals: { uploaded: rows.length },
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

const DEMO_CAMPAIGN_IDS = [9001, 9002, 9003];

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
  const campaignNameFor = (i: number) => ["Acme · SaaS Founders Q2", "Acme · FinTech Decision Makers", "Acme · Enterprise Expansion"][i % 3];
  let threads = base.map((t, i) => {
    const idx = LEADS.indexOf(t.lead);
    const acc = ACCOUNTS.find((a) => a.domain === t.lead.dom);
    return {
      threadKey: `demo-thread-${i + 1}`,
      leadId: 5000 + idx,
      campaignId: DEMO_CAMPAIGN_IDS[i % 3],
      campaignName: campaignNameFor(i),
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
  const campaignsAgg = DEMO_CAMPAIGN_IDS.map((id, i) => ({ id, name: campaignNameFor(i), count: base.filter((_, bi) => DEMO_CAMPAIGN_IDS[bi % 3] === id).length }));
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
  { id: 9003, name: "Acme · Enterprise Expansion", status: "PAUSED" },
];

export function demoMailboxes() {
  const noBan = { banned: false, provider: null as null, reason: "" };
  const defs = [
    { fromName: "Alex Rivera", email: "alex@outreach-acme.com", host: "smtp.google.com", sent: 38, limit: 40, wu: warmup("active", 38, 1240, 96, false), assigned: [9001] },
    { fromName: "Jordan Lee", email: "jordan@outreach-acme.com", host: "smtp.google.com", sent: 40, limit: 40, wu: warmup("completed", 0, 2100, 100, true), assigned: [9001, 9002] },
    { fromName: "Sam Carter", email: "sam@mail-acme.com", host: "smtp.office365.com", sent: 35, limit: 40, wu: warmup("active", 35, 980, 88, false), assigned: [9002] },
    { fromName: "Riley Brooks", email: "riley@mail-acme.com", host: "smtp.office365.com", sent: 40, limit: 40, wu: warmup("completed", 0, 1860, 100, true), assigned: [9003] },
    { fromName: "Casey Morgan", email: "casey@send-acme.com", host: "smtp.google.com", sent: 22, limit: 40, wu: warmup("active", 22, 410, 64, false), assigned: [9003] },
    { fromName: "Taylor Quinn", email: "taylor@send-acme.com", host: "smtp.google.com", sent: 40, limit: 40, wu: warmup("completed", 0, 2240, 100, true), assigned: [9001] },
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
  const mk = (id: string, name: string, status: string, sid: number, leads: number, meetings: number, angle: string, subj: string) => ({
    id, projectId: DEMO_PROJECT_ID, clientName: CLIENT_NAME, name, month: "May", year: 2026, status, owner: "demo@thyleads.com",
    description: "Outbound motion targeting decision makers in the ICP.", targetLeads: leads, targetMeetings: meetings, targetSignups: 0,
    angles: [angle, "Peer social proof", "Speed-to-value"], workingNotes: "Subject line A/B is winning on opens.", notWorkingNotes: "",
    smartleadCampaignId: sid, sequenceSteps: steps(subj), createdBy: "demo@thyleads.com", archived: false, createdAt: "2026-04-02T10:00:00.000Z",
  });
  return { campaigns: [
    mk("dc-1", "Acme · SaaS Founders Q2", "active", 9001, 1200, 40, "Pipeline efficiency", "Quick idea for {{company}}'s pipeline"),
    mk("dc-2", "Acme · FinTech Decision Makers", "active", 9002, 820, 28, "Compliance + speed", "Cutting settlement time at {{company}}"),
    mk("dc-3", "Acme · Enterprise Expansion", "paused", 9003, 460, 15, "Land and expand", "Scaling {{company}} without adding headcount"),
  ] };
}

export function demoCampaigns() {
  const rows = [
    { id: 9001, name: "Acme · SaaS Founders Q2", status: "ACTIVE", sent: 4820, replies: 286, unique: 241, positive: 96, bounces: 71, unsub: 18, leads: 1200 },
    { id: 9002, name: "Acme · FinTech Decision Makers", status: "ACTIVE", sent: 3110, replies: 158, unique: 142, positive: 54, bounces: 44, unsub: 11, leads: 820 },
    { id: 9003, name: "Acme · Enterprise Expansion", status: "PAUSED", sent: 1640, replies: 73, unique: 67, positive: 22, bounces: 19, unsub: 6, leads: 460 },
  ];
  const campaigns = rows.map((r) => ({
    campaign_id: r.id, id: r.id, name: r.name, status: r.status,
    sent_count: r.sent, reply_count: r.replies, unique_reply_count: r.unique, positive_reply_count: r.positive,
    bounce_count: r.bounces, unsubscribed_count: r.unsub, open_count: Math.round(r.sent * 0.42), click_count: Math.round(r.sent * 0.11),
    lead_count: r.leads, created_at: "2026-04-02T10:00:00.000Z",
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
