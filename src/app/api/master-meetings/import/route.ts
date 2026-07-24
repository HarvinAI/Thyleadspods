import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import ClientDetail from "@/lib/models/client-detail";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { parseSpreadsheetId, parseGidFromUrl, listTabs, fetchTabRows } from "@/lib/google-sheets";
import { nextMeetingId } from "@/lib/meeting-id";
import { MEETING_STATUS_LABELS, type MeetingStatus } from "@/lib/client-data";

export const maxDuration = 90;

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

const STATUS_LOOKUP: Record<string, MeetingStatus> = (() => {
  const map: Record<string, MeetingStatus> = {};
  for (const [key, label] of Object.entries(MEETING_STATUS_LABELS)) {
    map[norm(key)] = key as MeetingStatus;
    map[norm(label)] = key as MeetingStatus;
  }
  const alias: Record<string, MeetingStatus> = {
    meetingdone: "done", meetinghappened: "done", completed: "done", meetingcompleted: "done", happened: "done",
    meetingscheduled: "scheduled", upcoming: "scheduled",
    signedup: "signupCompleted", signupdone: "signupCompleted",
    demoshared: "demoLinkShared", demolinkshare: "demoLinkShared",
    notint: "notInterested", noshowup: "noShow",
  };
  return { ...map, ...alias };
})();

function toStatus(raw: unknown): MeetingStatus {
  return STATUS_LOOKUP[norm(raw)] || "scheduled";
}

function toIsoDay(dateRaw: unknown, yearRaw: unknown): string {
  const s = String(dateRaw ?? "").trim();
  if (!s) return "";
  const yr = String(yearRaw ?? "").trim().replace(/\.0$/, "");
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const parse = (str: string): string => {
    const d = new Date(str);
    if (Number.isFinite(d.getTime()) && d.getFullYear() > 1990 && d.getFullYear() < 2100) return fmt(d);
    return "";
  };
  let iso = parse(s);
  if (iso) return iso;
  if (yr) { iso = parse(`${s} ${yr}`); if (iso) return iso; }
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) {
    let y = Number(m[3]); if (y < 100) y += 2000;
    const d = new Date(y, Number(m[1]) - 1, Number(m[2]));
    if (Number.isFinite(d.getTime())) return fmt(d);
  }
  return yr ? `${s} ${yr}`.trim() : s;
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; sheetUrl?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }

  const actor = String(body.actor || "").toLowerCase().trim();
  const role = await actorRole(actor);
  if (role !== "superadmin" && role !== "admin") {
    return NextResponse.json({ error: "Forbidden — admins only" }, { status: 403 });
  }

  const sheetUrl = String(body.sheetUrl || "").trim();
  if (!sheetUrl) return NextResponse.json({ error: "Google Sheet URL is required" }, { status: 400 });

  const spreadsheetId = parseSpreadsheetId(sheetUrl);
  if (!spreadsheetId) return NextResponse.json({ error: "Couldn't read a Google Sheet ID from that URL" }, { status: 400 });

  let rows: Record<string, unknown>[];
  try {
    const tabs = await listTabs(spreadsheetId);
    if (tabs.length === 0) return NextResponse.json({ error: "The sheet has no tabs" }, { status: 400 });
    const gid = parseGidFromUrl(sheetUrl);
    const tab = (gid != null ? tabs.find((t) => t.sheetId === gid) : null) || tabs[0];
    rows = await fetchTabRows(spreadsheetId, tab.title);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Couldn't read the sheet";
    return NextResponse.json({ error: `Couldn't read the sheet. Make sure it's shared with the service account or set to 'Anyone with the link can view'. (${msg})` }, { status: 400 });
  }

  await connectDB();
  const projects = await Project.find({}).select("id clientName").lean<{ id: string; clientName?: string }[]>();
  const projByName = new Map<string, { id: string; clientName: string }>();
  for (const p of projects) {
    const k = norm(p.clientName || "");
    if (k && !projByName.has(k)) projByName.set(k, { id: p.id, clientName: p.clientName || "" });
  }
  function resolveClient(nameRaw: unknown): { id: string; clientName: string } | null {
    const k = norm(nameRaw);
    if (!k) return null;
    if (projByName.has(k)) return projByName.get(k)!;
    const partial = projects.filter((p) => { const pk = norm(p.clientName || ""); return pk && (pk.includes(k) || k.includes(pk)); });
    if (partial.length === 1) return { id: partial[0].id, clientName: partial[0].clientName || "" };
    return null;
  }

  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    const map = new Map<string, unknown>();
    for (const [h, v] of Object.entries(row)) map.set(norm(h), v);
    for (const key of keys) { const v = map.get(norm(key)); if (v !== undefined && v !== null && String(v).trim() !== "") return String(v).trim(); }
    return "";
  };

  type ImportDetail = {
    projectId: string; clientName: string; month: string; year: number; geo: string;
    meetingStatus: MeetingStatus; meetingDate: string; meetingTime: string;
    companyName: string; contactName: string; contactTitle: string; contactEmail: string;
    contactNumber: string; salesRep: string; outreachStatus: "email"; meetingLink: string; accountManager: string;
  };
  let imported = 0;
  let skippedDuplicate = 0;
  const unmatched = new Set<string>();
  const docs: ImportDetail[] = [];

  for (const row of rows) {
    const clientRaw = pick(row, ["Client Name", "Client", "clientName"]);
    const companyName = pick(row, ["Account Name", "Account", "Company", "Company Name"]);
    if (!clientRaw && !companyName) continue;
    const resolved = resolveClient(clientRaw);
    if (!resolved) { if (clientRaw) unmatched.add(clientRaw); continue; }

    const yearRaw = pick(row, ["Year"]);
    const meetingDate = toIsoDay(pick(row, ["Meeting Date", "Date"]), yearRaw);
    const detail = {
      projectId: resolved.id,
      clientName: resolved.clientName,
      month: pick(row, ["Month"]),
      year: Number(String(yearRaw).replace(/[^0-9]/g, "")) || 0,
      geo: pick(row, ["Geo"]),
      meetingStatus: toStatus(pick(row, ["Status", "Meeting Status"])),
      meetingDate,
      meetingTime: pick(row, ["Meeting Time", "Time"]),
      companyName,
      contactName: pick(row, ["Contact Name", "Contact"]),
      contactTitle: pick(row, ["Contact Title", "Title"]),
      contactEmail: pick(row, ["Contact Email", "Email"]),
      contactNumber: pick(row, ["Contact Number", "Phone", "Number"]),
      salesRep: "Rahul",
      outreachStatus: "email" as const,
      meetingLink: "",
      accountManager: "",
    };
    docs.push(detail);
  }

  for (const detail of docs) {
    const dup = await ClientDetail.findOne({
      projectId: detail.projectId,
      companyName: detail.companyName,
      contactEmail: detail.contactEmail,
      meetingDate: detail.meetingDate,
    }).select("_id").lean<{ _id: unknown } | null>();
    if (dup) { skippedDuplicate++; continue; }
    const meetingId = await nextMeetingId(detail.clientName as string);
    await ClientDetail.create({ id: randomUUID(), meetingId, ...detail });
    imported++;
  }

  return NextResponse.json({
    ok: true,
    imported,
    skippedDuplicate,
    unmatchedClients: Array.from(unmatched),
    totalRows: rows.length,
  });
}
