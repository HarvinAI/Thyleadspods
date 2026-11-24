"use client";

import { useState } from "react";
import { FileSpreadsheet, Sparkles } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Pager, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import ScoreAccountsModal from "@/components/enterprise/sdr/accounts/score-accounts-modal";
import { Btn, dbPost, useDb, type Base } from "@/components/enterprise/data-building/shared";
import { ACTIVITY_ICON, type Activity } from "@/components/enterprise/data-building/overview";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

type Resp = Base & {
  total: number; page: number; pages: number; per: number; items: Activity[];
  enrichment: {
    tal: number; aiScored: number; withLeads: number;
    gaps: Array<{ field: string; missing: number }>;
    talAccounts: Array<{ company_name: string; domain: string; projectId: string }>;
  };
};

export default function ActivityTab({ ctx }: { ctx: Ctx }) {
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(10);
  const [score, setScore] = useState(false);
  const { data, loading, error } = useDb<Resp>(ctx.actor, { view: "activity", page, per }, ctx.version);
  const e = data?.enrichment;
  const pct = (n: number) => (e?.tal ? Math.round((n / e.tal) * 100) : 0);

  return (
    <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-6 items-start">
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
        <header className="px-5 pt-4 pb-3 border-b border-slate-100">
          <h3 className="text-[16px] font-bold text-slate-900">Activity</h3>
          <p className="text-[12.5px] text-slate-500 mt-0.5">Uploads, Target Profile updates, scoring runs and Target List changes.</p>
        </header>
        {error && <p className="m-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
        <ul className="divide-y divide-slate-100">
          {loading && !data && Array.from({ length: 5 }, (_, i) => <li key={i} className="px-5 py-4"><div className="h-9 rounded-lg bg-slate-100 animate-pulse" /></li>)}
          {data && data.items.length === 0 && <li className="px-5 py-12 text-center text-[13.5px] text-slate-500">No activity yet. Create a Target Profile or upload a file to get started.</li>}
          {(data?.items || []).map((a, i) => {
            const meta = ACTIVITY_ICON[a.kind] || ACTIVITY_ICON.icp;
            const Icon = meta.icon;
            return (
              <li key={i} className="flex items-start gap-4 px-5 py-4">
                <span className={cx("w-10 h-10 rounded-full grid place-items-center shrink-0", meta.cls)}><Icon size={18} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold text-slate-900">{a.title}</p>
                  {a.detail && <p className="text-[13px] text-slate-500 mt-0.5 break-words">{a.detail}</p>}
                  {a.actor && <p className="text-[12px] text-slate-400 mt-1">by {a.actor}</p>}
                </div>
                <span className="text-[12.5px] text-slate-400 whitespace-nowrap" title={a.at ? new Date(a.at).toLocaleString() : ""}>{fmtAgo(a.at)}</span>
              </li>
            );
          })}
        </ul>
        {data && data.total > 0 && <Pager page={data.page} pages={data.pages} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }} summary={`${data.total.toLocaleString()} events`} />}
      </section>

      <div className="space-y-5 min-w-0">
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5">
          <h3 className="text-[16px] font-bold text-slate-900">Enrichment health</h3>
          <p className="text-[12.5px] text-slate-500 mt-0.5">How complete your Target List data is. Missing fields lower fit confidence.</p>
          <div className="grid grid-cols-3 gap-3 mt-4">
            {([["Target List", e?.tal ?? 0, ""], ["AI scored", e?.aiScored ?? 0, `${pct(e?.aiScored || 0)}%`], ["With leads", e?.withLeads ?? 0, `${pct(e?.withLeads || 0)}%`]] as Array<[string, number, string]>).map(([l, v, p]) => (
              <div key={l} className="rounded-xl bg-slate-50 px-3 py-3 min-w-0">
                <p className="text-[20px] font-bold text-slate-900 tabular-nums leading-none">{v.toLocaleString()}</p>
                <p className="text-[12px] text-slate-500 mt-1.5 truncate">{l}{p ? ` · ${p}` : ""}</p>
              </div>
            ))}
          </div>
          <h4 className="text-[13.5px] font-bold text-slate-800 mt-5 mb-3">Missing data in your Target List</h4>
          {(e?.tal || 0) === 0 ? <p className="text-[13px] text-slate-500">Add companies to your Target List to see data gaps.</p> : (
            <ul className="space-y-3">
              {(e?.gaps || []).map((g) => {
                const p = pct(g.missing);
                return (
                  <li key={g.field} className="grid grid-cols-[120px_minmax(0,1fr)_70px] items-center gap-3 text-[13px]">
                    <span className="text-slate-700">{g.field}</span>
                    <span className="h-2 rounded-full bg-emerald-100 overflow-hidden"><span className={cx("block h-full rounded-full", p > 40 ? "bg-rose-400" : p > 15 ? "bg-amber-400" : "bg-emerald-500")} style={{ width: `${Math.max(p, g.missing ? 3 : 0)}%` }} /></span>
                    <span className="text-right text-slate-500 tabular-nums">{g.missing.toLocaleString()} <span className="text-slate-400">({p}%)</span></span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5">
          <h3 className="text-[16px] font-bold text-slate-900">Enrich your Target List</h3>
          <div className="mt-3 space-y-3">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 grid place-items-center shrink-0"><Sparkles size={18} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-slate-900">Score with AI</p>
                <p className="text-[12.5px] text-slate-500">Research each Target List company against your Target Profile and save a fit score with its reasoning.</p>
                <Btn variant="soft" disabled={!e?.tal} onClick={() => setScore(true)} icon={<Sparkles size={15} />} className="mt-2.5 h-9 px-3.5 text-[13px]">Score {e?.tal ? `${Math.min(e.tal, 500).toLocaleString()} accounts` : "accounts"}</Btn>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 grid place-items-center shrink-0"><FileSpreadsheet size={18} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold text-slate-900">Fill gaps from a file</p>
                <p className="text-[12.5px] text-slate-500">Upload the same companies with the missing columns. Existing companies are updated and re-scored, never duplicated.</p>
                <Btn onClick={ctx.openUpload} icon={<FileSpreadsheet size={15} />} className="mt-2.5 h-9 px-3.5 text-[13px]">Upload file</Btn>
              </div>
            </div>
          </div>
        </section>
      </div>

      {score && e && (
        <ScoreAccountsModal actor={ctx.actor} companies={e.talAccounts} defaultCompanyName={data?.projects?.[0]?.clientName || "Harvin"}
          onClose={() => setScore(false)}
          onError={(m) => ctx.say(false, m)}
          onComplete={async (count) => {
            setScore(false);
            await dbPost(ctx.actor, { action: "logEnrich", detail: `${count.toLocaleString()} Target List account${count === 1 ? "" : "s"} scored with AI` });
            ctx.say(true, `AI scores saved for ${count.toLocaleString()} account${count === 1 ? "" : "s"}.`);
            ctx.refresh(true);
          }} />
      )}
    </div>
  );
}
