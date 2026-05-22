import { connectDB } from "@/lib/mongodb";
import Account from "@/lib/models/account";
import Lead from "@/lib/models/lead";

const ID_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "yahoo.co.uk",
  "outlook.com", "hotmail.com", "live.com", "msn.com",
  "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com",
]);

function randomSuffix(len: number): string {
  let out = "";
  for (let i = 0; i < len; i++) out += ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)];
  return out;
}

function titleCase(s: string): string {
  return (s || "")
    .replace(/[-_]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function emailDomain(email: string): string {
  const at = (email || "").indexOf("@");
  if (at < 0) return "";
  return email.slice(at + 1).toLowerCase().trim();
}

function deriveCompanyFromDomain(domain: string): string {
  if (!domain || FREE_EMAIL_DOMAINS.has(domain)) return "";
  return titleCase(domain.split(".")[0] || "");
}

export function normalizeDomain(domain: string): string {
  return (domain || "")
    .toLowerCase()
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0];
}

export function normalizeCompany(name: string): string {
  return (name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

async function uniqueAccountId(): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const candidate = `ACC-${randomSuffix(5)}`;
    const exists = await Account.exists({ accountId: candidate });
    if (!exists) return candidate;
  }
  return `ACC-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

async function uniqueLeadId(): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const candidate = `LD-${randomSuffix(6)}`;
    const exists = await Lead.exists({ leadId: candidate });
    if (!exists) return candidate;
  }
  return `LD-${Date.now().toString(36).toUpperCase().slice(-7)}`;
}

export type AccountResolveInput = {
  email?: string;
  domain?: string;
  companyName?: string;
  companyLinkedinUrl?: string;
};

export type ResolvedAccount = {
  accountId: string;
  domain: string;
  companyName: string;
  companyLinkedinUrl: string;
  created: boolean;
};

export async function resolveOrCreateAccount(input: AccountResolveInput): Promise<ResolvedAccount | null> {
  await connectDB();
  const rawDomain = normalizeDomain(input.domain || emailDomain(input.email || ""));
  const providedCompany = (input.companyName || "").trim();
  const isFree = !!rawDomain && FREE_EMAIL_DOMAINS.has(rawDomain);
  const usableDomain = isFree ? "" : rawDomain;
  const companyKey = normalizeCompany(providedCompany);

  // No useful identifier — can't create or resolve a real account.
  if (!usableDomain && !companyKey) return null;

  let existing = null;
  if (usableDomain) {
    existing = await Account.findOne({ domain: usableDomain }).lean<{ accountId: string; domain: string; companyName: string; companyLinkedinUrl: string }>();
  }
  if (!existing && companyKey) {
    const candidates = await Account.find({ companyName: { $regex: new RegExp(`^${providedCompany.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") } })
      .limit(5)
      .lean<{ accountId: string; domain: string; companyName: string; companyLinkedinUrl: string }[]>();
    existing = candidates.find((c) => normalizeCompany(c.companyName) === companyKey) || null;
  }

  if (existing) {
    const update: Record<string, string> = {};
    if (!existing.domain && usableDomain) update.domain = usableDomain;
    if (!existing.companyName && providedCompany) update.companyName = providedCompany;
    if (!existing.companyLinkedinUrl && input.companyLinkedinUrl) update.companyLinkedinUrl = input.companyLinkedinUrl;
    if (Object.keys(update).length > 0) {
      await Account.updateOne({ accountId: existing.accountId }, { $set: update });
    }
    return {
      accountId: existing.accountId,
      domain: update.domain || existing.domain || "",
      companyName: update.companyName || existing.companyName || "",
      companyLinkedinUrl: update.companyLinkedinUrl || existing.companyLinkedinUrl || "",
      created: false,
    };
  }

  const accountId = await uniqueAccountId();
  const companyName = providedCompany || deriveCompanyFromDomain(usableDomain);
  await Account.create({
    accountId,
    domain: usableDomain,
    companyName,
    companyLinkedinUrl: input.companyLinkedinUrl || "",
  });
  return {
    accountId,
    domain: usableDomain,
    companyName,
    companyLinkedinUrl: input.companyLinkedinUrl || "",
    created: true,
  };
}

export type LeadResolveInput = {
  email?: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  jobTitle?: string;
  phone?: string;
  linkedinUrl?: string;
  accountId?: string;
  domain?: string;
};

export type ResolvedLead = {
  leadId: string;
  email: string;
  fullName: string;
  jobTitle: string;
  linkedinUrl: string;
  accountId: string;
  created: boolean;
};

export async function resolveOrCreateLead(input: LeadResolveInput): Promise<ResolvedLead | null> {
  await connectDB();
  const email = (input.email || "").trim().toLowerCase();
  if (!email) return null;

  const fullName = (input.fullName || "").trim()
    || [input.firstName, input.lastName].filter(Boolean).join(" ").trim()
    || titleCase(email.split("@")[0].replace(/\./g, " "));

  const existing = await Lead.findOne({ email }).lean<{
    leadId: string; email: string; fullName: string; firstName: string; lastName: string;
    jobTitle: string; linkedinUrl: string; accountId: string; phone: string; domain: string;
  }>();

  if (existing) {
    const update: Record<string, string> = {};
    if (!existing.fullName && fullName) update.fullName = fullName;
    if (!existing.firstName && input.firstName) update.firstName = input.firstName;
    if (!existing.lastName && input.lastName) update.lastName = input.lastName;
    if (!existing.jobTitle && input.jobTitle) update.jobTitle = input.jobTitle;
    if (!existing.linkedinUrl && input.linkedinUrl) update.linkedinUrl = input.linkedinUrl;
    if (!existing.accountId && input.accountId) update.accountId = input.accountId;
    if (!existing.phone && input.phone) update.phone = input.phone;
    if (!existing.domain) update.domain = emailDomain(email);
    if (Object.keys(update).length > 0) {
      await Lead.updateOne({ leadId: existing.leadId }, { $set: update });
    }
    return {
      leadId: existing.leadId,
      email: existing.email,
      fullName: update.fullName || existing.fullName || fullName,
      jobTitle: update.jobTitle || existing.jobTitle || "",
      linkedinUrl: update.linkedinUrl || existing.linkedinUrl || "",
      accountId: update.accountId || existing.accountId || "",
      created: false,
    };
  }

  const leadId = await uniqueLeadId();
  await Lead.create({
    leadId,
    email,
    firstName: (input.firstName || "").trim(),
    lastName: (input.lastName || "").trim(),
    fullName,
    jobTitle: (input.jobTitle || "").trim(),
    phone: (input.phone || "").trim(),
    linkedinUrl: (input.linkedinUrl || "").trim(),
    accountId: input.accountId || "",
    domain: emailDomain(email),
  });
  return {
    leadId,
    email,
    fullName,
    jobTitle: input.jobTitle || "",
    linkedinUrl: input.linkedinUrl || "",
    accountId: input.accountId || "",
    created: true,
  };
}

export async function resolveAccountAndLead(input: {
  email?: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  jobTitle?: string;
  phone?: string;
  linkedinUrl?: string;
  companyName?: string;
  companyLinkedinUrl?: string;
  domain?: string;
}): Promise<{ accountId: string; leadId: string }> {
  const account = await resolveOrCreateAccount({
    email: input.email,
    domain: input.domain,
    companyName: input.companyName,
    companyLinkedinUrl: input.companyLinkedinUrl,
  });
  const lead = await resolveOrCreateLead({
    email: input.email,
    firstName: input.firstName,
    lastName: input.lastName,
    fullName: input.fullName,
    jobTitle: input.jobTitle,
    phone: input.phone,
    linkedinUrl: input.linkedinUrl,
    accountId: account?.accountId,
    domain: input.domain,
  });
  return {
    accountId: account?.accountId || "",
    leadId: lead?.leadId || "",
  };
}
