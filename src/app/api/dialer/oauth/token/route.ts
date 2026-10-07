import { NextRequest, NextResponse } from "next/server";
import { accessTokenFor, identityFor, oauthConfigured, ownAccountTokenFor } from "@/lib/dialer-oauth";
import { listNumbers, listUsers } from "@/lib/dialer";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const actor = (req.nextUrl.searchParams.get("actor") || "").toLowerCase().trim();
  if (!oauthConfigured()) return NextResponse.json({ configured: false, connected: false });
  if (!actor) return NextResponse.json({ error: "actor required" }, { status: 400 });

  const identity = await identityFor(actor);
  if (!identity) return NextResponse.json({ configured: true, connected: false });

  const t = await accessTokenFor(identity.email);
  if (!t?.token) {
    return NextResponse.json({ configured: true, connected: false, needsReconnect: true, email: identity.email });
  }

  let virtualNumber = "";
  if (!identity.shared && (await ownAccountTokenFor(t.email))) {
    const users = await listUsers(t.token).catch(() => null);
    const me = users?.ok ? users.data.find((u) => (u.email || "").toLowerCase() === t.email.toLowerCase()) : undefined;
    const first = (me?.virtual_numbers || [])[0] as { country_code?: string; number?: string | number } | undefined;
    if (first?.number) virtualNumber = `${String(first.country_code || "")}${String(first.number)}`.replace(/\s+/g, "");
    if (!virtualNumber) {
      const nums = await listNumbers(t.token).catch(() => null);
      const n = nums?.ok ? nums.data[0] : undefined;
      if (n?.number) virtualNumber = `${String(n.country_code || "")}${String(n.number)}`.replace(/\s+/g, "");
    }
  }

  return NextResponse.json({
    configured: true,
    connected: true,
    virtualNumber,
    email: t.email,
    token: t.token,
    connectedAt: identity.connectedAt,
    shared: identity.shared || "",
  });
}
