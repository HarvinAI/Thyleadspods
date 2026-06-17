import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import ClientDetail from "@/lib/models/client-detail";
import ClientCampaign from "@/lib/models/client-campaign";
import AccountsSheet from "@/lib/models/accounts-sheet";
import LeadsSheet from "@/lib/models/leads-sheet";
import { SYSTEM_COLUMNS, type AccountColumn } from "@/lib/accounts-columns";
import { ALL_PORTAL_TABS } from "@/lib/data-types";

export const DEMO_PROJECT_ID = "demo-acme";
export const DEMO_CLIENT_NAME = "Acme Demo";

type AccountSeed = {
  domain: string;
  company: string;
  industry: string;
  employee_size: string;
  location: string;
  business_motion: string;
  fit_score: number;
  intent_score: number;
  why_new_score: number;
  reach_score: number;
  final_score: number;
  added_on: string;
  in_campaign: string;
  tags: string;
  technologies: string;
};

const ACCOUNT_SEED: AccountSeed[] = [
  { domain: "raincup.com", company: "Raincup", industry: "Fintech", employee_size: "1,000-5,000", location: "Bangalore, India", business_motion: "Expansion & Product Adoption", fit_score: 92, intent_score: 94, why_new_score: 90, reach_score: 78, final_score: 92, added_on: "2026-05-18", in_campaign: "yes", tags: "ICP Match", technologies: "Stripe, Segment, Snowflake" },
  { domain: "chargebee.com", company: "Chargebee", industry: "SaaS", employee_size: "500-1,000", location: "Chennai, India", business_motion: "Expansion", fit_score: 88, intent_score: 85, why_new_score: 89, reach_score: 72, final_score: 84, added_on: "2026-05-17", in_campaign: "yes", tags: "ICP Match", technologies: "HubSpot, Salesforce" },
  { domain: "clearfax.io", company: "Clearfax", industry: "Fintech", employee_size: "1,000-5,000", location: "Bangalore, India", business_motion: "Compliance & Trust", fit_score: 85, intent_score: 80, why_new_score: 84, reach_score: 75, final_score: 81, added_on: "2026-05-16", in_campaign: "", tags: "", technologies: "AWS, Kafka" },
  { domain: "groww.in", company: "Groww", industry: "Fintech", employee_size: "1,000-5,000", location: "Bangalore, India", business_motion: "User Growth & Expansion", fit_score: 80, intent_score: 87, why_new_score: 79, reach_score: 70, final_score: 80, added_on: "2026-05-15", in_campaign: "yes", tags: "In Campaign", technologies: "GCP, Kubernetes" },
  { domain: "meesho.com", company: "Meesho", industry: "E-commerce", employee_size: "5,000+", location: "Bangalore, India", business_motion: "Market Expansion", fit_score: 78, intent_score: 75, why_new_score: 70, reach_score: 65, final_score: 72, added_on: "2026-05-14", in_campaign: "", tags: "Needs Review", technologies: "AWS, Redshift" },
  { domain: "upstox.com", company: "Upstox", industry: "Fintech", employee_size: "1,000-5,000", location: "Mumbai, India", business_motion: "Product Adoption", fit_score: 75, intent_score: 72, why_new_score: 68, reach_score: 60, final_score: 68, added_on: "2026-05-13", in_campaign: "yes", tags: "In Campaign", technologies: "Postgres, Redis" },
  { domain: "freshworks.com", company: "Freshworks", industry: "SaaS", employee_size: "5,000+", location: "Chennai, India", business_motion: "Operational Efficiency", fit_score: 65, intent_score: 58, why_new_score: 52, reach_score: 49, final_score: 56, added_on: "2026-05-12", in_campaign: "", tags: "", technologies: "Salesforce, Slack" },
  { domain: "razorpay.com", company: "Razorpay", industry: "Fintech", employee_size: "1,000-5,000", location: "Bangalore, India", business_motion: "Expansion", fit_score: 90, intent_score: 91, why_new_score: 88, reach_score: 80, final_score: 88, added_on: "2026-05-11", in_campaign: "yes", tags: "ICP Match", technologies: "AWS, Datadog" },
  { domain: "zerodha.com", company: "Zerodha", industry: "Fintech", employee_size: "500-1,000", location: "Bangalore, India", business_motion: "Product Adoption", fit_score: 82, intent_score: 78, why_new_score: 80, reach_score: 71, final_score: 77, added_on: "2026-05-10", in_campaign: "", tags: "ICP Match", technologies: "Postgres, Kafka" },
  { domain: "swiggy.com", company: "Swiggy", industry: "E-commerce", employee_size: "5,000+", location: "Bangalore, India", business_motion: "User Growth & Expansion", fit_score: 76, intent_score: 70, why_new_score: 65, reach_score: 62, final_score: 68, added_on: "2026-05-09", in_campaign: "", tags: "Needs Review", technologies: "GCP, Bigtable" },
  { domain: "zomato.com", company: "Zomato", industry: "E-commerce", employee_size: "5,000+", location: "Gurgaon, India", business_motion: "Market Expansion", fit_score: 70, intent_score: 64, why_new_score: 60, reach_score: 55, final_score: 62, added_on: "2026-05-08", in_campaign: "", tags: "", technologies: "AWS, MySQL" },
  { domain: "cred.club", company: "CRED", industry: "Fintech", employee_size: "500-1,000", location: "Bangalore, India", business_motion: "Expansion & Product Adoption", fit_score: 84, intent_score: 82, why_new_score: 86, reach_score: 76, final_score: 82, added_on: "2026-05-07", in_campaign: "yes", tags: "ICP Match", technologies: "Stripe, Segment" },
  { domain: "freshdesk.com", company: "Freshdesk", industry: "SaaS", employee_size: "1,000-5,000", location: "Chennai, India", business_motion: "Operational Efficiency", fit_score: 60, intent_score: 55, why_new_score: 48, reach_score: 45, final_score: 52, added_on: "2026-05-06", in_campaign: "", tags: "", technologies: "Salesforce" },
  { domain: "browserstack.com", company: "BrowserStack", industry: "SaaS", employee_size: "1,000-5,000", location: "Mumbai, India", business_motion: "Product Adoption", fit_score: 88, intent_score: 84, why_new_score: 82, reach_score: 73, final_score: 82, added_on: "2026-05-05", in_campaign: "", tags: "ICP Match", technologies: "AWS, Snowflake" },
  { domain: "postman.com", company: "Postman", industry: "SaaS", employee_size: "500-1,000", location: "Bangalore, India", business_motion: "Expansion", fit_score: 86, intent_score: 88, why_new_score: 85, reach_score: 79, final_score: 86, added_on: "2026-05-04", in_campaign: "yes", tags: "Hot", technologies: "GCP, Kubernetes" },
  { domain: "rapido.bike", company: "Rapido", industry: "Mobility", employee_size: "1,000-5,000", location: "Bangalore, India", business_motion: "Market Expansion", fit_score: 58, intent_score: 50, why_new_score: 45, reach_score: 42, final_score: 49, added_on: "2026-05-03", in_campaign: "", tags: "", technologies: "AWS, MySQL" },
  { domain: "ola.com", company: "Ola", industry: "Mobility", employee_size: "5,000+", location: "Bangalore, India", business_motion: "Operational Efficiency", fit_score: 45, intent_score: 38, why_new_score: 35, reach_score: 32, final_score: 38, added_on: "2026-05-02", in_campaign: "", tags: "Low Fit", technologies: "AWS" },
  { domain: "bigbasket.com", company: "BigBasket", industry: "E-commerce", employee_size: "5,000+", location: "Bangalore, India", business_motion: "User Growth & Expansion", fit_score: 72, intent_score: 68, why_new_score: 64, reach_score: 58, final_score: 66, added_on: "2026-05-01", in_campaign: "", tags: "", technologies: "GCP" },
  { domain: "nykaa.com", company: "Nykaa", industry: "E-commerce", employee_size: "1,000-5,000", location: "Mumbai, India", business_motion: "Expansion", fit_score: 79, intent_score: 74, why_new_score: 72, reach_score: 67, final_score: 73, added_on: "2026-04-30", in_campaign: "yes", tags: "In Campaign", technologies: "AWS, Snowflake" },
  { domain: "myntra.com", company: "Myntra", industry: "E-commerce", employee_size: "1,000-5,000", location: "Bangalore, India", business_motion: "User Growth & Expansion", fit_score: 81, intent_score: 79, why_new_score: 76, reach_score: 69, final_score: 76, added_on: "2026-04-29", in_campaign: "", tags: "ICP Match", technologies: "Azure, Databricks" },
];

const MEETING_SEED = [
  { meetingId: "MTG-0001", companyName: "Razorpay", contactName: "Priya Singh", contactTitle: "Head of Growth", contactEmail: "priya@razorpay.com", contactNumber: "+91-9876543210", meetingDate: "2026-05-20", meetingTime: "10:30", meetingStatus: "done", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0002", companyName: "Chargebee", contactName: "Rahul Mehta", contactTitle: "VP RevOps", contactEmail: "rahul@chargebee.com", contactNumber: "+91-9876543211", meetingDate: "2026-05-21", meetingTime: "14:00", meetingStatus: "done", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0003", companyName: "Postman", contactName: "Anjali Rao", contactTitle: "Director of Product", contactEmail: "anjali@postman.com", contactNumber: "+91-9876543212", meetingDate: "2026-05-23", meetingTime: "11:00", meetingStatus: "scheduled", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0004", companyName: "Groww", contactName: "Vikram Joshi", contactTitle: "Head of CX", contactEmail: "vikram@groww.in", contactNumber: "+91-9876543213", meetingDate: "2026-05-25", meetingTime: "16:30", meetingStatus: "scheduled", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0005", companyName: "Upstox", contactName: "Neha Sharma", contactTitle: "Head of Marketing", contactEmail: "neha@upstox.com", contactNumber: "+91-9876543214", meetingDate: "2026-05-22", meetingTime: "09:30", meetingStatus: "pipeline", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0006", companyName: "BrowserStack", contactName: "Arjun Patel", contactTitle: "VP Engineering", contactEmail: "arjun@browserstack.com", contactNumber: "+91-9876543215", meetingDate: "2026-05-18", meetingTime: "15:00", meetingStatus: "done", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0007", companyName: "CRED", contactName: "Sneha Kapoor", contactTitle: "Head of Lifecycle", contactEmail: "sneha@cred.club", contactNumber: "+91-9876543216", meetingDate: "2026-05-19", meetingTime: "13:30", meetingStatus: "signupCompleted", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0008", companyName: "Zerodha", contactName: "Karan Bhatia", contactTitle: "Director of Sales", contactEmail: "karan@zerodha.com", contactNumber: "+91-9876543217", meetingDate: "2026-05-24", meetingTime: "12:00", meetingStatus: "scheduled", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0009", companyName: "Meesho", contactName: "Riya Bansal", contactTitle: "Head of Strategy", contactEmail: "riya@meesho.com", contactNumber: "+91-9876543218", meetingDate: "2026-05-15", meetingTime: "10:00", meetingStatus: "noShow", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0010", companyName: "Nykaa", contactName: "Aditya Verma", contactTitle: "VP Customer Success", contactEmail: "aditya@nykaa.com", contactNumber: "+91-9876543219", meetingDate: "2026-05-26", meetingTime: "11:30", meetingStatus: "scheduled", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0011", companyName: "Myntra", contactName: "Pooja Iyer", contactTitle: "Head of Performance", contactEmail: "pooja@myntra.com", contactNumber: "+91-9876543220", meetingDate: "2026-05-12", meetingTime: "14:30", meetingStatus: "signupInitiated", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
  { meetingId: "MTG-0012", companyName: "Raincup", contactName: "Dev Khanna", contactTitle: "CEO", contactEmail: "dev@raincup.com", contactNumber: "+91-9876543221", meetingDate: "2026-05-27", meetingTime: "09:00", meetingStatus: "scheduled", geo: "India", salesRep: "Akash Singh", accountManager: "Demo AM" },
];

const CAMPAIGN_SEED = [
  { id: "demo-camp-q2-push", name: "Q2 Expansion Push", month: "May", year: 2026, status: "active" as const, owner: "Akash Singh", description: "Targeting Series B+ Fintech expansion buyers in India.", targetLeads: 500, targetMeetings: 25, targetSignups: 8, angles: ["Compliance", "Cost Savings", "Operational Efficiency"], workingNotes: "Compliance angle has highest reply rate (4.2%).", notWorkingNotes: "Subject lines longer than 50 chars underperform.", smartleadCampaignId: null },
  { id: "demo-camp-retention", name: "Retention Drip — Lapsed Trials", month: "May", year: 2026, status: "paused" as const, owner: "Akash Singh", description: "Re-engaging trials that didn't convert in Q1.", targetLeads: 200, targetMeetings: 10, targetSignups: 3, angles: ["Win-back", "Pricing Update"], workingNotes: "", notWorkingNotes: "Open rate dropped 15% after holiday week.", smartleadCampaignId: null },
  { id: "demo-camp-icp-launch", name: "ICP Launch — E-commerce", month: "May", year: 2026, status: "planning" as const, owner: "Demo AM", description: "Cold outbound to top 200 e-commerce ICP accounts.", targetLeads: 200, targetMeetings: 12, targetSignups: 4, angles: ["Conversion Lift", "Cart Recovery"], workingNotes: "", notWorkingNotes: "", smartleadCampaignId: null },
];

function buildAccountsColumns(): AccountColumn[] {
  const userCols: AccountColumn[] = [
    { key: "industry", label: "Industry", type: "text", needles: ["industry", "sector", "vertical"] },
    { key: "employee_size", label: "Employee Size", type: "text", needles: ["employee size", "employees", "headcount", "size"] },
    { key: "location", label: "Location", type: "text", needles: ["location", "city", "country", "geo"] },
    { key: "business_motion", label: "Business Motion", type: "text", needles: ["business motion", "motion", "gtm"], custom: true },
    { key: "fit_score", label: "Fit Score", type: "number", needles: ["fit score", "icp fit"], custom: true },
    { key: "intent_score", label: "Intent Score", type: "number", needles: ["intent score", "intent"], custom: true },
    { key: "why_new_score", label: "Why New Score", type: "number", needles: ["why new score", "why new", "freshness"], custom: true },
    { key: "reach_score", label: "Reach Score", type: "number", needles: ["reach score", "reachability"], custom: true },
    { key: "final_score", label: "Final Score", type: "number", needles: ["final score", "total score", "score"], custom: true },
    { key: "added_on", label: "Added On", type: "text", needles: ["added on", "added date", "added"], custom: true },
    { key: "in_campaign", label: "In Campaign", type: "text", needles: ["in campaign", "campaign status"], custom: true },
    { key: "tags", label: "Tags", type: "text", needles: ["tags", "labels"], custom: true },
    { key: "technologies", label: "Technologies", type: "text", needles: ["technologies", "tech stack"], custom: true },
  ];
  return [...SYSTEM_COLUMNS.map((c) => ({ ...c })), ...userCols];
}

function rootKeyFor(domain: string): string {
  const parts = domain.split(".");
  if (parts.length <= 2) return domain;
  return parts.slice(-2).join(".");
}

export type SeedSummary = {
  projectId: string;
  clientName: string;
  accounts: number;
  meetings: number;
  campaigns: number;
  leads: number;
  url: string;
};

export async function seedDemoClient(actorEmail: string): Promise<SeedSummary> {
  await connectDB();

  await Project.updateOne(
    { id: DEMO_PROJECT_ID },
    {
      $set: {
        id: DEMO_PROJECT_ID,
        clientId: "DEMO-001",
        clientName: DEMO_CLIENT_NAME,
        assignedPod: "demo-pod",
        assignedMembers: [actorEmail],
        monthlyTargetExternal: 30,
        weeklyTargetExternal: 8,
        monthlyTargetInternal: 25,
        targetsAchieved: 12,
        meetingCompleted: 3,
        meetingBooked: 5,
        smartleadCampaignIds: ["9001", "9002", "9003", "9004", "9005", "9006"],
        clientPortalTabs: [...ALL_PORTAL_TABS],
        accountManagerEmail: actorEmail,
        accountManagerName: "Demo AM",
      },
    },
    { upsert: true },
  );

  const columns = buildAccountsColumns();
  const accountRows = ACCOUNT_SEED.map((s) => {
    const extras: Record<string, string> = {
      industry: s.industry,
      employee_size: s.employee_size,
      location: s.location,
      business_motion: s.business_motion,
      fit_score: String(s.fit_score),
      intent_score: String(s.intent_score),
      why_new_score: String(s.why_new_score),
      reach_score: String(s.reach_score),
      final_score: String(s.final_score),
      added_on: s.added_on,
      in_campaign: s.in_campaign,
      tags: s.tags,
      technologies: s.technologies,
    };
    const rawExtras: Record<string, string> = {
      Domain: s.domain,
      Company: s.company,
      Industry: s.industry,
      "Employee Size": s.employee_size,
      Location: s.location,
      "Business Motion": s.business_motion,
      "Fit Score": String(s.fit_score),
      "Intent Score": String(s.intent_score),
      "Why New Score": String(s.why_new_score),
      "Reach Score": String(s.reach_score),
      "Final Score": String(s.final_score),
      "Added On": s.added_on,
      "In Campaign": s.in_campaign,
      Tags: s.tags,
      Technologies: s.technologies,
    };
    return {
      domain: s.domain,
      company: s.company,
      dnc: false,
      rootKey: rootKeyFor(s.domain),
      extras,
      rawExtras,
    };
  });

  await AccountsSheet.updateOne(
    { projectId: DEMO_PROJECT_ID },
    {
      $set: {
        projectId: DEMO_PROJECT_ID,
        rows: accountRows,
        columns,
        totals: { uploaded: accountRows.length, dnc: 0, net: accountRows.length, uniqueDomains: accountRows.length },
        source: "demo-seed",
        originalFileName: "demo_accounts.xlsx",
        uploadedBy: actorEmail,
        uploadedHeaders: Object.keys(accountRows[0]?.rawExtras || {}),
        manualDnc: [],
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );

  await ClientDetail.deleteMany({ projectId: DEMO_PROJECT_ID });
  await ClientDetail.insertMany(MEETING_SEED.map((m, i) => ({
    projectId: DEMO_PROJECT_ID,
    id: `demo-detail-${i + 1}`,
    meetingId: m.meetingId,
    accountId: "",
    leadId: "",
    month: "May",
    year: 2026,
    clientName: DEMO_CLIENT_NAME,
    geo: m.geo,
    salesRep: m.salesRep,
    accountManager: m.accountManager,
    meetingDate: m.meetingDate,
    meetingTime: m.meetingTime,
    meetingStatus: m.meetingStatus,
    meetingLink: "",
    companyName: m.companyName,
    contactName: m.contactName,
    contactTitle: m.contactTitle,
    contactEmail: m.contactEmail,
    contactNumber: m.contactNumber,
    remarks: "",
    additionalInfo: "",
    meetingSummary: "",
  })));

  await ClientCampaign.deleteMany({ projectId: DEMO_PROJECT_ID });
  await ClientCampaign.insertMany(CAMPAIGN_SEED.map((c) => ({
    ...c,
    projectId: DEMO_PROJECT_ID,
    clientName: DEMO_CLIENT_NAME,
    createdBy: actorEmail,
    archived: false,
    sequenceSteps: [
      { step: 1, delayDays: 0, subject: "Quick idea for {{company_name}}", body: "Hi {{first_name}}, noticed {{company_name}} is scaling fast — wanted to share how teams like yours use us." },
      { step: 2, delayDays: 3, subject: "", body: "Following up — happy to send a 2-min loom if useful." },
      { step: 3, delayDays: 5, subject: "Last note", body: "If this isn't on your radar, no worries — closing the loop." },
    ],
  })));

  const leadRows = ACCOUNT_SEED.flatMap((a, idx) => {
    const seedNames = [
      { first: "Priya", last: "Singh", title: "Head of Growth" },
      { first: "Rahul", last: "Mehta", title: "VP RevOps" },
    ];
    return seedNames.map((n, j) => ({
      id: `demo-lead-${idx}-${j}`,
      extras: {
        email: `${n.first.toLowerCase()}.${n.last.toLowerCase()}@${a.domain}`,
        first_name: n.first,
        last_name: n.last,
        company_name: a.company,
        job_title: n.title,
        contact_linkedin: `https://linkedin.com/in/${n.first.toLowerCase()}-${n.last.toLowerCase()}-${idx}`,
        website: `https://${a.domain}`,
      },
    }));
  });

  const leadColumns = [
    { key: "email", label: "Email", type: "text" as const, needles: ["email", "email address"], custom: true, sourceHeader: "email" },
    { key: "first_name", label: "First Name", type: "text" as const, needles: ["first name", "fname"], system: true, sourceHeader: "first_name" },
    { key: "last_name", label: "Last Name", type: "text" as const, needles: ["last name", "lname"], system: true, sourceHeader: "last_name" },
    { key: "company_name", label: "Company Name", type: "text" as const, needles: ["company name", "company"], system: true, sourceHeader: "company_name" },
    { key: "job_title", label: "Job Title", type: "text" as const, needles: ["job title", "title"], system: true, sourceHeader: "job_title" },
    { key: "contact_linkedin", label: "Contact LinkedIn", type: "url" as const, needles: ["linkedin"], system: true, sourceHeader: "contact_linkedin" },
    { key: "website", label: "Website", type: "url" as const, needles: ["website", "url"], system: true, sourceHeader: "website" },
  ];

  await LeadsSheet.updateOne(
    { projectId: DEMO_PROJECT_ID },
    {
      $set: {
        projectId: DEMO_PROJECT_ID,
        rows: leadRows,
        totals: { uploaded: leadRows.length },
        columns: leadColumns,
        originalFileName: "demo_leads.xlsx",
        uploadedBy: actorEmail,
        source: "demo-seed",
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );

  return {
    projectId: DEMO_PROJECT_ID,
    clientName: DEMO_CLIENT_NAME,
    accounts: ACCOUNT_SEED.length,
    meetings: MEETING_SEED.length,
    campaigns: CAMPAIGN_SEED.length,
    leads: leadRows.length,
    url: `/client/${DEMO_PROJECT_ID}`,
  };
}
