"use client";

import type { ReactNode } from "react";
import {
  Archive, BadgeCheck, CircleDot, FileSpreadsheet, FileUp, ShieldBan, Sparkles, Target, TriangleAlert, UserCheck, UserMinus, Users, UserRoundSearch, XCircle,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { GhostBtn, Modal, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

export type Activity = { kind: string; title: string; detail: string; actor: string; at: string | null };

export type OverviewResp = Base & {
  summary: Summary;
  activity: Activity[];
  metrics: {
    active: number; available: number; newRecommendations: number; stakeholders: number; perAccount: number;
    contactable: number; contactablePct: number; changes: number; changeLimit: number;
  };
  attention: { recommendations: number; review: number; noStakeholders: number; slots: number };
};

export const ACTIVITY_ICON: Record<string, { icon: React.ComponentType<{ size?: number }>; cls: string }> = {
  icp: { icon: Target, cls: "bg-indigo-50 text-indigo-600" },
  generate: { icon: Sparkles, cls: "bg-emerald-50 text-emerald-600" },
  tal_add: { icon: UserCheck, cls: "bg-blue-50 text-blue-600" },
  tal_remove: { icon: UserMinus, cls: "bg-slate-100 text-slate-600" },
  archive: { icon: Archive, cls: "bg-rose-50 text-rose-600" },
  reject: { icon: XCircle, cls: "bg-rose-50 text-rose-600" },
  upload: { icon: FileUp, cls: "bg-amber-50 text-amber-600" },
  dnc: { icon: ShieldBan, cls: "bg-rose-50 text-rose-600" },
  enrich: { icon: BadgeCheck, cls: "bg-emerald-50 text-emerald-600" },
  assign: { icon: Users, cls: "bg-violet-50 text-violet-600" },
};

function Kpi({ label, value, sub, tone, onClick }: { label: string; value: ReactNode; sub: string; tone: string; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="text-left bg-white rounded-2xl border border-slate-200/80 px-5 py-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-slate-300 hover:shadow-sm transition-all min-w-0">
      <p className="text-[13.5px] text-slate-600 truncate">{label}</p>
      <p className={cx("text-[30px] leading-none font-bold tabular-nums tracking-tight mt-3 truncate", tone)}>{value}</p>
      <p className="text-[13px] text-slate-500 mt-2.5 truncate">{sub}</p>
    </button>
  );
}

function Attention({ icon: Icon, cls, count, title, sub, action, onClick }: {
  icon: React.ComponentType<{ size?: number }>; cls: string; count: number; title: string; sub: string; action: string; onClick: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-4 px-5 py-4">
      <span className={cx("w-12 h-12 rounded-xl grid place-items-center shrink-0", cls)}><Icon size={21} /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-slate-900"><span className="text-[#C94C1E] tabular-nums">{count.toLocaleString()}</span> {title}</p>
        <p className="text-[13px] text-slate-500 mt-0.5">{sub}</p>
      </div>
      <button type="button" onClick={onClick} className="h-10 px-4 rounded-xl border border-[#F3C3AE] text-[13.5px] font-semibold text-[#C94C1E] hover:bg-[#FEF3EE] whitespace-nowrap">{action}</button>
    </div>
  );
}

export function CapacityModal({ used, limit, onClose }: { used: number; limit: number; onClose: () => void }) {
  return (
    <Modal title="Add TAL capacity" subtitle={`You're using ${used.toLocaleString()} of ${limit.toLocaleString()} Active TAL slots.`} onClose={onClose}
      footer={<GhostBtn onClick={onClose}>Close</GhostBtn>}>
      <div className="space-y-3 text-[13.5px] text-slate-600">
        <p>Your plan includes {limit.toLocaleString()} actively maintained accounts and {(1000).toLocaleString()} TAL changes a month.</p>
        <p>To raise either limit, email <b className="text-slate-900 select-all">support@harvin.ai</b> with your company name and the capacity you need.</p>
        <p className="text-[12.5px] text-slate-500">Need room today? Archive or replace low-fit accounts from the Active TAL tab to free slots.</p>
      </div>
    </Modal>
  );
}

export default function Overview({ ctx, data, loading, error }: { ctx: Ctx; data: OverviewResp | null; loading: boolean; error: string }) {
  const s = data?.summary;
  const m = data?.metrics;
  const a = data?.attention;
  const dots = (v: number | undefined) => (loading || v === undefined ? "…" : v.toLocaleString());
  const empty = !!s && (s.profiles === 0 || s.accounts === 0);

  return (
    <div className="space-y-6">
      {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      {empty && (
        <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-indigo-100 bg-gradient-to-r from-[#F7F8FF] to-white px-6 py-5">
          <span className="w-12 h-12 rounded-xl bg-white border border-indigo-100 text-indigo-600 grid place-items-center shrink-0"><Target size={22} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-bold text-slate-900">{s?.accounts === 0 ? "Start by uploading your accounts" : "Build your first ICP profile"}</p>
            <p className="text-[13.5px] text-slate-500 mt-0.5">{s?.accounts === 0 ? "Upload a sheet with the required fields. Harvin scores every account against your ICP profiles." : "Define your ideal customer profile and Harvin will recommend the best accounts in your database."}</p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Btn variant="primary" onClick={ctx.createProfile} icon={<Target size={16} />}>Create ICP Profile</Btn>
            <Btn onClick={ctx.openUpload} icon={<FileSpreadsheet size={16} />}>Upload Sheet</Btn>
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 @min-[760px]:grid-cols-3 @min-[1050px]:grid-cols-5 gap-4">
        <Kpi label="Active Accounts" value={dots(m?.active)} tone="text-emerald-600" sub={`${(m?.available ?? 0).toLocaleString()} available`} onClick={() => ctx.go("tal")} />
        <Kpi label="New Recommendations" value={dots(m?.newRecommendations)} tone="text-[#C94C1E]" sub="High fit accounts" onClick={() => ctx.go("candidates", { status: "relevant" })} />
        <Kpi label="Stakeholders Mapped" value={dots(m?.stakeholders)} tone="text-emerald-600" sub={`${m?.perAccount ?? 0} per account`} onClick={() => ctx.go("leads")} />
        <Kpi label="Contactable Stakeholders" value={dots(m?.contactable)} tone="text-emerald-600" sub={`${m?.contactablePct ?? 0}% have email or phone`} onClick={() => ctx.go("leads")} />
        <Kpi label="TAL Changes (This month)" value={loading || !m ? "…" : <><span className="text-[#C94C1E]">{m.changes.toLocaleString()}</span><span className="text-slate-900"> / {m.changeLimit.toLocaleString()}</span></>}
          tone="" sub={`${Math.max(0, (m?.changeLimit ?? 0) - (m?.changes ?? 0)).toLocaleString()} remaining`} onClick={() => ctx.go("activity")} />
      </div>

      <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-6 items-start">
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
          <h3 className="px-5 pt-5 pb-2 text-[17px] font-bold text-slate-900">Needs your attention</h3>
          <div className="divide-y divide-slate-100 pb-2">
            <Attention icon={Sparkles} cls="bg-indigo-50 text-indigo-600" count={a?.recommendations || 0} title="new accounts match your ICP" sub="High fit accounts ready for review" action="Review Recommendations" onClick={() => ctx.go("candidates", { status: "relevant" })} />
            <Attention icon={TriangleAlert} cls="bg-amber-50 text-amber-600" count={a?.review || 0} title="Active TAL accounts need review" sub="No longer meet criteria or missing key data" action="Review Accounts" onClick={() => ctx.go("tal", { card: "review" })} />
            <Attention icon={UserRoundSearch} cls="bg-rose-50 text-rose-600" count={a?.noStakeholders || 0} title="accounts have no relevant stakeholders" sub="Find and map key contacts" action="Find Stakeholders" onClick={() => ctx.go("tal", { card: "nostake" })} />
            <Attention icon={CircleDot} cls="bg-emerald-50 text-emerald-600" count={a?.slots || 0} title="TAL slots are available" sub="Discover more high fit accounts" action="Discover Accounts" onClick={() => ctx.go("candidates")} />
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
          <div className="flex items-center justify-between px-5 pt-5 pb-2">
            <h3 className="text-[17px] font-bold text-slate-900">Recent Activity</h3>
            <button type="button" onClick={() => ctx.go("activity")} className="text-[13px] font-semibold text-[#C94C1E] hover:underline">View all</button>
          </div>
          <div className="divide-y divide-slate-100 pb-2">
            {(data?.activity || []).length === 0 && (
              <p className="px-5 py-10 text-center text-[13.5px] text-slate-500">No activity yet. Uploads, scoring runs and TAL changes show up here.</p>
            )}
            {(data?.activity || []).map((x, i) => {
              const meta = ACTIVITY_ICON[x.kind] || ACTIVITY_ICON.icp;
              const Icon = meta.icon;
              return (
                <div key={i} className="flex items-center gap-4 px-5 py-3.5">
                  <span className={cx("w-11 h-11 rounded-xl grid place-items-center shrink-0", meta.cls)}><Icon size={19} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold text-slate-900 truncate">{x.title}</p>
                    <p className="text-[13px] text-slate-500 truncate">{x.detail || (x.actor ? `by ${x.actor}` : "")}</p>
                  </div>
                  <span className="text-[12.5px] text-slate-400 whitespace-nowrap">{fmtAgo(x.at)}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
