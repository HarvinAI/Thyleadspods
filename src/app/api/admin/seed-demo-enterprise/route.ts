import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import ClientDetail from "@/lib/models/client-detail";
import EnterpriseCompany from "@/lib/models/enterprise-company";
import Project from "@/lib/models/project";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { tabsForEnterpriseRole, ensureSdrProject, sdrProjectId, type EnterpriseRole } from "@/lib/enterprise";

export const maxDuration = 60;

// The enterprise counterpart of "Seed Demo Client": a worked example of a company running
// its own outbound, so the flow can be shown without waiting for a real company to sign
// up and verify an OTP.
//
// Everything is namespaced to one demo domain and DELETE removes exactly what POST wrote,
// so it can be created and cleared repeatedly without leaving anything behind.

const DOMAIN = "abctech-demo.com";
const COMPANY_ID = "ent_demo_abctech";
const DEMO_PASSWORD = "EnterpriseDemo123";

async function actorRole(email: string): Promise<string> {
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  if (e === SUPERADMIN_EMAIL) return "superadmin";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

const TEAM = [
  { email: `sales.head@${DOMAIN}`, name: "Priya Sharma", entRole: "ent_admin", region: "Global", monthlyTarget: 40, weeklyTarget: 10 },
  { email: `arjun@${DOMAIN}`, name: "Arjun Mehta", entRole: "sdr", region: "EMEA", monthlyTarget: 20, weeklyTarget: 5 },
  { email: `lena@${DOMAIN}`, name: "Lena Fischer", entRole: "sdr", region: "North America", monthlyTarget: 25, weeklyTarget: 6 },
  { email: `rahul.v@${DOMAIN}`, name: "Rahul Verma", entRole: "sdr", region: "APAC", monthlyTarget: 15, weeklyTarget: 4 },
];

const daysAgo = (d: number): string => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);

const MEETINGS = [
  { salesRep: "Arjun Mehta", companyName: "Northwind Ltd", contactName: "Ben Cole", contactTitle: "VP Engineering", contactEmail: "ben@northwind.example", meetingStatus: "done", meetingDate: daysAgo(4), contractAmount: 42000, geo: "EMEA", remarks: "Evaluating replacement for in-house tooling" },
  { salesRep: "Arjun Mehta", companyName: "Kestrel Systems", contactName: "Ana Ruiz", contactTitle: "CTO", contactEmail: "ana@kestrel.example", meetingStatus: "done", meetingDate: daysAgo(9), contractAmount: 28000, geo: "EMEA", remarks: "Wants a security review first" },
  { salesRep: "Arjun Mehta", companyName: "Vellum Corp", contactName: "Tom Hale", contactTitle: "Head of Ops", contactEmail: "tom@vellum.example", meetingStatus: "noShow", meetingDate: daysAgo(12), contractAmount: 0, geo: "EMEA", remarks: "Budget frozen this quarter" },
  { salesRep: "Lena Fischer", companyName: "Brightpath Inc", contactName: "Dana Wu", contactTitle: "CRO", contactEmail: "dana@brightpath.example", meetingStatus: "done", meetingDate: daysAgo(2), contractAmount: 96000, geo: "North America", remarks: "Strongest opportunity this month" },
  { salesRep: "Lena Fischer", companyName: "Cedarline", contactName: "Marc Silva", contactTitle: "VP Sales", contactEmail: "marc@cedarline.example", meetingStatus: "done", meetingDate: daysAgo(6), contractAmount: 51000, geo: "North America", remarks: "Pilot agreed for next month" },
  { salesRep: "Lena Fischer", companyName: "Orchard Labs", contactName: "Sam Okoro", contactTitle: "Director of RevOps", contactEmail: "sam@orchard.example", meetingStatus: "scheduled", meetingDate: daysAgo(-3), contractAmount: 33000, geo: "North America", remarks: "" },
  { salesRep: "Rahul Verma", companyName: "Tanglewood", contactName: "Ishita Rao", contactTitle: "Director", contactEmail: "ishita@tanglewood.example", meetingStatus: "scheduled", meetingDate: daysAgo(1), contractAmount: 18000, geo: "APAC", remarks: "Intro call booked" },
];

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const actor = String(body.actor || "");
  if (!["superadmin", "admin"].includes(await actorRole(actor))) {
    return NextResponse.json({ error: "Forbidden — admin or superadmin only" }, { status: 403 });
  }

  await connectDB();
  await EnterpriseCompany.updateOne(
    { companyId: COMPANY_ID },
    {
      $set: {
        companyId: COMPANY_ID, name: "ABC Technologies", domain: DOMAIN,
        logoUrl: `https://logo.clearbit.com/${DOMAIN}`,
        ownerEmail: `sales.head@${DOMAIN}`, seats: 10, createdBy: actor,
      },
    },
    { upsert: true },
  );

  const password = await bcrypt.hash(DEMO_PASSWORD, 10);
  for (const m of TEAM) {
    await UserModel.updateOne(
      { email: m.email },
      {
        $set: {
          ...m, password, role: "pod", accountType: "enterprise", companyId: COMPANY_ID,
          accessTabs: tabsForEnterpriseRole(m.entRole as EnterpriseRole),
          verified: true, status: "approved", approverId: "",
        },
      },
      { upsert: true },
    );
  }

  for (const m of TEAM) {
    await ensureSdrProject({
      companyId: COMPANY_ID, email: m.email, name: m.name,
      region: m.region, monthlyTarget: m.monthlyTarget, weeklyTarget: m.weeklyTarget,
    });
  }

  // Meetings hang off the SDR's own project, so Meeting Details and every other tab in
  // the sidebar resolve for that person exactly as they do for a client.
  const emailByRep = new Map(TEAM.map((m) => [m.name, m.email]));

  const month = new Date().toLocaleString("en-US", { month: "long" });
  const year = new Date().getFullYear();
  await ClientDetail.deleteMany({ companyId: COMPANY_ID });
  await ClientDetail.insertMany(MEETINGS.map((m, i) => ({
    // A meeting record requires an owning workspace. For an enterprise there is no
    // client project, so the company itself is the owner — which also keeps the record
    // out of every agency query, all of which filter by a real projectId.
    ...m, companyId: COMPANY_ID,
    projectId: sdrProjectId(COMPANY_ID, emailByRep.get(m.salesRep) || ""),
    id: `entdemo_${i}`, month, year,
  })));

  return NextResponse.json({
    ok: true,
    company: { companyId: COMPANY_ID, name: "ABC Technologies", domain: DOMAIN },
    members: TEAM.length,
    meetings: MEETINGS.length,
    signInAs: `sales.head@${DOMAIN}`,
  });
}

/** Remove everything POST created — nothing else shares the demo company id. */
export async function DELETE(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!["superadmin", "admin"].includes(await actorRole(actor))) {
    return NextResponse.json({ error: "Forbidden — admin or superadmin only" }, { status: 403 });
  }
  await connectDB();
  const users = await UserModel.deleteMany({ companyId: COMPANY_ID });
  const projects = await Project.deleteMany({ companyId: COMPANY_ID });
  const meetings = await ClientDetail.deleteMany({ companyId: COMPANY_ID });
  const company = await EnterpriseCompany.deleteOne({ companyId: COMPANY_ID });
  return NextResponse.json({
    ok: true,
    removed: { users: users.deletedCount, projects: projects.deletedCount, meetings: meetings.deletedCount, company: company.deletedCount },
  });
}
