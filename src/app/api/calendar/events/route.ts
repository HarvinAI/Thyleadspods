import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { getCalendarEvents } from "@/lib/google-calendar";

export async function GET(req: NextRequest) {
  const actor = String(req.nextUrl.searchParams.get("actor") || "").trim().toLowerCase();
  const timeMin = req.nextUrl.searchParams.get("timeMin") || undefined;
  const timeMax = req.nextUrl.searchParams.get("timeMax") || undefined;

  if (!actor || !actor.includes("@")) {
    return NextResponse.json({ error: "actor required", connected: false }, { status: 400 });
  }

  await connectDB();
  const user = await UserModel.findOne({ email: actor }).select("calendarRefreshToken").lean<{ calendarRefreshToken?: string } | null>();

  if (!user?.calendarRefreshToken) {
    return NextResponse.json({ error: "Calendar not connected", connected: false }, { status: 400 });
  }

  try {
    const events = await getCalendarEvents(user.calendarRefreshToken, timeMin, timeMax);
    return NextResponse.json({ events, connected: true });
  } catch {
    return NextResponse.json({ error: "Failed to fetch events. Try reconnecting.", connected: false }, { status: 500 });
  }
}
