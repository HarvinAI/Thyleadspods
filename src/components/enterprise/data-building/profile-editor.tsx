"use client";

import { useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { Btn, dbPost, useDb, type Base } from "@/components/enterprise/data-building/shared";
import IcpForm, { draftFromProfile, icpErrors, type IcpDraft } from "@/components/enterprise/data-building/icp-form";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import type { IcpProfileDto } from "@/lib/enterprise/data-building-rules";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

export default function ProfileEditor({ ctx, id, onExit }: { ctx: Ctx; id: string; onExit: () => void }) {
  const { data, error } = useDb<Base & { profile: IcpProfileDto }>(ctx.actor, { view: "profile", id }, 0);
  const [draft, setDraft] = useState<IcpDraft | null>(null);
  const [loaded, setLoaded] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"" | "save" | "regen">("");
  if (data?.profile && loaded !== data.profile.id) { setLoaded(data.profile.id); setDraft(draftFromProfile(data.profile)); }

  async function save(regenerate: boolean) {
    if (!draft) return;
    const e = icpErrors(draft);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(regenerate ? "regen" : "save");
    const r = await dbPost(ctx.actor, {
      action: "saveProfile", generate: regenerate,
      profile: { ...data!.profile, ...draft, id, description: draft.customerProfile, rules: [] },
    });
    setBusy("");
    if (!r.ok) { ctx.say(false, String(r.json.error || "Couldn't save the profile. Try again.")); return; }
    ctx.say(true, regenerate ? "Profile saved and your database re-scored." : "Profile saved.");
    ctx.refresh();
    onExit();
  }

  return (
    <div className="max-w-[1180px]">
      <div className="flex items-center justify-between gap-4 mb-2">
        <button type="button" onClick={onExit} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={15} />Back to Build</button>
        <HeadCorner />
      </div>
      <h1 className="text-[28px] leading-tight font-bold text-slate-900 tracking-tight mb-1">Edit Target Profile</h1>
      <p className="text-[14px] text-slate-500 mb-6">Changes apply to new lists immediately. Re-score to refresh existing recommendations.</p>
      {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13.5px] text-rose-700">{error}</p>}
      {!draft && !error && <div className="h-96 rounded-2xl bg-slate-100 animate-pulse" />}
      {draft && (
        <>
          <IcpForm value={draft} onChange={setDraft} errors={errors} />
          <div className="flex flex-wrap items-center justify-between gap-3 pt-6 mt-6 border-t border-slate-100">
            <Btn onClick={onExit} className="h-12 px-6">Cancel</Btn>
            <div className="flex gap-2">
              <Btn onClick={() => save(false)} busy={busy === "save"} disabled={!!busy} className="h-12 px-5">Save changes</Btn>
              <Btn variant="primary" onClick={() => save(true)} busy={busy === "regen"} disabled={!!busy} icon={<RefreshCw size={16} />} className="h-12 px-6">Save and re-score</Btn>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
