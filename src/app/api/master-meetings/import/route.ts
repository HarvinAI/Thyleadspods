import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import MasterMeeting from "@/lib/models/master-meeting";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { parseSpreadsheetId, parseGidFromUrl, listTabs, fetchTabRows } from "@/lib/google-sheets";
import { MEETING_STATUS_LABELS, type MeetingStatus } from "@/lib/client-data";
import { monthYearIso, todayIso } from "@/lib/master-meeting-dates";

export const maxDuration = 120;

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

const MONTH_IDX: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/**
 * Read a numeric d/m/y date the way the sheet wrote it.
 *
 * "2/1/2024" is ambiguous on its own, and `new Date` resolves it American-style as
 * 1 February. These sheets are written day-first, so that turned 2 January into
 * 1 February — 1,565 imported meetings landed in the wrong month, which is how February
 * and August meetings appeared under September.
 *
 * The row carries its own month in a separate column, so the ambiguity does not have to
 * be guessed: of the two readings, take the one whose month matches what the sheet says.
 * Only when there is no usable month column does it fall back to day-first, which is the
 * convention these sheets actually use.
 */
function numericIso(s: string, yearRaw: unknown, monthRaw: unknown): string {
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (!m) return "";
  const a = Number(m[1]);
  const b = Number(m[2]);
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  if (!y || y < 1990 || y > 2100) {
    const alt = Number(String(yearRaw ?? "").replace(/[^0-9]/g, ""));
    if (alt >= 1990 && alt <= 2100) y = alt; else return "";
  }

  const dayFirst = { day: a, month: b };   // 2/1/2024 -> 2 January
  const monthFirst = { day: b, month: a }; // 2/1/2024 -> 1 February
  const hint = MONTH_IDX[String(monthRaw ?? "").trim().toLowerCase().slice(0, 3)];

  const valid = (c: { day: number; month: number }) =>
    c.month >= 1 && c.month <= 12 && c.day >= 1 && c.day <= new Date(y, c.month, 0).getDate();

  const candidates = [dayFirst, monthFirst].filter(valid);
  if (candidates.length === 0) return "";
  const picked = (hint !== undefined ? candidates.find((c) => c.month - 1 === hint) : undefined) || candidates[0];
  return `${y}-${String(picked.month).padStart(2, "0")}-${String(picked.day).padStart(2, "0")}`;
}

function toIsoDay(dateRaw: unknown, yearRaw: unknown, monthRaw?: unknown): string {
  let s = String(dateRaw ?? "").trim();
  if (!s) return "";
  s = s.replace(/(\d{1,2})(st|nd|rd|th)\b/gi, "$1").trim();
  const yr = String(yearRaw ?? "").trim().replace(/[^0-9]/g, "");
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const parse = (str: string): string => {
    const d = new Date(str);
    if (Number.isFinite(d.getTime()) && d.getFullYear() > 1990 && d.getFullYear() < 2100) return fmt(d);
    return "";
  };
  // Before anything else: a bare d/m/y is ambiguous and `new Date` resolves it the wrong
  // way round for these sheets, so it never gets to see one.
  const numeric = numericIso(s, yearRaw, monthRaw);
  if (numeric) return numeric;

  const hasYear = /\b(19|20)\d{2}\b/.test(s);
  if (hasYear) { const iso = parse(s); if (iso) return iso; }
  if (yr) { const iso = parse(`${s} ${yr}`); if (iso) return iso; }
  const iso = parse(s);
  if (iso) return iso;
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) {
    let y = Number(m[3]); if (y < 100) y += 2000;
    const d = new Date(y, Number(m[1]) - 1, Number(m[2]));
    if (Number.isFinite(d.getTime())) return fmt(d);
  }
  return "";
}

type MasterDetail = {
  clientName: string; month: string; year: number; geo: string;
  meetingStatus: MeetingStatus; meetingDate: string; meetingTime: string;
  companyName: string; contactName: string; contactTitle: string; contactEmail: string;
  contactNumber: string; salesRep: string; outreachStatus: "email"; meetingLink: string;
};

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

  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    const map = new Map<string, unknown>();
    for (const [h, v] of Object.entries(row)) map.set(norm(h), v);
    for (const key of keys) { const v = map.get(norm(key)); if (v !== undefined && v !== null && String(v).trim() !== "") return String(v).trim(); }
    return "";
  };

  const docs: MasterDetail[] = [];
  for (const row of rows) {
    const clientName = pick(row, ["Client Name", "Client", "clientName"]);
    const companyName = pick(row, ["Account Name", "Account", "Company", "Company Name"]);
    if (!clientName && !companyName) continue;
    const yearRaw = pick(row, ["Year"]);
    const monthRaw = pick(row, ["Month"]);
    let meetingDate = toIsoDay(pick(row, ["Meeting Date", "Date"]), yearRaw, monthRaw);
    if (!meetingDate || meetingDate === todayIso()) meetingDate = monthYearIso(monthRaw, yearRaw) || (meetingDate === todayIso() ? "" : meetingDate);
    docs.push({
      clientName,
      month: monthRaw,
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
      outreachStatus: "email",
      meetingLink: "",
    });
  }

  let imported = 0;
  let skippedDuplicate = 0;
  const clients = new Set<string>();
  for (const d of docs) {
    if (d.clientName) clients.add(d.clientName);
    const dup = await MasterMeeting.findOne({
      clientName: d.clientName,
      companyName: d.companyName,
      contactEmail: d.contactEmail,
      meetingDate: d.meetingDate,
    }).select("_id").lean<{ _id: unknown } | null>();
    if (dup) { skippedDuplicate++; continue; }
    await MasterMeeting.create({ id: randomUUID(), importedBy: actor, ...d });
    imported++;
  }

  return NextResponse.json({
    ok: true,
    imported,
    skippedDuplicate,
    clients: clients.size,
    totalRows: rows.length,
  });
}
