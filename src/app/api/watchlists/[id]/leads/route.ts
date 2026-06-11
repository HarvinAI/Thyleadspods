import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Watchlist from "@/lib/models/watchlist";
import AccountLeadLink from "@/lib/models/account-lead-link";
import ProjectAccount from "@/lib/models/project-account";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const ALLOWED = ["superadmin", "admin", "pod"];

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const role = await actorRole(req.nextUrl.searchParams.get("actor") || "");
  if (!ALLOWED.includes(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const wl = await Watchlist.findById(id).select("acctKeys projectId").lean<{ acctKeys?: string[]; projectId?: string }>().catch(() => null);
  if (!wl) return NextResponse.json({ error: "watchlist not found" }, { status: 404 });
  const projectId = wl.projectId || "";
  const acctKeys = wl.acctKeys || [];
  if (acctKeys.length === 0) return NextResponse.json({ accountCount: 0, contacts: [] });

  const [links, accts] = await Promise.all([
    AccountLeadLink.find({ projectId, accountDomain: { $in: acctKeys } })
      .select("leadId name title email accountDomain")
      .lean<{ leadId?: string; name?: string; title?: string; email?: string; accountDomain?: string }[]>(),
    ProjectAccount.find({ projectId, acctKey: { $in: acctKeys } }).select("acctKey company domain").lean<{ acctKey?: string; company?: string; domain?: string }[]>(),
  ]);

  const companyByKey = new Map<string, string>();
  for (const a of accts) if (a.acctKey) companyByKey.set(a.acctKey, a.company || a.domain || "");

  const contacts = links.map((l) => ({
    leadId: l.leadId || "",
    name: l.name || "",
    title: l.title || "",
    email: l.email || "",
    accountDomain: l.accountDomain || "",
    company: companyByKey.get(l.accountDomain || "") || l.accountDomain || "",
  }));

  return NextResponse.json({ accountCount: acctKeys.length, contacts });
}
