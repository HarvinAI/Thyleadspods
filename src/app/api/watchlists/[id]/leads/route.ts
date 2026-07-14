import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import Watchlist from "@/lib/models/watchlist";
import AccountLeadLink from "@/lib/models/account-lead-link";
import ProjectAccount from "@/lib/models/project-account";
import LeadsSheet from "@/lib/models/leads-sheet";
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
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function emailOf(extras: Record<string, string>): string {
  const keyed = Object.entries(extras).find(([k, v]) => /email/i.test(k) && EMAIL_RE.test(String(v || "").trim()));
  if (keyed) return String(keyed[1]).trim().toLowerCase();
  for (const v of Object.values(extras)) { const s = String(v || "").trim(); if (EMAIL_RE.test(s)) return s.toLowerCase(); }
  return "";
}
function titleOf(extras: Record<string, string>): string {
  if (extras.job_title) return String(extras.job_title).trim();
  const keyed = Object.entries(extras).find(([k]) => /(job.?title|designation|position|^title$|^role$)/i.test(k));
  return keyed ? String(keyed[1] || "").trim() : "";
}
function normLi(v: string): string {
  let s = String(v || "").trim();
  if (!s) return "";
  if (!/^https?:\/\//i.test(s) && /linkedin\.com/i.test(s)) s = "https://" + s.replace(/^\/+/, "");
  return s;
}
function linkedinOf(extras: Record<string, string>): string {
  const entries = Object.entries(extras);
  const isProfile = (v: string) => /linkedin\.com\/(in|pub)\//i.test(v);
  const isCompany = (v: string) => /linkedin\.com\/company\//i.test(v);
  for (const [k, v] of entries) { if (/linkedin/i.test(k) && !/company/i.test(k)) { const s = normLi(v); if (isProfile(s)) return s; } }
  for (const [, v] of entries) { const s = normLi(v); if (isProfile(s)) return s; }
  for (const [k, v] of entries) { if (/linkedin/i.test(k) && !/company/i.test(k)) { const s = normLi(v); if (s && !isCompany(s)) return s; } }
  return "";
}
function fieldOf(extras: Record<string, string>, re: RegExp): string {
  const keyed = Object.entries(extras).find(([k, v]) => re.test(k) && String(v || "").trim());
  return keyed ? String(keyed[1]).trim() : "";
}
function nameParts(full: string, extras: Record<string, string>): { firstName: string; lastName: string } {
  const first = fieldOf(extras, /^(first.?name|f.?name|given.?name)$/i) || fieldOf(extras, /first.?name/i);
  const last = fieldOf(extras, /^(last.?name|l.?name|surname|family.?name)$/i) || fieldOf(extras, /last.?name|surname/i);
  if (first || last) return { firstName: first, lastName: last };
  const parts = String(full || "").trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "" };
  if (parts.length === 1) return { firstName: parts[0], lastName: "" };
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
}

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

  const [links, accts, sheet] = await Promise.all([
    AccountLeadLink.find({ projectId, accountDomain: { $in: acctKeys } })
      .select("leadId leadRowId name title email accountDomain")
      .lean<{ leadId?: string; leadRowId?: string; name?: string; title?: string; email?: string; accountDomain?: string }[]>(),
    ProjectAccount.find({ projectId, acctKey: { $in: acctKeys } }).select("acctKey company domain").lean<{ acctKey?: string; company?: string; domain?: string }[]>(),
    LeadsSheet.findOne({ projectId }).select("rows").lean<{ rows?: { id: string; extras?: Record<string, string> }[] }>(),
  ]);

  const companyByKey = new Map<string, string>();
  for (const a of accts) if (a.acctKey) companyByKey.set(a.acctKey, a.company || a.domain || "");
  const extrasByRow = new Map<string, Record<string, string>>();
  for (const r of sheet?.rows || []) extrasByRow.set(r.id, r.extras || {});

  const contacts = links.map((l) => {
    const extras = extrasByRow.get(l.leadRowId || "") || {};
    const full = l.name || "";
    const { firstName, lastName } = nameParts(full, extras);
    return {
      leadId: l.leadId || "",
      name: full || [firstName, lastName].filter(Boolean).join(" "),
      firstName,
      lastName,
      title: (l.title && l.title.trim()) || titleOf(extras),
      email: (l.email && l.email.trim()) || emailOf(extras),
      linkedin: linkedinOf(extras),
      accountDomain: l.accountDomain || "",
      company: companyByKey.get(l.accountDomain || "") || l.accountDomain || "",
    };
  });

  return NextResponse.json({ accountCount: acctKeys.length, contacts });
}
