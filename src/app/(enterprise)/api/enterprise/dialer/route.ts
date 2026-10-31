import { NextRequest, NextResponse } from "next/server";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { isDemoLogin } from "@/lib/enterprise/demo-company";
import { DEMO_COMPANY_ID } from "@/lib/enterprise/demo-enterprise";
import { assignCompanyNumber, companyDialerView, createCompanySeat, requestNumber } from "@/lib/enterprise/company-dialer";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const READERS = ["ent_admin", "ae"];

async function who(actor: string) {
  const me = await enterpriseActor(actor);
  if (!me || !READERS.includes(me.entRole)) return null;
  return me;
}

export async function GET(req: NextRequest) {
  const actor = req.nextUrl.searchParams.get("actor") || "";
  const me = await who(actor);
  if (!me) return NextResponse.json({ error: "Only the head of sales and AEs can see the company's calling setup." }, { status: 403 });
  const demo = me.companyId === DEMO_COMPANY_ID || isDemoLogin(actor);
  const view = await companyDialerView(me.companyId);
  return NextResponse.json({ ...view, demo, canManage: me.entRole === "ent_admin" && !me.impersonating && !demo, me: me.email });
}

export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const actor = String(b.actor || "");
  const me = await who(actor);
  if (!me) return NextResponse.json({ error: "Only the head of sales and AEs can change the company's calling setup." }, { status: 403 });
  if (me.impersonating) return NextResponse.json({ error: "You're viewing this workspace as someone else, so changes are turned off." }, { status: 403 });
  if (me.companyId === DEMO_COMPANY_ID || isDemoLogin(actor)) return NextResponse.json({ error: "Sample workspace: calling setup can't be changed." }, { status: 400 });
  const action = String(b.action || "");

  if (action === "request") {
    const r = await requestNumber({ companyId: me.companyId, companyName: me.company?.name || "", email: me.email, name: me.name || me.email, country: String(b.country || ""), note: String(b.note || "") });
    return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status });
  }

  if (me.entRole !== "ent_admin") return NextResponse.json({ error: "Only the head of sales can change calling seats and numbers." }, { status: 403 });

  if (action === "seat") {
    const r = await createCompanySeat({
      companyId: me.companyId, actor: me.email, email: String(b.email || ""), phone: String(b.phone || ""),
      firstName: String(b.firstName || ""), lastName: String(b.lastName || ""), browserCalling: b.browserCalling !== false,
    });
    return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status });
  }

  if (action === "assign") {
    const r = await assignCompanyNumber({
      companyId: me.companyId, numberId: String(b.numberId || ""), email: String(b.email || ""),
      direction: b.direction === "inbound" ? "inbound" : "outbound", operation: b.operation === "remove" ? "remove" : "add",
    });
    return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
