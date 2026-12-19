import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { walletOf } from "@/lib/enterprise/reveal";
import { tierFor } from "@/lib/enterprise/free-plan";
import { liveSubscription } from "@/lib/billing/billing";
import UserModel from "@/lib/models/user";
import { CreditAllocation, CreditSpend, CreditWallet, LeadExportCharge, RevealRecord } from "@/lib/models/reveal-credits";
import { BuildRun } from "@/lib/models/build-run";
import DataBuildingActivity from "@/lib/models/data-building-activity";
import { sharedResponse } from "@/lib/enterprise/db-response-cache";

export const dynamic = "force-dynamic";

const RANGES: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90, "365d": 365 };

type Spend = { actor?: string; amount: number; feature?: string; action?: string; description?: string; createdAt: Date };
type Label = { feature: string; action: string; description: string };
type Labeled = Spend & Label;
type Point = { t: number; label: Label };
type Span = { from: number; to: number; label: Label };

const NEAR_MS = 3 * 60_000;
const RUN_SLACK_MS = 10 * 60_000;

function categoryOf(feature: string, action: string): string {
  if (feature === "Contacts") return /phone/i.test(action) ? "Phone" : "Email";
  return feature;
}

function bucketStart(d: Date, daily: boolean): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  if (!daily) x.setUTCDate(x.getUTCDate() - x.getUTCDay());
  return x.toISOString().slice(0, 10);
}

function nearest(points: Point[] | undefined, t: number): { d: number; label: Label } | null {
  if (!points?.length) return null;
  let lo = 0, hi = points.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (points[mid].t < t) lo = mid + 1; else hi = mid; }
  let best: { d: number; label: Label } | null = null;
  for (const i of [lo - 1, lo]) {
    const p = points[i];
    if (!p) continue;
    const d = Math.abs(p.t - t);
    if (d <= NEAR_MS && (!best || d < best.d)) best = { d, label: p.label };
  }
  return best;
}

async function inferLabels(companyId: string, rows: Spend[]): Promise<Labeled[]> {
  const bare = rows.filter((r) => !r.feature);
  const labeled = (r: Spend, l: Label): Labeled => ({ ...r, ...l, action: r.amount < 0 ? `Refund · ${l.action}` : l.action });
  if (bare.length === 0) return rows.map((r) => ({ ...r, feature: r.feature || "", action: r.action || "", description: r.description || "" }));
  const times = bare.map((r) => new Date(r.createdAt).getTime());
  const lo = new Date(Math.min(...times) - RUN_SLACK_MS * 6);
  const hi = new Date(Math.max(...times) + RUN_SLACK_MS);
  const window = { companyId, createdAt: { $gte: lo, $lte: hi } };
  const [reveals, exportsRows, runs, acts] = await Promise.all([
    RevealRecord.find(window).select("kind actor name company createdAt").lean<Array<{ kind: string; actor?: string; name?: string; company?: string; createdAt: Date }>>(),
    LeadExportCharge.find(window).select("actor createdAt").lean<Array<{ actor?: string; createdAt: Date }>>(),
    BuildRun.find({ companyId, createdAt: { $lte: hi }, updatedAt: { $gte: lo } }).select("actor name journey createdAt updatedAt").lean<Array<{ actor?: string; name?: string; journey?: string; createdAt: Date; updatedAt: Date }>>(),
    DataBuildingActivity.find({ ...window, credits: { $gt: 0 } }).select("kind actor title createdAt").lean<Array<{ kind: string; actor?: string; title?: string; createdAt: Date }>>(),
  ]);
  const points = new Map<string, Point[]>();
  const add = (actor: string | undefined, t: Date, label: Label) => {
    for (const k of [String(actor || "").toLowerCase(), "*"]) {
      const list = points.get(k) || [];
      list.push({ t: new Date(t).getTime(), label });
      points.set(k, list);
    }
  };
  for (const r of reveals) add(r.actor, r.createdAt, { feature: "Contacts", action: r.kind === "phone" ? "Phone reveal" : "Email reveal", description: [r.name, r.company].filter(Boolean).join(" · ") });
  for (const e of exportsRows) add(e.actor, e.createdAt, { feature: "Exports", action: "Contact export", description: "" });
  for (const a of acts) {
    if (a.kind === "export") add(a.actor, a.createdAt, { feature: "Exports", action: "Export", description: a.title || "" });
    else if (a.kind === "enrich" || a.kind === "generate") add(a.actor, a.createdAt, { feature: "Lists", action: "List build", description: a.title || "" });
  }
  for (const list of points.values()) list.sort((a, b) => a.t - b.t);
  const spans: Array<Span & { actor: string }> = runs.map((r) => ({
    actor: String(r.actor || "").toLowerCase(), from: new Date(r.createdAt).getTime() - 60_000, to: new Date(r.updatedAt).getTime() + RUN_SLACK_MS,
    label: { feature: "Lists", action: r.journey === "enrich" ? "Enrichment" : "List build", description: r.name || "" },
  }));
  return rows.map((r) => {
    if (r.feature) return { ...r, feature: r.feature, action: r.action || "", description: r.description || "" };
    const t = new Date(r.createdAt).getTime();
    const actor = String(r.actor || "").toLowerCase();
    const hit = nearest(points.get(actor), t) || (actor ? null : nearest(points.get("*"), t));
    if (hit) return labeled(r, hit.label);
    const run = spans.find((s) => (s.actor === actor || !actor) && t >= s.from && t <= s.to);
    if (run) return labeled(r, run.label);
    return labeled(r, { feature: "Other charges", action: "Credits used", description: "" });
  });
}

async function handle(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await enterpriseActor(sp.get("actor") || "");
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const head = me.entRole === "ent_admin";
  const now = new Date();
  const cycleStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const range = sp.get("range") || "cycle";
  const from = range === "cycle" ? cycleStart : new Date(now.getTime() - (RANGES[range] || 30) * 86_400_000);
  const member = head ? String(sp.get("member") || "").trim().toLowerCase() : me.email.toLowerCase();
  const feature = String(sp.get("feature") || "").trim();

  const [wallet, team, sub, tier, walletDoc, myAlloc, cycleRows, rows] = await Promise.all([
    walletOf(me.companyId, me.email),
    UserModel.find({ accountType: "enterprise", companyId: me.companyId }).select("email name entRole").lean<Array<{ email: string; name?: string; entRole?: string }>>(),
    liveSubscription(me.companyId).catch(() => null),
    tierFor(me.companyId),
    CreditWallet.findOne({ companyId: me.companyId }).select("allocationOn").lean<{ allocationOn?: boolean } | null>(),
    CreditAllocation.findOne({ companyId: me.companyId, email: me.email.toLowerCase() }).select("allocated used").lean<{ allocated: number; used: number } | null>(),
    CreditSpend.aggregate<{ total: number }>([{ $match: { companyId: me.companyId, createdAt: { $gte: cycleStart } } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
    CreditSpend.find({ companyId: me.companyId, createdAt: { $gte: from }, ...(member ? { actor: member } : {}) })
      .sort({ createdAt: -1 }).limit(20_000).select("actor amount feature action description createdAt").lean<Spend[]>(),
  ]);
  const labeledRows = (await inferLabels(me.companyId, rows)).map((r) => ({ ...r, category: categoryOf(r.feature, r.action) }));
  const daily = now.getTime() - from.getTime() <= 35 * 86_400_000;

  const names = new Map(team.map((m) => [m.email.toLowerCase(), m.name || m.email]));
  type Row = (typeof labeledRows)[number];
  const scoped = feature ? labeledRows.filter((r) => r.category === feature) : labeledRows;
  const charges = scoped.filter((r) => r.amount > 0);
  const refunds = scoped.filter((r) => r.amount < 0);
  const sum = (xs: Row[]) => xs.reduce((n, r) => n + r.amount, 0);
  const group = (xs: Row[], key: (r: Row) => string) => {
    const m = new Map<string, number>();
    for (const r of xs) m.set(key(r), (m.get(key(r)) || 0) + r.amount);
    return Array.from(m.entries()).map(([k, v]) => ({ key: k, credits: Math.round(v * 100) / 100 })).sort((a, b) => b.credits - a.credits);
  };
  const buckets = new Map<string, Map<string, number>>();
  for (const r of charges) {
    const w = bucketStart(new Date(r.createdAt), daily);
    const f = buckets.get(w) || new Map<string, number>();
    f.set(r.category, (f.get(r.category) || 0) + r.amount);
    buckets.set(w, f);
  }
  const usedThisCycle = Math.max(0, cycleRows[0]?.total || 0);
  const renewsAt = sub?.currentEnd ? new Date(sub.currentEnd) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const limited = !head && !!walletDoc?.allocationOn && !!myAlloc;

  return NextResponse.json({
    head, tier,
    range: { key: range, from: from.toISOString(), to: now.toISOString() },
    team: { available: Math.floor(wallet.teamBalance), used: Math.round(usedThisCycle), total: Math.floor(wallet.teamBalance + usedThisCycle), renewsAt: renewsAt.toISOString() },
    mine: limited ? { limited: true, available: Math.max(0, Math.floor((myAlloc?.allocated || 0) - (myAlloc?.used || 0))), allocated: Math.floor(myAlloc?.allocated || 0) } : { limited: false, available: Math.floor(wallet.balance), allocated: 0 },
    used: Math.round(sum(charges) * 100) / 100,
    refunded: Math.round(-sum(refunds) * 100) / 100,
    byFeature: group(charges, (r) => r.category),
    byAction: group(charges, (r) => `${r.category} · ${r.action}`),
    byMember: group(charges, (r) => r.actor || "").map((g) => ({ ...g, name: g.key ? names.get(g.key) || g.key : "Automated" })),
    bucket: daily ? "day" : "week",
    weekly: Array.from(buckets.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([week, f]) => ({ week, features: Object.fromEntries(Array.from(f.entries()).map(([k, v]) => [k, Math.round(v * 100) / 100])) })),
    rows: scoped.slice(0, 500).map((r) => ({
      at: new Date(r.createdAt).toISOString(), feature: r.category, action: r.action, description: r.description,
      credits: Math.round(r.amount * 100) / 100, user: r.actor ? names.get(r.actor) || r.actor : "Automated",
    })),
    members: head ? team.map((m) => ({ email: m.email.toLowerCase(), name: m.name || m.email })).sort((a, b) => a.name.localeCompare(b.name)) : [],
    features: Array.from(new Set(labeledRows.map((r) => r.category))).sort(),
  });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await enterpriseActor(sp.get("actor") || "");
  if (!me?.companyId) return handle(req);
  return sharedResponse(me.companyId, sp, () => handle(req), { freshMs: 20_000, maxStaleMs: 10 * 60_000, scope: "credit-usage" });
}
