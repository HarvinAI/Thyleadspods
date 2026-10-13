import { NextRequest, NextResponse } from "next/server";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { invalidateSdrBook, singleRowWorkbook } from "@/lib/enterprise/sdr-book";
import { normalizeDomain } from "@/lib/accounts-domain";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";
import { POST as uploadAccounts } from "@/app/api/accounts/upload/route";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const me = await sdrIdentity(String(body.actor || ""), { allowHead: true });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const projectId = String(body.projectId || "").trim() || (me.projectIds.length === 1 ? me.projectIds[0] : "");
  if (!projectId) return NextResponse.json({ error: "Pick which client this account is for." }, { status: 400 });
  if (!me.projectIds.includes(projectId)) return NextResponse.json({ error: "That client is not assigned to you." }, { status: 403 });
  const domain = normalizeDomain(String(body.domain || ""));
  if (!domain || !domain.includes(".")) return NextResponse.json({ error: "Enter a valid website domain, e.g. acme.com" }, { status: 400 });
  const text = (k: string) => String(body[k] || "").trim().slice(0, 200);

  const row: Record<string, string> = { Domain: domain, Company: text("company") || domain };
  if (text("industry")) row.Industry = text("industry");
  if (text("employees")) row.Employees = text("employees");
  if (text("revenue")) row["Annual Revenue"] = text("revenue");
  if (text("location")) row.Location = text("location");
  if (text("tech")) row["Tech Stack"] = text("tech");

  const fwd = new FormData();
  fwd.set("actor", me.actor);
  fwd.set("projectId", projectId);
  fwd.set("file", singleRowWorkbook(row, `account-${domain}.xlsx`));
  const res = await uploadAccounts(new NextRequest(new URL("/api/accounts/upload", req.url), { method: "POST", body: fwd }));
  const out = await res.json().catch(() => ({})) as { added?: number; alreadyExisted?: number; rejectedMandatory?: number; rejectedSample?: Array<{ missing?: string[] }>; error?: string };
  if (!res.ok) return NextResponse.json({ error: out.error || "Could not add the account." }, { status: res.status });
  if ((out.rejectedMandatory || 0) > 0 && !out.added && !out.alreadyExisted) {
    const missing = out.rejectedSample?.[0]?.missing?.join(", ") || "required fields";
    return NextResponse.json({ error: `This client requires: ${missing}.` }, { status: 422 });
  }
  await Promise.race([rebuildProjectAccounts(projectId).catch(() => 0), new Promise((r) => setTimeout(r, 8000))]);
  invalidateSdrBook(me);
  return NextResponse.json({ ok: true, domain, projectId, added: out.added || 0, existed: out.alreadyExisted || 0 });
}
