import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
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

// Filter by projectId when given, else by clientName (case-insensitive), and salesRep
// case/whitespace-insensitive.
function buildFilter(body: { projectId?: string; clientName?: string; from?: string }) {
  const f: Record<string, unknown> = { salesRep: { $regex: new RegExp(`^\\s*${(body.from || "").replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}\\s*$`, "i") } };
  if (body.projectId) f.projectId = body.projectId;
  else if (body.clientName) f.clientName = { $regex: new RegExp(`^\\s*${(body.clientName || "").replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}\\s*$`, "i") };
  return f;
}

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!(await isSuperadmin(actor))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  const from = req.nextUrl.searchParams.get("from") || "";
  const projectId = req.nextUrl.searchParams.get("projectId") || "";
  const clientName = req.nextUrl.searchParams.get("clientName") || "";
  await connectDB();
  const filter = buildFilter({ from, projectId, clientName });
  const count = await ClientDetail.countDocuments(filter);
  const sample = await ClientDetail.find(filter).select("projectId clientName companyName contactName salesRep").limit(5).lean();
  return NextResponse.json({ from, count, sample, filter });
}

export async function POST(req: NextRequest) {
  let body: { actor?: string; projectId?: string; clientName?: string; from?: string; to?: string; confirm?: boolean };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "invalid JSON" }, { status: 400 }); }
  if (!(await isSuperadmin(String(body.actor || "").toLowerCase().trim()))) return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  if (!body.from || !body.to) return NextResponse.json({ error: "from and to are required" }, { status: 400 });
  if (!body.projectId && !body.clientName) return NextResponse.json({ error: "projectId or clientName required" }, { status: 400 });
  if (!body.confirm) return NextResponse.json({ error: "confirm required" }, { status: 400 });
  await connectDB();
  const filter = buildFilter(body);
  const res = await ClientDetail.updateMany(filter, { $set: { salesRep: body.to } });
  return NextResponse.json({ ok: true, from: body.from, to: body.to, matched: res.matchedCount || 0, modified: res.modifiedCount || 0 });
}
