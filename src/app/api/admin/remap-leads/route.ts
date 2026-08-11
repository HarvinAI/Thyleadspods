import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";

export const maxDuration = 300;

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
  const projectId = (req.nextUrl.searchParams.get("projectId") || "").trim();
  if (!(await isSuperadmin(actor))) {
    return NextResponse.json({ error: "Forbidden — superadmin only" }, { status: 403 });
  }
  if (!projectId) return NextResponse.json({ error: "projectId required" }, { status: 400 });

  const result = await buildAccountLeadLinks(projectId);
  const rebuilt = await rebuildProjectAccounts(projectId);

  const domains = Object.keys(result.leadLinksByDomain);
  const sample = domains.slice(0, 8).map((k) => ({ acctKey: k, leads: result.leadLinksByDomain[k].length }));
  return NextResponse.json({
    ok: true,
    projectId,
    accounts: result.accounts,
    leads: result.leads,
    links: result.links,
    rebuiltAccounts: rebuilt,
    sample,
  });
}
