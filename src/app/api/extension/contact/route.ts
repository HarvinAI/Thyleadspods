import { NextRequest, NextResponse } from "next/server";
import { logAudit } from "@/lib/enterprise/audit-log";
import { enterpriseActor } from "@/lib/enterprise/enterprise";
import { contactKeyOf, reveal, revealedFor, walletOf, type RevealInput, type RevealKind } from "@/lib/enterprise/reveal";
import { costOf, linkedinKey } from "@/lib/enterprise/reveal-rules";
import { blitzProfile } from "@/lib/enterprise/blitz";
import { extensionCors, extensionEmail } from "@/lib/extension-auth";
import { ensureTrialWallet, giveBackTrial, takeTrial, trialDevice, trialSummary, trialUsage, TRIAL_COMPANY } from "@/lib/extension-trial";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: extensionCors(req) });
}

type Profile = { linkedin?: string; name?: string; title?: string; company?: string; domain?: string; location?: string };
type Revealed = Record<RevealKind, { status: string; value: string; flag: string } | null>;

const clip = (v: unknown, n = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

function inputOf(p: Profile): RevealInput {
  const slug = linkedinKey(p.linkedin);
  return {
    linkedin: slug ? `https://www.linkedin.com/in/${slug}` : "",
    name: clip(p.name, 120),
    title: clip(p.title),
    company: clip(p.company, 160),
    domain: clip(p.domain, 120),
  };
}

function summarise(rows: Awaited<ReturnType<typeof revealedFor>>, allowed?: Record<RevealKind, boolean>): Revealed {
  const out: Revealed = { email: null, phone: null };
  for (const r of rows) {
    if (allowed && !allowed[r.kind]) continue;
    out[r.kind] = { status: r.status, value: r.status === "revealed" ? r.value : "", flag: r.flag };
  }
  return out;
}

async function details(input: RevealInput, key: string, headers: Record<string, string>) {
  const profile = await blitzProfile(input.linkedin || "");
  return NextResponse.json({ key, found: !!profile, profile }, { headers });
}

const counted = (status: string) => status === "revealed" || status === "pending";

async function guest(req: NextRequest, headers: Record<string, string>, body: { action?: string; kind?: string; retry?: boolean }, input: RevealInput, key: string) {
  const device = trialDevice(req);
  if (!device) return NextResponse.json({ error: "Sign in to Harvin AI to look people up.", needLogin: true }, { status: 401, headers });
  const costs = { email: costOf("email"), phone: costOf("phone") };

  if (body.action === "details") {
    const usage = await trialUsage(device);
    if (!usage.searchKeys.includes(key)) return NextResponse.json({ error: "Sign in to Harvin AI to see this profile.", needLogin: true, trial: trialSummary(usage) }, { status: 402, headers });
    return details(input, key, headers);
  }

  if (body.action === "reveal") {
    const kind: RevealKind = body.kind === "phone" ? "phone" : "email";
    const bucket = kind === "phone" ? "phones" : "emails";
    const taken = await takeTrial(req, device, bucket, key);
    if (taken === "exhausted") {
      return NextResponse.json({ error: `You've used your free ${kind === "phone" ? "phone numbers" : "emails"}. Sign in to Harvin AI to keep revealing.`, needLogin: true, trial: trialSummary(await trialUsage(device)) }, { status: 402, headers });
    }
    await ensureTrialWallet();
    const result = await reveal({ companyId: TRIAL_COMPANY, actor: `device:${device}`, kind, input, retry: body.retry === true, via: "pipecorn", origin: "extension" });
    if (taken === "ok" && !counted(result.status)) await giveBackTrial(req, device, bucket, key);
    return NextResponse.json({ ...result, credits: 0, balance: 0, key, guest: true, trial: trialSummary(await trialUsage(device)), ...(result.status === "error" ? { error: result.message } : {}) }, { status: result.status === "error" ? 400 : 200, headers });
  }

  const taken = await takeTrial(req, device, "searches", key);
  const usage = await trialUsage(device);
  if (taken === "exhausted") {
    return NextResponse.json({ error: "You've used your 10 free lookups. Sign in to Harvin AI to keep going.", needLogin: true, trial: trialSummary(usage) }, { status: 402, headers });
  }
  const rows = await revealedFor(TRIAL_COMPANY, [key]);
  for (const r of rows) {
    const bucket = r.kind === "phone" ? "phones" : "emails";
    const mine = r.kind === "phone" ? usage.phoneKeys : usage.emailKeys;
    if (mine.includes(key) && !counted(r.status)) {
      await giveBackTrial(req, device, bucket, key);
      const i = mine.indexOf(key);
      mine.splice(i, 1);
      usage[bucket] -= 1;
    }
  }
  return NextResponse.json({
    key, guest: true, costs,
    trial: trialSummary(usage),
    revealed: summarise(rows, { email: usage.emailKeys.includes(key), phone: usage.phoneKeys.includes(key) }),
  }, { headers });
}

export async function POST(req: NextRequest) {
  const headers = extensionCors(req);
  const body = await req.json().catch(() => ({})) as { action?: string; kind?: string; retry?: boolean; profile?: Profile };
  const input = inputOf(body.profile || {});
  const key = contactKeyOf(input);
  if (!key) return NextResponse.json({ error: "Open a LinkedIn profile to look someone up." }, { status: 400, headers });

  const authed = !!(req.headers.get("authorization") || "").trim();
  const email = authed ? await extensionEmail(req) : "";
  if (authed && !email) return NextResponse.json({ error: "Your Harvin AI sign-in expired. Sign in again." }, { status: 401, headers });
  if (!email) return guest(req, headers, body, input, key);
  if (body.action === "details") return details(input, key, headers);

  const me = await enterpriseActor(email);
  if (!me?.companyId) return NextResponse.json({ error: "Email and phone reveals need a Harvin AI workspace account." }, { status: 403, headers });

  if (body.action === "reveal") {
    const kind: RevealKind = body.kind === "phone" ? "phone" : "email";
    const result = await reveal({ companyId: me.companyId, actor: me.email, kind, input, retry: body.retry === true, via: "pipecorn", origin: "extension", webhookBase: req.nextUrl.origin.includes("localhost") ? "" : req.nextUrl.origin });
    if ((result.status === "revealed" && result.source !== "history") || result.status === "pending") {
      const who = [input.name, input.company].filter(Boolean).join(" at ") || input.linkedin || "a contact";
      void logAudit({
        companyId: me.companyId, actor: me.email, kind: "reveal",
        title: `${result.status === "pending" ? "Requested" : "Revealed"} ${kind === "phone" ? "phone number" : "email"} for ${who}`,
        detail: `${result.status === "pending" ? "Still searching" : result.credits ? `${result.credits} credit${result.credits === 1 ? "" : "s"}` : "Free reveal"} · Chrome extension`,
        count: 1, credits: result.credits || 0,
      });
    }
    return NextResponse.json({ ...result, key, ...(result.status === "error" ? { error: result.message } : {}) }, { status: result.status === "error" ? 400 : 200, headers });
  }

  const [wallet, rows] = await Promise.all([walletOf(me.companyId, me.email), revealedFor(me.companyId, [key])]);
  return NextResponse.json({
    key,
    wallet: { balance: wallet.balance, freeReveals: wallet.freeReveals },
    costs: { email: costOf("email"), phone: costOf("phone") },
    revealed: summarise(rows),
  }, { headers });
}
