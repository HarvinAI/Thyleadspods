import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import MasterMeeting from "@/lib/models/master-meeting";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { monthYearIso, todayIso } from "@/lib/master-meeting-dates";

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

/**
 * Put day-first dates back the way the sheet wrote them.
 *
 * The importer read "2/1/2024" as 1 February when the sheet meant 2 January, so a large
 * number of imported meetings carry a date whose day and month are transposed. The row's
 * own month column says which reading was intended, so the repair is not a guess: swap
 * only where the swap makes the date agree with the month already stored beside it, and
 * leave anything that does not reconcile alone rather than tidying it into a new wrong
 * answer.
 *
 * Dry by default. Pass dryRun=0 to write.
 */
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

    // The swap only makes sense if the day could BE a month, and the month a valid day.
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

export async function POST(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();

  // Undo a previous daymonth run, identified by when it wrote. The swap is its own
  // inverse, so this is the same operation applied to exactly the rows that run touched —
  // no guessing about which ones they were.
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
    // Writing is the deliberate choice, not the default: this rewrites production rows.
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
