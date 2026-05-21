import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import type { SmartleadEmailAccount } from "@/lib/smartlead";
import { fetchCampaign, fetchCampaignEmailAccounts, fetchAllEmailAccounts } from "@/lib/smartlead";
import { getCachedResponse } from "@/lib/route-cache";
import { resolveClientCampaignIds } from "@/lib/templates-sync";

export const maxDuration = 60;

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
  if (start) {
    daysActive = Math.max(0, Math.floor((now.getTime() - start.getTime()) / 86400000));
  }

  let daysToTarget: number | null = null;
  if (dailyRampup > 0 && targetPerDay > 0) {
    daysToTarget = Math.ceil(targetPerDay / dailyRampup);
  }

  let estimatedCompletion: string | null = null;
  let daysRemaining: number | null = null;
  let progressPct = 0;
  const isComplete = status === "completed" || status === "complete";

  if (start && daysToTarget != null) {
    const end = new Date(start.getTime() + daysToTarget * 86400000);
    estimatedCompletion = end.toISOString();
    const remainMs = end.getTime() - now.getTime();
    daysRemaining = Math.max(0, Math.ceil(remainMs / 86400000));
    if (daysActive != null) {
      progressPct = Math.max(0, Math.min(100, Math.round((daysActive / daysToTarget) * 100)));
    }
  }
  if (isComplete) {
    progressPct = 100;
    daysRemaining = 0;
  }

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

function buildIssues(a: SmartleadEmailAccount, warmup: WarmupInfo, ban: BanInfo): MailboxIssue[] {
  const issues: MailboxIssue[] = [];
  if (ban.banned) {
    const providerLabel = ban.provider === "google" ? "Google" : ban.provider === "microsoft" ? "Microsoft" : "Provider";
    issues.push({ code: "banned", label: `Banned by ${providerLabel}`, severity: "ban", detail: ban.reason });
  }
  if (!a.is_smtp_success) {
    issues.push({ code: "smtp", label: "SMTP failing", severity: "error", detail: a.smtp_failure_reason });
  }
  if (!a.is_imap_success) {
    issues.push({ code: "imap", label: "IMAP failing", severity: "error", detail: a.imap_failure_reason });
  }
  const s = warmup.status.toLowerCase();
  if (s === "paused" || s === "disabled" || s === "off") {
    issues.push({ code: "warmup_paused", label: `Warmup ${s}`, severity: "warn" });
  }
  const repNum = Number(warmup.reputation);
  if (Number.isFinite(repNum) && repNum > 0 && repNum < 80) {
    issues.push({ code: "warmup_reputation", label: `Low warmup reputation (${repNum}%)`, severity: "warn" });
  }
  if (warmup.totalSpam > 0 && warmup.totalSent > 0) {
    const spamPct = (warmup.totalSpam / warmup.totalSent) * 100;
    if (spamPct >= 5) {
      issues.push({ code: "warmup_spam", label: `Warmup spam rate ${spamPct.toFixed(1)}%`, severity: "warn" });
    }
  }
  return issues;
}

type PortalMailboxesPayload = {
  configured: boolean;
  reason?: string;
  mailboxes: MailboxRow[];
  domains: ReturnType<typeof Array.from>[number] extends never ? never : Array<{ domain: string; mailboxCount: number; dailyCapacity: number; dailySent: number; servers: string[]; healthy: number; issues: number }>;
  servers: Array<{ server: string; mailboxCount: number; dailyCapacity: number; dailySent: number; domains: string[]; healthy: number; issues: number }>;
  campaigns: { id: number; name: string; status: string }[];
  totals: {
    mailboxes: number; domains: number; servers: number;
    healthy: number; issues: number; attention: number;
    warmupActive: number; warmupComplete: number;
    banned: number; bannedGoogle: number; bannedMicrosoft: number;
    dailyCapacity: number; dailySent: number;
  };
};

const EMPTY_PORTAL_PAYLOAD: PortalMailboxesPayload = {
  configured: true,
  mailboxes: [],
  domains: [],
  servers: [],
  campaigns: [],
  totals: { mailboxes: 0, domains: 0, servers: 0, healthy: 0, issues: 0, attention: 0, warmupActive: 0, warmupComplete: 0, banned: 0, bannedGoogle: 0, bannedMicrosoft: 0, dailyCapacity: 0, dailySent: 0 },
};

async function composePortalMailboxes(projectId: string): Promise<PortalMailboxesPayload> {
  await connectDB();
  const campaignIds = await resolveClientCampaignIds(projectId);
  if (campaignIds.length === 0) return { ...EMPTY_PORTAL_PAYLOAD };

  const [accountsByCampaign, globalAccounts, campaignMetaEntries] = await Promise.all([
    Promise.all(campaignIds.map(async (id) => {
      const accounts = await fetchCampaignEmailAccounts(String(id)).catch(() => [] as SmartleadEmailAccount[]);
      return { campaignId: id, accounts };
    })),
    fetchAllEmailAccounts().catch(() => [] as SmartleadEmailAccount[]),
    Promise.all(campaignIds.map(async (id) => {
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
  for (const { campaignId, accounts } of accountsByCampaign) {
    for (const raw of accounts) {
      const a = mergeAccount(raw);
      const fromEmail = (a.from_email || a.username || "").toLowerCase().trim();
      if (!fromEmail) continue;
      const key = fromEmail;
      let row = mailboxes.get(key);
      if (!row) {
        const warmup = buildWarmup(a);
        const ban = detectBan(a);
        const issues = buildIssues(a, warmup, ban);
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
          warmupStatus: warmup.status,
          warmupDailySent: warmup.dailySent,
          warmupTotalSent: warmup.totalSent,
          warmup,
          ban,
          issues,
          campaigns: [],
        };
        mailboxes.set(key, row);
      }
      const camp = campaignMeta.get(campaignId);
      if (camp && !row.campaigns.some((c) => c.id === camp.id)) row.campaigns.push(camp);
      row.dailySent = Math.max(row.dailySent, Number(a.daily_sent_count || 0));
    }
  }

  const mailboxList = Array.from(mailboxes.values()).sort((a, b) => a.fromEmail.localeCompare(b.fromEmail));

  const domainAgg = new Map<string, { domain: string; mailboxCount: number; dailyCapacity: number; dailySent: number; servers: Set<string>; campaigns: Set<number> }>();
  const serverAgg = new Map<string, { server: string; mailboxCount: number; dailyCapacity: number; dailySent: number; domains: Set<string>; campaigns: Set<number> }>();

  for (const m of mailboxList) {
    const d = m.domain || "—";
    let dRow = domainAgg.get(d);
    if (!dRow) {
      dRow = { domain: d, mailboxCount: 0, dailyCapacity: 0, dailySent: 0, servers: new Set(), campaigns: new Set() };
      domainAgg.set(d, dRow);
    }
    dRow.mailboxCount++;
    dRow.dailyCapacity += m.dailyLimit;
    dRow.dailySent += m.dailySent;
    dRow.servers.add(m.smtpHost);
    for (const c of m.campaigns) dRow.campaigns.add(c.id);

    const s = m.smtpHost || "—";
    let sRow = serverAgg.get(s);
    if (!sRow) {
      sRow = { server: s, mailboxCount: 0, dailyCapacity: 0, dailySent: 0, domains: new Set(), campaigns: new Set() };
      serverAgg.set(s, sRow);
    }
    sRow.mailboxCount++;
    sRow.dailyCapacity += m.dailyLimit;
    sRow.dailySent += m.dailySent;
    sRow.domains.add(m.domain || "—");
    for (const c of m.campaigns) sRow.campaigns.add(c.id);
  }

  const healthByDomain = new Map<string, { healthy: number; issues: number }>();
  const healthByServer = new Map<string, { healthy: number; issues: number }>();
  for (const m of mailboxList) {
    const d = m.domain || "—";
    const s = m.smtpHost || "—";
    const ok = m.smtpOk && m.imapOk;
    const dh = healthByDomain.get(d) || { healthy: 0, issues: 0 };
    if (ok) dh.healthy++; else dh.issues++;
    healthByDomain.set(d, dh);
    const sh = healthByServer.get(s) || { healthy: 0, issues: 0 };
    if (ok) sh.healthy++; else sh.issues++;
    healthByServer.set(s, sh);
  }

  const domains = Array.from(domainAgg.values())
    .map((d) => {
      const h = healthByDomain.get(d.domain) || { healthy: 0, issues: 0 };
      return {
        domain: d.domain,
        mailboxCount: d.mailboxCount,
        dailyCapacity: d.dailyCapacity,
        dailySent: d.dailySent,
        servers: Array.from(d.servers),
        healthy: h.healthy,
        issues: h.issues,
      };
    })
    .sort((a, b) => b.mailboxCount - a.mailboxCount || a.domain.localeCompare(b.domain));

  const servers = Array.from(serverAgg.values())
    .map((s) => {
      const h = healthByServer.get(s.server) || { healthy: 0, issues: 0 };
      return {
        server: s.server,
        mailboxCount: s.mailboxCount,
        dailyCapacity: s.dailyCapacity,
        dailySent: s.dailySent,
        domains: Array.from(s.domains),
        healthy: h.healthy,
        issues: h.issues,
      };
    })
    .sort((a, b) => b.mailboxCount - a.mailboxCount || a.server.localeCompare(b.server));

  const healthyCount = mailboxList.filter((m) => m.smtpOk && m.imapOk).length;
  const issuesCount = mailboxList.length - healthyCount;
  const attentionCount = mailboxList.filter((m) => m.issues.length > 0).length;
  const warmupActive = mailboxList.filter((m) => !m.warmup.isComplete && m.warmup.status && m.warmup.status.toLowerCase() !== "disabled" && m.warmup.status.toLowerCase() !== "off").length;
  const warmupComplete = mailboxList.filter((m) => m.warmup.isComplete).length;
  const bannedCount = mailboxList.filter((m) => m.ban.banned).length;
  const bannedGoogle = mailboxList.filter((m) => m.ban.banned && m.ban.provider === "google").length;
  const bannedMicrosoft = mailboxList.filter((m) => m.ban.banned && m.ban.provider === "microsoft").length;

  const totals = {
    mailboxes: mailboxList.length,
    domains: domains.length,
    servers: servers.filter((s) => s.server && s.server !== "—").length,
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
  };

  return {
    configured: true,
    mailboxes: mailboxList,
    domains,
    servers,
    campaigns: Array.from(campaignMeta.values()),
    totals,
  } satisfies PortalMailboxesPayload;
}

export async function GET(req: NextRequest) {
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  if (!process.env.SMARTLEAD_API_KEY) {
    return NextResponse.json({
      ...EMPTY_PORTAL_PAYLOAD,
      configured: false,
      reason: "no-key",
    }, { status: 503 });
  }

  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  if (refresh) {
    const data = await composePortalMailboxes(projectId);
    return NextResponse.json({ ...data, warming: false, fetchedAt: new Date().toISOString() });
  }

  const cached = await getCachedResponse<PortalMailboxesPayload>(`route:portal-mailboxes:${projectId}`, {
    ttlMs: 3 * 60_000,
    staleMs: 24 * 60 * 60_000,
    deadlineMs: 2500,
    coldFallback: { ...EMPTY_PORTAL_PAYLOAD },
    compute: () => composePortalMailboxes(projectId),
  });

  return NextResponse.json({
    ...cached.data,
    warming: cached.warming,
    fetchedAt: cached.fetchedAt,
  }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
