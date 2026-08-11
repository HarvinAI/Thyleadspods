import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

export const maxDuration = 60;

async function isSuperadmin(email: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return false;
  if (e === SUPERADMIN_EMAIL) return true;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role === "superadmin";
}

export async function POST(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const off = (req.nextUrl.searchParams.get("off") || "").trim();
  if (!(await isSuperadmin(actor))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  await connectDB();
  const projects = await Project.find({ clientPortalTabs: { $type: "array" } })
    .select("id clientName clientPortalTabs")
    .lean<Array<{ id: string; clientName?: string; clientPortalTabs?: string[] }>>();

  let backfilled = 0;
  let turnedOff = 0;
  const changed: Array<{ id: string; clientName?: string; action: string }> = [];
  for (const p of projects) {
    const tabs = Array.isArray(p.clientPortalTabs) ? p.clientPortalTabs : [];
    if (tabs.length === 0) continue;
    const has = tabs.includes("settings");
    if (off && p.id === off) {
      if (has) {
        await Project.updateOne({ id: p.id }, { $pull: { clientPortalTabs: "settings" } });
        turnedOff++;
        changed.push({ id: p.id, clientName: p.clientName, action: "removed settings" });
      }
    } else if (!has) {
      await Project.updateOne({ id: p.id }, { $addToSet: { clientPortalTabs: "settings" } });
      backfilled++;
      changed.push({ id: p.id, clientName: p.clientName, action: "added settings" });
    }
  }
  return NextResponse.json({ ok: true, off: off || null, backfilled, turnedOff, changed });
}
