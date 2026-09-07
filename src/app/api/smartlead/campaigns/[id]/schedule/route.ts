import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { fetchCampaignSchedule, updateCampaignSchedule } from "@/lib/smartlead";
import { canActorWriteCampaign } from "@/lib/campaign-access";
import { persistSchedule } from "@/lib/execution/spec-writer";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role) && !(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const schedule = await fetchCampaignSchedule(id, { force: true });
    return NextResponse.json({ schedule });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error", schedule: null }, { status: 502 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = (body.actor as string) || "";
  const role = await actorRole(actor);
  if (!["superadmin", "admin", "pod"].includes(role) && !(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const schedule = body.schedule || body;
  // Accept either schedule_start_time (ISO) or a plain start_date (YYYY-MM-DD from the
  // date picker) and normalize to the ISO field Smartlead expects — otherwise the
  // chosen Campaign Start Date is silently dropped.
  let scheduleStart: string | null = null;
  const rawStart = schedule.schedule_start_time ?? schedule.start_date;
  if (rawStart) {
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(rawStart)) ? `${rawStart}T00:00:00` : String(rawStart));
    if (!Number.isNaN(d.getTime())) scheduleStart = d.toISOString();
  }
  try {
    await updateCampaignSchedule(id, {
      timezone: schedule.timezone,
      days_of_the_week: Array.isArray(schedule.days_of_the_week) ? schedule.days_of_the_week.map((n: unknown) => Number(n)).filter((n: number) => Number.isFinite(n)) : undefined,
      start_hour: schedule.start_hour,
      end_hour: schedule.end_hour,
      min_time_btw_emails: schedule.min_time_btw_emails != null ? Number(schedule.min_time_btw_emails) : undefined,
      max_new_leads_per_day: schedule.max_new_leads_per_day != null ? Number(schedule.max_new_leads_per_day) : undefined,
      schedule_start_time: scheduleStart,
    });
    // Record the decision in Harvin too, so the campaign can be rebuilt elsewhere
    // without reading it back from whichever provider currently holds it.
    await persistSchedule(id, {
      timezone: schedule.timezone,
      daysOfWeek: Array.isArray(schedule.days_of_the_week) ? schedule.days_of_the_week.map(Number) : undefined,
      startHour: schedule.start_hour,
      endHour: schedule.end_hour,
      minGapMinutes: schedule.min_time_btw_emails != null ? Number(schedule.min_time_btw_emails) : undefined,
      maxNewLeadsPerDay: schedule.max_new_leads_per_day != null ? Number(schedule.max_new_leads_per_day) : undefined,
      startDate: scheduleStart,
    }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error" }, { status: 502 });
  }
}
