"use client";

import { useState } from "react";
import { Copy, Filter, MoreVertical, Pause, Pencil, Play, Plus, RefreshCw, Target, Trash2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { KebabMenu, Modal, GhostBtn, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, EmptyState, dbPost, useDb, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { fmtCompact, fmtRuleValue, ATTRIBUTE_LABEL, type IcpProfileDto } from "@/lib/enterprise/data-building-rules";

type Resp = Base & { summary: Summary; profiles: IcpProfileDto[] };

function range(min: number | null, max: number | null, money?: boolean, unit = "") {
  if (min == null && max == null) return "Any";
  return `${min != null ? fmtCompact(min, money) : "Any"} – ${max != null ? fmtCompact(max, money) : "Any"}${unit}`;
}

export default function Profiles({ ctx }: { ctx: Ctx }) {
  const { data, loading, error } = useDb<Resp>(ctx.actor, { view: "profiles" }, ctx.version);
  const [busy, setBusy] = useState("");
  const [confirm, setConfirm] = useState<IcpProfileDto | null>(null);

  async function run(p: IcpProfileDto, body: Record<string, unknown>, ok: string) {
    setBusy(p.id);
    const r = await dbPost(ctx.actor, { id: p.id, ...body });
    setBusy("");
    if (!r.ok) { ctx.say(false, String(r.json.error || "Something went wrong.")); return; }
    const c = r.json.counts as { analysed: number; relevant: number } | undefined;
    ctx.say(true, c ? `${p.name}: ${c.analysed.toLocaleString()} analysed, ${c.relevant.toLocaleString()} relevant.` : ok);
    ctx.refresh();
  }

  async function duplicate(p: IcpProfileDto) {
    setBusy(p.id);
    const r = await dbPost(ctx.actor, { action: "saveProfile", profile: { ...p, id: undefined, name: `${p.name} (copy)`, rules: p.rules.map((x) => ({ ...x, id: Math.random().toString(36).slice(2, 10) })) } });
    setBusy("");
    if (!r.ok) { ctx.say(false, String(r.json.error || "Could not duplicate.")); return; }
    ctx.say(true, `Created ${p.name} (copy).`);
    ctx.refresh();
  }

  const list = data?.profiles || [];

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <p className="text-[14px] text-slate-500">{list.length} profile{list.length === 1 ? "" : "s"} · {data?.summary.activeProfiles || 0} active · {data?.summary.accounts.toLocaleString() || 0} accounts in your database</p>
        <Btn variant="primary" onClick={ctx.createProfile} icon={<Plus size={17} />} className="h-11 px-5">Create ICP Profile</Btn>
      </div>

      {loading && !data && <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-5">{[0, 1].map((i) => <div key={i} className="h-64 rounded-2xl bg-slate-100 animate-pulse" />)}</div>}

      {data && list.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80">
          <EmptyState icon={<Target size={26} />} title="No ICP profiles yet"
            body="An ICP profile describes the accounts you want to win. Harvin scores every account in your database against it and lists the matches in Accounts."
            action={<><Btn variant="primary" onClick={ctx.createProfile} icon={<Plus size={16} />}>Create ICP Profile</Btn><Btn onClick={ctx.openUpload}>Upload Sheet</Btn></>} />
        </div>
      )}

      <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 @min-[1400px]:grid-cols-3 gap-5">
        {list.map((p) => {
          const c = p.counts;
          const total = Math.max(1, c.analysed);
          const seg = [
            { k: "Relevant", v: c.relevant, cls: "bg-emerald-500" },
            { k: "Needs Review", v: c.review, cls: "bg-amber-400" },
            { k: "Not Relevant", v: c.notRelevant, cls: "bg-rose-400" },
          ];
          return (
            <article key={p.id} className={cx("bg-white rounded-2xl border shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 flex flex-col min-w-0", p.status === "paused" ? "border-slate-200 opacity-80" : "border-slate-200/80")}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-[17px] font-bold text-slate-900 truncate">{p.name}</h3>
                    <span className={cx("inline-flex items-center h-6 px-2 rounded-md text-[11.5px] font-bold", p.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500")}>{p.status === "active" ? "Active" : "Paused"}</span>
                  </div>
                  {p.description && <p className="text-[13px] text-slate-500 mt-1 line-clamp-2">{p.description}</p>}
                </div>
                <KebabMenu trigger={<MoreVertical size={17} />} items={[
                  { label: "Edit profile", icon: Pencil, onClick: () => ctx.editProfile(p.id) },
                  { label: "Regenerate accounts", icon: RefreshCw, onClick: () => run(p, { action: "generate" }, "Regenerated.") },
                  { label: "View accounts", icon: Filter, onClick: () => ctx.go("candidates", { profile: p.id }) },
                  { label: "Duplicate", icon: Copy, onClick: () => duplicate(p) },
                  { label: p.status === "active" ? "Pause profile" : "Activate profile", icon: p.status === "active" ? Pause : Play, onClick: () => run(p, { action: "profileStatus", status: p.status === "active" ? "paused" : "active" }, p.status === "active" ? `${p.name} paused. New uploads won't be scored against it.` : `${p.name} is active again.`) },
                  { label: "Delete profile", icon: Trash2, danger: true, onClick: () => setConfirm(p) },
                ]} />
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 mt-4 text-[12.5px]">
                <div className="min-w-0"><dt className="text-slate-400">Industry</dt><dd className="text-slate-800 font-medium truncate">{p.industries.join(", ")}</dd></div>
                <div className="min-w-0"><dt className="text-slate-400">Location</dt><dd className="text-slate-800 font-medium truncate">{p.locations.join(", ")}</dd></div>
                <div className="min-w-0"><dt className="text-slate-400">Company size</dt><dd className="text-slate-800 font-medium truncate">{range(p.sizeMin, p.sizeMax)}</dd></div>
                <div className="min-w-0"><dt className="text-slate-400">Revenue</dt><dd className="text-slate-800 font-medium truncate">{range(p.revenueMin, p.revenueMax, true)}</dd></div>
              </dl>

              <div className="flex flex-wrap gap-1.5 mt-3">
                {p.rules.slice(0, 5).map((r) => (
                  <span key={r.id} title={`${ATTRIBUTE_LABEL[r.attribute]}: ${fmtRuleValue(r)}`}
                    className={cx("inline-flex items-center h-6 px-2 rounded-md text-[11.5px] font-semibold max-w-[200px] truncate", r.priority === "required" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600")}>
                    {ATTRIBUTE_LABEL[r.attribute]}: {fmtRuleValue(r)}
                  </span>
                ))}
                {p.rules.length > 5 && <span className="inline-flex items-center h-6 px-2 rounded-md bg-slate-100 text-slate-500 text-[11.5px] font-semibold">+{p.rules.length - 5} rules</span>}
              </div>

              <div className="mt-auto pt-4">
                <div className="flex items-baseline justify-between text-[12.5px] mb-1.5">
                  <span className="text-slate-500">{c.analysed ? `${c.analysed.toLocaleString()} accounts scored` : "Not generated yet"}</span>
                  <span className="text-slate-500"><b className="text-[#C94C1E]">{c.active.toLocaleString()}</b> in Active TAL</span>
                </div>
                <div className="flex h-2 rounded-full overflow-hidden bg-slate-100">
                  {c.analysed > 0 && seg.map((x) => <span key={x.k} className={x.cls} style={{ width: `${(x.v / total) * 100}%` }} title={`${x.k}: ${x.v}`} />)}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[12px] text-slate-500">
                  {seg.map((x) => <span key={x.k} className="inline-flex items-center gap-1.5"><span className={cx("w-2 h-2 rounded-full", x.cls)} />{x.k} <b className="text-slate-700 tabular-nums">{x.v.toLocaleString()}</b></span>)}
                </div>
                <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-slate-100">
                  <span className="text-[12px] text-slate-400 truncate">{p.generatedAt ? `Generated ${fmtAgo(p.generatedAt)}` : `Created ${fmtAgo(p.createdAt)}`}{p.createdByName ? ` · ${p.createdByName}` : ""}</span>
                  <div className="flex gap-2 shrink-0">
                    <Btn onClick={() => run(p, { action: "generate" }, "Regenerated.")} busy={busy === p.id} icon={<RefreshCw size={14} />} className="h-9 px-3 text-[12.5px]">{c.analysed ? "Regenerate" : "Generate"}</Btn>
                    <Btn variant="soft" onClick={() => ctx.go("candidates", { profile: p.id })} className="h-9 px-3 text-[12.5px]">Accounts</Btn>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {confirm && (
        <Modal title={`Delete ${confirm.name}?`} subtitle="Its unreviewed accounts are removed from Recommendations (they stay in your database). Accounts already in your Active TAL stay there." onClose={() => setConfirm(null)}
          footer={<><GhostBtn onClick={() => setConfirm(null)}>Cancel</GhostBtn><Btn variant="danger" busy={busy === confirm.id} onClick={async () => { await run(confirm, { action: "deleteProfile" }, `${confirm.name} deleted.`); setConfirm(null); }}>Delete profile</Btn></>}>
          <p className="text-[13.5px] text-slate-600">This can&apos;t be undone. You can always create the profile again.</p>
        </Modal>
      )}
    </div>
  );
}
