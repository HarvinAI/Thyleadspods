import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import Template from "@/lib/models/template";
import ClientCampaign from "@/lib/models/client-campaign";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { fetchAllCampaigns } from "@/lib/smartlead";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Finds auto-imported templates sitting under a client that no longer has the campaign
// they came from — the residue of a campaign linked to the wrong client and later
// corrected. Reports by default; only deletes when explicitly told to.
//
// Ranked by whether the source campaign's name matches a DIFFERENT client, because that
// is the case that actually misleads: a client's own finished campaign leaving templates
// behind is just history, but another client's copy ranking as this one's best-performing
// email is wrong.

const norm = (s: string): string => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function isAdmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string } | null>();
  return u?.role === "superadmin" || u?.role === "admin";
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await isAdmin(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json(await scan(false, ""));
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  if (!(await isAdmin(actor))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  // Deleting is opt-in and, by default, limited to cross-client strays.
  const apply = body.apply === true;
  const onlyProject = String(body.projectId || "");
  return NextResponse.json(await scan(apply, onlyProject));
}

async function scan(apply: boolean, onlyProject: string) {
  await connectDB();
  const projects = await Project.find(onlyProject ? { id: onlyProject } : {})
    .select("id clientName smartleadCampaignIds")
    .lean<Array<{ id: string; clientName?: string; smartleadCampaignIds?: string[] }>>();

  const all = await fetchAllCampaigns().catch(() => [] as Array<{ id: number; name?: string }>);
  const campName = new Map(all.map((c) => [String(c.id), String(c.name || "")]));
  const clientKeys = projects
    .map((p) => ({ id: p.id, name: p.clientName || "", key: norm(p.clientName || "") }))
    .filter((c) => c.key.length >= 4);

  const crossClient: Array<Record<string, unknown>> = [];
  const ownHistory: Array<Record<string, unknown>> = [];
  let deleted = 0;

  for (const p of projects) {
    const pinned = new Set((p.smartleadCampaignIds || []).map((x) => String(x).trim()).filter(Boolean));
    const live = await ClientCampaign.find({ projectId: p.id, archived: { $ne: true } })
      .select("smartleadCampaignId").lean<Array<{ smartleadCampaignId?: number }>>();
    for (const c of live) if (c.smartleadCampaignId != null) pinned.add(String(c.smartleadCampaignId));

    const templates = await Template.find({ projectId: p.id, source: "smartlead-import" })
      .select("id name linkedCampaignIds").lean<Array<{ id: string; name?: string; linkedCampaignIds?: number[] }>>();

    for (const t of templates) {
      const ids = (t.linkedCampaignIds || []).map(String).filter(Boolean);
      if (!ids.length || ids.some((i) => pinned.has(i))) continue;

      const me = norm(p.clientName || "");
      const foreign = ids
        .map((i) => ({ id: i, cname: campName.get(i) || "" }))
        .filter((c) => c.cname && !(me && norm(c.cname).includes(me)))
        .map((c) => ({
          ...c,
          owner: clientKeys
            .filter((k) => k.id !== p.id && norm(c.cname).includes(k.key))
            .sort((a, b) => b.key.length - a.key.length)[0],
        }))
        .find((c) => c.owner);

      const row = {
        client: p.clientName, projectId: p.id, templateId: t.id,
        template: (t.name || "").slice(0, 60), campaigns: ids,
        campaignName: foreign?.cname || ids.map((i) => campName.get(i) || "?").join(", "),
        belongsTo: foreign?.owner?.name || null,
      };

      if (foreign) {
        crossClient.push(row);
        if (apply) {
          const r = await Template.deleteOne({ id: t.id, projectId: p.id });
          deleted += r.deletedCount || 0;
        }
      } else {
        ownHistory.push(row);
      }
    }
  }

  return {
    ok: true,
    apply,
    crossClient: { count: crossClient.length, items: crossClient.slice(0, 100) },
    ownHistory: { count: ownHistory.length, note: "the client's own finished campaigns — left alone" },
    deleted,
    hint: apply ? "cross-client templates removed" : "GET/POST without apply only reports; POST { apply: true } deletes the cross-client ones",
  };
}
