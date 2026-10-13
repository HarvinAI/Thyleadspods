import { NextRequest, NextResponse } from "next/server";
import { sdrIdentity } from "@/lib/enterprise/sdr-scope";
import { invalidateSdrBook } from "@/lib/enterprise/sdr-book";
import { rebuildProjectAccounts } from "@/lib/accounts-collection";
import { POST as uploadAccounts } from "@/app/api/accounts/upload/route";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  let form: FormData;
  try { form = await req.formData(); }
  catch { return NextResponse.json({ error: "expected multipart/form-data" }, { status: 400 }); }
  const me = await sdrIdentity(String(form.get("actor") || ""), { allowHead: true });
  if (!me) return NextResponse.json({ error: "Not an SDR" }, { status: 403 });
  const projectId = String(form.get("projectId") || "").trim() || (me.projectIds.length === 1 ? me.projectIds[0] : "");
  if (!projectId) return NextResponse.json({ error: "Pick which client these accounts are for." }, { status: 400 });
  if (!me.projectIds.includes(projectId)) return NextResponse.json({ error: "That client is not assigned to you." }, { status: 403 });
  const file = form.get("file");
  if (!(file instanceof Blob)) return NextResponse.json({ error: "Choose a .csv or .xlsx file." }, { status: 400 });

  const fwd = new FormData();
  fwd.set("actor", me.actor);
  fwd.set("projectId", projectId);
  fwd.set("file", file, (file as File).name || "accounts.xlsx");
  for (const k of ["columnsJson", "mappingJson"]) { const v = form.get(k); if (typeof v === "string" && v) fwd.set(k, v); }
  const res = await uploadAccounts(new NextRequest(new URL("/api/accounts/upload", req.url), { method: "POST", body: fwd }));
  const body = await res.json().catch(() => ({}));
  if (res.ok) {
    await Promise.race([rebuildProjectAccounts(projectId).catch(() => 0), new Promise((r) => setTimeout(r, 8000))]);
    invalidateSdrBook(me);
  }
  return NextResponse.json(body, { status: res.status });
}
