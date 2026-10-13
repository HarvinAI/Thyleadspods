import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import EnterpriseMailbox from "@/lib/models/enterprise-mailbox";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import SdrTask from "@/lib/models/sdr-task";
import UserModel from "@/lib/models/user";
import Notification from "@/lib/models/notification";
import { ensurePrimaryMailbox } from "@/lib/enterprise/enterprise-mailboxes";

export const dynamic = "force-dynamic";

type Health = "Healthy" | "Issues" | "Banned" | "Unassigned";
type Provider = "google" | "microsoft" | "custom";

type MailboxDoc = {
  _id: { toString(): string }; fromEmail?: string; fromName?: string; ownerEmail?: string; verifiedAt?: Date | null;
  isPrimary?: boolean; platformAccountId?: number | null; platformError?: string; authType?: string;
  smtpHost?: string; imapHost?: string; createdAt?: Date; updatedAt?: Date;
};
type Sender = { fromEmail?: string; dailyLimit?: number; dailySent?: number; smtpOk?: boolean; imapOk?: boolean; blocked?: boolean };
type Snap = {
  emailAccounts?: Sender[]; dailyReach?: Array<{ date?: string; sent?: number; replied?: number; bounced?: number }>;
  syncedAt?: Date | null; analyticsSyncedAt?: Date | null;
};

const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function providerOf(m: MailboxDoc): Provider {
  if (m.authType === "google") return "google";
  if (m.authType === "microsoft") return "microsoft";
  const host = `${m.smtpHost || ""} ${m.imapHost || ""}`.toLowerCase();
  if (/google|gmail/.test(host)) return "google";
  if (/office365|outlook|microsoft/.test(host)) return "microsoft";
  const d = (m.fromEmail || "").split("@")[1] || "";
  if (/^(gmail|googlemail)\.com$/.test(d)) return "google";
  if (/^(outlook|hotmail|live)\./.test(d)) return "microsoft";
  return "custom";
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await sdrIdentity(sp.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  await connectDB();

  await ensurePrimaryMailbox({ email: me.email, name: me.name, companyId: me.companyId, entRole: "sdr", company: null });

  const [docs, snaps] = await Promise.all([
    EnterpriseMailbox.find({ companyId: me.companyId, ownerEmail: me.email }).sort({ isPrimary: -1, createdAt: 1 }).lean<MailboxDoc[]>(),
    me.projectIds.length === 0 ? Promise.resolve([] as Snap[]) : CampaignSnapshot.find({ projectId: { $in: me.projectIds } })
      .select("emailAccounts dailyReach syncedAt analyticsSyncedAt").lean<Snap[]>(),
  ]);

  const days = Math.min(30, Math.max(7, Number(sp.get("days")) || 7));
  const today = new Date();
  const dayKeys = Array.from({ length: days }, (_, i) => iso(new Date(today.getTime() - (days - 1 - i) * 86_400_000)));
  const weekKeys = new Set(dayKeys.slice(-7));
  const dayIndex = new Map(dayKeys.map((k, i) => [k, i]));

  const mine = new Set(docs.map((d) => String(d.fromEmail || "").toLowerCase()));
  const per = new Map<string, { campaigns: number; limit: number; sentToday: number; sent7d: number; replied7d: number; blocked: boolean; broken: boolean; lastSync: number }>();
  const series = dayKeys.map(() => ({ sent: 0, delivered: 0, bounced: 0 }));

  for (const s of snaps) {
    const senders = (s.emailAccounts || []).map((a) => ({ ...a, fromEmail: String(a.fromEmail || "").toLowerCase() }));
    const ours = senders.filter((a) => mine.has(a.fromEmail));
    if (ours.length === 0) continue;
    const share = ours.length / Math.max(1, senders.length);
    const synced = new Date(s.analyticsSyncedAt || s.syncedAt || 0).getTime();
    let sent7 = 0, rep7 = 0;
    for (const d of s.dailyReach || []) {
      const k = String(d.date || "").slice(0, 10);
      const i = dayIndex.get(k);
      const sent = Number(d.sent) || 0;
      const bounced = Number(d.bounced) || 0;
      if (i !== undefined) {
        series[i].sent += Math.round(sent * share);
        series[i].bounced += Math.round(bounced * share);
        series[i].delivered += Math.round(Math.max(0, sent - bounced) * share);
      }
      if (weekKeys.has(k)) { sent7 += sent; rep7 += Number(d.replied) || 0; }
    }
    for (const a of ours) {
      const cur = per.get(a.fromEmail) || { campaigns: 0, limit: 0, sentToday: 0, sent7d: 0, replied7d: 0, blocked: false, broken: false, lastSync: 0 };
      cur.campaigns += 1;
      cur.limit = Math.max(cur.limit, Number(a.dailyLimit) || 0);
      cur.sentToday = Math.max(cur.sentToday, Number(a.dailySent) || 0);
      cur.sent7d += Math.round(sent7 / Math.max(1, senders.length));
      cur.replied7d += Math.round(rep7 / Math.max(1, senders.length));
      cur.blocked = cur.blocked || !!a.blocked;
      cur.broken = cur.broken || a.smtpOk === false || a.imapOk === false;
      cur.lastSync = Math.max(cur.lastSync, synced);
      per.set(a.fromEmail, cur);
    }
  }

  const all = docs.map((d) => {
    const email = String(d.fromEmail || "").toLowerCase();
    const p = per.get(email);
    const health: Health = p?.blocked ? "Banned"
      : d.platformError || !d.verifiedAt || p?.broken ? "Issues"
      : !p || p.campaigns === 0 ? "Unassigned" : "Healthy";
    const issue = p?.blocked ? "Blocked by the sending platform"
      : d.platformError ? d.platformError
      : !d.verifiedAt ? "Waiting for email verification"
      : p?.broken ? "SMTP / IMAP connection failing" : "";
    return {
      id: String(d._id),
      email,
      fromName: d.fromName || "",
      provider: providerOf(d),
      domain: email.split("@")[1] || "",
      health,
      issue,
      isPrimary: !!d.isPrimary,
      verified: !!d.verifiedAt,
      dailyLimit: p?.limit || 0,
      sentToday: p?.sentToday || 0,
      sent7d: p?.sent7d || 0,
      replyRate: p && p.sent7d > 0 ? Math.round((p.replied7d / p.sent7d) * 1000) / 10 : 0,
      owner: me.name,
      ownerEmail: me.email,
      campaigns: p?.campaigns || 0,
      lastSync: p?.lastSync ? new Date(p.lastSync).toISOString() : null,
      createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : null,
    };
  });

  const weekAgo = Date.now() - 7 * 86_400_000;
  const lastWeekTotal = all.filter((m) => m.createdAt && new Date(m.createdAt).getTime() < weekAgo).length;
  const count = (h: Health) => all.filter((m) => m.health === h).length;
  const byProvider = (p: Provider) => all.filter((m) => m.provider === p).length;

  const status = sp.get("status") || "";
  const provider = sp.get("provider") || "";
  const domain = (sp.get("domain") || "").toLowerCase();
  const q = (sp.get("q") || "").trim();
  const owner = (sp.get("owner") || "").trim();
  const rx = q ? new RegExp(escapeRx(q), "i") : null;
  const filtered = all.filter((m) =>
    (!status || m.health === status)
    && (!provider || m.provider === provider)
    && (!domain || m.domain === domain)
    && (!owner || m.owner === owner)
    && (!rx || rx.test(`${m.email} ${m.domain} ${m.owner} ${m.fromName}`)));

  const limit = Math.min(50, Math.max(5, Number(sp.get("limit")) || 8));
  const pages = Math.max(1, Math.ceil(filtered.length / limit));
  const page = Math.min(pages, Math.max(1, Number(sp.get("page")) || 1));

  return NextResponse.json({
    ok: true,
    me: { email: me.email, name: me.name },
    mailboxes: filtered.slice((page - 1) * limit, page * limit),
    exportRows: sp.get("export") === "1" ? filtered : undefined,
    total: filtered.length,
    page,
    pages,
    domains: Array.from(new Set(all.map((m) => m.domain))).sort(),
    stats: {
      total: all.length,
      totalDelta: lastWeekTotal > 0 ? Math.round(((all.length - lastWeekTotal) / lastWeekTotal) * 100) : 0,
      healthy: count("Healthy"),
      issues: count("Issues"),
      banned: count("Banned"),
      unassigned: count("Unassigned"),
      providers: { google: byProvider("google"), microsoft: byProvider("microsoft"), custom: byProvider("custom") },
    },
    activity: dayKeys.map((k, i) => ({ date: k, ...series[i] })),
  });
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await sdrIdentity(String(b.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  if (b.action !== "request") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  await connectDB();

  const count = Math.min(100, Math.max(1, Math.round(Number(b.count) || 1)));
  const provider = ["Google", "Microsoft", "Any"].includes(String(b.provider)) ? String(b.provider) : "Any";
  const note = String(b.note || "").trim().slice(0, 1000);

  const heads = await UserModel.find({ companyId: me.companyId, accountType: "enterprise", entRole: "ent_admin" })
    .select("email").lean<Array<{ email: string }>>();
  if (heads.length === 0) return NextResponse.json({ error: "No head of sales is set up for your workspace yet." }, { status: 409 });

  const dueAt = new Date(Date.now() + 2 * 86_400_000);
  await SdrTask.insertMany(heads.map((h) => ({
    id: randomUUID(),
    companyId: me.companyId,
    ownerEmail: h.email.toLowerCase(),
    title: `Mailbox request: ${count} ${provider === "Any" ? "" : `${provider} `}mailbox${count === 1 ? "" : "es"} for ${me.name}`,
    description: [`${me.name} (${me.email}) requested ${count} new sending mailbox${count === 1 ? "" : "es"}.`, note].filter(Boolean).join(" "),
    type: "other",
    priority: "medium",
    status: "pending",
    dueAt,
    scope: "mine",
    createdBy: me.actor,
  })));
  await Notification.insertMany(heads.map((h) => ({
    forRole: "pod",
    forPodId: `ent:${me.companyId}`,
    forUserEmail: h.email.toLowerCase(),
    message: `${me.name} requested ${count} new sending mailbox${count === 1 ? "" : "es"}${note ? `: ${note}` : "."}`,
    kind: "mailbox_request",
    actionLabel: "Open mailboxes",
    actionUrl: "/mailboxes",
    meta: { sdrEmail: me.email, count, provider, companyId: me.companyId },
  }))).catch(() => undefined);

  return NextResponse.json({ ok: true, notified: heads.length });
}
