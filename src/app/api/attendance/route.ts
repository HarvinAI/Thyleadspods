import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import Attendance from "@/lib/models/attendance";
import UserModel from "@/lib/models/user";
import { tenancyOf } from "@/lib/tenancy";
import DeletedSeedEmail from "@/lib/models/deleted-seed-email";
import { SEED_USERS, REMOVED_SEED_EMAILS } from "@/lib/seed-users";

function rosterToken(s: string): string {
  return (s || "").trim().toLowerCase().split(/\s+/)[0] || "";
}

async function removedRosterTokens(): Promise<string[]> {
  const tomb = await DeletedSeedEmail.find({}).select("email").lean<{ email?: string }[]>();
  const emails = new Set<string>([
    ...REMOVED_SEED_EMAILS.map((e) => e.toLowerCase()),
    ...tomb.map((d) => (d.email || "").toLowerCase()).filter(Boolean),
  ]);
  const tokens = new Set<string>();
  for (const email of emails) {
    const local = email.split("@")[0];
    if (local) tokens.add(local);
    const seed = SEED_USERS.find((u) => u.email.toLowerCase() === email);
    if (seed?.name) tokens.add(rosterToken(seed.name));
  }
  return Array.from(tokens);
}

const IST_TZ = "Asia/Kolkata";
const IST_OFFSET = "+05:30";

function istNow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TZ,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const m: Record<string, string> = {};
  for (const p of parts) if (p.type !== "literal") m[p.type] = p.value;
  return {
    date: `${m.year}-${m.month}-${m.day}`,
    time: `${m.hour}:${m.minute}`,
    epochMs: now.getTime(),
  };
}

const AUTO_PUNCH_OUT_TIME = "18:30";

interface StaleRecord {
  _id: unknown;
  date: string;
  punchIn?: string | null;
  punchOut?: string | null;
  prevMinutes?: number;
  rePunchLog?: string;
}

async function autoClosePastSessions(filter: Record<string, unknown>) {
  const { date: todayDate } = istNow();
  const stale = await Attendance.find({
    ...filter,
    date: { $lt: todayDate },
    punchIn: { $ne: null },
    punchOut: null,
  }).lean<StaleRecord[]>();
  if (stale.length === 0) return;
  for (const r of stale) {
    if (!r.punchIn) continue;
    const inTimeMs = new Date(`${r.date}T${r.punchIn}:00${IST_OFFSET}`).getTime();
    const outTimeMs = new Date(`${r.date}T${AUTO_PUNCH_OUT_TIME}:00${IST_OFFSET}`).getTime();
    const sessionMinutes = Math.max(0, Math.round((outTimeMs - inTimeMs) / 60000));
    const totalMinutes = (r.prevMinutes || 0) + sessionMinutes;
    const status = totalMinutes >= 240 ? "present" : "half-day";
    const autoLog = `Auto punch-out at ${AUTO_PUNCH_OUT_TIME} (missed punch-out)`;
    const newLog = r.rePunchLog ? `${r.rePunchLog}\n${autoLog}` : autoLog;
    await Attendance.updateOne(
      { _id: r._id },
      {
        $set: {
          punchOut: AUTO_PUNCH_OUT_TIME,
          totalMinutes,
          status,
          rePunchLog: newLog,
          autoPunchOut: true,
        },
      },
    );
  }
}

export async function GET(req: NextRequest) {
  await connectDB();
  const userId = req.nextUrl.searchParams.get("userId");
  const date = req.nextUrl.searchParams.get("date");
  const month = req.nextUrl.searchParams.get("month");

  if (userId) await autoClosePastSessions({ userId });

  if (userId && date) {
    const record = await Attendance.findOne({ userId, date }).lean();
    return NextResponse.json({ record: record || null });
  }

  if (userId && month) {
    const records = await Attendance.find({ userId, date: { $regex: `^${month}` } }).sort({ date: 1 }).lean();
    return NextResponse.json({ records });
  }

  if (userId) {
    const records = await Attendance.find({ userId }).sort({ date: -1 }).limit(31).lean();
    return NextResponse.json({ records });
  }

  const all = req.nextUrl.searchParams.get("all");
  if (all === "true") {
    const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
    const actorDoc = actor
      ? await UserModel.findOne({ email: actor }).select("role canViewAllAttendance accountType companyId entRole").lean<{ role?: string; canViewAllAttendance?: boolean; accountType?: string; companyId?: string; entRole?: string }>()
      : null;
    // A company's head runs their own team's attendance. Their agency role is "pod" by
    // design, so the check above refused them.
    const isEntHead = actorDoc?.accountType === "enterprise" && actorDoc.entRole === "ent_admin";
    const allowed = !!actorDoc && (actorDoc.role === "admin" || actorDoc.role === "superadmin" || !!actorDoc.canViewAllAttendance || isEntHead);
    if (!allowed) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    await autoClosePastSessions({});
    const dateFilter = req.nextUrl.searchParams.get("dateFilter");
    const query: Record<string, unknown> = dateFilter ? { date: dateFilter } : {};

    // Attendance rows name a userId, and nothing about the row says which tenant it
    // belongs to — so an unrestricted find() here returned every punch-in the agency has
    // ever recorded to whoever asked. Which people the actor may see is decided from the
    // user collection, and the records follow from that.
    const tenancy = await tenancyOf(actor);
    if (tenancy.kind === "enterprise") {
      const mine = await UserModel.find({ companyId: tenancy.companyId, accountType: "enterprise" })
        .select("_id").lean<Array<{ _id: { toString(): string } }>>();
      query.userId = { $in: mine.map((u) => String(u._id)) };
    } else {
      // The wall in the other direction: a tenant's people are not agency staff.
      const theirs = await UserModel.find({ accountType: "enterprise" })
        .select("_id").lean<Array<{ _id: { toString(): string } }>>();
      if (theirs.length > 0) query.userId = { $nin: theirs.map((u) => String(u._id)) };
    }

    const records = await Attendance.find(query).sort({ date: -1, userName: 1 }).limit(200).lean();
    return NextResponse.json({ records, removedTokens: await removedRosterTokens() });
  }

  return NextResponse.json({ records: [] });
}

export async function POST(req: NextRequest) {
  await connectDB();
  const { userId, userName, action } = await req.json();
  const { date, time, epochMs: nowMs } = istNow();

  if (action === "punchIn") {
    const existing = await Attendance.findOne({ userId, date });
    if (existing && existing.punchIn && !existing.punchOut) {
      return NextResponse.json({ error: "Already punched in today" }, { status: 400 });
    }
    const rePunchIn = !!(existing && existing.punchOut);
    if (rePunchIn && (existing.rePunchCount || 0) >= 2) {
      return NextResponse.json({ error: "Re-punch limit reached (max 2/day)" }, { status: 400 });
    }
    const rePunchLog = rePunchIn ? `Re-punched in at ${time} (previously out at ${existing.punchOut})` : "";
    const prevMinutes = existing?.totalMinutes || 0;
    const rePunchCount = rePunchIn ? (existing.rePunchCount || 0) + 1 : (existing?.rePunchCount || 0);

    const record = await Attendance.findOneAndUpdate(
      { userId, date },
      {
        userId, userName, date, punchIn: time, punchOut: null, status: "present",
        rePunchIn: rePunchIn || existing?.rePunchIn || false,
        rePunchLog: existing?.rePunchLog ? `${existing.rePunchLog}\n${rePunchLog}` : rePunchLog,
        prevMinutes,
        rePunchCount,
      },
      { upsert: true, new: true }
    );
    return NextResponse.json({ record });
  }

  if (action === "punchOut") {
    const record = await Attendance.findOne({ userId, date });
    if (!record || !record.punchIn) {
      return NextResponse.json({ error: "Not punched in" }, { status: 400 });
    }
    if (record.punchOut) {
      return NextResponse.json({ error: "Already punched out" }, { status: 400 });
    }

    const inTimeMs = new Date(`${date}T${record.punchIn}:00${IST_OFFSET}`).getTime();
    const sessionMinutes = Math.max(0, Math.round((nowMs - inTimeMs) / 60000));
    const totalMinutes = (record.prevMinutes || 0) + sessionMinutes;
    const status = totalMinutes >= 240 ? "present" : "half-day";

    record.punchOut = time;
    record.totalMinutes = totalMinutes;
    record.status = status;
    await record.save();
    return NextResponse.json({ record });
  }

  if (action === "markWfh") {
    const record = await Attendance.findOneAndUpdate(
      { userId, date },
      { $set: { isWfh: true } },
      { new: true }
    );
    return NextResponse.json({ record });
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 });
}
