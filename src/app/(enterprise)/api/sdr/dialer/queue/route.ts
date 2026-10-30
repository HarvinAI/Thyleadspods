import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import LeadsSheet from "@/lib/models/leads-sheet";
import ClientDetail from "@/lib/models/client-detail";
import ProjectAccount from "@/lib/models/project-account";
import InboxThread from "@/lib/models/inbox-thread";
import { normalizeDomain } from "@/lib/accounts-domain";
import { numberKey } from "@/lib/dialer-contacts";
import { toE164 } from "@/lib/dialer-number";
import { wrap } from "@/lib/server-cache";
import { DEMO_QUEUE, type QueueContact, type QueueIntent } from "@/lib/enterprise/sdr-demo-dialer";
import { companyEmailCampaignIds } from "@/lib/enterprise/sdr-company-campaigns";
import { sdrDialerContext, feedbackFor, istDayStart } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_QUEUE = 60;
const PHONE_KEY = /phone|mobile|cell|contact.?(no|num)|tel(ephone)?\b|direct.?dial/i;
const PUBLIC = /^(gmail|yahoo|outlook|hotmail|icloud|live|aol|proton(mail)?|rediffmail|zoho)\./i;

function pick(extras: Record<string, unknown>, keys: string[], pattern?: RegExp): string {
  for (const k of keys) {
    const v = extras[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  if (pattern) {
    for (const [k, v] of Object.entries(extras)) {
      if (pattern.test(k) && typeof v === "string" && v.trim()) return v.trim();
    }
  }
  return "";
}

function phoneOf(extras: Record<string, unknown>): string {
  for (const [k, v] of Object.entries(extras)) {
    if (!PHONE_KEY.test(k)) continue;
    const raw = String(v ?? "").split(/[,;/]| or /i)[0].trim();
    const digits = raw.replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 15) return raw;
  }
  return "";
}

function domainOf(extras: Record<string, unknown>, email: string): string {
  const d = normalizeDomain(pick(extras, ["domain", "website", "company_domain", "company_website"], /domain|website/i));
  if (d) return d;
  const at = email.split("@")[1] || "";
  return at && !PUBLIC.test(at) ? normalizeDomain(at) : "";
}

type Candidate = Omit<QueueContact, "intent" | "why" | "industry" | "employees" | "country"> & { source: "lead" | "meeting" };

async function candidates(projects: Array<{ id: string; clientName: string }>): Promise<Candidate[]> {
  const ids = projects.map((p) => p.id);
  const nameOf = new Map(projects.map((p) => [p.id, p.clientName]));
  const out: Candidate[] = [];
  const seen = new Set<string>();
  const push = (c: Candidate) => {
    const k = numberKey(c.phone);
    if (k.length < 8 || seen.has(k)) return;
    seen.add(k);
    out.push(c);
  };

  const sheets = await LeadsSheet.find({ projectId: { $in: ids } })
    .select("projectId rows")
    .lean<Array<{ projectId: string; rows?: Array<{ id: string; extras?: Record<string, unknown> }> }>>()
    .catch(() => []);
  for (const s of sheets) {
    for (const r of s.rows || []) {
      const x = r.extras || {};
      const phone = phoneOf(x);
      if (!phone) continue;
      const email = pick(x, ["email"], /e-?mail/i).toLowerCase();
      const name = pick(x, ["full_name"]) || `${pick(x, ["first_name"])} ${pick(x, ["last_name"])}`.trim();
      if (!name) continue;
      push({
        id: `${s.projectId}:${r.id}`,
        name,
        title: pick(x, ["job_title"], /title|designation/i),
        company: pick(x, ["company_name"], /company/i),
        domain: domainOf(x, email),
        email,
        phone: toE164(phone),
        linkedin: pick(x, ["contact_linkedin"]),
        client: nameOf.get(s.projectId) || "",
        projectId: s.projectId,
        source: "lead",
      });
    }
  }

  if (ids.length) {
    const meetings = await ClientDetail.find({ projectId: { $in: ids }, contactNumber: { $nin: ["", null] } })
      .select("projectId id clientName companyName contactName contactTitle contactEmail contactNumber")
      .sort({ updatedAt: -1 })
      .limit(500)
      .lean<Array<{ projectId: string; id: string; clientName?: string; companyName?: string; contactName?: string; contactTitle?: string; contactEmail?: string; contactNumber?: string }>>()
      .catch(() => []);
    for (const m of meetings) {
      if (!m.contactName) continue;
      const email = (m.contactEmail || "").toLowerCase();
      push({
        id: `meeting:${m.projectId}:${m.id}`,
        name: m.contactName,
        title: m.contactTitle || "",
        company: m.companyName || "",
        domain: domainOf({}, email),
        email,
        phone: toE164(m.contactNumber || ""),
        linkedin: "",
        client: nameOf.get(m.projectId) || m.clientName || "",
        projectId: m.projectId,
        source: "meeting",
      });
    }
  }
  return out;
}

export async function GET(req: NextRequest) {
  const ctx = await sdrDialerContext(req.nextUrl.searchParams.get("actor") || "");
  if (ctx instanceof NextResponse) return ctx;
  const { me, seat } = ctx;

  if (ctx.demo) {
    return NextResponse.json({ demo: true, seat, queue: DEMO_QUEUE, followUps: 1 });
  }

  await connectDB();
  const all = await wrap(`sdr-dialer:queue:${me.email}`, 60_000, () => candidates(me.projects));

  const since = new Date(Date.now() - 45 * 86_400_000);
  const today = istDayStart(0);
  const tomorrow = istDayStart(1);
  const feedback = await feedbackFor(me.email, since);
  const latest = new Map<string, (typeof feedback)[number]>();
  for (const f of feedback) {
    const k = numberKey(f.number || "");
    if (k && !latest.has(k)) latest.set(k, f);
  }

  const domains = Array.from(new Set(all.map((c) => c.domain).filter(Boolean)));
  const emails = Array.from(new Set(all.map((c) => c.email).filter(Boolean)));
  const campaignIds = emails.length ? await companyEmailCampaignIds(me).catch(() => [] as number[]) : [];
  const [accounts, threads] = await Promise.all([
    domains.length
      ? ProjectAccount.find({ projectId: { $in: me.projectIds }, domain: { $in: domains } })
        .select("projectId domain company dnc junk score signalScore extras")
        .lean<Array<{ projectId: string; domain: string; company?: string; dnc?: boolean; junk?: boolean; score?: number | null; signalScore?: number | null; extras?: Record<string, unknown> }>>()
        .catch(() => [])
      : Promise.resolve([]),
    emails.length && campaignIds.length
      ? InboxThread.find({ campaignId: { $in: campaignIds }, leadEmail: { $in: emails } })
        .select("leadEmail replyCount category lastReplyAt")
        .lean<Array<{ leadEmail: string; replyCount?: number; category?: string; lastReplyAt?: Date | null }>>()
        .catch(() => [])
      : Promise.resolve([]),
  ]);
  const acct = new Map(accounts.map((a) => [a.domain, a]));
  const replies = new Map<string, { count: number; category: string }>();
  for (const t of threads) {
    const e = (t.leadEmail || "").toLowerCase();
    const prev = replies.get(e) || { count: 0, category: "" };
    replies.set(e, { count: prev.count + (t.replyCount || 0), category: prev.category || t.category || "" });
  }

  const rows: Array<QueueContact & { rank: number }> = [];
  let followUps = 0;
  for (const c of all) {
    const a = c.domain ? acct.get(c.domain) : undefined;
    if (a?.dnc || a?.junk) continue;
    const fb = latest.get(numberKey(c.phone));
    const at = fb?.at ? new Date(fb.at).getTime() : 0;
    const outcome = (fb?.outcome || "").toLowerCase();
    if (outcome.includes("not interested") && at > Date.now() - 30 * 86_400_000) continue;
    if (outcome.includes("wrong number") || outcome.includes("meeting booked")) continue;
    const due = fb?.nextStepAt ? new Date(fb.nextStepAt).getTime() : 0;
    const dueNow = !!due && due < tomorrow.getTime();
    if (at >= today.getTime() && !dueNow) continue;

    const x = (a?.extras || {}) as Record<string, unknown>;
    const signal = Number(a?.signalScore) || 0;
    const score = Number(a?.score) || 0;
    const engaged = replies.get(c.email);
    let intent: QueueIntent = "Normal";
    let why = c.source === "meeting" ? "Contact from Meeting Details" : "New in your lead list";
    let rank = score / 10;
    if (dueNow) {
      intent = "Priority"; why = fb?.nextStep ? `Follow-up due: ${fb.nextStep}` : "Follow-up due today"; rank = 300; followUps += 1;
    } else if (engaged && engaged.count > 0) {
      intent = "High Intent"; why = `Replied ${engaged.count} time${engaged.count === 1 ? "" : "s"} to your emails`; rank = 200 + engaged.count;
    } else if (signal >= 40) {
      intent = "High Intent"; why = `Strong account signals (${signal}/100)`; rank = 150 + signal / 10;
    } else if (score >= 80) {
      intent = "Priority"; why = `High account fit score (${Math.round(score)})`; rank = 120;
    } else if (outcome) {
      why = `Last call: ${fb?.outcome}`; rank = 50;
    }
    rows.push({
      ...c,
      company: c.company || a?.company || "",
      intent,
      why,
      industry: pick(x, ["industry", "category"], /industry|sector|vertical/i),
      employees: pick(x, ["employee_size", "employees"], /employee|headcount|company.?size/i),
      country: pick(x, ["country", "geography", "location"], /country|geo|location|hq/i),
      rank,
    });
  }
  rows.sort((p, q) => q.rank - p.rank || p.name.localeCompare(q.name));
  const queue = rows.slice(0, MAX_QUEUE).map(({ rank: _rank, ...rest }) => { void _rank; return rest; });
  return NextResponse.json({ demo: false, seat, queue, total: rows.length, followUps });
}
