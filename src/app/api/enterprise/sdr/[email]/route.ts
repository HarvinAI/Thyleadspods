import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";
import ProjectAccount from "@/lib/models/project-account";
import UserModel from "@/lib/models/user";
import { enterpriseActor } from "@/lib/enterprise";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// One SDR's own book: the meetings they booked and the accounts they own.
//
// On the agency side this slot shows a CLIENT's meeting details. For an enterprise the
// equivalent question is about a person, so the same drill-down is scoped to whoever was
// clicked rather than to a client project.

const norm = (s: string): string => String(s || "").trim().toLowerCase();

export async function GET(req: NextRequest, { params }: { params: Promise<{ email: string }> }) {
  const { email: raw } = await params;
  const sdrEmail = decodeURIComponent(raw || "").toLowerCase().trim();
  const actorEmail = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();

  const actor = await enterpriseActor(actorEmail);
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const sdr = await UserModel.findOne({ email: sdrEmail, companyId: actor.companyId })
    .select("name email region monthlyTarget weeklyTarget entRole")
    .lean<{ name?: string; email: string; region?: string; monthlyTarget?: number; weeklyTarget?: number; entRole?: string } | null>();
  // Scoped to the actor's own company, so one company can never read another's team by
  // guessing an email.
  if (!sdr) return NextResponse.json({ error: "Not part of your company" }, { status: 404 });

  // An SDR may only open their own book; the head sees everyone's.
  if (actor.entRole !== "ent_admin" && norm(actor.email) !== norm(sdrEmail)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const name = sdr.name || sdrEmail.split("@")[0];
  const aliases = [norm(name), norm(name.split(" ")[0]), norm(sdrEmail.split("@")[0]), norm(sdrEmail)];

  const meetings = await ClientDetail.find({
    companyId: actor.companyId,
    salesRep: { $in: aliases.map((a) => new RegExp(`^${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")) },
  })
    .sort({ meetingDate: -1 })
    .limit(500)
    .lean<Array<Record<string, unknown>>>();

  const accounts = await ProjectAccount.find({
    companyId: actor.companyId,
    ownerEmail: sdrEmail,
  })
    .limit(500)
    .lean<Array<Record<string, unknown>>>()
    .catch(() => [] as Array<Record<string, unknown>>);

  const clean = (rows: Array<Record<string, unknown>>) =>
    rows.map(({ _id, __v, ...rest }) => { void _id; void __v; return rest; });

  return NextResponse.json({
    ok: true,
    sdr: {
      name,
      email: sdr.email,
      region: sdr.region || "",
      monthlyTarget: Number(sdr.monthlyTarget) || 0,
      weeklyTarget: Number(sdr.weeklyTarget) || 0,
      entRole: sdr.entRole || "sdr",
    },
    meetings: clean(meetings),
    accounts: clean(accounts),
    counts: { meetings: meetings.length, accounts: accounts.length },
  });
}
