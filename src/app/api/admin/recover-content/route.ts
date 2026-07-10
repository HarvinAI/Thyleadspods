import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import SmartleadCache from "@/lib/models/smartlead-cache";
import Template from "@/lib/models/template";
import { recordPipelineLead, isTrackedPipelineCategory } from "@/lib/pipeline-leads";
import { fetchCampaignLeads } from "@/lib/smartlead";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const PROJECT_ID = "p1";

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return (u?.role || "") === "superadmin";
}

function asArray(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (data && typeof data === "object") {
    for (const k of ["data", "leads", "records", "items"]) {
      const v = (data as Record<string, unknown>)[k];
      if (Array.isArray(v)) return v as Record<string, unknown>[];
    }
  }
  return [];
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (!(await isSuperadmin(String(body.actor || "")))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();
  const only = String(body.part || "all");
  const out: Record<string, unknown> = {};

  // Campaign ids + per-email job title from the recovered master-leads cache.
  const master = await SmartleadCache.findOne({ path: `master-leads:${PROJECT_ID}` }).lean<{ data?: { campaigns?: Array<{ id?: number }>; leads?: Array<{ email?: string; jobTitle?: string }> } }>();
  const campaignIds = (master?.data?.campaigns || []).map((c) => Number(c.id)).filter(Boolean);
  const titleByEmail = new Map<string, string>();
  for (const l of master?.data?.leads || []) {
    const e = (l.email || "").toLowerCase();
    if (e && l.jobTitle) titleByEmail.set(e, String(l.jobTitle));
  }

  // ── Pipeline / meetings: replay tracked-category leads through recordPipelineLead ──
  if (only === "all" || only === "pipeline") {
    const catDoc = await SmartleadCache.findOne({ path: "/leads/fetch-categories" }).lean<{ data?: Array<{ id?: number; name?: string }> }>();
    const catMap = new Map<number, string>();
    for (const c of catDoc?.data || []) if (c.id != null && c.name) catMap.set(Number(c.id), String(c.name));

    let scanned = 0, tracked = 0, recorded = 0;
    const reasons: Record<string, number> = {};
    for (const cid of campaignIds) {
      const pages = await SmartleadCache.find({ path: { $regex: `^/campaigns/${cid}/leads\\?` } }).lean<{ data?: unknown }[]>();
      const seen = new Set<string>();
      for (const pg of pages) {
        for (const row of asArray(pg.data)) {
          const catId = Number((row as { lead_category_id?: number }).lead_category_id || 0);
          if (!catId) continue;
          const catName = catMap.get(catId) || "";
          if (!isTrackedPipelineCategory(catName)) continue;
          const lead = (row as { lead?: Record<string, unknown> }).lead || {};
          const email = String(lead.email || "").toLowerCase();
          const dk = `${cid}:${email}`;
          if (!email || seen.has(dk)) continue;
          seen.add(dk);
          scanned++; tracked++;
          const r = await recordPipelineLead({
            leadId: Number(lead.id) || 0,
            campaignId: cid,
            category: catName,
            lead: {
              first_name: String(lead.first_name || ""),
              last_name: String(lead.last_name || ""),
              email,
              company_name: String(lead.company_name || ""),
              job_title: titleByEmail.get(email) || String((lead as { job_title?: string }).job_title || ""),
              phone_number: String(lead.phone_number || ""),
            },
            source: "refresh",
          });
          if (r.recorded) recorded++;
          else reasons[r.reason || "?"] = (reasons[r.reason || "?"] || 0) + 1;
        }
      }
    }
    out.pipeline = { campaignsScanned: campaignIds.length, categorizedLeads: tracked, meetingsRecorded: recorded, skipped: reasons };
  }

  // ── Pipeline LIVE: page a single campaign's leads from Smartlead for full
  //     category coverage (the cache only holds partial pages). Loop the 38
  //     campaign ids from the caller, one per request, to avoid timeouts. ──
  if (only === "pipeline-live") {
    const cid = Number(body.campaign || 0);
    if (!cid) return NextResponse.json({ error: "campaign id required" }, { status: 400 });
    const catDoc = await SmartleadCache.findOne({ path: "/leads/fetch-categories" }).lean<{ data?: Array<{ id?: number; name?: string }> }>();
    const catMap = new Map<number, string>();
    for (const c of catDoc?.data || []) if (c.id != null && c.name) catMap.set(Number(c.id), String(c.name));

    let total = 0, scanned = 0, tracked = 0, recorded = 0;
    const reasons: Record<string, number> = {};
    const seen = new Set<string>();
    for (let offset = 0; offset < 20000; offset += 100) {
      const resp = await fetchCampaignLeads(String(cid), { limit: 100, offset, force: true }).catch(() => ({ total_leads: 0, data: [] }));
      total = resp.total_leads || total;
      const rows = resp.data || [];
      if (rows.length === 0) break;
      for (const row of rows) {
        scanned++;
        const catId = Number(row.campaign_lead_map?.lead_category_id ?? row.lead_category_id ?? 0);
        if (!catId) continue;
        const catName = catMap.get(catId) || "";
        if (!isTrackedPipelineCategory(catName)) continue;
        const lead = (row.lead || {}) as Record<string, unknown>;
        const email = String(lead.email || "").toLowerCase();
        if (!email || seen.has(email)) continue;
        seen.add(email);
        tracked++;
        const r = await recordPipelineLead({
          leadId: Number(lead.id) || 0,
          campaignId: cid,
          category: catName,
          lead: {
            first_name: String(lead.first_name || ""),
            last_name: String(lead.last_name || ""),
            email,
            company_name: String(lead.company_name || ""),
            job_title: titleByEmail.get(email) || String(lead.job_title || ""),
            phone_number: String(lead.phone_number || ""),
          },
          source: "refresh",
        });
        if (r.recorded) recorded++;
        else reasons[r.reason || "?"] = (reasons[r.reason || "?"] || 0) + 1;
      }
      if (offset + 100 >= total) break;
    }
    out.pipelineLive = { campaign: cid, totalLeads: total, scanned, categorized: tracked, meetingsRecorded: recorded, skipped: reasons };
  }

  // ── Templates: restore p1's template library from the cached snapshot ──
  if (only === "all" || only === "templates") {
    const tl = await SmartleadCache.findOne({ path: "route:template-library" }).lean<{ data?: { templates?: Array<Record<string, unknown>> } }>();
    const all = tl?.data?.templates || [];
    const mine = all.filter((t) => String(t.projectId) === PROJECT_ID);
    let restored = 0;
    for (const t of mine) {
      const id = String(t.id || "");
      if (!id) continue;
      const doc: Record<string, unknown> = { ...t };
      delete doc._id; delete doc.__v;
      await Template.updateOne({ id }, { $set: doc }, { upsert: true });
      restored++;
    }
    out.templates = { inLibraryCache: all.length, restoredForP1: restored };
  }

  return NextResponse.json({ ok: true, ...out });
}
