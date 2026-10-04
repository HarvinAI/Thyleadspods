import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import MasterMeeting from "@/lib/models/master-meeting";
import ClientDetail from "@/lib/models/client-detail";
import LeadsSheet from "@/lib/models/leads-sheet";
import Project from "@/lib/models/project";
import { toE164 } from "@/lib/dialer-number";
import { resolveDialerScope } from "@/lib/dialer-scope";
import { clientOptionsFor } from "@/lib/dialer-client-list";
import { scopeFor } from "@/lib/tenancy";

export const dynamic = "force-dynamic";
export const maxDuration = 40;


type Row = { name: string; number: string; role: string; company: string; source: string };

function callable(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return "";
  return toE164(String(raw || "").split(/ext/i)[0]);
}

const TITLE_WORDS = /\b(chief|head|director|vp|vice president|president|manager|lead|specialist|officer|founder|owner|ceo|cto|cfo|cmo|coo|cdo|cio|avp|svp|gm|dgm|agm|analyst|engineer|executive|partner|principal|associate|consultant|architect|procurement|finance|operations)\b/i;

function unswap(name: string, role: string): { name: string; role: string } {
  const nameIsTitle = TITLE_WORDS.test(name);
  const roleIsTitle = TITLE_WORDS.test(role);
  return nameIsTitle && !roleIsTitle && role.trim() ? { name: role, role: name } : { name, role };
}

type MeetingRow = {
  clientName?: string; contactName?: string; contactTitle?: string;
  contactNumber?: string; companyName?: string;
};

function toRow(r: MeetingRow, label: string): Row {
  const fixed = unswap((r.contactName || "").trim(), (r.contactTitle || "").trim());
  return {
    name: fixed.name,
    number: callable(r.contactNumber || ""),
    role: fixed.role,
    company: (r.companyName || "").trim(),
    source: r.clientName || label,
  };
}

function label(name: string): RegExp {
  return new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
}

async function fromMeetings(clientName: string, projectId: string, actor: string): Promise<Row[]> {
  const asked = clientName.trim();

  const project = projectId
    ? await Project.findOne({ id: projectId }).select("id clientName formerNames")
        .lean<{ id: string; clientName?: string; formerNames?: string[] } | null>()
    : asked
      ? await Project.findOne({ ...(await scopeFor(actor)), clientName: label(asked) }).select("id clientName formerNames")
          .lean<{ id: string; clientName?: string; formerNames?: string[] } | null>()
      : null;

  const names = [...new Set([asked, project?.clientName || "", ...(project?.formerNames || [])]
    .map((n) => n.trim()).filter(Boolean))];

  const numbered = { contactNumber: { $nin: ["", null] } };
  const [own, master] = await Promise.all([
    project
      ? ClientDetail.find({ projectId: project.id, ...numbered })
          .select("clientName contactName contactTitle contactNumber companyName")
          .sort({ createdAt: -1 }).limit(3000).lean<MeetingRow[]>()
      : Promise.resolve([] as MeetingRow[]),
    names.length
      ? MasterMeeting.find({ clientName: { $in: names.map(label) }, ...numbered })
          .select("clientName contactName contactTitle contactNumber companyName")
          .sort({ createdAt: -1 }).limit(3000).lean<MeetingRow[]>()
      : Promise.resolve([] as MeetingRow[]),
  ]);

  const seen = new Set<string>();
  const out: Row[] = [];
  for (const r of [...own, ...master]) {
    const row = toRow(r, project?.clientName || asked);
    if (!row.number || seen.has(row.number)) continue;
    seen.add(row.number);
    out.push(row);
  }
  return out;
}


export async function GET(req: NextRequest) {
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const source = (sp.get("source") || "").trim();

  const scope = await resolveDialerScope(sp.get("actor") || "", (sp.get("client") || "").trim());
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  const client = scope.scope === "client" ? scope.client : (sp.get("client") || "").trim();

  if (!source) {
    const [meetingClients, projects, liveClients, labelRows] = await Promise.all([
      MasterMeeting.distinct("clientName", { contactNumber: { $nin: ["", null] } }) as Promise<string[]>,
      Project.find({}).select("id clientName").lean<Array<{ id: string; clientName?: string }>>(),
      clientOptionsFor(scope.scope === "client" ? scope.client : "", sp.get("actor") || "").catch((): string[] => []),
      MasterMeeting.aggregate<{ _id: string; n: number }>([
        { $match: { contactNumber: { $nin: ["", null] } } },
        { $group: { _id: "$clientName", n: { $sum: 1 } } },
        { $sort: { n: -1 } },
      ]).catch(() => [] as Array<{ _id: string; n: number }>),
    ]);
    const merged = new Map<string, { name: string; count: number }>();
    for (const r of labelRows) {
      const name = String(r._id || "").trim();
      if (!name) continue;
      const k = name.toLowerCase();
      const hit = merged.get(k);
      if (hit) hit.count += r.n; else merged.set(k, { name, count: r.n });
    }
    const labelCounts = Array.from(merged.values()).sort((a, b) => b.count - a.count);
    const sample = await LeadsSheet.findOne({ "rows.0": { $exists: true } }).select("rows").lean<{ rows?: Array<{ extras?: Record<string, string> }> } | null>();
    const leadKeys = new Set<string>();
    for (const r of (sample?.rows || []).slice(0, 200)) for (const k of Object.keys(r.extras || {})) leadKeys.add(k);
    const leadsHavePhone = [...leadKeys].some((k) => /phone|mobile|contact_no|whatsapp/i.test(k));

    return NextResponse.json({
      scope: scope.scope,
      client: scope.client,
      sources: [
        {
          key: "meetings",
          label: "Meeting Details",
          available: true,
          clients: liveClients,
          labels: scope.scope === "client" ? [] : labelCounts,
          note: "Contacts you've already met — these carry a phone number, role and company.",
        },
        {
          key: "leads",
          label: "Data Building",
          available: leadsHavePhone,
          clients: [],
          note: leadsHavePhone ? "" : "Imported leads carry email, title and company but no phone number, so there is nothing to dial.",
        },
        {
          key: "verified",
          label: "Verified Database",
          available: leadsHavePhone,
          clients: [],
          note: leadsHavePhone ? "" : "Built from the same rows as Data Building, which carry no phone number.",
        },
      ],
      projects: projects.map((p) => ({ id: p.id, name: p.clientName || p.id })),
    });
  }

  if (source !== "meetings") {
    return NextResponse.json({
      rows: [],
      reason: "That source has no phone numbers to import — only Meeting Details records a contact number.",
    });
  }

  const projectId = scope.scope === "client" ? scope.projectId : (sp.get("projectId") || "").trim();
  const rows = await fromMeetings(client, projectId, sp.get("actor") || "");
  return NextResponse.json({ rows, count: rows.length });
}
