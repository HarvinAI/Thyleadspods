import { NextRequest, NextResponse } from "next/server";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { invalidateSdrBook, singleRowWorkbook } from "@/lib/enterprise/sdr-book";
import { normalizeDomain } from "@/lib/accounts-domain";
import { buildAccountLeadLinks } from "@/lib/account-lead-map";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";
import { POST as uploadLeads } from "@/app/api/leads/upload/route";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const me = await sdrIdentity(String(body.actor || ""), { allowHead: true });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const projectId = String(body.projectId || "").trim() || (me.projectIds.length === 1 ? me.projectIds[0] : "");
  if (!projectId) return NextResponse.json({ error: "Pick which client this lead is for." }, { status: 400 });
  if (!me.projectIds.includes(projectId)) return NextResponse.json({ error: "That client is not assigned to you." }, { status: 403 });
  const text = (k: string) => String(body[k] || "").trim().slice(0, 300);
  const email = text("email").toLowerCase();
  const first = text("firstName");
  const last = text("lastName");
  if (!first && !last) return NextResponse.json({ error: "Enter the lead's name." }, { status: 400 });
  if (!EMAIL_RE.test(email) && !/linkedin\.com\//i.test(text("linkedin"))) {
    return NextResponse.json({ error: "Enter a valid work email or a LinkedIn profile URL." }, { status: 400 });
  }
  const domain = normalizeDomain(text("domain") || (email.includes("@") ? email.split("@")[1] : ""));

  const row: Record<string, string> = { "First Name": first, "Last Name": last, "Full Name": `${first} ${last}`.trim() };
  if (email) row.Email = email;
  if (text("title")) row["Job Title"] = text("title");
  if (text("company")) row["Company Name"] = text("company");
  if (domain) row.Domain = domain;
  if (text("linkedin")) row["Contact LinkedIn"] = text("linkedin");
  if (text("phone")) row.Phone = text("phone");
  if (text("location")) row.Location = text("location");

  const fwd = new FormData();
  fwd.set("actor", me.actor);
  fwd.set("projectId", projectId);
  fwd.set("file", singleRowWorkbook(row, "lead.xlsx"));
  const res = await uploadLeads(new NextRequest(new URL("/api/leads/upload", req.url), { method: "POST", body: fwd }));
  const out = await res.json().catch(() => ({})) as { uploaded?: number; rejectedMandatory?: number; rejectedSample?: Array<{ missing?: string[] }>; error?: string };
  if (!res.ok) return NextResponse.json({ error: out.error || "Could not add the lead." }, { status: res.status });
  if ((out.rejectedMandatory || 0) > 0 && !out.uploaded) {
    const missing = out.rejectedSample?.[0]?.missing?.join(", ") || "required fields";
    return NextResponse.json({ error: `This client requires: ${missing}.` }, { status: 422 });
  }
  const relink = buildAccountLeadLinks(projectId).then(() => rebuildProjectAccounts(projectId)).catch(() => 0);
  await Promise.race([relink, new Promise((r) => setTimeout(r, 8000))]);
  invalidateSdrBook(me);
  return NextResponse.json({ ok: true, projectId });
}
