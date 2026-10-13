import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import MasterMeeting from "@/lib/models/master-meeting";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { monthYearIso, todayIso } from "@/lib/thyleads/master-meeting-dates";

export const maxDuration = 60;

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role === "superadmin";
}

const MONTH_IDX: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

async function repairDayMonth(dry: boolean) {
  const rows = await MasterMeeting.find({})
    .select("id month year meetingDate clientName companyName")
    .lean<Array<{ id: string; month?: string; year?: number; meetingDate?: string; clientName?: string; companyName?: string }>>();

  let alreadyRight = 0;
  let unresolved = 0;
  const planned: Array<{ id: string; from: string; to: string; month?: string; clientName?: string; companyName?: string }> = [];

  for (const r of rows) {
    const iso = String(r.meetingDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!iso) continue;
    const hint = MONTH_IDX[String(r.month || "").trim().toLowerCase().slice(0, 3)];
    if (hint === undefined) continue;

    const y = Number(iso[1]);
    const mm = Number(iso[2]);
    const dd = Number(iso[3]);
    if (mm - 1 === hint) { alreadyRight++; continue; }

    const canSwap = dd >= 1 && dd <= 12 && dd - 1 === hint && mm >= 1 && mm <= new Date(y, dd, 0).getDate();
    if (!canSwap) { unresolved++; continue; }

    const to = `${y}-${String(dd).padStart(2, "0")}-${String(mm).padStart(2, "0")}`;
    planned.push({ id: r.id, from: String(r.meetingDate), to, month: r.month, clientName: r.clientName, companyName: r.companyName });
  }

  if (!dry && planned.length > 0) {
    const BATCH = 500;
    for (let i = 0; i < planned.length; i += BATCH) {
      await MasterMeeting.bulkWrite(
        planned.slice(i, i + BATCH).map((c) => ({
          updateOne: { filter: { id: c.id }, update: { $set: { meetingDate: c.to } } },
        })),
        { ordered: false },
      );
    }
  }

  return {
    ok: true,
    mode: "daymonth",
    dryRun: dry,
    scanned: rows.length,
    alreadyCorrect: alreadyRight,
    wouldFix: planned.length,
    unresolved,
    samples: planned.slice(0, 10),
  };
}

async function repairFromColumns(dry: boolean) {
  const rows = await MasterMeeting.find({})
    .select("id month year meetingDate clientName companyName")
    .lean<Array<{ id: string; month?: string; year?: number; meetingDate?: string; clientName?: string; companyName?: string }>>();

  let consistent = 0;
  let noSignature = 0;
  const planned: Array<{ id: string; from: string; to: string; client?: string; company?: string }> = [];

  for (const r of rows) {
    const iso = String(r.meetingDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!iso) continue;
    const mIdx = MONTH_IDX[String(r.month || "").trim().toLowerCase().slice(0, 3)];
    const yr = Number(r.year);
    if (mIdx === undefined || !yr || yr < 1990 || yr > 2100) continue;

    const storedY = Number(iso[1]);
    const storedM = Number(iso[2]);
    const storedD = Number(iso[3]);

    if (storedY === yr && storedM - 1 === mIdx) { consistent++; continue; }

    if (storedD - 1 !== mIdx) { noSignature++; continue; }

    const trueMonth = mIdx + 1;
    const trueDay = storedM;
    if (trueDay < 1 || trueDay > new Date(yr, trueMonth, 0).getDate()) { noSignature++; continue; }

    const to = `${yr}-${String(trueMonth).padStart(2, "0")}-${String(trueDay).padStart(2, "0")}`;
    if (to === r.meetingDate) { consistent++; continue; }
    planned.push({ id: r.id, from: String(r.meetingDate), to, client: r.clientName, company: r.companyName });
  }

  const landing: Record<string, number> = {};
  for (const c of planned) landing[c.to.slice(0, 7)] = (landing[c.to.slice(0, 7)] || 0) + 1;
  const todayIsoStr = todayIso();
  const ontoToday = planned.filter((c) => c.to === todayIsoStr);
  const intoFuture = planned.filter((c) => c.to > todayIsoStr);

  if (!dry && planned.length > 0) {
    const BATCH = 500;
    for (let i = 0; i < planned.length; i += BATCH) {
      await MasterMeeting.bulkWrite(
        planned.slice(i, i + BATCH).map((c) => ({
          updateOne: { filter: { id: c.id }, update: { $set: { meetingDate: c.to } } },
        })),
        { ordered: false },
      );
    }
  }

  return {
    ok: true,
    mode: "columns",
    dryRun: dry,
    scanned: rows.length,
    alreadyConsistent: consistent,
    noSignatureLeftAlone: noSignature,
    wouldFix: planned.length,
    landsOnToday: ontoToday.length,
    landsInFuture: intoFuture.length,
    landingByMonth: Object.fromEntries(Object.entries(landing).sort()),
    samples: planned.slice(0, 8),
  };
}

export async function POST(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();

  if ((req.nextUrl.searchParams.get("mode") || "") === "columns") {
    return NextResponse.json(await repairFromColumns(req.nextUrl.searchParams.get("dryRun") !== "0"));
  }

  if ((req.nextUrl.searchParams.get("mode") || "") === "revert") {
    const from = new Date(String(req.nextUrl.searchParams.get("from") || ""));
    const to = new Date(String(req.nextUrl.searchParams.get("to") || ""));
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) {
      return NextResponse.json({ error: "from and to (ISO timestamps) required" }, { status: 400 });
    }
    const dry = req.nextUrl.searchParams.get("dryRun") !== "0";
    const rows = await MasterMeeting.find({ updatedAt: { $gte: from, $lte: to } })
      .select("id meetingDate month year")
      .lean<Array<{ id: string; meetingDate?: string; month?: string; year?: number }>>();
    const planned: Array<{ id: string; from: string; to: string }> = [];
    for (const r of rows) {
      const m = String(r.meetingDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) continue;
      planned.push({ id: r.id, from: String(r.meetingDate), to: `${m[1]}-${m[3]}-${m[2]}` });
    }
    if (!dry && planned.length > 0) {
      const BATCH = 500;
      for (let i = 0; i < planned.length; i += BATCH) {
        await MasterMeeting.bulkWrite(
          planned.slice(i, i + BATCH).map((c) => ({
            updateOne: { filter: { id: c.id }, update: { $set: { meetingDate: c.to } } },
          })),
          { ordered: false },
        );
      }
    }
    return NextResponse.json({ ok: true, mode: "revert", dryRun: dry, matched: rows.length, reverting: planned.length, samples: planned.slice(0, 8) });
  }

  if ((req.nextUrl.searchParams.get("mode") || "") === "daymonth") {
    return NextResponse.json(await repairDayMonth(req.nextUrl.searchParams.get("dryRun") !== "0"));
  }

  const today = todayIso();
  const bogus = await MasterMeeting.find({ meetingDate: today })
    .select("id month year clientName companyName meetingDate")
    .lean<Array<{ id: string; month?: string; year?: number; clientName?: string; companyName?: string; meetingDate?: string }>>();

  const changes: Array<{ clientName?: string; companyName?: string; from: string; to: string }> = [];
  for (const r of bogus) {
    const to = monthYearIso(r.month, r.year);
    await MasterMeeting.updateOne({ id: r.id }, { $set: { meetingDate: to } });
    changes.push({ clientName: r.clientName, companyName: r.companyName, from: today, to });
  }
  return NextResponse.json({ ok: true, today, fixed: changes.length, changes });
}
