import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";

export const dynamic = "force-dynamic";

type UserDoc = {
  email: string; name?: string; avatarUrl?: string; phone?: string; phoneCountry?: string; timezone?: string; jobTitle?: string;
  location?: string; about?: string; language?: string; dateFormat?: string; createdAt?: Date; lastLoginAt?: Date;
  password?: string; googleId?: string; microsoftId?: string; region?: string; team?: string;
};

const FIELDS = "email name avatarUrl phone phoneCountry timezone jobTitle location about language dateFormat createdAt lastLoginAt password googleId microsoftId region team";

const LIMITS: Record<string, number> = {
  name: 80, phone: 30, phoneCountry: 6, timezone: 80, jobTitle: 80, location: 80, about: 300, language: 40, dateFormat: 30,
};

export async function GET(req: NextRequest) {
  const me = await sdrIdentity(req.nextUrl.searchParams.get("actor") || "");
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  await connectDB();
  const [u, company, members] = await Promise.all([
    UserModel.findOne({ email: me.email }).select(FIELDS).lean<UserDoc | null>(),
    EnterpriseCompany.findOne({ companyId: me.companyId }).lean<{ name?: string; seats?: number; ownerEmail?: string; plan?: string; createdAt?: Date } | null>(),
    UserModel.find({ companyId: me.companyId, accountType: "enterprise", aeInactive: { $ne: true } }).select("entRole").lean<Array<{ entRole?: string }>>(),
  ]);
  if (!u) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const owner = company?.ownerEmail
    ? await UserModel.findOne({ email: company.ownerEmail }).select("name email").lean<{ name?: string; email: string } | null>()
    : await UserModel.findOne({ companyId: me.companyId, entRole: "ent_admin" }).select("name email").lean<{ name?: string; email: string } | null>();
  return NextResponse.json({
    profile: {
      email: u.email,
      name: u.name || "",
      avatarUrl: u.avatarUrl || "",
      phone: u.phone || "",
      phoneCountry: u.phoneCountry || "+91",
      timezone: u.timezone || "",
      jobTitle: u.jobTitle || "",
      location: u.location || "",
      about: u.about || "",
      language: u.language || "English (US)",
      dateFormat: u.dateFormat || "DD MMM YYYY",
      region: u.region || "",
      team: u.team || "",
      createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : null,
      lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
      hasPassword: !!u.password,
      google: !!u.googleId,
      microsoft: !!u.microsoftId,
    },
    company: {
      name: company?.name || "",
      plan: company?.plan || "",
      seats: Number(company?.seats) || 0,
      seatsUsed: members.filter((m) => m.entRole !== "ae").length,
      aes: members.filter((m) => m.entRole === "ae").length,
      since: company?.createdAt ? new Date(company.createdAt).toISOString() : null,
      admin: owner ? { name: owner.name || owner.email, email: owner.email } : null,
    },
    projects: me.projects,
    viaImpersonation: me.viaImpersonation,
  });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const me = await sdrIdentity(String(body.actor || ""));
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  if (me.viaImpersonation) return NextResponse.json({ error: "Only the SDR can change their own profile" }, { status: 403 });

  const set: Record<string, unknown> = {};
  for (const [k, max] of Object.entries(LIMITS)) {
    if (body[k] === undefined) continue;
    const v = String(body[k] ?? "").trim();
    if (v.length > max) return NextResponse.json({ error: `${k === "about" ? "About me" : k} is too long (max ${max} characters)` }, { status: 400 });
    set[k] = v;
  }
  if (set.name !== undefined && !set.name) return NextResponse.json({ error: "Full name can't be empty" }, { status: 400 });
  if (set.phone && !/^[0-9 ()+-]{4,30}$/.test(String(set.phone))) return NextResponse.json({ error: "Enter a valid phone number" }, { status: 400 });
  if (body.avatarUrl !== undefined) {
    const url = String(body.avatarUrl || "");
    if (url && !/^data:image\/(png|jpe?g|webp);base64,/.test(url)) return NextResponse.json({ error: "Upload a JPG or PNG image" }, { status: 400 });
    if (url.length > 600_000) return NextResponse.json({ error: "That image is too large" }, { status: 400 });
    set.avatarUrl = url;
  }
  if (!Object.keys(set).length) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });

  await connectDB();
  const r = await UserModel.updateOne({ email: me.email, companyId: me.companyId }, { $set: set });
  if (!r.matchedCount) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true, updated: Object.keys(set) });
}
