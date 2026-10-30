import crypto from "crypto";
import { connectDB } from "@/lib/mongodb";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { activeImpersonation } from "@/lib/tenancy";


export type AccountType = "agency" | "enterprise";
export type EnterpriseRole = "ent_admin" | "sdr" | "ae";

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

export function logoUrlForDomain(domain: string): string {
  const d = String(domain || "").trim().toLowerCase();
  if (!d || PUBLIC_DOMAINS.has(d)) return "";
  return `https://logo.clearbit.com/${encodeURIComponent(d)}`;
}

export const ENTERPRISE_ADMIN_TABS = [
  "dashboard", "master-meetings", "inbox", "campaigns", "templates", "accounts",
  "mailboxes", "reports", "onboarding", "dialer", "attendance", "leaderboard",
  "signatures", "members",
];

export const ENTERPRISE_SDR_TABS = [
  "dashboard", "master-meetings", "inbox", "members",
];

export const ENTERPRISE_AE_TABS = [
  "dashboard", "master-meetings",
];

export function asEnterpriseRole(role: string | undefined | null): EnterpriseRole {
  const r = String(role || "").trim();
  return r === "ent_admin" || r === "sdr" || r === "ae" ? r : "ae";
}

export function tabsForEnterpriseRole(role: EnterpriseRole): string[] {
  if (role === "ent_admin") return [...ENTERPRISE_ADMIN_TABS];
  if (role === "ae") return [...ENTERPRISE_AE_TABS];
  return [...ENTERPRISE_SDR_TABS];
}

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
  impersonating?: boolean;
  viewedEmail?: string;
};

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
    const pick = (q: Record<string, unknown>) => UserModel.findOne({ accountType: "enterprise", companyId: acting.companyId, ...q }).select("email name").lean<{ email?: string; name?: string } | null>();
    const viewed = (acting.as ? await pick({ email: acting.as.toLowerCase() }) : null) || (acting.role === "ent_admin" ? await pick({ entRole: "ent_admin" }) : null);
    return {
      email: (viewed?.email || u.email).toLowerCase(),
      name: viewed?.name || viewed?.email || u.name || "",
      companyId: acting.companyId,
      entRole: acting.role,
      company: await companyById(acting.companyId),
      impersonating: true,
      viewedEmail: (viewed?.email || "").toLowerCase(),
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

export async function canAdministerCompany(email: string): Promise<EnterpriseActor | null> {
  const actor = await enterpriseActor(email);
  return actor && actor.entRole === "ent_admin" ? actor : null;
}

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

export function poolProjectId(companyId: string): string {
  return `${companyId}__pool`;
}

export async function ensurePoolProject(companyId: string): Promise<string> {
  await connectDB();
  const id = poolProjectId(companyId);
  await Project.updateOne(
    { id },
    { $setOnInsert: { id, companyId, sdrEmail: "", clientName: "Company pool", clientId: "", assignedPod: "", assignedMembers: [], monthlyTargetInternal: 0, monthlyTargetExternal: 0, weeklyTargetExternal: 0 } },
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

export async function enterpriseCanEditFormat(email: string, projectId: string): Promise<boolean> {
  const actor = await enterpriseActor(email);
  if (!actor || !["ent_admin", "sdr", "ae"].includes(actor.entRole)) return false;
  await connectDB();
  const p = await Project.findOne({ id: projectId }).select("companyId").lean<{ companyId?: string } | null>();
  return !!p && p.companyId === actor.companyId;
}
