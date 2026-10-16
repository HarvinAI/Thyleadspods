import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import AeEvent from "@/lib/models/ae-event";
import Project from "@/lib/models/project";
import UserModel from "@/lib/models/user";
import { meetingStartOf } from "@/lib/enterprise/ae-meetings";

export type AeBlock = { start: number; end: number; label: string; key: string };

type Exclude = { projectId?: string; id?: string; eventId?: string };

const IGNORED_STATUS = new Set(["pipeline", "noShow"]);

export async function aeMeetingBlocks(companyId: string, aeEmail: string, exclude: Exclude = {}): Promise<AeBlock[]> {
  const email = String(aeEmail || "").toLowerCase().trim();
  if (!companyId || !email) return [];
  await connectDB();
  const projects = await Project.find({ companyId }).select("id").lean<Array<{ id: string }>>();
  const pids = projects.map((p) => p.id).filter(Boolean);
  const [details, events] = await Promise.all([
    pids.length
      ? ClientDetail.find({ projectId: { $in: pids }, assignedAe: email, sdrState: { $ne: "cancelled" } })
        .select("projectId id meetingAt meetingDate meetingTime durationMin companyName contactName meetingStatus")
        .lean<Array<Record<string, unknown> & { projectId: string; id: string }>>()
      : Promise.resolve([] as Array<Record<string, unknown> & { projectId: string; id: string }>),
    AeEvent.find({ companyId, ownerEmail: email, status: { $ne: "cancelled" } })
      .select("id startAt durationMin title company")
      .lean<Array<{ id: string; startAt?: number; durationMin?: number; title?: string; company?: string }>>(),
  ]);
  const out: AeBlock[] = [];
  for (const d of details) {
    if (IGNORED_STATUS.has(String(d.meetingStatus || ""))) continue;
    if (exclude.projectId && exclude.id && d.projectId === exclude.projectId && String(d.id) === exclude.id) continue;
    const start = meetingStartOf(d);
    if (!start) continue;
    const dur = Math.max(15, Number(d.durationMin) || 30);
    out.push({ start, end: start + dur * 60_000, label: String(d.companyName || d.contactName || "Meeting"), key: `${d.projectId}:${d.id}` });
  }
  for (const e of events) {
    if (exclude.eventId && e.id === exclude.eventId) continue;
    const start = Number(e.startAt) || 0;
    if (!start) continue;
    const dur = Math.max(15, Number(e.durationMin) || 30);
    out.push({ start, end: start + dur * 60_000, label: String(e.title || e.company || "Meeting"), key: `ae:${e.id}` });
  }
  return out;
}

export async function aeConflict(input: {
  companyId: string; aeEmail: string; start: number; durationMin: number; tz?: string; exclude?: Exclude;
}): Promise<string> {
  const start = Number(input.start) || 0;
  if (!start) return "";
  const end = start + Math.max(15, Number(input.durationMin) || 30) * 60_000;
  const blocks = await aeMeetingBlocks(input.companyId, input.aeEmail, input.exclude || {});
  const hit = blocks.find((b) => b.start < end && b.end > start);
  if (!hit) return "";
  const u = await UserModel.findOne({ email: String(input.aeEmail).toLowerCase() }).select("name").lean<{ name?: string } | null>();
  const name = u?.name || input.aeEmail;
  const timeZone = validZone(input.tz) || "Asia/Kolkata";
  const time = new Date(hit.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const day = new Date(hit.start).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });
  return `${name} already has a meeting at ${time} on ${day} — pick another slot`;
}

function validZone(tz?: string): string {
  const z = String(tz || "").trim();
  if (!z) return "";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return z;
  } catch {
    return "";
  }
}
