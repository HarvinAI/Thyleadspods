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

const COMPANIES = [
  ["Northwind Logistics", "northwindlogistics.com", "Logistics", "United Kingdom"],
  ["Bluepeak Health", "bluepeakhealth.com", "Healthcare", "United States"],
  ["Cobalt Systems", "cobaltsystems.io", "SaaS", "Germany"],
  ["Harbour & Finch", "harbourfinch.co.uk", "Financial Services", "United Kingdom"],
  ["Verdant Foods", "verdantfoods.com", "FMCG", "Netherlands"],
  ["Sable Manufacturing", "sablemfg.com", "Manufacturing", "United States"],
  ["Lumen Retail Group", "lumenretail.com", "Retail", "France"],
  ["Ironbridge Energy", "ironbridge-energy.com", "Energy", "United Kingdom"],
  ["Meridian Travel", "meridiantravel.io", "Travel", "Spain"],
  ["Fernway Education", "fernwayedu.org", "Education", "Ireland"],
  ["Quillon Analytics", "quillon.ai", "SaaS", "United States"],
  ["Tessera Property", "tesseraproperty.com", "Real Estate", "United Kingdom"],
  ["Alder & Vine", "alderandvine.com", "Hospitality", "Italy"],
  ["Kestrel Security", "kestrelsec.com", "Cyber Security", "Israel"],
  ["Pallas Biotech", "pallasbio.com", "Biotech", "Switzerland"],
  ["Rowan Textiles", "rowantextiles.in", "Textiles", "India"],
  ["Copperfield Media", "copperfieldmedia.com", "Media", "United States"],
  ["Silverline Marine", "silverlinemarine.no", "Marine", "Norway"],
  ["Ashgrove Legal", "ashgrovelegal.co.uk", "Legal", "United Kingdom"],
  ["Nimbus Cloudworks", "nimbuscloudworks.com", "SaaS", "Canada"],
  ["Thornbury Insurance", "thornburyinsure.com", "Insurance", "United Kingdom"],
  ["Elgin Automotive", "elginauto.com", "Automotive", "United States"],
  ["Marlow Fintech", "marlowfintech.com", "Fintech", "Singapore"],
  ["Beacon Housing", "beaconhousing.org", "Non-profit", "United States"],
] as const;

const PEOPLE = [
  ["Amelia", "Whitfield", "VP Operations"],
  ["Daniel", "Okonkwo", "Head of Growth"],
  ["Priya", "Raman", "Director of Marketing"],
  ["Tomas", "Lindqvist", "Chief Technology Officer"],
  ["Grace", "Mbeki", "Head of Procurement"],
  ["Julien", "Moreau", "Commercial Director"],
  ["Sofia", "Castellanos", "Head of People"],
  ["Rohan", "Deshpande", "Finance Director"],
  ["Elena", "Petrova", "Head of Partnerships"],
  ["Marcus", "Feld", "General Manager"],
  ["Aisha", "Rahman", "Head of Digital"],
  ["Callum", "Bright", "Operations Lead"],
] as const;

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
  const statuses = ["done", "scheduled", "pipeline", "done", "notInterested", "done", "scheduled", "noShow", "done", "pipeline", "done", "scheduled"];
  const rows = COMPANIES.slice(0, 12).map(([company, domain, , country], i) => {
    const [first, last, title] = PEOPLE[i % PEOPLE.length];
    const status = statuses[i];
    const when = status === "scheduled" ? daysAhead(2 + i) : daysAgo(3 + i * 2);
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
      meetingTime: ["10:00 AM", "11:30 AM", "2:00 PM", "3:30 PM", "4:00 PM"][i % 5],
      meetingStatus: status,
      meetingLink: `https://meet.google.com/demo-${slug(company).slice(0, 10)}`,
      companyName: company,
      contactName: `${first} ${last}`,
      contactTitle: title,
      contactEmail: `${first.toLowerCase()}.${last.toLowerCase()}@${domain}`,
      contactNumber: `+44 7700 9008${String(10 + i).slice(-2)}`,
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
  const acctRows = COMPANIES.map(([company, domain, segment, country], i) => ({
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

  const verified = acctRows.slice(0, 14).map((r) => r.domain);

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

  const leadRows = COMPANIES.flatMap(([company, domain, , country], i) => {
    const picks = [PEOPLE[i % PEOPLE.length], PEOPLE[(i + 5) % PEOPLE.length]];
    return picks.map(([first, last, title], j) => ({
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
  for (const [i, r] of acctRows.entries()) {
    await ProjectAccount.updateOne(
      { projectId, acctKey: r.domain },
      {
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
          inSheet: true,
          leadDerived: false,
          syncedAt: new Date(),
        },
      },
      { upsert: true },
    );
  }

  return { accounts: acctRows.length, leads: leadRows.length, verified: verified.length };
}

/** Two email campaigns and one LinkedIn campaign, with the snapshots the detail view reads. */
async function seedCampaigns(projectId: string): Promise<number> {
  const defs = [
    { id: "demo-camp-1", sid: 900001, name: "EMEA Logistics — Q3 Outbound", status: "ACTIVE", channel: "email", sent: 1840, opens: 921, replies: 148, positive: 37 },
    { id: "demo-camp-2", sid: 900002, name: "SaaS Ops Leaders — Founder-led", status: "ACTIVE", channel: "email", sent: 1120, opens: 604, replies: 96, positive: 24 },
    { id: "demo-camp-3", sid: 900003, name: "LinkedIn — Procurement Heads", status: "PAUSED", channel: "linkedin", sent: 640, opens: 0, replies: 71, positive: 19 },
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
          targetLeads: 600,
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
            bounce_count: Math.round(c.sent * 0.012),
            unsubscribed_count: Math.round(c.sent * 0.004),
          },
          uniqueReplies: c.replies,
          positiveReplies: c.positive,
          totalLeads: 600,
          emailAccounts: [
            { fromName: "Marcus Hale", fromEmail: "marcus@harvin.ai", dailyLimit: 40, dailySent: 28, smtpOk: true, imapOk: true, warmupStatus: "ACTIVE", warmupReputation: "98%", blocked: false },
          ],
          dailyReach: Array.from({ length: 14 }, (_, d) => ({ date: iso(daysAgo(14 - d)), sent: 90 + ((d * 17) % 55) })),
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
  for (let i = 0; i < 8; i++) {
    const [company, domain] = COMPANIES[i];
    const [first, last, title] = PEOPLE[i];
    const leadId = 700000 + i;
    const campaignId = 900001 + (i % 3);
    const threadKey = `demo-${campaignId}-${leadId}`;
    const at = daysAgo(1 + i);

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
          category: cats[i],
          replyCount: 1,
          lastReplyAt: at,
          lastReplyPreview: bodies[i].slice(0, 120),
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
          body: `<p>${bodies[i]}</p><p>${first}</p>`,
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
    { name: "Q3 EMEA shortlist", keys: COMPANIES.slice(0, 8).map(([, d]) => d) },
    { name: "Enterprise manufacturing", keys: COMPANIES.slice(5, 12).map(([, d]) => d) },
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

export async function seedDemoEnterprise(): Promise<SeedReport> {
  await connectDB();
  const ids = await seedIdentities();
  const { sdrProject, headProject } = await seedProjects();

  const meetings = await seedMeetings(sdrProject);
  const building = await seedDataBuilding(sdrProject);
  const campaigns = await seedCampaigns(sdrProject);
  const inbox = await seedInbox();
  const workspace = await seedWorkspace(sdrProject);

  return {
    ...ids,
    sdrProject,
    headProject,
    meetings,
    ...building,
    campaigns,
    inboxThreads: inbox,
    ...workspace,
  };
}
