import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { enterpriseActor } from "@/lib/enterprise/enterprise";

export const dynamic = "force-dynamic";

const FIELDS: Record<string, { label: string; max: number }> = {
  phone: { label: "Phone number", max: 30 },
  jobTitle: { label: "Job title", max: 80 },
  department: { label: "Department", max: 80 },
  location: { label: "Location", max: 80 },
  linkedinUrl: { label: "LinkedIn profile", max: 200 },
  timezone: { label: "Time zone", max: 80 },
  about: { label: "About", max: 300 },
  team: { label: "Team", max: 80 },
  managerName: { label: "Reporting manager", max: 120 },
  employeeId: { label: "Employee ID", max: 40 },
  workAddress: { label: "Work address", max: 200 },
};

type Doc = Record<string, unknown> & { email?: string; name?: string; entRole?: string; createdAt?: Date };

export async function GET(req: NextRequest) {
  const me = await enterpriseActor(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await connectDB();
  const [u, members] = await Promise.all([
    UserModel.findOne({ email: me.email, companyId: me.companyId }).select(["entRole", "createdAt", "phoneCountry", ...Object.keys(FIELDS)].join(" ")).lean<Doc | null>(),
    UserModel.find({ companyId: me.companyId, accountType: "enterprise", email: { $ne: me.email } }).select("name email").sort({ name: 1 }).limit(200).lean<Doc[]>(),
  ]);
  const profile = Object.fromEntries(Object.keys(FIELDS).map((k) => [k, String(u?.[k] ?? "")]));
  if (profile.phone && !profile.phone.startsWith("+") && u?.phoneCountry) profile.phone = `${u.phoneCountry} ${profile.phone}`;
  return NextResponse.json({
    profile,
    entRole: u?.entRole || me.entRole,
    createdAt: u?.createdAt ? new Date(u.createdAt).toISOString() : "",
    teammates: members.map((m) => String(m.name || m.email || "")).filter(Boolean),
  });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const me = await enterpriseActor(String(body.actor || ""));
  if (!me) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (me.impersonating) return NextResponse.json({ error: "You're viewing this workspace as another user. Only they can change their profile." }, { status: 403 });

  const set: Record<string, string> = {};
  for (const [k, { label, max }] of Object.entries(FIELDS)) {
    if (body[k] === undefined) continue;
    if (typeof body[k] !== "string") return NextResponse.json({ error: `${label} must be text.` }, { status: 400 });
    const v = body[k].trim();
    if (v.length > max) return NextResponse.json({ error: `${label} is too long. Use up to ${max} characters.` }, { status: 400 });
    set[k] = v;
  }
  if (!Object.keys(set).length) return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  if (set.phone && !/^\+?[0-9 ()-]{4,30}$/.test(set.phone)) return NextResponse.json({ error: "Enter a valid phone number." }, { status: 400 });
  if (set.linkedinUrl) {
    const url = /^https?:\/\//i.test(set.linkedinUrl) ? set.linkedinUrl : `https://${set.linkedinUrl}`;
    if (!/^https?:\/\/([a-z0-9-]+\.)?linkedin\.com\/\S+$/i.test(url)) return NextResponse.json({ error: "Enter a LinkedIn profile link, like linkedin.com/in/your-name." }, { status: 400 });
    set.linkedinUrl = url;
  }

  await connectDB();
  const r = await UserModel.updateOne({ email: me.email, companyId: me.companyId }, { $set: set });
  if (!r.matchedCount) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true, profile: set });
}
