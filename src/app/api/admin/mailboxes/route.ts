import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import type { SmartleadEmailAccount } from "@/lib/smartlead";
import { fetchCampaign, fetchCampaignEmailAccounts, fetchAllEmailAccounts } from "@/lib/smartlead";
import { resolveClientCampaignIds } from "@/lib/templates-sync";
import { getCachedResponse } from "@/lib/route-cache";

export const maxDuration = 60;

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

function domainOf(email: string): string {
  const at = email.indexOf("@");
  if (at < 0) return "";
  return email.slice(at + 1).toLowerCase().trim();
}

function serverOf(host: string | undefined): string {
  const h = (host || "").trim().toLowerCase();
  return h || "—";
}

type MailboxIssue = { code: string; label: string; severity: "error" | "warn" | "ban"; detail?: string };

type BanInfo = { banned: boolean; provider: "google" | "microsoft" | "other" | null; reason: string };

const GOOGLE_HOST_HINTS = ["gmail", "google", "googlemail", "gws", "workspace"];
const MICROSOFT_HOST_HINTS = ["outlook", "office365", "office", "microsoft", "hotmail", "live.com"];
const BAN_PATTERNS: { re: RegExp; provider: "google" | "microsoft" | "other"; reason: string }[] = [
  { re: /5\.7\.[0-9]+|account.*(disabled|suspend|terminat|block|banned)/i, provider: "google", reason: "Account disabled / suspended" },
  { re: /web\s*login\s*required|less\s*secure|application-specific\s*password/i, provider: "google", reason: "Google requires web login / app password" },
  { re: /534[\s-]5\.7\.9|534[\s-]5\.7\.14/i, provider: "google", reason: "Google blocked sign-in (5.7.9/5.7.14)" },
  { re: /535[\s-]5\.7\.8|535[\s-]5\.7\.3|invalid credentials|authentication\s*fail/i, provider: "other", reason: "Authentication failed" },
  { re: /unusual\s*activity|sign[- ]?in.*block|security\s*alert/i, provider: "google", reason: "Suspicious activity block" },
  { re: /mailbox.*(full|over\s*quota)|quota\s*exceeded/i, provider: "other", reason: "Mailbox over quota" },
];

function classifyProvider(host: string): "google" | "microsoft" | "other" {
  const h = (host || "").toLowerCase();
  if (GOOGLE_HOST_HINTS.some((t) => h.includes(t))) return "google";
  if (MICROSOFT_HOST_HINTS.some((t) => h.includes(t))) return "microsoft";
  return "other";
}

function detectBan(a: SmartleadEmailAccount): BanInfo {
  const providerHint = classifyProvider(a.smtp_host || a.from_email || "");
  const issueRaw = (a.mailbox_issue || "").toString().trim();
  const statusRaw = (a.status || "").toString().trim().toLowerCase();
  const wStatusRaw = (a.warmup_details?.status || "").toString().trim().toLowerCase();

  if (a.is_banned === true) return { banned: true, provider: providerHint, reason: issueRaw || "Smartlead flagged as banned" };
  if (a.is_blocked === true) return { banned: true, provider: providerHint, reason: issueRaw || "Smartlead flagged as blocked" };
  if (["banned", "blocked", "suspended", "failed", "rejected"].includes(statusRaw)) {
    return { banned: true, provider: providerHint, reason: issueRaw || `Status: ${statusRaw}` };
  }
  if (["banned", "blocked", "failed", "rejected", "error"].includes(wStatusRaw)) {
    return { banned: true, provider: providerHint, reason: issueRaw || `Warmup ${wStatusRaw}` };
  }
  if (issueRaw) {
    return { banned: true, provider: providerHint, reason: `Mailbox issue: ${issueRaw}` };
  }
  const combined = `${a.smtp_failure_reason || ""} ${a.imap_failure_reason || ""}`.trim();
  if (combined) {
    for (const p of BAN_PATTERNS) {
      if (p.re.test(combined)) {
        return { banned: true, provider: p.provider === "other" ? providerHint : p.provider, reason: p.reason };
      }
    }
  }
  return { banned: false, provider: null, reason: "" };
}

type WarmupInfo = {
  status: string;
  dailySent: number;
  totalSent: number;
  totalSpam: number;
  reputation: string;
  targetPerDay: number;
  dailyRampup: number;
  startDate: string | null;
  daysActive: number | null;
  estimatedCompletion: string | null;
  daysRemaining: number | null;
  progressPct: number;
  isComplete: boolean;
};

type ProjectRef = { projectId: string; clientName: string };

type MailboxRow = {
  id: number | string;
  fromName: string;
  fromEmail: string;
  username: string;
  domain: string;
  smtpHost: string;
  dailySent: number;
  dailyLimit: number;
  smtpOk: boolean;
  imapOk: boolean;
  warmupStatus: string;
  warmupDailySent: number;
  warmupTotalSent: number;
  warmup: WarmupInfo;
  ban: BanInfo;
  issues: MailboxIssue[];
  projects: ProjectRef[];
  campaigns: { id: number; name: string; status: string }[];
};

const WARMUP_TARGET_DEFAULT = 40;
const WARMUP_RAMP_DEFAULT = 3;

function parseDate(v: string | null | undefined): Date | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t) : null;
}

function buildWarmup(a: SmartleadEmailAccount): WarmupInfo {
  const w = a.warmup_details || {};
  const statusRaw = (w.status || "").toString();
  const status = statusRaw.toLowerCase();
  const targetPerDay = Number(a.total_warmup_per_day || 0) || WARMUP_TARGET_DEFAULT;
  const dailyRampup = Number(a.daily_rampup || 0) || WARMUP_RAMP_DEFAULT;
  const startRaw = w.start_date || w.created_at || a.created_at || null;
  const start = parseDate(startRaw);
  const now = new Date();
  const dailySent = Number(w.daily_sent_count || 0);
  const totalSent = Number(w.total_sent_count || 0);
  const totalSpam = Number(w.total_spam_count || 0);
  const reputation = w.warmup_reputation != null ? String(w.warmup_reputation) : "";

  let daysActive: number | null = null;
  if (start) daysActive = Math.max(0, Math.floor((now.getTime() - start.getTime()) / 86400000));

  let daysToTarget: number | null = null;
  if (dailyRampup > 0 && targetPerDay > 0) daysToTarget = Math.ceil(targetPerDay / dailyRampup);

  let estimatedCompletion: string | null = null;
  let daysRemaining: number | null = null;
  let progressPct = 0;
  const isComplete = status === "completed" || status === "complete";

  if (start && daysToTarget != null) {
    const end = new Date(start.getTime() + daysToTarget * 86400000);
    estimatedCompletion = end.toISOString();
    daysRemaining = Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86400000));
    if (daysActive != null) {
      progressPct = Math.max(0, Math.min(100, Math.round((daysActive / daysToTarget) * 100)));
    }
  }
  if (isComplete) { progressPct = 100; daysRemaining = 0; }

  return {
    status: statusRaw,
    dailySent,
    totalSent,
    totalSpam,
    reputation,
    targetPerDay,
    dailyRampup,
    startDate: start ? start.toISOString() : null,
    daysActive,
    estimatedCompletion,
    daysRemaining,
    progressPct,
    isComplete,
  };
}

function buildIssues(a: SmartleadEmailAccount, w: WarmupInfo, ban: BanInfo): MailboxIssue[] {
  const issues: MailboxIssue[] = [];
  if (ban.banned) {
    const providerLabel = ban.provider === "google" ? "Google" : ban.provider === "microsoft" ? "Microsoft" : "Provider";
    issues.push({ code: "banned", label: `Banned by ${providerLabel}`, severity: "ban", detail: ban.reason });
  }
  if (!a.is_smtp_success) issues.push({ code: "smtp", label: "SMTP failing", severity: "error", detail: a.smtp_failure_reason });
  if (!a.is_imap_success) issues.push({ code: "imap", label: "IMAP failing", severity: "error", detail: a.imap_failure_reason });
  const s = w.status.toLowerCase();
  if (s === "paused" || s === "disabled" || s === "off") issues.push({ code: "warmup_paused", label: `Warmup ${s}`, severity: "warn" });
  const repNum = Number(w.reputation);
  if (Number.isFinite(repNum) && repNum > 0 && repNum < 80) issues.push({ code: "warmup_reputation", label: `Low warmup reputation (${repNum}%)`, severity: "warn" });
  if (w.totalSpam > 0 && w.totalSent > 0) {
    const spamPct = (w.totalSpam / w.totalSent) * 100;
    if (spamPct >= 5) issues.push({ code: "warmup_spam", label: `Warmup spam rate ${spamPct.toFixed(1)}%`, severity: "warn" });
  }
  return issues;
}

type AdminMailboxesPayload = {
  configured: boolean;
  reason?: string;
  mailboxes: MailboxRow[];
  projects: ProjectRef[];
  totals: {
    mailboxes: number; domains: number; servers: number;
    healthy: number; issues: number; attention: number;
    warmupActive: number; warmupComplete: number;
    banned: number; bannedGoogle: number; bannedMicrosoft: number;
    dailyCapacity: number; dailySent: number; projects: number;
  };
};

const EMPTY_PAYLOAD: AdminMailboxesPayload = {
  configured: true,
  mailboxes: [],
  projects: [],
  totals: { mailboxes: 0, domains: 0, servers: 0, healthy: 0, issues: 0, attention: 0, warmupActive: 0, warmupComplete: 0, banned: 0, bannedGoogle: 0, bannedMicrosoft: 0, dailyCapacity: 0, dailySent: 0, projects: 0 },
};

async function composeAdminMailboxes(): Promise<AdminMailboxesPayload> {
  await connectDB();
  const projects = await Project
    .find({})
    .select("id clientName smartleadCampaignIds")
    .lean<{ id: string; clientName?: string; smartleadCampaignIds?: string[] }[]>();

  type Acc = { project: ProjectRef; campaignId: number; accounts: SmartleadEmailAccount[] };

  const projectRefs: ProjectRef[] = projects.map((p) => ({ projectId: p.id, clientName: p.clientName || p.id }));
  const idsPerProject = await Promise.all(projects.map((p) => resolveClientCampaignIds(p.id).catch(() => [] as number[])));

  const allCampaignIds = new Set<number>();
  const work: Promise<Acc | null>[] = [];
  for (let i = 0; i < projects.length; i++) {
    const projectRef = projectRefs[i];
    for (const id of idsPerProject[i]) {
      allCampaignIds.add(id);
      work.push(
        fetchCampaignEmailAccounts(String(id))
          .then((accounts) => ({ project: projectRef, campaignId: id, accounts }))
          .catch(() => null)
      );
    }
  }

  const [results, globalAccounts, campaignMetaEntries] = await Promise.all([
    Promise.all(work).then((arr) => arr.filter((x): x is Acc => !!x)),
    fetchAllEmailAccounts().catch(() => [] as SmartleadEmailAccount[]),
    Promise.all(Array.from(allCampaignIds).map(async (id) => {
      try {
        const c = await fetchCampaign(String(id));
        return [id, { id, name: c.name || `Campaign ${id}`, status: (c.status || "unknown").toString().toLowerCase() }] as const;
      } catch {
        return [id, { id, name: `Campaign ${id}`, status: "unknown" }] as const;
      }
    })),
  ]);

  const campaignMeta = new Map<number, { id: number; name: string; status: string }>(campaignMetaEntries);

  const globalByEmail = new Map<string, SmartleadEmailAccount>();
  for (const g of globalAccounts) {
    const e = (g.from_email || g.username || "").toLowerCase().trim();
    if (e) globalByEmail.set(e, g);
  }
  function mergeAccount(a: SmartleadEmailAccount): SmartleadEmailAccount {
    const e = (a.from_email || a.username || "").toLowerCase().trim();
    const g = e ? globalByEmail.get(e) : undefined;
    if (!g) return a;
    return {
      ...g,
      ...a,
      mailbox_issue: a.mailbox_issue ?? g.mailbox_issue,
      is_blocked: a.is_blocked ?? g.is_blocked,
      is_banned: a.is_banned ?? g.is_banned,
      status: a.status ?? g.status,
      smtp_failure_reason: a.smtp_failure_reason || g.smtp_failure_reason,
      imap_failure_reason: a.imap_failure_reason || g.imap_failure_reason,
      total_warmup_per_day: a.total_warmup_per_day ?? g.total_warmup_per_day,
      daily_rampup: a.daily_rampup ?? g.daily_rampup,
      created_at: a.created_at || g.created_at,
      warmup_details: { ...(g.warmup_details || {}), ...(a.warmup_details || {}) },
    };
  }

  const mailboxes = new Map<string, MailboxRow>();
  for (const { project, campaignId, accounts } of results) {
    for (const raw of accounts) {
      const a = mergeAccount(raw);
      const fromEmail = (a.from_email || a.username || "").toLowerCase().trim();
      if (!fromEmail) continue;
      let row = mailboxes.get(fromEmail);
      if (!row) {
        const w = buildWarmup(a);
        const ban = detectBan(a);
        const issues = buildIssues(a, w, ban);
        row = {
          id: a.id ?? fromEmail,
          fromName: (a.from_name || "").trim(),
          fromEmail,
          username: (a.username || fromEmail).trim(),
          domain: domainOf(fromEmail),
          smtpHost: serverOf(a.smtp_host),
          dailySent: Number(a.daily_sent_count || 0),
          dailyLimit: Number(a.message_per_day || 0),
          smtpOk: !!a.is_smtp_success,
          imapOk: !!a.is_imap_success,
          warmupStatus: w.status,
          warmupDailySent: w.dailySent,
          warmupTotalSent: w.totalSent,
          warmup: w,
          ban,
          issues,
          projects: [],
          campaigns: [],
        };
        mailboxes.set(fromEmail, row);
      }
      if (!row.projects.some((p) => p.projectId === project.projectId)) row.projects.push(project);
      const camp = campaignMeta.get(campaignId);
      if (camp && !row.campaigns.some((c) => c.id === camp.id)) row.campaigns.push(camp);
      row.dailySent = Math.max(row.dailySent, Number(a.daily_sent_count || 0));
    }
  }

  const mailboxList = Array.from(mailboxes.values()).sort((a, b) => {
    const aBan = a.ban.banned ? 0 : 1;
    const bBan = b.ban.banned ? 0 : 1;
    if (aBan !== bBan) return aBan - bBan;
    const aAtt = a.issues.length > 0 ? 0 : 1;
    const bAtt = b.issues.length > 0 ? 0 : 1;
    if (aAtt !== bAtt) return aAtt - bAtt;
    return a.fromEmail.localeCompare(b.fromEmail);
  });

  const healthyCount = mailboxList.filter((m) => m.smtpOk && m.imapOk).length;
  const issuesCount = mailboxList.length - healthyCount;
  const attentionCount = mailboxList.filter((m) => m.issues.length > 0).length;
  const warmupActive = mailboxList.filter((m) => !m.warmup.isComplete && m.warmup.status && !["disabled", "off"].includes(m.warmup.status.toLowerCase())).length;
  const warmupComplete = mailboxList.filter((m) => m.warmup.isComplete).length;
  const bannedCount = mailboxList.filter((m) => m.ban.banned).length;
  const bannedGoogle = mailboxList.filter((m) => m.ban.banned && m.ban.provider === "google").length;
  const bannedMicrosoft = mailboxList.filter((m) => m.ban.banned && m.ban.provider === "microsoft").length;
  const domainsCount = new Set(mailboxList.map((m) => m.domain || "—")).size;
  const serversCount = new Set(mailboxList.map((m) => m.smtpHost).filter((s) => s && s !== "—")).size;

  const totals = {
    mailboxes: mailboxList.length,
    domains: domainsCount,
    servers: serversCount,
    healthy: healthyCount,
    issues: issuesCount,
    attention: attentionCount,
    warmupActive,
    warmupComplete,
    banned: bannedCount,
    bannedGoogle,
    bannedMicrosoft,
    dailyCapacity: mailboxList.reduce((a, m) => a + m.dailyLimit, 0),
    dailySent: mailboxList.reduce((a, m) => a + m.dailySent, 0),
    projects: projects.length,
  };

  return {
    configured: true,
    mailboxes: mailboxList,
    projects: projectRefs,
    totals,
  };
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!process.env.SMARTLEAD_API_KEY) {
    return NextResponse.json({
      ...EMPTY_PAYLOAD,
      configured: false,
      reason: "no-key",
    }, { status: 503 });
  }

  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  if (refresh) {
    const data = await composeAdminMailboxes();
    return NextResponse.json({ ...data, warming: false, fetchedAt: new Date().toISOString() });
  }

  const cached = await getCachedResponse<AdminMailboxesPayload>("route:admin-mailboxes", {
    ttlMs: 3 * 60_000,
    staleMs: 24 * 60 * 60_000,
    deadlineMs: 2500,
    coldFallback: EMPTY_PAYLOAD,
    compute: composeAdminMailboxes,
  });

  return NextResponse.json({
    ...cached.data,
    warming: cached.warming,
    fetchedAt: cached.fetchedAt,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
