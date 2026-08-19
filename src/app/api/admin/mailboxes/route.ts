import { NextRequest, NextResponse } from "next/server";
import { actorTabAccess } from "@/lib/admin-tab-access";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import type { SmartleadEmailAccount } from "@/lib/smartlead";
import { fetchCampaign, fetchCampaignEmailAccounts, fetchAllEmailAccounts } from "@/lib/smartlead";
import { resolveClientCampaignIds } from "@/lib/templates-sync";
import { getCachedResponse } from "@/lib/route-cache";
import { classifyProvider, detectBan, buildIssues, getConnectionFlags, type MailboxIssue, type BanInfo, type WarmupInfo } from "@/lib/mailbox-health";
import { scopeFor, tenancyOf } from "@/lib/tenancy";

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

// Mailbox health helpers (classifyProvider / detectBan / buildIssues / WarmupInfo) are imported from "@/lib/mailbox-health"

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

// buildIssues is imported from "@/lib/mailbox-health"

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
    unassigned: number;
    dailyCapacity: number; dailySent: number; projects: number;
  };
};

const EMPTY_PAYLOAD: AdminMailboxesPayload = {
  configured: true,
  mailboxes: [],
  projects: [],
  totals: { mailboxes: 0, domains: 0, servers: 0, healthy: 0, issues: 0, attention: 0, warmupActive: 0, warmupComplete: 0, banned: 0, bannedGoogle: 0, bannedMicrosoft: 0, unassigned: 0, dailyCapacity: 0, dailySent: 0, projects: 0 },
};

async function composeAdminMailboxes(actor: string, opts?: { force?: boolean }): Promise<AdminMailboxesPayload> {
  await connectDB();
  const projects = await Project
    .find(await scopeFor(actor))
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
    // The provider account belongs to whoever owns the workspace. For the agency that is
    // every mailbox; a company must only ever see the senders on its OWN campaigns,
    // otherwise it is looking at the agency's entire sending infrastructure.
    (async () => {
      const t = await tenancyOf(actor);
      if (t.kind !== "enterprise") {
        return fetchAllEmailAccounts({ force: !!opts?.force }).catch(() => [] as SmartleadEmailAccount[]);
      }
      const all = await fetchAllEmailAccounts({ force: !!opts?.force }).catch(() => [] as SmartleadEmailAccount[]);
      const mine = new Set<number>();
      for (const r of await Promise.all(work)) {
        if (!r) continue;
        for (const a of r.accounts) { const n = Number((a as { id?: number }).id); if (Number.isFinite(n)) mine.add(n); }
      }
      return all.filter((a) => mine.has(Number((a as { id?: number }).id)));
    })(),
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
        const flags = getConnectionFlags(a);
        row = {
          id: a.id ?? fromEmail,
          fromName: (a.from_name || "").trim(),
          fromEmail,
          username: (a.username || fromEmail).trim(),
          domain: domainOf(fromEmail),
          smtpHost: serverOf(a.smtp_host),
          dailySent: Number(a.daily_sent_count || 0),
          dailyLimit: Number(a.message_per_day || 0),
          smtpOk: flags.smtpOk,
          imapOk: flags.imapOk,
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

  for (const g of globalAccounts) {
    const fromEmail = (g.from_email || g.username || "").toLowerCase().trim();
    if (!fromEmail) continue;
    if (mailboxes.has(fromEmail)) continue;
    const w = buildWarmup(g);
    const ban = detectBan(g);
    const issues = buildIssues(g, w, ban);
    const flags = getConnectionFlags(g);
    mailboxes.set(fromEmail, {
      id: g.id ?? fromEmail,
      fromName: (g.from_name || "").trim(),
      fromEmail,
      username: (g.username || fromEmail).trim(),
      domain: domainOf(fromEmail),
      smtpHost: serverOf(g.smtp_host),
      dailySent: Number(g.daily_sent_count || 0),
      dailyLimit: Number(g.message_per_day || 0),
      smtpOk: flags.smtpOk,
      imapOk: flags.imapOk,
      warmupStatus: w.status,
      warmupDailySent: w.dailySent,
      warmupTotalSent: w.totalSent,
      warmup: w,
      ban,
      issues,
      projects: [],
      campaigns: [],
    });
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

  const unassignedCount = mailboxList.filter((m) => m.campaigns.length === 0).length;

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
    unassigned: unassignedCount,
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
  if (!(await actorTabAccess(actor, "mailboxes"))) {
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
  const force = req.nextUrl.searchParams.get("force") === "1";
  if (refresh || force) {
    const data = await composeAdminMailboxes(actor, { force });
    return NextResponse.json({ ...data, warming: false, fetchedAt: new Date().toISOString() });
  }

  // Tenant-scoped key, so one workspace's sending infrastructure is never served to
  // another from a shared cache entry.
  const t = await tenancyOf(actor);
  const key = t.kind === "enterprise" ? `route:admin-mailboxes:v3:${t.companyId}` : "route:admin-mailboxes:v3";
  const cached = await getCachedResponse<AdminMailboxesPayload>(key, {
    ttlMs: 3 * 60_000,
    staleMs: 24 * 60 * 60_000,
    deadlineMs: 2500,
    coldFallback: EMPTY_PAYLOAD,
    compute: () => composeAdminMailboxes(actor),
  });

  return NextResponse.json({
    ...cached.data,
    warming: cached.warming,
    fetchedAt: cached.fetchedAt,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
