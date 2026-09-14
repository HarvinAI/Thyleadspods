import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { addFoundAccount } from "@/lib/accounts-finder";

export const dynamic = "force-dynamic";

const isStaff = (r: string) => r === "superadmin" || r === "admin" || r === "pod";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string } | null>();
  return u?.role || "";
}

/** File the account the extension is looking at into a client's Data Building. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "").toLowerCase().trim();
  const projectId = String(body.projectId || "").trim();

  if (!isStaff(await actorRole(actor))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!projectId || !body.domain) {
    return NextResponse.json({ error: "projectId and domain required" }, { status: 400 });
  }

  const result = await addFoundAccount(
    projectId,
    {
      domain: String(body.domain),
      company: String(body.company || ""),
      industry: String(body.industry || ""),
      country: String(body.country || ""),
    },
    actor,
  );
  if (!result.added) return NextResponse.json({ error: result.reason }, { status: 409 });
  return NextResponse.json({ ok: true });
}
