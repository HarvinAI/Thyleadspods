import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";
import { SUPERADMIN_EMAIL } from "@/lib/user-approval";
import { addSmartleadSequences, fetchCampaignSequences, fetchCampaignEmailAccounts, invalidateSmartleadCache } from "@/lib/smartlead";
import CampaignSnapshot from "@/lib/models/campaign-snapshot";
import ClientCampaign from "@/lib/models/client-campaign";
import { syncCampaignSnapshot } from "@/lib/campaign-sync";
import { canActorWriteCampaign } from "@/lib/campaign-access";
import { buildSendVariants } from "@/lib/templates-helpers";

async function actorRole(email: string): Promise<string> {
  if ((email || "").toLowerCase() === SUPERADMIN_EMAIL) return "superadmin";
  const e = (email || "").toLowerCase().trim();
  if (!e) return "";
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role").lean<{ role?: string }>();
  return u?.role || "";
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = req.nextUrl.searchParams.get("actor") || "";
  if (!(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    // Force-fresh: the edit wizard & Settings panel must always reflect the current
    // Smartlead sequence, never a cached copy — otherwise a just-saved edit looks
    // like it "didn't update" when the campaign is reopened.
    const sequences = await fetchCampaignSequences(id, { force: true });
    // Also return the RAW editor template (tokens preserved) if we saved one, so the
    // wizard can restore %sender-name% / spintax instead of the expanded Smartlead copy.
    let editorSequences: unknown[] | null = null;
    try {
      await connectDB();
      const snap = await CampaignSnapshot.findOne({ smartleadCampaignId: Number(id) }).select("editorSequences").lean<{ editorSequences?: unknown[] } | null>();
      if (snap?.editorSequences && Array.isArray(snap.editorSequences) && snap.editorSequences.length) editorSequences = snap.editorSequences;
    } catch { /* best-effort */ }
    return NextResponse.json({ sequences, editorSequences });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Smartlead error", sequences: [] }, { status: 502 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const actor = (body.actor as string) || "";
  if (!(await canActorWriteCampaign(actor, id))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // Resolve the campaign's sender name so %sender-name% in the body maps to a
  // real person instead of arriving literally in the recipient's inbox.
  let senderName = "";
  try {
    const accts = (await fetchCampaignEmailAccounts(id)) as Array<Record<string, unknown>>;
    const a = accts[0] || {};
    senderName = String(a.from_name || a.fromName || [a.first_name, a.last_name].filter(Boolean).join(" ") || "").trim();
  } catch { /* best-effort — falls back to blank */ }

  const steps = Array.isArray(body.steps) ? body.steps : [];
  // Raw editor template — tokens (%sender-name%, spintax) preserved exactly as typed.
  // Stored so reopening the wizard shows the variables the user wrote, not the
  // expanded/hard-coded values we push to Smartlead for actual sending.
  const rawSteps = steps
    .map((s: Record<string, unknown>, i: number) => ({
      step: Number(s.step) || i + 1,
      delayDays: Math.max(0, Number(s.delayDays) || 0),
      subject: String(s.subject || ""),
      body: String(s.body || ""),
    }))
    .filter((s: { subject: string; body: string }) => s.subject || s.body);
  const cleaned = steps
    .map((s: Record<string, unknown>, i: number) => {
      // Expand spintax into multiple variants so the platform rotates them across
      // leads ({Regards|Best|Warm Regards} → a different sign-off per email).
      const variants = buildSendVariants(String(s.subject || ""), String(s.body || ""), { senderName });
      return {
        step: Number(s.step) || i + 1,
        delayDays: Math.max(0, Number(s.delayDays) || 0),
        subject: variants[0]?.subject || "",
        body: variants[0]?.body || "",
        variants,
      };
    })
    .filter((s: { subject: string; body: string }) => s.subject || s.body);
  if (cleaned.length === 0) {
    return NextResponse.json({ error: "At least one sequence step with subject or body is required" }, { status: 400 });
  }
  try {
    // Smartlead applies a saved sequence to every remaining (unsent) email on an
    // active campaign — no pause/resume needed, which also keeps the save fast.
    await addSmartleadSequences(Number(id), cleaned);
    // Await (not fire-and-forget) so the very next reopen of the editor can't race a
    // still-populated cache and show the pre-edit template.
    await invalidateSmartleadCache(`/campaigns/${id}/sequences`).catch(() => undefined);
    try {
      await connectDB();
      // Write the just-saved sequences straight into the snapshot so the template
      // shows INSTANTLY in Campaign Details / Intelligence (no ~30s worker wait).
      // requestedAt is set slightly ahead of syncedAt so the worker still re-syncs
      // the rest (analytics, senders) shortly after.
      const now = Date.now();
      const cc = await ClientCampaign.findOne({ smartleadCampaignId: Number(id) }).select("id projectId").lean<{ id?: string; projectId?: string } | null>();
      if (cc?.id) {
        await CampaignSnapshot.updateOne(
          { localId: cc.id },
          { $set: {
            smartleadCampaignId: Number(id),
            projectId: cc.projectId || "",
            sequences: cleaned.map((s: { step: number; delayDays: number; subject: string; body: string }) => ({ step: s.step, delayDays: s.delayDays, subject: s.subject, body: s.body })),
            editorSequences: rawSteps,
            syncedAt: new Date(now),
            requestedAt: new Date(now + 3000),
          } },
          { upsert: true },
        );
        // Kick off a FULL snapshot sync in the background so analytics + lead
        // counts (sent / to-send) fill in within seconds instead of showing empty.
        void syncCampaignSnapshot({ id: cc.id, smartleadCampaignId: Number(id), projectId: cc.projectId || "" })
          .catch((e) => console.error(`[sequences] snapshot sync failed for ${cc.id}:`, e instanceof Error ? e.message : e));
      }
    } catch { /* snapshot re-sync is best-effort */ }
    return NextResponse.json({ ok: true, saved: cleaned.length });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Smartlead error" }, { status: 502 });
  }
}
