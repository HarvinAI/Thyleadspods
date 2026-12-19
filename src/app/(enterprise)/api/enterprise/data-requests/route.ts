import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import UserModel from "@/lib/models/user";
import { RevealRecord } from "@/lib/models/reveal-credits";
import ContactDirectory from "@/lib/models/contact-directory";
import { BuildRun } from "@/lib/models/build-run";
import { capMap } from "@/lib/mem-guard";
import { sharedResponse } from "@/lib/enterprise/db-response-cache";

export const dynamic = "force-dynamic";

const GAP_MS = 2 * 60_000;
const PER_PAGE = 25;
const ORIGINS = ["app", "extension", "list"] as const;
type Origin = (typeof ORIGINS)[number];

type Rec = { _id: unknown; kind: "email" | "phone"; status: string; value?: string; credits?: number; origin?: string; actor?: string; name?: string; title?: string; company?: string; domain?: string; linkedin?: string; createdAt: Date };

const originOf = (r: { origin?: string }): Origin => (r.origin === "extension" ? "extension" : r.origin === "list" ? "list" : "app");
const VERIFIED = new Set(["verified", "valid", "deliverable", "ok"]);

function dayLabel(d: Date) {
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;
}

async function emailStatuses(values: string[]): Promise<Map<string, string>> {
  const list = Array.from(new Set(values.map((v) => v.toLowerCase().trim()).filter(Boolean)));
  const out = new Map<string, string>();
  for (let i = 0; i < list.length; i += 2000) {
    const rows = await ContactDirectory.find({ email: { $in: list.slice(i, i + 2000) } }).select("email emailStatus").lean<Array<{ email?: string; emailStatus?: string }>>();
    for (const r of rows) if (r.email) out.set(r.email.toLowerCase(), String(r.emailStatus || "").toLowerCase());
  }
  return out;
}

function tally(recs: Rec[], kind: "email" | "phone", statuses: Map<string, string>) {
  const t = { contacts: recs.length, credits: 0, verified: 0, unverified: 0, unavailable: 0, pending: 0, refunded: 0 };
  for (const r of recs) {
    t.credits += r.credits || 0;
    if (r.status === "refunded" || r.status === "invalid") t.refunded += 1;
    else if (r.status === "not_found") t.unavailable += 1;
    else if (r.status === "pending") t.pending += 1;
    else if (kind === "phone") t.verified += 1;
    else if (VERIFIED.has(statuses.get(String(r.value || "").toLowerCase()) || "")) t.verified += 1;
    else t.unverified += 1;
  }
  return t;
}

const LOADED = new Map<string, { at: number; value: Promise<{ groups: Rec[][]; counts: Record<Origin, number> }> }>();
const LOADED_MS = 30_000;

function loadGroups(companyId: string, scope: { actor?: string }, tab: "email" | "phone", origin: Origin) {
  const key = `${companyId}|${scope.actor || "*"}|${tab}|${origin}`;
  const hit = LOADED.get(key);
  if (hit && Date.now() - hit.at < LOADED_MS) return hit.value;
  const value = (async () => {
    const since = new Date(Date.now() - 365 * 86_400_000);
    const originMatch = origin === "app" ? { origin: { $nin: ["extension", "list"] } } : { origin };
    const recs = await RevealRecord.find({ companyId, kind: tab, createdAt: { $gte: since }, ...scope, ...originMatch })
      .sort({ createdAt: -1 }).limit(20_000).select("kind status value credits origin actor name title company domain linkedin createdAt").lean<Rec[]>();
    const counts: Record<Origin, number> = { app: 0, extension: 0, list: 0 };
    const byOrigin = await RevealRecord.aggregate<{ _id: string; n: number }>([
      { $match: { companyId, kind: tab, createdAt: { $gte: since }, ...scope } },
      { $group: { _id: "$origin", n: { $sum: 1 } } },
    ]);
    for (const o of byOrigin) counts[originOf({ origin: o._id })] += o.n;

    const groups: Rec[][] = [];
    for (const r of recs) {
      const g = groups[groups.length - 1];
      const last = g?.[g.length - 1];
      if (g && last && last.actor === r.actor && last.createdAt.getTime() - r.createdAt.getTime() <= GAP_MS) g.push(r);
      else groups.push([r]);
    }
    return { groups, counts };
  })();
  LOADED.set(key, { at: Date.now(), value });
  value.catch(() => { if (LOADED.get(key)?.value === value) LOADED.delete(key); });
  capMap(LOADED, 40);
  return value;
}

async function handle(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await enterpriseActor(sp.get("actor") || "");
  if (!me?.companyId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const head = me.entRole === "ent_admin";
  const scope = head ? {} : { actor: me.email.toLowerCase() };
  const tab = sp.get("tab") === "phone" ? "phone" : sp.get("tab") === "enrich" ? "enrich" : "email";
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const team = await UserModel.find({ accountType: "enterprise", companyId: me.companyId }).select("email name").lean<Array<{ email: string; name?: string }>>();
  const nameOf = (e: string) => team.find((u) => u.email.toLowerCase() === e.toLowerCase())?.name || e.split("@")[0] || "Unknown";

  if (tab === "enrich") {
    const runs = await BuildRun.find({ companyId: me.companyId, journey: "enrich", ...scope }).sort({ createdAt: -1 }).limit(500)
      .select("id name status counts uploads actor actorName createdAt").lean<Array<{ id: string; name: string; status: string; counts?: Record<string, number>; uploads?: { accounts?: { rows?: number; kept?: number }; leads?: { rows?: number; kept?: number } }; actor?: string; actorName?: string; createdAt: Date }>>();
    const rows = runs.map((r) => {
      const c = r.counts || {};
      return {
        id: r.id, name: r.name || "Enrichment",
        companies: c.resultAccounts ?? r.uploads?.accounts?.kept ?? r.uploads?.accounts?.rows ?? 0,
        people: c.resultLeads ?? r.uploads?.leads?.kept ?? r.uploads?.leads?.rows ?? 0,
        filled: c.fieldsFilled || 0,
        credits: (c.creditsUsed || 0) + (c.scoringCredits || 0),
        status: r.status === "queued" || r.status === "running" ? "Running" : r.status === "done" ? "Enriched" : r.status === "partial" ? "Partly enriched" : r.status === "error" || r.status === "cancelled" || r.status === "draft" ? "Stopped" : r.status,
        date: r.createdAt, by: r.actorName || nameOf(r.actor || ""), byEmail: r.actor || "",
      };
    });
    return NextResponse.json({ tab, total: rows.length, page, perPage: PER_PAGE, rows: rows.slice((page - 1) * PER_PAGE, page * PER_PAGE) });
  }

  const origin = (ORIGINS as readonly string[]).includes(sp.get("origin") || "") ? (sp.get("origin") as Origin) : "app";
  const { groups, counts } = await loadGroups(me.companyId, scope, tab, origin);

  if (sp.get("view") === "contacts") {
    const at = Number(sp.get("index"));
    const g = Number.isInteger(at) ? groups[at] : undefined;
    if (!g) return NextResponse.json({ error: "This request is no longer available." }, { status: 404 });
    const statuses = tab === "email" ? await emailStatuses(g.map((r) => String(r.value || ""))) : new Map<string, string>();
    return NextResponse.json({
      contacts: g.map((r) => {
        const state = r.status === "refunded" || r.status === "invalid" ? "Refunded" : r.status === "not_found" ? "Unavailable" : r.status === "pending" ? "Searching" : tab === "phone" || VERIFIED.has(statuses.get(String(r.value || "").toLowerCase()) || "") ? "Verified" : "Unverified";
        return { name: r.name || "", title: r.title || "", company: r.company || r.domain || "", domain: r.domain || "", linkedin: r.linkedin || "", value: r.status === "revealed" ? r.value || "" : "", state, credits: r.credits || 0, at: r.createdAt };
      }),
    });
  }

  const slice = groups.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const statuses = tab === "email" ? await emailStatuses(slice.flat().map((r) => String(r.value || ""))) : new Map<string, string>();
  const label = tab === "email" ? "Email" : "Phone";
  const rows = slice.map((g, i) => {
    const first = g[g.length - 1];
    const by = nameOf(first.actor || "");
    const t = tally(g, tab, statuses);
    return {
      index: (page - 1) * PER_PAGE + i,
      name: `${label} request - ${t.contacts} ${t.contacts === 1 ? "contact" : "contacts"} - ${by} - ${dayLabel(first.createdAt)}`,
      ...t, date: first.createdAt, by, byEmail: first.actor || "",
    };
  });
  return NextResponse.json({ tab, origin, counts, total: groups.length, page, perPage: PER_PAGE, rows });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const me = await enterpriseActor(sp.get("actor") || "");
  if (!me?.companyId) return handle(req);
  return sharedResponse(me.companyId, sp, () => handle(req), { freshMs: 20_000, maxStaleMs: 10 * 60_000, scope: "data-requests" });
}
