import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/mongodb";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import ClientDetail from "@/lib/models/client-detail";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import ProjectAccount from "@/lib/models/project-account";
import ClientCampaign from "@/lib/models/client-campaign";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import InboxThread from "@/lib/models/inbox-thread";
import InboxMessage from "@/lib/models/inbox-message";
import Watchlist from "@/lib/models/watchlist";
import Template from "@/lib/models/template";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import AccountNews from "@/lib/models/account-news";
import { tabsForEnterpriseRole, sdrProjectId, logoUrlForDomain } from "@/lib/enterprise";

/**
 * A whole enterprise workspace, invented.
 *
 * Not the same thing as the Acme demo CLIENT, which serves synthetic answers from
 * demo-data.ts and exists to show the agency's own portal. This writes REAL rows for a
 * real company, because an enterprise workspace is judged on whether its tabs behave —
 * filters, counts, drill-downs, assignment — and a screen fed by an interceptor stops
 * behaving the moment somebody clicks something the interceptor did not anticipate.
 *
 * Everything is keyed deterministically off the company id, so running it again updates
 * the same rows rather than growing a second copy.
 */

export const DEMO_COMPANY_ID = "ent_demo";
export const DEMO_DOMAIN = "harvin.ai";
export const DEMO_PASSWORD = "demo@123";

export const DEMO_HEAD = "sdrheaddemo@harvin.ai";
export const DEMO_SDR = "sdrdemo@harvin.ai";
export const DEMO_AE = "aedemo@harvin.ai";

/**
 * A book of accounts big enough to behave like a real one.
 *
 * Generated rather than listed, because the point of the volume is that paging, filtering,
 * sorting and the bucket counts all have enough rows to actually exercise them — and a
 * hand-written list long enough to do that is a list nobody will keep correct. Combining
 * two name pools gives distinct, plausible companies deterministically, so the same demo
 * rebuilds identically instead of churning every time it is re-seeded.
 */
const NAME_A = [
  "Northwind", "Bluepeak", "Cobalt", "Harbour", "Verdant", "Sable", "Lumen", "Ironbridge",
  "Meridian", "Fernway", "Quillon", "Tessera", "Alder", "Kestrel", "Pallas", "Rowan",
  "Copperfield", "Silverline", "Ashgrove", "Nimbus", "Thornbury", "Elgin", "Marlow",
  "Beacon", "Redwood", "Halcyon", "Brightwater", "Stonegate", "Larkspur", "Vantage",
] as const;

const NAME_B = ["Logistics", "Health", "Systems", "Partners", "Industries"] as const;

const SEGMENTS = [
  "Logistics", "Healthcare", "SaaS", "Financial Services", "FMCG", "Manufacturing",
  "Retail", "Energy", "Travel", "Education", "Real Estate", "Hospitality",
  "Cyber Security", "Biotech", "Media", "Insurance", "Automotive", "Fintech",
] as const;

const COUNTRIES = [
  "United Kingdom", "United States", "Germany", "Netherlands", "France", "Spain",
  "Ireland", "Italy", "Switzerland", "India", "Norway", "Canada", "Singapore", "Sweden",
] as const;

const TLDS = [".com", ".io", ".co.uk", ".ai", ".org", ".net"] as const;

export type DemoCompany = { company: string; domain: string; segment: string; country: string };

/** 150 accounts: 30 first-words x 5 second-words, each pairing used once. */
function buildCompanies(count = 150): DemoCompany[] {
  const out: DemoCompany[] = [];
  for (let i = 0; i < count; i++) {
    const a = NAME_A[i % NAME_A.length];
    const b = NAME_B[Math.floor(i / NAME_A.length) % NAME_B.length];
    const company = `${a} ${b}`;
    out.push({
      company,
      domain: `${a}${b}`.toLowerCase() + TLDS[i % TLDS.length],
      segment: SEGMENTS[i % SEGMENTS.length],
      country: COUNTRIES[i % COUNTRIES.length],
    });
  }
  return out;
}

const COMPANIES = buildCompanies(150);

const FIRSTS = [
  "Amelia", "Daniel", "Priya", "Tomas", "Grace", "Julien", "Sofia", "Rohan", "Elena",
  "Marcus", "Aisha", "Callum", "Ingrid", "Mateo", "Nadia", "Oliver", "Farah", "Diego",
  "Hannah", "Yusuf", "Clara", "Niall", "Leila", "Sven",
] as const;

const LASTS = [
  "Whitfield", "Okonkwo", "Raman", "Lindqvist", "Mbeki", "Moreau", "Castellanos",
  "Deshpande", "Petrova", "Feld", "Rahman", "Bright", "Halvorsen", "Alvarez", "Ellis",
  "Doyle", "Haddad", "Costa", "Bergman", "Nakamura", "Fontaine", "Kowalski", "Iyer", "Novak",
] as const;

const TITLES = [
  "VP Operations", "Head of Growth", "Director of Marketing", "Chief Technology Officer",
  "Head of Procurement", "Commercial Director", "Head of People", "Finance Director",
  "Head of Partnerships", "General Manager", "Head of Digital", "Operations Lead",
] as const;

/** A stable person for slot i, so re-seeding does not reshuffle who works where. */
function personAt(i: number): { first: string; last: string; title: string } {
  return {
    first: FIRSTS[i % FIRSTS.length],
    last: LASTS[(i * 7) % LASTS.length],
    title: TITLES[(i * 5) % TITLES.length],
  };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
const daysAhead = (n: number) => new Date(Date.now() + n * 86_400_000);

const ACCOUNT_COLS = [
  { key: "company_name", label: "Company Name", type: "text", needles: ["company name"] },
  { key: "domain", label: "Domain", type: "text", needles: ["domain"] },
  { key: "category_or_segment", label: "Category or Segment", type: "text", needles: ["category or segment"] },
  { key: "country", label: "Country", type: "text", needles: ["country"] },
  { key: "employee_count", label: "Employee Count", type: "number", needles: ["employee count"] },
];

const LEAD_COLS = [
  { key: "full_name", label: "Full Name", type: "text", needles: ["full name"] },
  { key: "email", label: "Email", type: "text", needles: ["email"] },
  { key: "job_title", label: "Job Title", type: "text", needles: ["job title"] },
  { key: "company_name", label: "Company Name", type: "text", needles: ["company name"] },
  { key: "domain", label: "Domain", type: "text", needles: ["domain"] },
  { key: "country", label: "Country", type: "text", needles: ["country"] },
];

/** Three steps, so the sequence tab has a real ladder to show. */
const SEQ_STEPS = [
  { subject: "Quick question about {{company_name}}", body: "<p>Hi {{first_name}},</p><p>Noticed {{company_name}} is scaling its operations team. We help teams like yours cut manual coordination by about a third.</p><p>Worth a short call?</p>" },
  { subject: "Re: {{company_name}}", body: "<p>Hi {{first_name}},</p><p>Sharing a short case study from a company in your sector.</p>" },
  { subject: "Closing the loop, {{first_name}}", body: "<p>Hi {{first_name}},</p><p>I haven't heard back so I'll stop here. If the timing changes, I'm easy to find.</p>" },
];

export type SeedReport = Record<string, number | string>;

/** The three logins, and the workspace they share. */
async function seedIdentities(): Promise<SeedReport> {
  const hashed = await bcrypt.hash(DEMO_PASSWORD, 10);

  await EnterpriseCompany.updateOne(
    { companyId: DEMO_COMPANY_ID },
    {
      $set: {
        companyId: DEMO_COMPANY_ID,
        name: "Harvin Demo",
        domain: DEMO_DOMAIN,
        logoUrl: logoUrlForDomain(DEMO_DOMAIN),
        ownerEmail: DEMO_HEAD,
        seats: 25,
        createdBy: DEMO_HEAD,
      },
    },
    { upsert: true },
  );

  const people: Array<[string, string, "ent_admin" | "sdr" | "ae", string]> = [
    [DEMO_HEAD, "Deepa Krishnan", "ent_admin", "All regions"],
    [DEMO_SDR, "Marcus Hale", "sdr", "EMEA"],
    [DEMO_AE, "Nadia Ellis", "ae", "EMEA"],
  ];

  for (const [email, name, entRole, region] of people) {
    await UserModel.updateOne(
      { email },
      {
        $set: {
          email,
          name,
          password: hashed,
          // Enterprise accounts carry role "pod" by design — signing up for a workspace
          // never implies standing inside the agency.
          role: "pod",
          accountType: "enterprise",
          companyId: DEMO_COMPANY_ID,
          entRole,
          region,
          accessTabs: tabsForEnterpriseRole(entRole),
          status: "approved",
          verified: true,
          inviteToken: "",
        },
      },
      { upsert: true },
    );
  }
  return { company: DEMO_COMPANY_ID, users: people.length };
}

/** Each SDR owns a project; that project is where their work actually lives. */
async function seedProjects(): Promise<{ sdrProject: string; headProject: string }> {
  const mk = async (email: string, name: string, region: string, monthly: number, weekly: number) => {
    const id = sdrProjectId(DEMO_COMPANY_ID, email);
    await Project.updateOne(
      { id },
      {
        $set: {
          id,
          companyId: DEMO_COMPANY_ID,
          sdrEmail: email,
          clientName: name,
          clientId: region,
          assignedPod: "",
          assignedMembers: [name],
          monthlyTargetInternal: monthly,
          monthlyTargetExternal: monthly,
          weeklyTargetExternal: weekly,
        },
      },
      { upsert: true },
    );
    return id;
  };
  return {
    sdrProject: await mk(DEMO_SDR, "Marcus Hale", "EMEA", 18, 4),
    headProject: await mk(DEMO_HEAD, "Deepa Krishnan", "All regions", 40, 9),
  };
}

/** Meetings, spread across statuses so the pipeline and drop-off views both have something. */
async function seedMeetings(projectId: string): Promise<number> {
  // Weighted so the board looks like a working month: mostly held, a healthy pipeline,
  // some upcoming, and a realistic tail of drop-offs for the Drop-offs view.
  const statuses = [
    "done", "scheduled", "pipeline", "done", "notInterested", "done", "scheduled", "noShow",
    "done", "pipeline", "done", "scheduled", "done", "pipeline", "done", "notInterested",
  ];
  const rows = COMPANIES.slice(0, 48).map(({ company, domain, country }, i) => {
    const { first, last, title } = personAt(i);
    const status = statuses[i % statuses.length];
    // A few of the upcoming meetings land today, so the head of sales' Today's Schedule
    // has the thing it exists to show rather than an empty state on every demo.
    const when = status === "scheduled"
      ? (i % 16 === 1 ? daysAhead(0) : daysAhead(1 + (i % 21)))
      : daysAgo(2 + (i % 70));
    return {
      projectId,
      id: `demo-mtg-${i + 1}`,
      meetingId: `DEMO-${String(i + 1).padStart(4, "0")}`,
      month: when.toLocaleDateString("en-US", { month: "long" }),
      year: when.getFullYear(),
      clientName: "Harvin Demo",
      geo: country,
      salesRep: "Marcus Hale",
      accountManager: "Deepa Krishnan",
      outreachStatus: i % 4 === 3 ? "linkedin" : "email",
      meetingDate: iso(when),
      meetingTime: ["9:30 AM", "10:00 AM", "11:30 AM", "1:00 PM", "2:00 PM", "3:30 PM", "4:00 PM"][i % 7],
      meetingStatus: status,
      // A deal value on the meetings that are still alive. Without one the head of
      // sales' Pipeline Created card reads ₹0 on a demo whose whole point is that the
      // pipeline is moving — and the card is computed from this field, not from a
      // demo branch, so it exercises the real path.
      contractAmount: status === "notInterested" || status === "noShow" ? 0 : 400_000 + ((i * 137_000) % 2_600_000),
      meetingLink: `https://meet.google.com/demo-${slug(company).slice(0, 10)}`,
      companyName: company,
      contactName: `${first} ${last}`,
      contactTitle: title,
      contactEmail: `${first.toLowerCase()}.${last.toLowerCase()}@${domain}`,
      contactNumber: `+44 7700 9${String(100 + i).slice(-3)}${String(10 + (i % 90)).slice(-2)}`,
      remarks: status === "notInterested" ? "Using an incumbent until renewal in Q3." : "",
      additionalInfo: "",
      meetingSummary: status === "done" ? `Walked ${company} through the outbound workflow; they asked for a security overview.` : "",
      // Half the meetings sit with the AE, so their dashboard is not empty either.
      assignedAe: i % 2 === 0 ? DEMO_AE : "",
      assignedAeName: i % 2 === 0 ? "Nadia Ellis" : "",
    };
  });

  for (const r of rows) {
    await ClientDetail.updateOne({ projectId, id: r.id }, { $set: r }, { upsert: true });
  }
  return rows.length;
}

/** Accounts and leads, plus the ProjectAccount rows the Data Building buckets count. */
async function seedDataBuilding(projectId: string): Promise<SeedReport> {
  const acctRows = COMPANIES.map(({ company, domain, segment, country }, i) => ({
    domain,
    company,
    dnc: i % 11 === 10,
    rootKey: domain,
    extras: {
      company_name: company,
      domain,
      category_or_segment: segment,
      country,
      employee_count: String(120 + i * 37),
    },
  }));

  // Roughly 60% verified, so the Verified Database is substantial without being everything.
  const verified = acctRows.filter((_, i) => i % 5 !== 0 && i % 7 !== 0).map((r) => r.domain);

  // Which campaign each account was worked in. Meetings are attributed to campaigns
  // through their account — with nothing here, every meeting on the Meetings Booked
  // breakdown files under "not attributed", which is true of the data and useless as a
  // demo. A third of the book stays out of any campaign, as it would in real life.
  const CAMPAIGN_MEMBERSHIP: Array<[string, string]> = [
    ["demo-camp-1", "EMEA Logistics — Q3 Outbound"],
    ["demo-camp-2", "SaaS Ops Leaders — Founder-led"],
    ["demo-camp-3", "LinkedIn — Procurement Heads"],
  ];
  const campaignFor = (i: number): [string, string] | null =>
    i % 3 === 2 ? null : CAMPAIGN_MEMBERSHIP[i % CAMPAIGN_MEMBERSHIP.length];

  await AccountsSheet.updateOne(
    { projectId },
    {
      $set: {
        projectId,
        columns: ACCOUNT_COLS,
        rows: acctRows,
        rejectedRows: [],
        totals: { uploaded: acctRows.length, dnc: acctRows.filter((r) => r.dnc).length, net: acctRows.length, uniqueDomains: acctRows.length },
        verifiedDomains: verified,
        originalFileName: "harvin-demo-accounts.xlsx",
        uploadedBy: DEMO_SDR,
        source: "upload",
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );

  const leadRows = COMPANIES.flatMap(({ company, domain, country }, i) => {
    const picks = [personAt(i), personAt(i + 97)];
    return picks.map(({ first, last, title }, j) => ({
      id: `demo-lead-${i + 1}-${j + 1}`,
      extras: {
        full_name: `${first} ${last}`,
        email: `${first.toLowerCase()}.${last.toLowerCase()}@${domain}`,
        job_title: title,
        company_name: company,
        domain,
        country,
      },
    }));
  });

  await LeadsSheet.updateOne(
    { projectId },
    {
      $set: {
        projectId,
        columns: LEAD_COLS,
        rows: leadRows,
        rejectedRows: [],
        totals: { uploaded: leadRows.length },
        originalFileName: "harvin-demo-leads.xlsx",
        uploadedBy: DEMO_SDR,
        source: "upload",
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );

  // ProjectAccount is what the Total / Net New / DNC / Junk buckets are counted from, so
  // the tab stays empty without it however many rows the sheet holds. Rebuilt rather than
  // merged, and scoped to the demo project alone — this is the one place a re-seed should
  // leave nothing behind from a previous shape of the demo.
  await ProjectAccount.deleteMany({ projectId });
  // Cast: mongoose's bulk op typing does not accept a partial $set against a schema with
  // required fields, though the upsert is exactly that.
  await ProjectAccount.bulkWrite(acctRows.map((r, i) => ({
    updateOne: {
      filter: { projectId, acctKey: r.domain },
      upsert: true,
      update: {
        $set: {
          projectId,
          acctKey: r.domain,
          domain: r.domain,
          company: r.company,
          rootKey: r.domain,
          dnc: r.dnc,
          junk: i % 17 === 16,
          extras: r.extras,
          leadCount: 2,
          verified: verified.includes(r.domain),
          verifiedAt: verified.includes(r.domain) ? daysAgo(5) : null,
          verifiedBy: verified.includes(r.domain) ? DEMO_SDR : "",
          importedAt: daysAgo(20 - (i % 15)),
          addedOn: daysAgo(20 - (i % 15)),
          campaignIds: campaignFor(i) ? [campaignFor(i)![0]] : [],
          campaignNames: campaignFor(i) ? { [campaignFor(i)![0]]: campaignFor(i)![1] } : {},
          inCampaignAt: campaignFor(i) ? daysAgo(18 - (i % 12)) : null,
          inSheet: true,
          leadDerived: false,
          syncedAt: new Date(),
        },
      },
    },
  })) as never);

  return { accounts: acctRows.length, leads: leadRows.length, verified: verified.length };
}

/** Two email campaigns and one LinkedIn campaign, with the snapshots the detail view reads. */
async function seedCampaigns(projectId: string): Promise<number> {
  // One of the three is deliberately in trouble — replies tailing off and a bounce rate
  // through the roof. A demo where every campaign is healthy shows the head of sales a
  // Campaign Performance panel that never has anything to say, which is the opposite of
  // the point: the numbers here are read by the same diagnosis the real ones go through.
  const defs = [
    { id: "demo-camp-1", sid: 900001, name: "EMEA Logistics — Q3 Outbound", status: "ACTIVE", channel: "email", sent: 6120, opens: 3070, replies: 486, positive: 118, slump: false },
    { id: "demo-camp-2", sid: 900002, name: "SaaS Ops Leaders — Founder-led", status: "ACTIVE", channel: "email", sent: 4380, opens: 2410, replies: 371, positive: 41, slump: true },
    { id: "demo-camp-3", sid: 900003, name: "LinkedIn — Procurement Heads", status: "PAUSED", channel: "linkedin", sent: 2240, opens: 0, replies: 248, positive: 63, slump: false },
  ];

  for (const c of defs) {
    await ClientCampaign.updateOne(
      { id: c.id },
      {
        $set: {
          id: c.id,
          projectId,
          clientName: "Harvin Demo",
          name: c.name,
          month: new Date().toLocaleDateString("en-US", { month: "long" }),
          year: new Date().getFullYear(),
          status: c.status,
          smartleadCampaignId: c.sid,
          owner: "Marcus Hale",
          description: c.channel === "linkedin" ? "Connection requests and follow-ups to procurement leads." : "Three-step sequence with a case-study follow-up.",
          targetLeads: 2000,
          targetMeetings: 12,
          createdBy: DEMO_SDR,
          archived: false,
          tags: [c.channel],
        },
      },
      { upsert: true },
    );

    await CampaignSnapshot.updateOne(
      { smartleadCampaignId: c.sid },
      {
        $set: {
          localId: c.id,
          smartleadCampaignId: c.sid,
          projectId,
          analytics: {
            sent_count: c.sent,
            open_count: c.opens,
            reply_count: c.replies,
            click_count: Math.round(c.opens * 0.18),
            bounce_count: Math.round(c.sent * (c.slump ? 0.054 : 0.012)),
            unsubscribed_count: Math.round(c.sent * 0.004),
          },
          uniqueReplies: c.replies,
          positiveReplies: c.positive,
          totalLeads: 2000,
          emailAccounts: [
            { fromName: "Marcus Hale", fromEmail: "marcus@harvin.ai", dailyLimit: 40, dailySent: 28, smtpOk: true, imapOk: true, warmupStatus: "ACTIVE", warmupReputation: "98%", blocked: false },
          ],
          // Both numbers, because the trend chart plots replies against sends; a series
          // carrying only one of them draws a flat line under a healthy curve.
          dailyReach: Array.from({ length: 30 }, (_, d) => {
            const sent = 90 + ((d * 17) % 55);
            // The slumping campaign held a normal reply rate until the last week, which is
            // exactly the shape a deliverability problem makes.
            const rate = c.slump && d >= 23 ? 0.008 : 0.06 + ((d % 5) * 0.008);
            return { date: iso(daysAgo(29 - d)), sent, replied: Math.round(sent * rate) };
          }),
          /**
           * The steps, and how each one performed.
           *
           * Campaign Intelligence renders per-step performance from these; a snapshot with
           * analytics but no sequences shows headline numbers over an empty sequence tab,
           * which reads as broken rather than as a campaign with one step.
           */
          sequences: SEQ_STEPS.map((step, k) => {
            const decay = 1 - k * 0.22;
            const sent = Math.max(0, Math.round((c.sent / SEQ_STEPS.length) * decay));
            return {
              id: `${c.id}-seq-${k + 1}`,
              seq_number: k + 1,
              seq_delay_details: { delay_in_days: k === 0 ? 0 : 2 + k },
              subject: step.subject,
              email_body: step.body,
              sent_count: sent,
              open_count: Math.round(sent * 0.42),
              click_count: Math.round(sent * 0.11),
              reply_count: Math.round(sent * 0.06),
              bounce_count: Math.round(sent * 0.012),
            };
          }),
          sequenceBreakup: SEQ_STEPS.map((_, k) => {
            const decay = 1 - k * 0.22;
            const sent = Math.max(0, Math.round((c.sent / SEQ_STEPS.length) * decay));
            return {
              step: k + 1, sent,
              opened: Math.round(sent * 0.42), clicked: Math.round(sent * 0.11),
              replied: Math.round(sent * 0.06), bounced: Math.round(sent * 0.012),
              unsubscribed: Math.round(sent * 0.004),
            };
          }),
          leadStatusCounts: { COMPLETED: 980, INPROGRESS: 640, NOTSTARTED: 280, PAUSED: 60, STOPPED: 40 },
          coverageDomains: COMPANIES.slice(0, 90).map((x) => x.domain),
          statsSampled: false,
          syncedAt: new Date(),
          analyticsSyncedAt: new Date(),
        },
      },
      { upsert: true },
    );
  }

  /**
   * Tell the project which campaigns are its own.
   *
   * The Inbox resolves threads through Project.smartleadCampaignIds, and only falls back
   * to matching campaign NAMES against the sending platform when that list is empty. A
   * demo campaign exists nowhere but our database, so the fallback can never find it —
   * without this the workspace has campaigns, has replies, and shows an empty inbox.
   */
  await Project.updateOne(
    { id: projectId },
    { $set: { smartleadCampaignIds: defs.map((d) => String(d.sid)) } },
  );

  return defs.length;
}

/** Replies, so the Inbox has threads to open and categorise. */
async function seedInbox(): Promise<number> {
  const cats = ["interested", "meeting-request", "not-interested", "out-of-office", "interested", "info-request", "not-interested", "interested"];
  const bodies = [
    "This is timely — we are reviewing our outbound stack this quarter. Can you send some detail?",
    "Happy to talk. Does Thursday afternoon work for a short call?",
    "We are committed elsewhere until our renewal in Q3. Try me then.",
    "I am out of the office until the 14th with limited access to email.",
    "Interesting. What does onboarding look like for a team our size?",
    "Could you share pricing and a security overview before we go further?",
    "Not a fit for us right now, thank you for reaching out.",
    "Yes — please send over a calendar link and I will pick a slot.",
  ];

  let n = 0;
  for (let i = 0; i < 40; i++) {
    const { company, domain } = COMPANIES[i];
    const { first, last, title } = personAt(i);
    const leadId = 700000 + i;
    const campaignId = 900001 + (i % 3);
    const threadKey = `demo-${campaignId}-${leadId}`;
    const at = daysAgo(1 + (i % 30));

    await InboxThread.updateOne(
      { threadKey },
      {
        $set: {
          threadKey,
          leadId,
          campaignId,
          campaignName: ["EMEA Logistics — Q3 Outbound", "SaaS Ops Leaders — Founder-led", "LinkedIn — Procurement Heads"][i % 3],
          campaignStatus: "ACTIVE",
          leadFirstName: first,
          leadLastName: last,
          leadEmail: `${first.toLowerCase()}.${last.toLowerCase()}@${domain}`,
          leadCompany: company,
          leadTitle: title,
          category: cats[i % cats.length],
          replyCount: 1,
          lastReplyAt: at,
          lastReplyPreview: bodies[i % bodies.length].slice(0, 120),
          lastReplySubject: `Re: ${company} — quick question`,
          syncedAt: new Date(),
        },
      },
      { upsert: true },
    );

    await InboxMessage.updateOne(
      { threadKey, messageId: `${threadKey}-1` },
      {
        $set: {
          threadKey,
          leadId,
          campaignId,
          messageId: `${threadKey}-1`,
          time: at,
          type: "REPLY",
          subject: `Re: ${company} — quick question`,
          body: `<p>${bodies[i % bodies.length]}</p><p>${first}</p>`,
          fromEmail: `${first.toLowerCase()}.${last.toLowerCase()}@${domain}`,
          toEmail: "marcus@harvin.ai",
          syncedAt: new Date(),
        },
      },
      { upsert: true },
    );
    n++;
  }
  return n;
}

/** Watchlists, templates and the sending addresses the workspace shows. */
async function seedWorkspace(projectId: string): Promise<SeedReport> {
  const lists = [
    { name: "Q3 EMEA shortlist", keys: COMPANIES.slice(0, 24).map((c) => c.domain) },
    { name: "Enterprise manufacturing", keys: COMPANIES.filter((c) => c.segment === "Manufacturing").map((c) => c.domain) },
    { name: "SaaS & Fintech watch", keys: COMPANIES.filter((c) => c.segment === "SaaS" || c.segment === "Fintech").map((c) => c.domain) },
  ];
  for (const l of lists) {
    await Watchlist.updateOne(
      { projectId, name: l.name },
      { $set: { projectId, name: l.name, createdBy: DEMO_SDR, acctKeys: l.keys } },
      { upsert: true },
    );
  }

  const templates = [
    ["Opener — operations angle", "Quick question about {{company_name}} operations", "<p>Hi {{first_name}},</p><p>Noticed {{company_name}} is scaling its operations team. We help teams like yours cut manual coordination by about a third.</p><p>Worth a short call?</p><p>%sender-name%</p>"],
    ["Follow-up — case study", "Re: {{company_name}}", "<p>Hi {{first_name}},</p><p>Sharing a short case study from a company in your sector — happy to walk through it.</p><p>%sender-name%</p>"],
    ["Breakup", "Closing the loop, {{first_name}}", "<p>Hi {{first_name}},</p><p>I haven't heard back so I'll stop here. If the timing changes, I'm easy to find.</p><p>%sender-name%</p>"],
    ["LinkedIn connect", "", "<p>Hi {{first_name}} — connecting as we work with a few procurement teams in {{country}}.</p>"],
    ["Meeting confirmation", "Confirmed: {{company_name}} intro call", "<p>Hi {{first_name}},</p><p>Confirming our call. I'll send an agenda beforehand.</p><p>%sender-name%</p>"],
  ];
  for (const [name, subject, body] of templates) {
    await Template.updateOne(
      { projectId, name },
      { $set: { id: `demo-tpl-${slug(name)}`, projectId, name, subject, body, status: "active", createdBy: DEMO_SDR, source: "manual" } },
      { upsert: true },
    );
  }

  const mailboxes: Array<[string, string, string, boolean]> = [
    ["marcus@harvin.ai", "Marcus Hale", DEMO_SDR, true],
    ["marcus.hale@harvin-outbound.com", "Marcus Hale", DEMO_SDR, false],
    ["deepa@harvin.ai", "Deepa Krishnan", DEMO_HEAD, true],
  ];
  for (const [fromEmail, fromName, owner, primary] of mailboxes) {
    await EnterpriseMailbox.updateOne(
      { companyId: DEMO_COMPANY_ID, fromEmail },
      {
        $set: {
          companyId: DEMO_COMPANY_ID,
          ownerEmail: owner,
          fromEmail,
          fromName,
          verifiedAt: daysAgo(12),
          isPrimary: primary,
          // Demo mailboxes are deliberately NOT platform-connected: a fake platform id
          // would offer a sender that cannot send, which is the exact confusion the
          // "Not ready to send" list exists to prevent.
          platformAccountId: null,
          platformError: "",
          authType: "smtp",
          addedBy: owner,
        },
      },
      { upsert: true },
    );
  }

  return { watchlists: lists.length, templates: templates.length, mailboxes: mailboxes.length };
}

/**
 * Buyer-signal news, so Account Intelligence has something to rank.
 *
 * Written as real AccountNews rows rather than answered by a demo branch, because that is
 * where the route already looks — the Top News list, the category donut and the signal
 * scoring are all computed from these, so seeding them means the whole tab behaves rather
 * than merely renders.
 */
async function seedIntelligence(projectId: string): Promise<number> {
  const STORIES: Array<[string, string, "funding" | "hiring" | "layoff" | "scaling" | "acquisition" | "product" | "other"]> = [
    ["{company} raises ${n}M Series B to expand across {country}", "funding", "funding"],
    ["{company} names new Chief Operating Officer", "hiring", "hiring"],
    ["{company} opens second distribution hub in {country}", "scaling", "scaling"],
    ["{company} acquires regional competitor to widen its footprint", "acquisition", "acquisition"],
    ["{company} launches self-serve platform for mid-market buyers", "product", "product"],
    ["{company} plans {n} new hires across operations and sales", "hiring", "hiring"],
    ["{company} restructures support team, cutting {n} roles", "layoff", "layoff"],
    ["{company} partners with logistics network to cut delivery times", "other", "other"],
  ];
  const SOURCES = ["Reuters", "TechCrunch", "Business Standard", "Sifted", "The Register", "City AM"];

  // A slice of the book, not all of it: an intelligence tab where every single account has
  // news is the one shape real data never takes.
  const covered = COMPANIES.slice(0, 60);
  await AccountNews.deleteMany({ projectId });
  await AccountNews.bulkWrite(covered.map(({ company, domain, segment, country }, i) => {
    const count = 1 + ((i * 3) % 4);
    const items = Array.from({ length: count }, (_, k) => {
      const [tpl, , category] = STORIES[(i + k * 3) % STORIES.length];
      const days = 1 + ((i * 5 + k * 11) % 45);
      const n = 10 + ((i * 7 + k * 13) % 90);
      const title = tpl.replace("{company}", company).replace("{country}", country).replace("{n}", String(n));
      return {
        title,
        url: `https://news.example.com/${domain.split(".")[0]}/${encodeURIComponent(title.slice(0, 32))}`,
        source: SOURCES[(i + k) % SOURCES.length],
        snippet: `${company} (${segment}, ${country}) — ${title.toLowerCase()}. Coverage suggests continued investment through the next two quarters.`,
        publishedAt: daysAgo(days).toISOString(),
        category,
        score: Math.max(20, 96 - days - k * 4),
      };
    });
    return {
      updateOne: {
        filter: { projectId, domain },
        upsert: true,
        update: { $set: { projectId, domain, company, items, fetchedAt: new Date(), error: "" } },
      },
    };
  }) as never);

  return covered.length;
}

export async function seedDemoEnterprise(): Promise<SeedReport> {
  await connectDB();
  const ids = await seedIdentities();
  const { sdrProject, headProject } = await seedProjects();

  const meetings = await seedMeetings(sdrProject);
  const building = await seedDataBuilding(sdrProject);
  const campaigns = await seedCampaigns(sdrProject);
  const inbox = await seedInbox();
  const workspace = await seedWorkspace(sdrProject);
  const newsAccounts = await seedIntelligence(sdrProject);

  return {
    ...ids,
    sdrProject,
    headProject,
    meetings,
    ...building,
    campaigns,
    inboxThreads: inbox,
    ...workspace,
    newsAccounts,
  };
}
