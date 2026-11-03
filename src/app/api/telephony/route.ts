import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { TelephonyAgent, type AgentDoc } from "@/lib/models/telephony";
import { asScope, telephonyActor, tenantMembers } from "@/lib/telephony/tenant";
import { accountOf, connectAccount, credsOf, disconnectAccount, OUTCOMES, publicAccount, refreshAccount, saveAgent, saveSettings } from "@/lib/telephony/service";
import { COUNTRIES } from "@/lib/telephony/countries";
import * as exo from "@/lib/telephony/exotel";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function snapshot(actor: NonNullable<Awaited<ReturnType<typeof telephonyActor>>>, account?: Awaited<ReturnType<typeof accountOf>>) {
  const a = account === undefined ? await accountOf(actor.tenant) : account;
  const [members, agents] = await Promise.all([
    tenantMembers(actor),
    TelephonyAgent.find({ tenant: actor.tenant }).lean<AgentDoc[]>(),
  ]);
  const byEmail = new Map(agents.map((g) => [g.email, g]));
  const team = members.map((m) => {
    const g = byEmail.get(m.email);
    return { email: m.email, name: m.name, role: m.role, phone: g?.phone || "", callerId: g?.callerId || "", enabled: g ? g.enabled !== false : true };
  }).sort((x, y) => x.name.localeCompare(y.name));
  const mine = team.find((t) => t.email === actor.email) || { email: actor.email, name: actor.name, role: "", phone: "", callerId: "", enabled: true };
  return {
    me: { email: actor.email, name: actor.name, admin: actor.admin, scope: actor.scope },
    account: publicAccount(a),
    mine,
    team: actor.admin ? team : [],
    countries: COUNTRIES,
    outcomes: OUTCOMES,
  };
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const actor = await telephonyActor(sp.get("actor") || "", asScope(sp.get("scope")));
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const account = sp.get("refresh") === "1" ? await refreshAccount(actor.tenant) : undefined;
  return NextResponse.json(await snapshot(actor, account));
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown> & { actor?: string; scope?: string; action?: string };
  const actor = await telephonyActor(String(body.actor || ""), asScope(body.scope));
  if (!actor) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await connectDB();
  const action = String(body.action || "");
  const adminOnly = ["connect", "disconnect", "settings", "available", "purchase"];
  if (adminOnly.includes(action) && !actor.admin) return NextResponse.json({ error: "Only an admin can change the calling account." }, { status: 403 });

  if (action === "connect") {
    const r = await connectAccount(actor, { sid: String(body.sid || ""), apiKey: String(body.apiKey || ""), apiToken: String(body.apiToken || "") });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(await snapshot(actor));
  }
  if (action === "disconnect") {
    await disconnectAccount(actor.tenant);
    return NextResponse.json(await snapshot(actor));
  }
  if (action === "refresh") {
    return NextResponse.json(await snapshot(actor, await refreshAccount(actor.tenant)));
  }
  if (action === "settings") {
    const r = await saveSettings(actor.tenant, {
      defaultCallerId: body.defaultCallerId === undefined ? undefined : String(body.defaultCallerId || ""),
      allowedCountries: Array.isArray(body.allowedCountries) ? (body.allowedCountries as string[]) : undefined,
      record: typeof body.record === "boolean" ? body.record : undefined,
      maxMinutes: body.maxMinutes === undefined ? undefined : Number(body.maxMinutes),
      lowBalanceAt: body.lowBalanceAt === undefined ? undefined : Number(body.lowBalanceAt),
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(await snapshot(actor));
  }
  if (action === "agent") {
    const members = new Set((await tenantMembers(actor)).map((m) => m.email));
    members.add(actor.email);
    const r = await saveAgent(actor, members, {
      email: body.email === undefined ? undefined : String(body.email || ""),
      phone: body.phone === undefined ? undefined : String(body.phone || ""),
      callerId: body.callerId === undefined ? undefined : String(body.callerId || ""),
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
    });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(await snapshot(actor));
  }
  if (action === "available" || action === "purchase") {
    const a = await accountOf(actor.tenant);
    if (!a || a.status !== "connected") return NextResponse.json({ error: "Connect your calling account first." }, { status: 400 });
    const creds = credsOf(a);
    if (action === "available") {
      const country = String(body.country || "IN").toUpperCase();
      const type = ["Landline", "Mobile", "TollFree"].includes(String(body.type)) ? String(body.type) : "Landline";
      const r = await exo.availableNumbers(creds, country, type, { contains: String(body.contains || "") || undefined });
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status === 404 ? 400 : r.status });
      return NextResponse.json({ numbers: r.data.slice(0, 50) });
    }
    const phoneNumber = String(body.phoneNumber || "").trim();
    if (!phoneNumber) return NextResponse.json({ error: "Pick a number to buy." }, { status: 400 });
    if (body.confirm !== true) return NextResponse.json({ error: "Confirm the purchase first." }, { status: 400 });
    const r = await exo.purchaseNumber(creds, phoneNumber);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status === 404 ? 400 : r.status });
    return NextResponse.json({ bought: r.data, ...(await snapshot(actor, await refreshAccount(actor.tenant))) });
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
