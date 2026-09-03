import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { activeImpersonation } from "@/lib/tenancy";

// Everything that distinguishes an enterprise tenant from the agency side of the product.
//
// The agency flow answers "which client is this person allowed to see?". The enterprise
// flow answers "which company is this person part of?" — the person is not a viewer of
// someone else's data, they own it. Keeping that question in one place is what stops
// company scoping from being re-derived (and eventually got wrong) in each route.

export type AccountType = "agency" | "enterprise";
// An AE closes what an SDR books. They are not a smaller SDR: they carry no territory
// book of their own and never see the team, they see the meetings handed to them for the
// region their SDR put them on, and their job on those meetings is to write down what
// happened. So the role is a third one rather than a flag on "sdr".
export type EnterpriseRole = "ent_admin" | "sdr" | "ae";

/** Free/consumer mail domains are never a company identity. */
const PUBLIC_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "outlook.com", "hotmail.com",
  "live.com", "msn.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com",
  "zoho.com", "gmx.com", "mail.com", "yandex.com", "rediffmail.com",
]);

export function domainFromEmail(email: string): string {
  const at = String(email || "").trim().toLowerCase().split("@");
  return at.length === 2 ? at[1] : "";
}

export function isCompanyDomain(email: string): boolean {
  const d = domainFromEmail(email);
  return !!d && !PUBLIC_DOMAINS.has(d);
}

/**
 * Where a company's logo comes from.
 *
 * Resolved from the domain rather than uploaded, so a company gets its own branding the
 * moment it signs up with no extra step. Returns "" for a personal address — showing
 * Gmail's logo as somebody's company mark would be worse than showing a monogram, which
 * is what the UI falls back to.
 */
export function logoUrlForDomain(domain: string): string {
  const d = String(domain || "").trim().toLowerCase();
  if (!d || PUBLIC_DOMAINS.has(d)) return "";
  return `https://logo.clearbit.com/${encodeURIComponent(d)}`;
}

/**
 * What an enterprise workspace can open.
 *
 * Granted through accessTabs rather than by widening the agency role table: accessTabs
 * already overrides role everywhere, so an enterprise admin gets the full surface without
 * "pod" meaning something different on the agency side. The SDR set is narrower — they
 * work their own book, not the whole company's.
 */
/**
 * What the head of a company sees inside their own workspace.
 *
 * This was deliberately narrow — meetings, inbox, team — on the argument that handing a
 * customer our operating console was the wrong shape. That call has been reversed: the
 * head of sales runs the whole operation and wants the whole console, so they get it.
 *
 * Two are still withheld, and not by oversight. "organizations" is the platform's list of
 * other tenants. "access" edits tab grants through /api/access, which is not tenant-scoped
 * and offers the AGENCY's tab catalog — a company admin opening it would be looking at our
 * side of the product, not theirs. Every other tab here resolves to the company's own data
 * because the scoping does that work; these two would not.
 */
export const ENTERPRISE_ADMIN_TABS = [
  "dashboard", "master-meetings", "inbox", "campaigns", "templates", "accounts",
  "mailboxes", "reports", "onboarding", "dialer", "attendance", "leaderboard",
  "signatures", "members",
];

/**
 * An SDR sees their own book, not the whole team's — plus the people they put on it.
 *
 * "members" is here so an SDR can add an AE without going through the head of sales; the
 * page scopes itself to what the actor may administer, so an SDR opening it gets their own
 * AEs rather than the company roster.
 */
export const ENTERPRISE_SDR_TABS = [
  "dashboard", "master-meetings", "inbox", "members",
];

/**
 * An AE gets the meetings and nothing else.
 *
 * No inbox: they are not doing outreach. No members: they are not building a team. The
 * list they land on is already filtered to their region, so the tab set and the query
 * agree about how small their world is.
 */
export const ENTERPRISE_AE_TABS = [
  "dashboard", "master-meetings",
];

/**
 * Read a stored role back as one we know.
 *
 * Two places used to write `entRole === "ent_admin" ? "ent_admin" : "sdr"`, which was
 * fine while those were the only two and silently handed an AE the SDR's surface the
 * moment a third existed. Anything unrecognised falls back to the narrowest role rather
 * than the widest.
 */
export function asEnterpriseRole(role: string | undefined | null): EnterpriseRole {
  const r = String(role || "").trim();
  return r === "ent_admin" || r === "sdr" || r === "ae" ? r : "ae";
}

export function tabsForEnterpriseRole(role: EnterpriseRole): string[] {
  if (role === "ent_admin") return [...ENTERPRISE_ADMIN_TABS];
  if (role === "ae") return [...ENTERPRISE_AE_TABS];
  return [...ENTERPRISE_SDR_TABS];
}

/** Compare regions the way people type them: "APAC" and " apac " are one region. */
export function normalizeRegion(region: string): string {
  return String(region || "").trim().toLowerCase();
}

export function newCompanyId(): string {
  return `ent_${crypto.randomUUID().slice(0, 12)}`;
}

export type CompanyDoc = {
  companyId: string;
  name: string;
  domain?: string;
  logoUrl?: string;
  ownerEmail?: string;
  seats?: number;
};

/**
 * Create the company for a brand-new enterprise signup, or return the one that already
 * exists for this domain so colleagues who sign up separately land in the same tenant
 * instead of each creating a private copy of the company.
 */
export async function ensureCompanyFor(input: {
  email: string;
  companyName: string;
  createdBy?: string;
}): Promise<{ company: CompanyDoc; created: boolean }> {
  await connectDB();
  const email = String(input.email || "").trim().toLowerCase();
  const domain = domainFromEmail(email);
  const name = String(input.companyName || "").trim();

  if (domain && !PUBLIC_DOMAINS.has(domain)) {
    const existing = await EnterpriseCompany.findOne({ domain }).lean<CompanyDoc | null>();
    if (existing) return { company: existing, created: false };
  }

  const company = await EnterpriseCompany.create({
    companyId: newCompanyId(),
    name: name || domain || email,
    domain,
    logoUrl: logoUrlForDomain(domain),
    ownerEmail: email,
    createdBy: input.createdBy || email,
  });
  return { company: company.toObject() as CompanyDoc, created: true };
}

export async function companyById(companyId: string): Promise<CompanyDoc | null> {
  if (!companyId) return null;
  await connectDB();
  return EnterpriseCompany.findOne({ companyId }).lean<CompanyDoc | null>();
}

export type EnterpriseActor = {
  email: string;
  name: string;
  companyId: string;
  entRole: EnterpriseRole;
  company: CompanyDoc | null;
};

/**
 * Resolve the acting user as an enterprise member, or null if they are not one.
 *
 * A platform admin who has switched into a company is treated as its head, so the
 * workspace can be exercised in full rather than merely looked at — which is the point
 * of switching in to test it.
 */
export async function enterpriseActor(email: string): Promise<EnterpriseActor | null> {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return null;
  await connectDB();
  const u = await UserModel.findOne({ email: e })
    .select("email name accountType companyId entRole")
    .lean<{ email: string; name?: string; accountType?: string; companyId?: string; entRole?: string } | null>();
  if (!u) return null;

  if (u.accountType !== "enterprise" || !u.companyId) {
    const acting = await activeImpersonation(e);
    if (!acting) return null;
    return {
      email: u.email,
      name: u.name || "",
      companyId: acting.companyId,
      entRole: "ent_admin",
      company: await companyById(acting.companyId),
    };
  }

  return {
    email: u.email,
    name: u.name || "",
    companyId: u.companyId,
    entRole: (u.entRole as EnterpriseRole) || "sdr",
    company: await companyById(u.companyId),
  };
}

/** Only the sales/SDR head may invite, retarget or remove members. */
export async function canAdministerCompany(email: string): Promise<EnterpriseActor | null> {
  const actor = await enterpriseActor(email);
  return actor && actor.entRole === "ent_admin" ? actor : null;
}

/**
 * Who may add a person to this company, and in what capacity.
 *
 * The head of sales may add anyone. An SDR may add AEs — the people who work the meetings
 * they book — and nothing else: not another SDR, and certainly not another admin. Asking
 * the question with the target role in hand keeps that rule in one place instead of
 * leaving each route to remember it.
 */
export async function canInviteToCompany(
  email: string,
  targetRole: EnterpriseRole,
): Promise<EnterpriseActor | null> {
  const actor = await enterpriseActor(email);
  if (!actor) return null;
  if (actor.entRole === "ent_admin") return actor;
  if (actor.entRole === "sdr" && targetRole === "ae") return actor;
  return null;
}

/**
 * Give an SDR their own project row.
 *
 * Modelling a teammate as a project is what lets the enterprise side reuse the whole
 * client experience — the same table, the same sidebar, Meeting Details, Campaigns,
 * Inbox, Data Building and the rest — instead of a parallel set of screens that would
 * drift from it. The project simply belongs to a person rather than a client.
 */
export function sdrProjectId(companyId: string, email: string): string {
  const local = String(email || "").split("@")[0].replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  return `${companyId}__${local}`;
}

export async function ensureSdrProject(input: {
  companyId: string;
  email: string;
  name: string;
  region?: string;
  monthlyTarget?: number;
  weeklyTarget?: number;
}): Promise<string> {
  await connectDB();
  const id = sdrProjectId(input.companyId, input.email);
  await Project.updateOne(
    { id },
    {
      $set: {
        id,
        companyId: input.companyId,
        sdrEmail: input.email.toLowerCase(),
        clientName: input.name,
        clientId: input.region || "",
        assignedPod: "",
        assignedMembers: [input.name],
        monthlyTargetInternal: Number(input.monthlyTarget) || 0,
        monthlyTargetExternal: Number(input.monthlyTarget) || 0,
        weeklyTargetExternal: Number(input.weeklyTarget) || 0,
      },
    },
    { upsert: true },
  );
  return id;
}

export async function removeSdrProject(companyId: string, email: string): Promise<void> {
  await connectDB();
  await Project.deleteOne({ id: sdrProjectId(companyId, email) });
}

export type SdrRow = {
  email: string;
  name: string;
  region: string;
  monthlyTarget: number;
  weeklyTarget: number;
  entRole: EnterpriseRole;
  status: string;
  lastLoginAt: string | null;
};

/** Everyone in the company, admins included — the roster Team Projects is built from. */
export async function companyMembers(companyId: string): Promise<SdrRow[]> {
  if (!companyId) return [];
  await connectDB();
  const rows = await UserModel.find({ companyId, accountType: "enterprise" })
    .select("email name region monthlyTarget weeklyTarget entRole status lastLoginAt")
    .sort({ name: 1 })
    .lean<Array<{
      email: string; name?: string; region?: string; monthlyTarget?: number; weeklyTarget?: number;
      entRole?: string; status?: string; lastLoginAt?: Date;
    }>>();
  return rows.map((r) => ({
    email: r.email,
    name: r.name || r.email.split("@")[0],
    region: r.region || "",
    monthlyTarget: Number(r.monthlyTarget) || 0,
    weeklyTarget: Number(r.weeklyTarget) || 0,
    entRole: (r.entRole as EnterpriseRole) || "sdr",
    status: r.status || "approved",
    lastLoginAt: r.lastLoginAt ? new Date(r.lastLoginAt).toISOString() : null,
  }));
}
