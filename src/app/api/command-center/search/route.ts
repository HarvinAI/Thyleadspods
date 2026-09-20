import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Project from "@/lib/models/project";
import ClientDetail from "@/lib/models/client-detail";
import ClientCampaign from "@/lib/models/client-campaign";
import ProjectAccount from "@/lib/models/project-account";
import { enterpriseActor, sdrProjectId } from "@/lib/enterprise";

/**
 * One search box over the four things a head of sales looks people up by.
 *
 * An SDR, an account, a campaign and a meeting all live in different collections, and
 * before this the only way to find any of them was to remember which tab they were filed
 * under and search within it. The query is scoped the same way every other enterprise
 * route is — by the projects the company owns — so a company can only ever find its own.
 */

export const dynamic = "force-dynamic";

type Hit = { id: string; group: string; title: string; sub: string; href: string };

/** A user's typing is not a pattern. */
function safeRegex(q: string): RegExp {
  return new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").trim().toLowerCase();
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  if (!actor) return NextResponse.json({ error: "actor required" }, { status: 400 });
  if (q.length < 2) return NextResponse.json({ hits: [] });

  const ent = await enterpriseActor(actor);
  if (!ent) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const projectDocs = await Project.find({ companyId: ent.companyId })
    .select("id clientName clientId sdrEmail")
    .lean<Array<{ id: string; clientName?: string; clientId?: string; sdrEmail?: string }>>();

  // The head searches the company; anyone else searches their own book. Narrowing here
  // rather than in each query below means a new collection cannot be added without the
  // scope coming with it.
  const scoped = ent.entRole === "ent_admin"
    ? projectDocs
    : projectDocs.filter((p) => p.id === sdrProjectId(ent.companyId, ent.email));
  const ids = scoped.map((p) => String(p.id)).filter(Boolean);
  if (ids.length === 0) return NextResponse.json({ hits: [] });

  const rx = safeRegex(q);
  const nameById = new Map(scoped.map((p) => [String(p.id), String(p.clientName || p.id)]));

  const [meetings, campaigns, accounts] = await Promise.all([
    ClientDetail.find({
      projectId: { $in: ids },
      $or: [{ companyName: rx }, { contactName: rx }, { contactEmail: rx }, { salesRep: rx }],
    })
      .select("projectId id companyName contactName contactTitle meetingDate meetingStatus")
      .sort({ meetingDate: -1 })
      .limit(6)
      .lean<Array<{ projectId: string; id: string; companyName?: string; contactName?: string; contactTitle?: string; meetingDate?: string }>>(),
    ClientCampaign.find({ projectId: { $in: ids }, name: rx, archived: { $ne: true } })
      .select("id projectId name status")
      .limit(5)
      .lean<Array<{ id?: string; projectId?: string; name?: string; status?: string }>>(),
    ProjectAccount.find({ projectId: { $in: ids }, $or: [{ company: rx }, { domain: rx }] })
      .select("projectId company domain verified leadCount")
      .limit(6)
      .lean<Array<{ projectId: string; company?: string; domain?: string; verified?: boolean; leadCount?: number }>>(),
  ]);

  const hits: Hit[] = [];

  for (const p of scoped) {
    if (rx.test(String(p.clientName || "")) || rx.test(String(p.clientId || ""))) {
      hits.push({
        id: `sdr-${p.id}`,
        group: "SDRs",
        title: String(p.clientName || p.id),
        sub: String(p.clientId || "").trim() || "No territory set",
        href: `/client/${p.id}?tab=meetings`,
      });
    }
  }

  for (const m of meetings) {
    hits.push({
      id: `mtg-${m.projectId}-${m.id}`,
      group: "Meetings",
      title: String(m.companyName || m.contactName || "Meeting"),
      sub: [m.contactName, m.contactTitle, m.meetingDate].filter(Boolean).join(" · ") || nameById.get(m.projectId) || "",
      href: `/client/${m.projectId}?tab=meetings`,
    });
  }

  for (const c of campaigns) {
    hits.push({
      id: `camp-${c.id}`,
      group: "Campaigns",
      title: String(c.name || "Campaign"),
      sub: [nameById.get(String(c.projectId || "")), String(c.status || "").toLowerCase()].filter(Boolean).join(" · "),
      href: `/client/${c.projectId}?tab=campaigns`,
    });
  }

  for (const a of accounts) {
    hits.push({
      id: `acct-${a.projectId}-${a.domain}`,
      group: "Accounts",
      title: String(a.company || a.domain || ""),
      sub: [a.domain, a.verified ? "verified" : "not verified", `${a.leadCount || 0} leads`].filter(Boolean).join(" · "),
      href: `/client/${a.projectId}?tab=verified-accounts`,
    });
  }

  return NextResponse.json({ hits: hits.slice(0, 20) });
}
