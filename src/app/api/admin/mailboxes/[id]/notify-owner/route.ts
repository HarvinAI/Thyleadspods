import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import Notification from "@/lib/models/notification";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

function baseTokens(domain: string): string[] {
  const out = new Set<string>();
  const clean = domain.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
  const tldDropped = clean.replace(/\.(com|in|io|co|ai|net|org|app|tech|biz|tools|connect|us|uk|info|cloud|live|me|store|so)$/, "");
  for (const candidate of [clean, tldDropped]) {
    if (!candidate) continue;
    const parts = candidate.split(/[^a-z0-9]+/).filter((p) => p.length >= 4);
    for (const p of parts) out.add(p);
    const noTld = candidate.split(".")[0];
    if (noTld && noTld.length >= 4) out.add(noTld);
  }
  return Array.from(out);
}

function normalizeClientName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").trim().toLowerCase();
  const role = await actorRole(actor);
  if (!["superadmin", "admin"].includes(role)) {
    return NextResponse.json({ error: "Forbidden — admin or superadmin only" }, { status: 403 });
  }
  if (!actor) return NextResponse.json({ error: "actor email required" }, { status: 400 });
  const fromEmail = String(body.fromEmail || "").trim();
  if (!fromEmail) return NextResponse.json({ error: "fromEmail required" }, { status: 400 });
  const reason = String(body.reason || "").trim();
  const explicitProjectIds: string[] = Array.isArray(body.projectIds) ? body.projectIds.map(String).filter(Boolean) : [];

  await connectDB();

  // Discover matching clients:
  //  1. Any project the caller explicitly named (mailbox-on-campaign attachment).
  //  2. Any project whose clientName matches a token derived from the email domain
  //     (e.g. benny@actyvaitools.com → tokens [actyvaitools, actyv] → matches client "Actyv").
  const domain = fromEmail.split("@")[1] || "";
  const tokens = baseTokens(domain);
  const candidateProjects = await Project.find({}).select("id clientName assignedMembers assignedPod").lean<Array<{ id: string; clientName?: string; assignedMembers?: string[]; assignedPod?: string }>>();
  const matched = new Map<string, { id: string; clientName: string; assignedMembers: string[]; assignedPod: string }>();
  for (const p of candidateProjects) {
    const norm = normalizeClientName(p.clientName || "");
    const isExplicit = explicitProjectIds.includes(p.id);
    const matchesDomain = norm.length >= 3 && tokens.some((t) => norm.includes(t) || t.includes(norm));
    if (!isExplicit && !matchesDomain) continue;
    matched.set(p.id, {
      id: p.id,
      clientName: p.clientName || p.id,
      assignedMembers: p.assignedMembers || [],
      assignedPod: p.assignedPod || "",
    });
  }

  const recipients = new Set<string>();
  const podIds = new Set<string>();
  const matchedClientNames: string[] = [];
  for (const m of matched.values()) {
    matchedClientNames.push(m.clientName);
    for (const e of m.assignedMembers) {
      const cleanE = String(e || "").toLowerCase().trim();
      if (cleanE) recipients.add(cleanE);
    }
    if (m.assignedPod) podIds.add(m.assignedPod);
  }

  // Always notify the actor too so they see the action confirmed in the bell.
  recipients.add(actor);

  const clientLabel = matchedClientNames.length ? ` for ${matchedClientNames.slice(0, 3).join(", ")}${matchedClientNames.length > 3 ? ` +${matchedClientNames.length - 3} more` : ""}` : "";
  const reasonSuffix = reason ? ` — ${reason}` : "";
  const message = `Sending mailbox ${fromEmail} is blocked${clientLabel}${reasonSuffix}. Reconnect it to resume outreach.`;
  const importantFields = {
    important: true,
    kind: "mailbox-ban",
    actionLabel: "Solve the Problem",
    actionUrl: `https://app.smartlead.ai/app/email-account/${encodeURIComponent(id)}/warmup?email=${encodeURIComponent(fromEmail)}`,
    meta: { fromEmail, mailboxId: id, clients: matchedClientNames },
  };

  const docs: Array<Record<string, unknown>> = [];
  for (const email of recipients) {
    docs.push({ forRole: email === actor ? "superadmin" : "pod", forUserEmail: email, forPodId: "", message, ...importantFields });
  }
  for (const podId of podIds) {
    docs.push({ forRole: "pod", forPodId: podId, forUserEmail: "", message, ...importantFields });
  }

  if (docs.length === 0) {
    return NextResponse.json({ ok: false, error: "No assigned team members for this domain. Assign members to the matching client." }, { status: 422 });
  }

  await Notification.insertMany(docs);

  return NextResponse.json({
    ok: true,
    mailboxId: id,
    fromEmail,
    domainTokens: tokens,
    matchedClients: matchedClientNames,
    notified: {
      members: Array.from(recipients),
      pods: Array.from(podIds),
      total: docs.length,
    },
  });
}
