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

/**
 * Contacts from our own data that can actually be dialled.
 *
 * Four fields and no more — name, number, role, company — because that is what a caller
 * reads off the screen while the phone is ringing. Everything else in a lead record is
 * for building a campaign, not for making a call.
 *
 * The awkward part is which source can supply them. Meeting Details carries a contact
 * number; Data Building and the Verified Database do not — not "sometimes not", but no
 * phone column at all across every client. So the sources are reported with their real
 * counts rather than offered as equals, and a source with nothing to give says why.
 */

type Row = { name: string; number: string; role: string; company: string; source: string };

/** A number worth dialling: enough digits to be real, once the noise is stripped. */
function callable(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  // Extensions and switchboard notes ("91-731-2720143 Ext. No. 111") arrive in this field,
  // so anything absurdly long is a note rather than a number.
  if (digits.length < 8 || digits.length > 15) return "";
  return toE164(String(raw || "").split(/ext/i)[0]);
}

/**
 * Some meeting records have the person and the job title in each other's fields.
 *
 * 29 of the 874 callable rows, almost all from one client's import — the contactName is
 * "Chief Marketing Officer" and the contactTitle is "Somish Kakadiya". Passed through
 * faithfully, the dialer would tell you that you are calling a job title.
 *
 * Corrected only when the evidence is one-sided: the name reads as a title AND the title
 * does not. Where both look like titles, or neither does, the record is left exactly as
 * stored — guessing at ambiguous rows would corrupt the 784 that are already right.
 *
 * This is a fix for display, not for the data. The underlying records still need mending
 * at the source.
 */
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

/** Case- and space-insensitive exact match on a hand-typed label. */
function label(name: string): RegExp {
  return new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
}

/**
 * The contacts a client can be called from, gathered from both places meetings live.
 *
 * There are two stores and they are not the same shape. Meeting Details — what the client
 * tab actually shows — is per-project, keyed on projectId. The master sheet is a separate
 * hand-labelled import keyed on a typed client name and nothing else.
 *
 * This used to read only the master sheet, which made it wrong in two ways at once. A
 * client renamed since its records were imported no longer matched its own rows: CT C4S
 * had 23 contacts sitting in its Meeting Details tab and the importer said "Nothing is
 * filed under CT C4S", because the master sheet still says "Clevertap". And two clients
 * whose records were typed under one label — Xflow TP and Xflow ITES, both filed as
 * "XFlow" — could only ever be offered the merged pile.
 *
 * Reading the project first fixes both: projectId does not change when someone edits the
 * client's name, and it separates two clients that share a label. The master sheet is
 * still read, matched against the current name *and every name this client has been
 * called before*, because it holds older records that never became project rows.
 */
async function fromMeetings(clientName: string, projectId: string, actor: string): Promise<Row[]> {
  const asked = clientName.trim();

  const project = projectId
    ? await Project.findOne({ id: projectId }).select("id clientName formerNames")
        .lean<{ id: string; clientName?: string; formerNames?: string[] } | null>()
    : asked
      // Scoped to what this person can actually see: the database is shared across
      // tenants, and an unscoped name lookup can land on somebody else's project.
      ? await Project.findOne({ ...(await scopeFor(actor)), clientName: label(asked) }).select("id clientName formerNames")
          .lean<{ id: string; clientName?: string; formerNames?: string[] } | null>()
      : null;

  // Every name this client's records could be filed under.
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

  // The project's own rows are what the client sees in its Meeting Details tab, so where
  // the same number appears in both, that is the version to keep.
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


/**
 * How many callable contacts each source can offer.
 *
 * Counted rather than assumed, so the picker can grey out a source with a reason instead
 * of opening onto an empty list that looks like a bug.
 */
export async function GET(req: NextRequest) {
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const source = (sp.get("source") || "").trim();

  const scope = await resolveDialerScope(sp.get("actor") || "", (sp.get("client") || "").trim());
  if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
  // A client can only ever import their own contacts, whatever they ask for.
  const client = scope.scope === "client" ? scope.client : (sp.get("client") || "").trim();

  if (!source) {
    const [meetingClients, projects, liveClients, labelRows] = await Promise.all([
      MasterMeeting.distinct("clientName", { contactNumber: { $nin: ["", null] } }) as Promise<string[]>,
      Project.find({}).select("id clientName").lean<Array<{ id: string; clientName?: string }>>(),
      // The Client Projects that are current and this person's to see.
      clientOptionsFor(scope.scope === "client" ? scope.client : "", sp.get("actor") || "").catch((): string[] => []),
      MasterMeeting.aggregate<{ _id: string; n: number }>([
        { $match: { contactNumber: { $nin: ["", null] } } },
        { $group: { _id: "$clientName", n: { $sum: 1 } } },
        { $sort: { n: -1 } },
      ]).catch(() => [] as Array<{ _id: string; n: number }>),
    ]);
    // Spellings of one client collapse into one label — see fromMeetings for why there
    // are three of Clevertap and two of Xflow.
    const merged = new Map<string, { name: string; count: number }>();
    for (const r of labelRows) {
      const name = String(r._id || "").trim();
      if (!name) continue;
      const k = name.toLowerCase();
      const hit = merged.get(k);
      if (hit) hit.count += r.n; else merged.set(k, { name, count: r.n });
    }
    const labelCounts = Array.from(merged.values()).sort((a, b) => b.count - a.count);
    // A phone column is either present in a client's imported leads or it is not; checking
    // one document per project is enough to know which.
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
          // The current, unarchived Client Projects — all of them.
          //
          // These were first intersected with the clients that actually had a contact on
          // file, to avoid offering an empty one. That hid real clients: meeting records
          // are labelled by hand and do not always carry the project's name — CT C4S's
          // contacts are filed under "Clevertap", Xflow TP's and Xflow ITES's under
          // "XFlow" — so those clients simply vanished from the picker with no explanation.
          // Better to offer the client and come back empty than to pretend it is not there.
          clients: liveClients,
          // Every label that actually has a contact behind it, with its count.
          //
          // Meeting records are labelled by hand and do not always carry the project's
          // name: Xflow TP's and Xflow ITES's contacts are filed under "XFlow", CT C4S's
          // under "Clevertap". Without this the importer could only say "nothing here",
          // which is true of the name and false of the data.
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

  // The client-specific dialer knows exactly which project it is on; the main dialer
  // passes a name and the lookup resolves it.
  const projectId = scope.scope === "client" ? scope.projectId : (sp.get("projectId") || "").trim();
  const rows = await fromMeetings(client, projectId, sp.get("actor") || "");
  return NextResponse.json({ rows, count: rows.length });
}
