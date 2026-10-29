import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { actorRole } from "@/lib/execution/access";
import { BuildLead } from "@/lib/models/build-run";
import LeadsSheet from "@/lib/models/leads-sheet";
import { englishPlaces, fixLocationText, isLatin } from "@/lib/enterprise/places";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z]+/g, " ").trim();

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if ((await actorRole(String(body.actor || ""))) !== "superadmin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const after = String(body.after || "");
  const limit = Math.max(50, Math.min(3000, Number(body.limit) || 1500));

  const leads = await BuildLead.find({ "enriched.person_location": { $nin: ["", null] }, ...(after ? { _id: { $gt: after } } : {}) })
    .sort({ _id: 1 }).limit(limit).select("_id enriched").lean<Array<{ _id: unknown; enriched?: Record<string, string> }>>();
  const names = new Set<string>();
  for (const l of leads) for (const b of String(l.enriched?.person_location || "").split(",")) if (b.trim() && !isLatin(b.trim())) names.add(b.trim());
  await englishPlaces(Array.from(names));
  let fixed = 0;
  const ops: Array<Record<string, unknown>> = [];
  for (const l of leads) {
    const e = l.enriched || {};
    const r = await fixLocationText(String(e.person_location || ""));
    if (!r) continue;
    const set: Record<string, string> = {};
    if (r.location && r.location !== e.person_location) set["enriched.person_location"] = r.location;
    if (r.parts.city && !e.person_city) set["enriched.person_city"] = r.parts.city;
    if (r.parts.state && !e.person_state) set["enriched.person_state"] = r.parts.state;
    if (r.parts.country && !e.person_country) set["enriched.person_country"] = r.parts.country;
    if (!Object.keys(set).length) continue;
    ops.push({ updateOne: { filter: { _id: l._id }, update: { $set: set } } });
    fixed += 1;
  }
  if (ops.length) await BuildLead.bulkWrite(ops as Parameters<typeof BuildLead.bulkWrite>[0], { ordered: false });

  let sheetCells = 0;
  if (!after && body.sheets !== false) {
    const sheets = await LeadsSheet.find({ "columns.label": { $exists: true } }).select("_id rows columns").lean<Array<{ _id: unknown; columns?: Array<{ key: string; label: string }>; rows?: Array<{ extras?: Record<string, unknown> }> }>>();
    for (const sh of sheets) {
      const col = (sh.columns || []).find((c) => ["lead location", "person location", "contact location"].includes(norm(c.label)));
      if (!col) continue;
      const set: Record<string, string> = {};
      for (let i = 0; i < (sh.rows || []).length; i++) {
        const v = String(sh.rows![i].extras?.[col.key] ?? "");
        if (!v || isLatin(v)) continue;
        const r = await fixLocationText(v);
        if (r?.location && r.location !== v) { set[`rows.${i}.extras.${col.key}`] = r.location; sheetCells += 1; }
      }
      if (Object.keys(set).length) await LeadsSheet.updateOne({ _id: sh._id }, { $set: set });
    }
  }
  const last = leads.length ? String(leads[leads.length - 1]._id) : "";
  return NextResponse.json({ ok: true, scanned: leads.length, fixed, sheetCells, next: leads.length === limit ? last : "" });
}
