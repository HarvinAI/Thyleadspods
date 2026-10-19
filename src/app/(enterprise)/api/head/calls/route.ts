import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import DialerSeatGrant from "@/lib/models/dialer-seat-grant";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { DEMO_COMPANY_ID } from "@/lib/enterprise/demo-enterprise";
import { isDemoLogin } from "@/lib/enterprise/demo-company";
import { seatCalls } from "@/app/(enterprise)/api/sdr/dialer/shared";
import { demoSdrCalls, type SdrCallRow } from "@/lib/enterprise/sdr-demo-dialer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Member = { email: string; name: string; role: string };
export type HeadCallRow = SdrCallRow & { sdrEmail: string; sdrName: string };

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  const me = await enterpriseActor(actor);
  if (!me || me.entRole !== "ent_admin") return NextResponse.json({ error: "Only the head of sales can see the team's calls." }, { status: 403 });

  const days = Math.min(90, Math.max(1, Number(req.nextUrl.searchParams.get("days")) || 30));
  const to = new Date();
  const from = new Date(to.getTime() - days * 86_400_000);

  await connectDB();
  const members = await UserModel.find({ companyId: me.companyId, accountType: "enterprise", entRole: { $in: ["sdr", "ent_admin"] } })
    .select("email name entRole")
    .lean<Array<{ email: string; name?: string; entRole?: string }>>();
  const team: Member[] = members.map((m) => ({ email: m.email.toLowerCase(), name: m.name || m.email, role: m.entRole === "ent_admin" ? "Head of Sales" : "SDR" }));

  if (me.companyId === DEMO_COMPANY_ID || isDemoLogin(actor)) {
    const callers = team.length ? team : [{ email: "sdrdemo@harvin.ai", name: "Marcus Hale", role: "SDR" }];
    const since = from.getTime();
    const rows: HeadCallRow[] = demoSdrCalls()
      .filter((c) => !c.at || Date.parse(c.at) >= since)
      .map((c, i) => {
        const who = callers[i % callers.length];
        return { ...c, id: `${c.id}-${i}`, sdrEmail: who.email, sdrName: who.name };
      });
    return NextResponse.json({ demo: true, configured: true, team, calls: rows, truncated: false, errors: [] });
  }

  const grants = await DialerSeatGrant.find({ memberEmail: { $in: team.map((t) => t.email) } })
    .select("memberEmail seatEmail number")
    .lean<Array<{ memberEmail: string; seatEmail?: string; number?: string }>>()
    .catch(() => []);
  const grantBy = new Map(grants.map((g) => [g.memberEmail.toLowerCase(), g]));

  const results = await Promise.all(team.map(async (m) => {
    const g = grantBy.get(m.email);
    const seat = (g?.seatEmail || "").toLowerCase().trim() || m.email;
    const res = await seatCalls({
      me: { actor, email: m.email, name: m.name, companyId: me.companyId, projectIds: [], projects: [], viaImpersonation: false },
      seat: { seat, borrowed: seat !== m.email, canCall: false, number: g?.number || "" },
      demo: false,
    }, from, to).catch(() => ({ ok: false as const, error: "Could not load calls", status: 500 }));
    return { m, res };
  }));

  const calls: HeadCallRow[] = [];
  const errors: string[] = [];
  let truncated = false;
  for (const { m, res } of results) {
    if (!res.ok) { errors.push(`${m.name}: ${res.error}`); continue; }
    truncated = truncated || res.truncated;
    for (const c of res.calls) calls.push({ ...c, sdrEmail: m.email, sdrName: m.name });
  }
  calls.sort((a, b) => Date.parse(b.at || "") - Date.parse(a.at || ""));
  return NextResponse.json({ demo: false, configured: true, team, calls, truncated, errors });
}
