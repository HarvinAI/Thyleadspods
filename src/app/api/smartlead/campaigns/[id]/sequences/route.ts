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
    // DB-first, instant: the editor reads the worker-synced snapshot so it opens
    // fast and is NEVER empty on open. `editorSequences` is the RAW template we saved
    // (tokens like %sender-name% preserved). A cached (non-forced) live read refreshes
    // it in the background — the forced read used to block on Smartlead's rate budget,
    // which is what made Edit slow and occasionally show "create a new template".
    let editorSequences: unknown[] | null = null;
    let snapshotSequences: unknown[] = [];
    try {
      await connectDB();
      const snap = await CampaignSnapshot.findOne({ smartleadCampaignId: Number(id) }).select("editorSequences sequences").lean<{ editorSequences?: unknown[]; sequences?: Array<{ step?: number; delayDays?: number; subject?: string; body?: string }> } | null>();
      if (snap?.editorSequences && Array.isArray(snap.editorSequences) && snap.editorSequences.length) editorSequences = snap.editorSequences;
      if (Array.isArray(snap?.sequences) && snap!.sequences.length) {
        // Convert the snapshot's {step,delayDays,subject,body} into the Smartlead shape
        // the editor already knows how to map, so it's a uniform fallback.
        snapshotSequences = snap!.sequences.map((s) => ({
          seq_number: Number(s.step) || 0,
          seq_delay_details: { delay_in_days: Math.max(0, Number(s.delayDays) || 0) },
          sequence_variants: [{ subject: String(s.subject || ""), email_body: String(s.body || "") }],
        }));
      }
    } catch { /* best-effort */ }

    // Non-forced live read: fast (cache / stale-while-revalidate), never blocks on the
    // interactive rate budget. Falls back to the snapshot so the editor is never empty.
    let live: unknown[] = [];
    try { live = await fetchCampaignSequences(id); } catch { /* use snapshot */ }
    const sequences = Array.isArray(live) && live.length ? live : snapshotSequences;

    return NextResponse.json({ sequences, editorSequences });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error", sequences: [] }, { status: 502 });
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
        // The campaign spec, not just the display cache: rawSteps is the template as the
        // operator wrote it, which is what another provider would have to be rebuilt from.
        // Saving it only into the snapshot left the copy readable but not portable.
        await ClientCampaign.updateOne(
          { id: cc.id },
          { $set: { sequenceSteps: rawSteps } },
        ).catch(() => undefined);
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
    return NextResponse.json({ error: e instanceof Error ? e.message : "Sending platform error" }, { status: 502 });
  }
}
