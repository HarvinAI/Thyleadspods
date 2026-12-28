import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import Project from "@/lib/models/project";
import InboxThread from "@/lib/models/inbox-thread";
import { fetchAllCampaigns, fetchLeadInCampaign } from "@/lib/smartlead";
import { nextMeetingId } from "@/lib/meeting-id";
import { resolveAccountAndLead } from "@/lib/thyleads/master-registry";
import { isClevertapC4sClient } from "@/lib/client-data";
import ClientCampaign from "@/lib/models/client-campaign";
import { ownerOfProject } from "@/lib/client-owner";

const TRACKED_CATEGORIES = new Set([
  "interested",
  "follow-up",
  "followup",
  "follow up",
  "meeting requested",
  "meeting request",
  "meetingrequested",
  "information request",
  "information-request",
  "information requested",
  "info request",
  "info-request",
]);

const DEFAULT_GEO = "India";
const DEFAULT_SALES_REP = "Kunal";
const SALES_REP_BY_CLIENT_TOKEN: Array<{ token: string; rep: string }> = [
  { token: "thyleads", rep: "Bharath" },
  { token: "onecap", rep: "Krishna" },
  { token: "mynd", rep: "Krishna" },
  { token: "actyv", rep: "Krishna" },
  { token: "zigtal", rep: "Krishna" },
  { token: "pazo", rep: "Kunal" },
  { token: "venwiz", rep: "Kunal" },
  { token: "wise", rep: "Kunal" },
  { token: "vwo", rep: "Kunal" },
  { token: "clevertapc4s", rep: "Kunal" },
  { token: "ctc4s", rep: "Kunal" },
  { token: "clevertap", rep: "Manshi Kaverappa" },
  { token: "evality", rep: "Manshi Kaverappa" },
  { token: "bluedove", rep: "Manshi Kaverappa" },
  { token: "infeedo", rep: "Sandeep" },
];

export function salesRepForClient(clientName: string): string {
  const n = (clientName || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!n) return DEFAULT_SALES_REP;
  for (const { token, rep } of SALES_REP_BY_CLIENT_TOKEN) {
    if (n.includes(token)) return rep;
  }
  return DEFAULT_SALES_REP;
}

export const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "yahoo.co.uk",
  "outlook.com", "hotmail.com", "live.com", "msn.com",
  "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com",
]);

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function normalizeCategory(name: string): string {
  return (name || "").toLowerCase().trim().replace(/\s+/g, " ").replace(/[_]/g, "-");
}

export function isTrackedPipelineCategory(name: string): boolean {
  if (!name) return false;
  const n = normalizeCategory(name);
  if (n.startsWith("not ") || n.startsWith("non-") || n.startsWith("non ")) return false;
  if (TRACKED_CATEGORIES.has(n)) return true;
  if (n === "interested") return true;
  if (n === "follow up" || n === "follow-up" || n === "followup") return true;
  if (n === "meeting requested" || n === "meeting request" || n === "meetingrequested") return true;
  if (n.includes("information") && n.includes("request")) return true;
  if (n.includes("info") && n.includes("request")) return true;
  return false;
}

export function isNotInterestedCategory(name: string): boolean {
  return /not\s*-?\s*interest|uninterest/.test((name || "").toLowerCase());
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function domainOf(email: string): string {
  const at = (email || "").indexOf("@");
  if (at < 0) return "";
  return email.slice(at + 1).toLowerCase().trim();
}

function titleCase(s: string): string {
  return s
    .replace(/[-_]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

export function deriveCompanyName(input: { providedCompany?: string; email?: string }): string {
  const provided = (input.providedCompany || "").trim();
  if (provided) return provided;
  const domain = domainOf(input.email || "");
  if (!domain || FREE_EMAIL_DOMAINS.has(domain)) return "";
  const root = domain.split(".")[0];
  if (!root) return "";
  return titleCase(root);
}

function buildContactName(firstName?: string, lastName?: string, email?: string): string {
  const f = (firstName || "").trim();
  const l = (lastName || "").trim();
  const composed = `${f} ${l}`.trim();
  if (composed) return composed;
  const local = (email || "").split("@")[0] || "";
  if (!local) return "";
  return titleCase(local.replace(/\./g, " "));
}

const projectCacheById = new Map<number, { projectId: string; clientName: string } | null>();
let projectTokenList: Array<{ projectId: string; clientName: string; token: string }> = [];
let projectCacheBuiltAt = 0;
const PROJECT_CACHE_TTL_MS = 5 * 60_000;

function tokenize(s: string): string {
  return (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

async function buildProjectCache(): Promise<void> {
  if (Date.now() - projectCacheBuiltAt < PROJECT_CACHE_TTL_MS && projectCacheById.size > 0) return;
  await connectDB();
  const projects = await Project
    .find({})
    .select("id clientName smartleadCampaignIds")
    .lean<{ id: string; clientName?: string; smartleadCampaignIds?: string[] }[]>();

  projectCacheById.clear();
  projectTokenList = [];
  for (const p of projects) {
    const token = tokenize(p.clientName || "");
    if (p.clientName && token) projectTokenList.push({ projectId: p.id, clientName: p.clientName, token });
    for (const raw of p.smartleadCampaignIds || []) {
      const n = Number(String(raw).trim());
      if (Number.isFinite(n)) projectCacheById.set(n, { projectId: p.id, clientName: p.clientName || p.id });
    }
  }
  const nameById = new Map(projects.map((p) => [p.id, p.clientName || p.id]));
  const owned = await ClientCampaign.find({ smartleadCampaignId: { $gt: 0 } })
    .select("projectId smartleadCampaignId").lean<Array<{ projectId: string; smartleadCampaignId?: number }>>();
  for (const c of owned) {
    const n = Number(c.smartleadCampaignId);
    if (Number.isFinite(n) && !projectCacheById.has(n) && nameById.has(c.projectId)) projectCacheById.set(n, { projectId: c.projectId, clientName: nameById.get(c.projectId) || c.projectId });
  }
  const byLength = [...projectTokenList].sort((a, b) => b.token.length - a.token.length);
  const all = await fetchAllCampaigns().catch(() => []);
  for (const c of all) {
    if (projectCacheById.has(c.id)) continue;
    const cname = tokenize(c.name || "");
    if (!cname) continue;
    const match = byLength.find((p) => p.token && cname.includes(p.token));
    if (match) projectCacheById.set(c.id, { projectId: match.projectId, clientName: match.clientName });
  }
  projectCacheBuiltAt = Date.now();
}

export async function resolveProjectForCampaign(campaignId: number): Promise<{ projectId: string; clientName: string } | null> {
  await buildProjectCache();
  return projectCacheById.get(campaignId) || null;
}

export async function resolveProjectByName(campaignName: string): Promise<{ projectId: string; clientName: string } | null> {
  await buildProjectCache();
  const cname = tokenize(campaignName || "");
  if (!cname) return null;
  const m = [...projectTokenList]
    .sort((a, b) => b.token.length - a.token.length)
    .find((p) => p.token && cname.includes(p.token));
  return m ? { projectId: m.projectId, clientName: m.clientName } : null;
}

function makePipelineRowId(leadId: number, campaignId: number, yearMonth: string): string {
  const raw = `pipeline:${leadId}:${campaignId}:${yearMonth}`;
  const h = crypto.createHash("sha1").update(raw).digest("hex").slice(0, 16);
  return `pl-${h}`;
}

export async function recordPipelineLead(args: {
  leadId: number;
  campaignId: number;
  category: string;
  lead: {
    first_name?: string;
    last_name?: string;
    email?: string;
    company_name?: string;
    job_title?: string;
    phone_number?: string;
  } | null | undefined;
  source: "webhook" | "refresh" | "dashboard";
  campaignName?: string;
}): Promise<{ recorded: boolean; reason?: string; projectId?: string; rowId?: string }> {
  if (!isTrackedPipelineCategory(args.category)) {
    return { recorded: false, reason: "category-not-tracked" };
  }
  const lead = args.lead || {};
  const email = (lead.email || "").trim().toLowerCase();
  if (!email) return { recorded: false, reason: "missing-email" };

  let project = await resolveProjectForCampaign(args.campaignId);
  if (!project && args.campaignName) project = await resolveProjectByName(args.campaignName);
  if (!project) return { recorded: false, reason: "no-project-for-campaign" };

  const now = new Date();
  const year = now.getFullYear();
  const monthIndex = now.getMonth();
  const month = MONTH_NAMES[monthIndex];
  const yearMonth = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;

  const contactName = buildContactName(lead.first_name, lead.last_name, email);
  const companyName = deriveCompanyName({ providedCompany: lead.company_name, email });
  const rowId = makePipelineRowId(args.leadId, args.campaignId, yearMonth);

  const resolved = await resolveAccountAndLead({
    email,
    firstName: lead.first_name,
    lastName: lead.last_name,
    fullName: contactName,
    jobTitle: lead.job_title,
    phone: lead.phone_number,
    companyName,
  });

  await connectDB();
  const existingRow = await ClientDetail
    .findOne({ projectId: project.projectId, id: rowId })
    .select("meetingId")
    .lean<{ meetingId?: string } | null>();
  const meetingId = (existingRow?.meetingId || "").trim() || await nextMeetingId(project.clientName);
  await ClientDetail.updateOne(
    { projectId: project.projectId, id: rowId },
    {
      $setOnInsert: {
        projectId: project.projectId,
        id: rowId,
        meetingId,
        accountId: resolved.accountId,
        leadId: resolved.leadId,
        meetingStatus: "pipeline",
        clientName: project.clientName,
        month,
        year,
        geo: DEFAULT_GEO,
        salesRep: (await ownerOfProject(project.projectId).catch(() => null))?.name || salesRepForClient(project.clientName),
        contactEmail: email,
        contactName,
        contactTitle: (lead.job_title || "").trim(),
        contactNumber: (lead.phone_number || "").trim(),
        companyName,
        additionalInfo: `Auto-captured from Smartlead category "${args.category}" via ${args.source} on ${now.toISOString().slice(0, 10)}`,
        pipelineAuto: true,
        pipelineLeadId: args.leadId,
        pipelineCampaignId: args.campaignId,
      },
      $set: {
        pipelineCategory: args.category,
        pipelineLastSyncAt: now,
      },
    },
    { upsert: true },
  );

  return { recorded: true, projectId: project.projectId, rowId };
}

export async function removePipelineLead(args: {
  leadId: number;
  campaignId: number;
  contactEmail?: string;
}): Promise<{ removed: number; projectId?: string }> {
  const project = await resolveProjectForCampaign(args.campaignId);
  if (!project) return { removed: 0 };

  await connectDB();
  const orClauses: Record<string, unknown>[] = [
    { pipelineLeadId: args.leadId, pipelineCampaignId: args.campaignId },
  ];
  const email = (args.contactEmail || "").trim().toLowerCase();
  if (email) {
    orClauses.push({ id: { $regex: "^pl-" }, contactEmail: email });
  }

  const res = await ClientDetail.deleteMany({
    projectId: project.projectId,
    meetingStatus: "pipeline",
    $or: orClauses,
  });
  return { removed: res.deletedCount || 0, projectId: project.projectId };
}

export function invalidatePipelineProjectCache() {
  projectCacheBuiltAt = 0;
  projectCacheById.clear();
}

const CLEVERTAP_ACTIVE_STATUSES = ["pipeline", "demoLinkShared", "signupInitiated"];

export async function dropoffPipelineAccount(args: {
  leadId: number;
  campaignId: number;
  category: string;
  source: "webhook" | "refresh" | "dashboard" | "backfill";
  campaignName?: string;
  lead?: {
    first_name?: string;
    last_name?: string;
    email?: string;
    company_name?: string;
    job_title?: string;
    phone_number?: string;
  } | null;
}): Promise<{ action: "converted" | "recorded" | "noop"; reason?: string; converted?: number; rowId?: string }> {
  let project = await resolveProjectForCampaign(args.campaignId);
  if (!project && args.campaignName) project = await resolveProjectByName(args.campaignName);
  if (!project) return { action: "noop", reason: "no-project" };
  if (!isClevertapC4sClient(project.clientName, project.projectId)) {
    return { action: "noop", reason: "not-clevertap" };
  }

  let email = (args.lead?.email || "").trim().toLowerCase();
  let first = args.lead?.first_name;
  let last = args.lead?.last_name;
  let company = args.lead?.company_name;
  let title = args.lead?.job_title;
  let phone = args.lead?.phone_number;
  if (!email) {
    await connectDB();
    const thread = await InboxThread.findOne({ threadKey: `${args.leadId}:${args.campaignId}` })
      .select("leadFirstName leadLastName leadEmail leadCompany leadTitle leadPhone")
      .lean<{ leadFirstName?: string; leadLastName?: string; leadEmail?: string; leadCompany?: string; leadTitle?: string; leadPhone?: string }>();
    email = (thread?.leadEmail || "").trim().toLowerCase();
    first = first || thread?.leadFirstName;
    last = last || thread?.leadLastName;
    company = company || thread?.leadCompany;
    title = title || thread?.leadTitle;
    phone = phone || thread?.leadPhone;
  }
  if (!email) return { action: "noop", reason: "missing-email" };

  const domain = domainOf(email);
  const companyName = deriveCompanyName({ providedCompany: company, email });
  const resolved = await resolveAccountAndLead({
    email,
    firstName: first,
    lastName: last,
    fullName: buildContactName(first, last, email),
    jobTitle: title,
    phone,
    companyName,
  });

  await connectDB();
  const now = new Date();
  const orAccount: Record<string, unknown>[] = [];
  if (resolved.accountId) orAccount.push({ accountId: resolved.accountId });
  if (domain) orAccount.push({ contactEmail: { $regex: `@${escapeRegex(domain)}$`, $options: "i" } });

  const res = await ClientDetail.updateMany(
    {
      projectId: project.projectId,
      meetingStatus: { $in: CLEVERTAP_ACTIVE_STATUSES },
      ...(orAccount.length ? { $or: orAccount } : {}),
    },
    {
      $set: { meetingStatus: "notInterested", pipelineCategory: args.category, pipelineLastSyncAt: now },
    },
  );
  const converted = res.modifiedCount || 0;
  if (converted > 0) return { action: "converted", converted };

  const year = now.getFullYear();
  const monthIndex = now.getMonth();
  const month = MONTH_NAMES[monthIndex];
  const yearMonth = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
  const contactName = buildContactName(first, last, email);
  const rowId = makePipelineRowId(args.leadId, args.campaignId, yearMonth);

  const existingRow = await ClientDetail
    .findOne({ projectId: project.projectId, id: rowId })
    .select("meetingId meetingStatus")
    .lean<{ meetingId?: string; meetingStatus?: string } | null>();
  if (existingRow?.meetingStatus === "signupCompleted") {
    return { action: "noop", reason: "account-won" };
  }
  const meetingId = (existingRow?.meetingId || "").trim() || await nextMeetingId(project.clientName);
  await ClientDetail.updateOne(
    { projectId: project.projectId, id: rowId },
    {
      $setOnInsert: {
        projectId: project.projectId,
        id: rowId,
        meetingId,
        accountId: resolved.accountId,
        leadId: resolved.leadId,
        clientName: project.clientName,
        month,
        year,
        geo: DEFAULT_GEO,
        salesRep: (await ownerOfProject(project.projectId).catch(() => null))?.name || salesRepForClient(project.clientName),
        contactEmail: email,
        contactName,
        contactTitle: (title || "").trim(),
        contactNumber: (phone || "").trim(),
        companyName,
        additionalInfo: `Auto drop-off from inbox "not interested" via ${args.source} on ${now.toISOString().slice(0, 10)}`,
        pipelineAuto: true,
        pipelineLeadId: args.leadId,
        pipelineCampaignId: args.campaignId,
      },
      $set: {
        meetingStatus: "notInterested",
        pipelineCategory: args.category,
        pipelineLastSyncAt: now,
      },
    },
    { upsert: true },
  );
  return { action: "recorded", rowId };
}

export async function syncPipelineForCategory(args: {
  leadId: number;
  campaignId: number;
  category: string;
  source: "webhook" | "refresh" | "dashboard" | "backfill";
  campaignName?: string;
  lead?: {
    first_name?: string;
    last_name?: string;
    email?: string;
    company_name?: string;
    job_title?: string;
    phone_number?: string;
  } | null;
}): Promise<{ action: "recorded" | "removed" | "noop"; reason?: string; rowId?: string; removed?: number }> {
  if (isTrackedPipelineCategory(args.category)) {
    let campaignName = (args.campaignName || "").trim();
    if (!campaignName) {
      await connectDB();
      const t = await InboxThread.findOne({ threadKey: `${args.leadId}:${args.campaignId}` }).select("campaignName").lean<{ campaignName?: string }>();
      campaignName = (t?.campaignName || "").trim();
    }
    if (args.lead?.email) {
      const r = await recordPipelineLead({
        leadId: args.leadId,
        campaignId: args.campaignId,
        category: args.category,
        source: args.source === "backfill" ? "refresh" : args.source,
        lead: args.lead,
        campaignName,
      });
      return { action: r.recorded ? "recorded" : "noop", reason: r.reason, rowId: r.rowId };
    }
    const e = await ensurePipelineCapture({ leadId: args.leadId, campaignId: args.campaignId, category: args.category, source: args.source });
    return { action: e.recorded ? "recorded" : "noop", reason: e.reason, rowId: e.rowId };
  }
  if (isNotInterestedCategory(args.category)) {
    const drop = await dropoffPipelineAccount({
      leadId: args.leadId,
      campaignId: args.campaignId,
      category: args.category,
      source: args.source,
      campaignName: args.campaignName,
      lead: args.lead,
    });
    if (drop.reason !== "not-clevertap") {
      return { action: drop.action === "noop" ? "noop" : "recorded", reason: drop.reason, rowId: drop.rowId };
    }
  }
  let contactEmail = (args.lead?.email || "").trim().toLowerCase();
  if (!contactEmail) {
    await connectDB();
    const threadKey = `${args.leadId}:${args.campaignId}`;
    const thread = await InboxThread.findOne({ threadKey })
      .select("leadEmail")
      .lean<{ leadEmail?: string }>();
    contactEmail = (thread?.leadEmail || "").trim().toLowerCase();
  }
  const removal = await removePipelineLead({
    leadId: args.leadId,
    campaignId: args.campaignId,
    contactEmail,
  });
  return { action: removal.removed > 0 ? "removed" : "noop", removed: removal.removed };
}

export async function ensurePipelineCapture(args: {
  leadId: number;
  campaignId: number;
  category: string;
  source: "webhook" | "refresh" | "dashboard" | "backfill";
}): Promise<{ recorded: boolean; reason?: string; projectId?: string; rowId?: string; email?: string }> {
  if (!isTrackedPipelineCategory(args.category)) {
    return { recorded: false, reason: "category-not-tracked" };
  }

  await connectDB();
  const threadKey = `${args.leadId}:${args.campaignId}`;
  const thread = await InboxThread.findOne({ threadKey })
    .select("leadFirstName leadLastName leadEmail leadCompany leadTitle leadPhone")
    .lean<{ leadFirstName?: string; leadLastName?: string; leadEmail?: string; leadCompany?: string; leadTitle?: string; leadPhone?: string }>();

  let lead = thread?.leadEmail
    ? {
        first_name: thread.leadFirstName,
        last_name: thread.leadLastName,
        email: thread.leadEmail,
        company_name: thread.leadCompany,
        job_title: thread.leadTitle,
        phone_number: thread.leadPhone,
      }
    : null;

  if (!lead) {
    const row = await fetchLeadInCampaign(String(args.campaignId), String(args.leadId)).catch(() => null);
    const r = (row?.lead || {}) as Record<string, unknown>;
    const email = String(r.email || "").trim();
    if (email) {
      lead = {
        first_name: String(r.first_name || ""),
        last_name: String(r.last_name || ""),
        email,
        company_name: String(r.company_name || ""),
        job_title: String(r.job_title || ""),
        phone_number: String(r.phone_number || ""),
      };
    }
  }

  if (!lead?.email) return { recorded: false, reason: "lead-not-found" };

  const result = await recordPipelineLead({
    leadId: args.leadId,
    campaignId: args.campaignId,
    category: args.category,
    source: args.source === "backfill" ? "refresh" : args.source,
    lead,
  });
  return { ...result, email: lead.email };
}
