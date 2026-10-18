"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Ban, CheckCircle2, CircleAlert, CircleX, MoreHorizontal, Plus, RotateCcw, ShieldBan, Shuffle, Target, UserMinus } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { KebabMenu, useToast } from "@/components/enterprise/sdr/accounts/ui";
import { ConfidencePill, ScorePill, StatusPill, dbPost, useDb, type AccountRow, type Base } from "@/components/enterprise/data-building/shared";
import { MoveModal } from "@/components/enterprise/data-building/candidates";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import type { RuleOutcome } from "@/lib/enterprise/data-building-rules";

type Detail = AccountRow & { outcomes: RuleOutcome[]; stateNote: string };

const STATE_LABEL: Record<string, string> = { candidate: "Not in TAL", active: "In Active TAL", rejected: "Rejected", archived: "Archived" };

export default function TalPanel({ actor, projectId, domain }: { actor: string; projectId: string; domain: string }) {
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const [toast, say] = useToast();
  const [busy, setBusy] = useState("");
  const [move, setMove] = useState(false);
  const { data } = useDb<Base & { account: Detail }>(projectId ? actor : "", { view: "account", projectId, domain }, version);
  const a = data?.account;

  const ctx: Ctx = {
    actor, version, say,
    refresh: () => setVersion((v) => v + 1),
    go: () => {}, openAccount: () => {}, openUpload: () => {}, createProfile: () => {}, editProfile: () => {}, headerSlot: null,
  };

  async function run(key: string, body: Record<string, unknown>, after?: () => void) {
    setBusy(key);
    const r = await dbPost(actor, { ...body, items: [{ projectId, domain }] });
    setBusy("");
    say(r.ok, String(r.json.message || r.json.error || ""));
    if (r.ok) { setVersion((v) => v + 1); after?.(); }
  }

  if (!a) return null;
  const inTal = a.state === "active";
  const closed = a.state === "rejected" || a.state === "archived";
  const passed = a.outcomes.filter((o) => o.result === "pass").length;

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] px-5 py-4 mb-5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <span className="w-11 h-11 rounded-xl bg-[#FEF3EE] text-[#C94C1E] grid place-items-center shrink-0"><Target size={20} /></span>
        <div className="min-w-0">
          <p className="text-[12.5px] text-slate-500">ICP Profile</p>
          <p className="text-[15px] font-bold text-slate-900 truncate max-w-[260px]">{a.profileName || "Not scored yet"}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {a.score != null && <><ScorePill n={a.score} /><ConfidencePill c={a.confidence} /><StatusPill s={a.status} /></>}
          {a.state && <span className={cx("inline-flex items-center h-7 px-2.5 rounded-lg text-[12.5px] font-semibold", inTal ? "bg-[#FEF3EE] text-[#C94C1E]" : "bg-slate-100 text-slate-600")}>{STATE_LABEL[a.state]}</span>}
        </div>
        {a.outcomes.length > 0 && (
          <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap min-w-0 flex-1 text-[12.5px]">
            <span className="font-semibold text-slate-700 whitespace-nowrap">Matches {passed}/{a.outcomes.length}</span>
            {a.outcomes.map((o) => (
              <span key={o.ruleId} title={o.detail} className={cx("inline-flex items-center gap-1 whitespace-nowrap", o.result === "pass" ? "text-emerald-700" : o.result === "fail" ? "text-rose-600" : "text-amber-700")}>
                {o.result === "pass" ? <CheckCircle2 size={14} /> : o.result === "fail" ? <CircleX size={14} /> : <CircleAlert size={14} />}{o.label}
              </span>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 ml-auto">
          {inTal ? (
            <button type="button" disabled={!!busy} onClick={() => run("rm", { action: "setState", state: "candidate" })}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><UserMinus size={15} />Remove from TAL</button>
          ) : closed ? (
            <button type="button" disabled={!!busy} onClick={() => run("re", { action: "setState", state: "candidate" })}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RotateCcw size={15} />Restore</button>
          ) : (
            <button type="button" disabled={!!busy} onClick={() => run("tal", { action: "setState", state: "active" })}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#C94C1E] text-white text-[13.5px] font-semibold hover:bg-[#A93D18] disabled:opacity-60"><Plus size={16} />Add to Active TAL</button>
          )}
          <KebabMenu width={210} trigger={<span className="grid place-items-center w-10 h-10 rounded-xl border border-slate-200 bg-white"><MoreHorizontal size={17} /></span>} items={[
            { label: "Move to ICP", icon: Shuffle, onClick: () => setMove(true) },
            { label: "Reject", icon: Ban, onClick: () => run("rej", { action: "setState", state: "rejected" }), hidden: a.state === "rejected" },
            { label: "Archive", icon: Archive, onClick: () => run("ar", { action: "setState", state: "archived" }), hidden: a.state === "archived" },
            { label: "Add to DNC", icon: ShieldBan, danger: true, onClick: () => run("dnc", { action: "dnc" }, () => router.push("/data-building?tab=candidates")) },
          ]} />
        </div>
      </div>
      {move && <MoveModal ctx={ctx} profiles={data?.profileOptions || []} rows={[{ projectId, domain }]} onClose={() => setMove(false)} onDone={() => { setMove(false); setVersion((v) => v + 1); }} />}
      {toast}
    </section>
  );
}
