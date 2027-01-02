import { NextRequest, NextResponse } from "next/server";
import { BASE_PATH } from "@/lib/base-path";
import { unlockedAs } from "@/lib/crm/access";
import { providerReady } from "@/lib/crm/config";
import { finishConnect } from "@/lib/crm/connect";
import { isProvider, PROVIDER_LABEL } from "@/lib/crm/types";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { canUse } from "@/lib/enterprise/free-plan";
import { originOf } from "@/lib/mcp/oauth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const back = (q: Record<string, string>) => {
    const res = NextResponse.redirect(`${originOf(req)}${BASE_PATH}/integrations?${new URLSearchParams(q)}`, 303);
    res.headers.set("referrer-policy", "no-referrer");
    res.headers.set("cache-control", "no-store");
    return res;
  };
  if (!isProvider(provider) || !providerReady(provider)) return back({ problem: "That CRM isn't available yet." });
  const sp = req.nextUrl.searchParams, label = PROVIDER_LABEL[provider];
  const error = sp.get("error") || "";
  if (error) {
    return back({ problem: error === "access_denied" ? `You cancelled the ${label} sign-in, so nothing was connected.`
      : /approval/i.test(`${error} ${sp.get("error_description") || ""}`) ? "Salesforce needs an admin to install and approve the Harvin app first. Ask your Salesforce admin to connect it."
      : `${label} didn't complete the sign-in. Try again.` });
  }
  const who = unlockedAs(req);
  const me = who ? await enterpriseActor(who.email) : null;
  if (!who || !me || me.impersonating || me.companyId !== who.companyId || me.entRole !== "ent_admin" || !(await canUse(me.companyId, "crmSync"))) return back({ problem: "Only a workspace admin can connect a CRM. Start again from this page." });
  try {
    const r = await finishConnect({ provider, state: sp.get("state") || "", code: sp.get("code") || "", who });
    return back(r.ok ? { connected: provider } : { problem: r.error });
  } catch (e) {
    console.error("[crm callback]", provider, e instanceof Error ? e.message : e);
    return back({ problem: `Couldn't finish connecting ${label}. Try again.` });
  }
}
