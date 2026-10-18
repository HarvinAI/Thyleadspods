"use client";

import { useEffect, useState } from "react";
import { Ban, RotateCcw, Search, ShieldBan, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { Pager, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, Checkbox, EmptyState, ScorePill, TableShell, tdCls, thCls, useDb, type Base } from "@/components/enterprise/data-building/shared";
import { changeState } from "@/components/enterprise/data-building/candidates";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

type Item = { projectId: string; domain: string; name: string; reason: string; note: string; score: number | null; profileName: string; workspace: string; at: string | null; restorable: boolean };
type Resp = Base & { counts: Record<string, number>; totalAll: number; total: number; page: number; pages: number; per: number; items: Item[] };

const REASONS = ["Rejected", "Archived", "Replaced", "Do Not Contact", "Junk"];
const REASON_CLS: Record<string, string> = {
  Rejected: "bg-rose-50 text-rose-600", Archived: "bg-slate-100 text-slate-600", Replaced: "bg-amber-50 text-amber-700",
  "Do Not Contact": "bg-rose-50 text-rose-700", Junk: "bg-slate-100 text-slate-500",
};

export default function Exclusions({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState("");
  const [debQ, setDebQ] = useState("");
  const [reason, setReason] = useState("");
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [checked, setChecked] = useState<Map<string, Item>>(new Map());
  const [busy, setBusy] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => { setDebQ(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  const { data, loading, error } = useDb<Resp>(ctx.actor, { view: "exclusions", q: debQ, reason, page, per }, ctx.version);
  const rows = data?.items || [];
  const key = (r: Item) => `${r.projectId}|${r.domain}`;
  const restorable = rows.filter((r) => r.restorable);
  const allOn = restorable.length > 0 && restorable.every((r) => checked.has(key(r)));
  const selected = Array.from(checked.values());

  async function restore(list: Item[]) {
    setBusy(true);
    if (await changeState(ctx, list, "candidate")) setChecked(new Map());
    setBusy(false);
  }

  return (
    <div>
      {error && <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
      <div className="flex flex-wrap gap-2 mb-4">
        <button type="button" onClick={() => { setReason(""); setPage(1); }}
          className={cx("h-9 px-3.5 rounded-full border text-[13px] font-semibold", !reason ? "border-[#C94C1E] bg-[#FEF3EE] text-[#C94C1E]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
          All <span className="tabular-nums opacity-70">{(data?.totalAll || 0).toLocaleString()}</span>
        </button>
        {REASONS.map((r) => (
          <button key={r} type="button" onClick={() => { setReason(r); setPage(1); }}
            className={cx("h-9 px-3.5 rounded-full border text-[13px] font-semibold", reason === r ? "border-[#C94C1E] bg-[#FEF3EE] text-[#C94C1E]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
            {r} <span className="tabular-nums opacity-70">{(data?.counts[r] || 0).toLocaleString()}</span>
          </button>
        ))}
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5 border-b border-slate-100">
          <label className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[220px] max-w-[400px] focus-within:border-[#C94C1E]">
            <Search size={16} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search excluded accounts…" className="flex-1 min-w-0 text-[14px] bg-transparent focus:outline-none" />
            {q && <button type="button" aria-label="Clear search" onClick={() => setQ("")} className="text-slate-400 hover:text-slate-700"><X size={15} /></button>}
          </label>
          {selected.length > 0 && <Btn variant="primary" busy={busy} onClick={() => restore(selected)} icon={<RotateCcw size={15} />} className="ml-auto">Restore {selected.length}</Btn>}
        </div>

        {data && data.totalAll === 0 ? (
          <EmptyState icon={<Ban size={26} />} title="Nothing is excluded" body="Accounts you reject, archive, replace or add to Do Not Contact show up here, so you always know why an account isn't in your TAL." />
        ) : (
          <TableShell>
            <table className="w-full min-w-[920px]">
              <thead><tr>
                <th className={cx(thCls, "w-12")}><Checkbox label="Select all restorable" checked={allOn} onChange={() => setChecked((m) => { const n = new Map(m); if (allOn) restorable.forEach((r) => n.delete(key(r))); else restorable.forEach((r) => n.set(key(r), r)); return n; })} /></th>
                <th className={thCls}>Company</th><th className={thCls}>Reason</th><th className={thCls}>ICP Profile</th><th className={thCls}>Fit Score</th>
                {data?.head && <th className={thCls}>Workspace</th>}<th className={thCls}>Excluded</th><th className={cx(thCls, "text-center")}>Action</th>
              </tr></thead>
              <tbody>
                {loading && !data && Array.from({ length: 5 }, (_, i) => <tr key={i}><td colSpan={8} className="px-4 py-3"><div className="h-8 rounded-lg bg-slate-100 animate-pulse" /></td></tr>)}
                {data && rows.length === 0 && <tr><td colSpan={8} className="px-4 py-12 text-center text-[13.5px] text-slate-500">No excluded accounts match.</td></tr>}
                {rows.map((r) => {
                  const on = checked.has(key(r));
                  return (
                    <tr key={`${key(r)}-${r.reason}`} className="hover:bg-slate-50/70 cursor-pointer" onClick={() => ctx.openAccount(r)}>
                      <td className={tdCls} onClick={(e) => e.stopPropagation()}>{r.restorable && <Checkbox label={`Select ${r.name}`} checked={on} onChange={() => setChecked((m) => { const n = new Map(m); if (on) n.delete(key(r)); else n.set(key(r), r); return n; })} />}</td>
                      <td className={tdCls}><span className="flex items-center gap-3 min-w-0"><Logo domain={r.domain} name={r.name} size={30} rounded="rounded-lg" /><span className="min-w-0"><span className="block font-semibold text-slate-900 truncate max-w-[220px]">{r.name}</span><span className="block text-[11.5px] text-slate-400">{r.domain}</span></span></span></td>
                      <td className={tdCls}><span className={cx("inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[12.5px] font-semibold whitespace-nowrap", REASON_CLS[r.reason] || "bg-slate-100 text-slate-600")}>{r.reason === "Do Not Contact" && <ShieldBan size={13} />}{r.reason}</span></td>
                      <td className={cx(tdCls, "text-slate-600 truncate max-w-[160px]")}>{r.profileName || "—"}</td>
                      <td className={tdCls}>{r.score == null ? <span className="text-slate-400">—</span> : <ScorePill n={r.score} />}</td>
                      {data?.head && <td className={cx(tdCls, "text-slate-600 truncate max-w-[140px]")}>{r.workspace}</td>}
                      <td className={cx(tdCls, "text-slate-500 whitespace-nowrap")}>{fmtAgo(r.at)}</td>
                      <td className={cx(tdCls, "text-center")} onClick={(e) => e.stopPropagation()}>
                        {r.restorable
                          ? <button type="button" disabled={busy} onClick={() => restore([r])} className="h-9 px-3.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Restore</button>
                          : <span className="text-[12px] text-slate-400">Kept out permanently</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableShell>
        )}
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }} summary={`${data.total.toLocaleString()} excluded accounts`} />}
      </section>
    </div>
  );
}
