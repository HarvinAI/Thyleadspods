"use client";

import type { ReactNode } from "react";
import {
  Archive, BadgeCheck, ClipboardList, FileSpreadsheet, FileUp, Filter, ListChecks, ShieldBan, Sparkles, Target, Upload, UserCheck, UserMinus, XCircle,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

export type Activity = { kind: string; title: string; detail: string; actor: string; at: string | null };

export const ACTIVITY_ICON: Record<string, { icon: React.ComponentType<{ size?: number }>; cls: string }> = {
  icp: { icon: Target, cls: "bg-indigo-50 text-indigo-600" },
  generate: { icon: Sparkles, cls: "bg-emerald-50 text-emerald-600" },
  tal_add: { icon: UserCheck, cls: "bg-orange-50 text-[#C94C1E]" },
  tal_remove: { icon: UserMinus, cls: "bg-slate-100 text-slate-600" },
  archive: { icon: Archive, cls: "bg-amber-50 text-amber-600" },
  reject: { icon: XCircle, cls: "bg-rose-50 text-rose-600" },
  upload: { icon: FileUp, cls: "bg-sky-50 text-sky-600" },
  dnc: { icon: ShieldBan, cls: "bg-rose-50 text-rose-600" },
  enrich: { icon: BadgeCheck, cls: "bg-emerald-50 text-emerald-600" },
};

function Illustration() {
  return (
    <svg viewBox="0 0 360 200" className="w-full max-w-[340px] h-auto" aria-hidden>
      <rect x="20" y="186" width="320" height="6" rx="3" fill="#E0E7FF" />
      <rect x="120" y="20" width="200" height="150" rx="12" fill="#EEF2FF" stroke="#C7D2FE" strokeWidth="2" />
      <rect x="134" y="36" width="172" height="118" rx="8" fill="#fff" stroke="#E0E7FF" strokeWidth="2" />
      <rect x="148" y="50" width="70" height="8" rx="4" fill="#E0E7FF" />
      <rect x="148" y="66" width="140" height="6" rx="3" fill="#EEF2FF" />
      <rect x="148" y="92" width="100" height="6" rx="3" fill="#C7D2FE" />
      <circle cx="276" cy="95" r="9" fill="#22C55E" /><path d="m271.5 95 3 3 6-6" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <rect x="148" y="118" width="100" height="6" rx="3" fill="#C7D2FE" />
      <circle cx="276" cy="121" r="9" fill="#22C55E" /><path d="m271.5 121 3 3 6-6" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <rect x="40" y="86" width="56" height="100" rx="6" fill="#fff" stroke="#A5B4FC" strokeWidth="2.5" />
      {[0, 1, 2].map((r) => [0, 1].map((c) => <rect key={`${r}${c}`} x={52 + c * 18} y={100 + r * 22} width="12" height="12" rx="2" fill="#C7D2FE" />))}
      <rect x="60" y="164" width="16" height="22" rx="2" fill="#A5B4FC" />
    </svg>
  );
}

function Stat({ value, label, sub, tone = "slate", onClick }: { value: ReactNode; label: string; sub: ReactNode; tone?: "slate" | "green"; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="text-left bg-white rounded-2xl border border-slate-200/80 px-5 py-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-slate-300 hover:shadow-sm transition-all min-w-0">
      <p className={cx("text-[30px] leading-none font-bold tabular-nums tracking-tight truncate", tone === "green" ? "text-emerald-600" : "text-slate-900")}>{value}</p>
      <p className="text-[14px] text-slate-600 mt-2.5">{label}</p>
      <p className="text-[13px] text-slate-500 mt-0.5">{sub}</p>
    </button>
  );
}

function Quick({ icon: Icon, title, sub, onClick }: { icon: React.ComponentType<{ size?: number }>; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-4 px-4 py-3.5 rounded-xl text-left hover:bg-slate-50 transition-colors group">
      <span className="w-12 h-12 rounded-full bg-[#FEF3EE] text-[#C94C1E] grid place-items-center shrink-0 group-hover:bg-[#FDE7DC]"><Icon size={21} /></span>
      <span className="min-w-0">
        <span className="block text-[14.5px] font-semibold text-slate-900">{title}</span>
        <span className="block text-[13px] text-slate-500 mt-0.5">{sub}</span>
      </span>
    </button>
  );
}

export default function Overview({ ctx, data, loading, error }: { ctx: Ctx; data: (Base & { summary: Summary; activity: Activity[] }) | null; loading: boolean; error: string }) {
  const s = data?.summary;
  const fresh = !!s && s.profiles === 0;
  const remaining = s ? Math.max(0, s.limit - s.talCompany) : 0;

  return (
    <div className="space-y-6">
      {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      <section className="relative overflow-hidden rounded-2xl border border-indigo-100 bg-gradient-to-br from-[#F7F8FF] via-white to-[#F3F5FF] px-8 py-7">
        <div className="grid grid-cols-1 @min-[900px]:grid-cols-[minmax(0,1fr)_340px] gap-6 items-center">
          <div className="min-w-0">
            <h2 className="text-[24px] font-bold text-slate-900 tracking-tight">{!s ? "Data Building" : fresh ? "Build your first ICP profile" : "Refine who you target"}</h2>
            <p className="text-[14.5px] text-slate-500 mt-1.5 max-w-xl">
              {!s ? "Loading your profiles and accounts…" : fresh
                ? "Define your ideal customer profile and let Harvin find the best accounts in your database for you."
                : `${s?.activeProfiles || 0} active ICP profile${s?.activeProfiles === 1 ? "" : "s"} scoring ${s?.accounts.toLocaleString() || 0} accounts. Add another profile or upload a sheet to grow your pool.`}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Btn variant="primary" onClick={ctx.createProfile} icon={<Target size={17} />} className="h-12 px-6 text-[14.5px]">Create ICP Profile</Btn>
              <Btn onClick={ctx.openUpload} icon={<FileSpreadsheet size={17} />} className="h-12 px-6 text-[14.5px]">Upload Sheet</Btn>
            </div>
            <p className="mt-3 text-[12.5px] text-slate-500 flex items-center gap-1.5">
              <ListChecks size={14} className="text-slate-400" />
              Upload CSV or Excel. You&apos;ll match your columns to the required fields before anything is imported.
            </p>
          </div>
          <div className="hidden @min-[900px]:flex justify-end"><Illustration /></div>
        </div>
      </section>

      <div className="grid grid-cols-2 @min-[1000px]:grid-cols-4 gap-4">
        <Stat value={loading ? "…" : (s?.profiles || 0).toLocaleString()} label="ICP Profiles"
          sub={<span className="text-emerald-600 font-medium">({s?.activeProfiles || 0} Active)</span>} onClick={() => ctx.go("profiles")} />
        <Stat value={loading ? "…" : (s?.discovered30 || 0).toLocaleString()} label="Accounts Discovered" sub="(Last 30 days)" onClick={() => ctx.go("candidates")} />
        <Stat value={loading ? "…" : (s?.relevant || 0).toLocaleString()} tone="green" label="Relevant Accounts" sub={`(${s?.fitRate || 0}% fit rate)`} onClick={() => ctx.go("candidates", { status: "relevant" })} />
        <Stat value={loading ? "…" : <><span className="text-emerald-600">{(s?.talCompany || 0).toLocaleString()}</span> / {(s?.limit || 5000).toLocaleString()}</>}
          label="Active TAL" sub={`(${remaining.toLocaleString()} remaining)`} onClick={() => ctx.go("tal")} />
      </div>

      <div className="grid grid-cols-1 @min-[1000px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-6 items-start">
        <section className="min-w-0">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[17px] font-bold text-slate-900">Recent Activity</h3>
            <button type="button" onClick={() => ctx.go("activity")} className="text-[13px] font-semibold text-[#C94C1E] hover:underline">View all</button>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] divide-y divide-slate-100">
            {(data?.activity || []).length === 0 && (
              <div className="px-6 py-10 text-center">
                <p className="text-[14px] font-semibold text-slate-800">No activity yet</p>
                <p className="text-[13px] text-slate-500 mt-1">Create an ICP profile or upload a sheet. Every import, scoring run and TAL change shows up here.</p>
              </div>
            )}
            {(data?.activity || []).map((a, i) => {
              const meta = ACTIVITY_ICON[a.kind] || ACTIVITY_ICON.icp;
              const Icon = meta.icon;
              return (
                <div key={i} className="flex items-center gap-4 px-5 py-4">
                  <span className={cx("w-10 h-10 rounded-full grid place-items-center shrink-0", meta.cls)}><Icon size={18} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold text-slate-900 truncate">{a.title}</p>
                    <p className="text-[13px] text-slate-500 truncate">{a.detail || (a.actor ? `by ${a.actor}` : "")}</p>
                  </div>
                  <span className="text-[12.5px] text-slate-400 whitespace-nowrap">{fmtAgo(a.at)}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="min-w-0">
          <h3 className="text-[17px] font-bold text-slate-900 mb-3">Quick Actions</h3>
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-2">
            <Quick icon={ClipboardList} title="Create New ICP Profile" sub="Define a new market segment" onClick={ctx.createProfile} />
            <Quick icon={Upload} title="Upload Accounts (Sheet)" sub="Add your own list with the required fields" onClick={ctx.openUpload} />
            <Quick icon={Filter} title="View Candidates" sub="Review matched accounts" onClick={() => ctx.go("candidates")} />
            <Quick icon={Target} title="View Active TAL" sub="Manage your target list" onClick={() => ctx.go("tal")} />
          </div>
        </section>
      </div>
    </div>
  );
}
