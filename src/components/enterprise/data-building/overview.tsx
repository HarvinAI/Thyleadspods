"use client";

import type { ReactNode } from "react";
import {
  AlertTriangle, Archive, ArrowRight, ArrowUpRight, BadgeCheck, CheckCircle2, Clock, FileUp, ListChecks, Pencil,
  ShieldBan, Sparkles, Target, UserCheck, UserMinus, Users, XCircle,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { GhostBtn, Modal, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import type { Base, ProfileOption, Summary } from "@/components/enterprise/data-building/shared";
import { summary, useRuns } from "@/components/enterprise/data-building/builds-list";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import type { Run } from "@/components/enterprise/data-building/build-view";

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

const CARD = "bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0";
const BRAND_BTN = "bg-[#C94C1E] text-white hover:bg-[#A93D18]";
const RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#C94C1E]/40";

export function CapacityModal({ used, limit, onClose }: { used: number; limit: number; onClose: () => void }) {
  return (
    <Modal title="Add Target List capacity" subtitle={`You're using ${used.toLocaleString()} of ${limit.toLocaleString()} Target List slots.`} onClose={onClose}
      footer={<GhostBtn onClick={onClose}>Close</GhostBtn>}>
      <div className="space-y-3 text-[13.5px] text-slate-600">
        <p>Your plan includes {limit.toLocaleString()} actively maintained companies and {(1000).toLocaleString()} Target List changes a month.</p>
        <p>To raise either limit, email <b className="text-slate-900 select-all">support@harvin.ai</b> with your company name and the capacity you need.</p>
        <p className="text-[12.5px] text-slate-500">Need room today? Archive or replace low-fit companies from the Target List tab to free slots.</p>
      </div>
    </Modal>
  );
}

function Heading({ title, sub, link }: { title: string; sub?: string; link?: { label: string; onClick: () => void } }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-slate-900">{title}</h2>
        {sub && <p className="text-[12.5px] text-slate-500 mt-0.5">{sub}</p>}
      </div>
      {link && (
        <button type="button" onClick={link.onClick}
          className={cx("group inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#C94C1E] hover:opacity-80 rounded shrink-0", RING)}>
          {link.label}<ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
        </button>
      )}
    </div>
  );
}

const START = [
  {
    key: "generate" as const, title: "Create a new list",
    body: "Tell Harvin who you want to target. Harvin finds matching companies, helps you review the right ones and finds the people you should contact.",
    steps: ["Describe target companies", "Pick accounts", "Choose lead details"], cta: "Create a list", primary: true,
  },
  {
    key: "enrich" as const, title: "Enrich existing data",
    body: "Upload a company or people list you already have. Harvin fills missing information, scores the companies and helps you find the right people.",
    steps: ["Upload a file", "Choose job titles", "Review and start"], cta: "Enrich my data", primary: false,
  },
];

function StartPanel({ onStart }: { onStart: (j: "enrich" | "generate") => void }) {
  return (
    <section className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-4">
      {START.map((j) => (
        <div key={j.key}
          className={cx(CARD, "relative overflow-hidden p-6 flex flex-col @min-[900px]:grid @min-[900px]:row-span-4 @min-[900px]:grid-rows-subgrid @min-[900px]:gap-y-0",
            j.primary && "border-orange-200")}>
          {j.primary && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-orange-50 to-transparent" />}
          <div className="relative flex items-center gap-2 min-h-6">
            <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-slate-900">{j.title}</h3>
            {j.primary && <span className="px-1.5 py-px rounded text-[10.5px] font-semibold uppercase tracking-wider bg-orange-50 text-[#C94C1E] ring-1 ring-orange-200">Recommended</span>}
          </div>
          <p className="relative text-[13.5px] leading-[1.6] text-slate-600 mt-2">{j.body}</p>
          <ol className="relative grid grid-cols-3 mt-5 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 divide-x divide-slate-200">
            {j.steps.map((st, i) => (
              <li key={st} className="px-3.5 py-2.5 min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-400 tabular-nums">Step {i + 1}</p>
                <p className="text-[12.5px] font-medium leading-snug text-slate-700 mt-0.5">{st}</p>
              </li>
            ))}
          </ol>
          <div className="relative pt-5">
            <button type="button" onClick={() => onStart(j.key)} data-tour={j.key === "generate" ? "tour-create-list" : "tour-enrich"}
              className={cx("inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-[13.5px] font-semibold transition-colors", RING,
                j.primary ? BRAND_BTN : "bg-white text-slate-800 border border-slate-300 hover:bg-slate-50")}>
              {j.cta}<ArrowRight size={14} />
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Pipeline({ stages }: { stages: Array<{ key: string; label: string; value: number | null; onClick: () => void }> }) {
  const top = Math.max(1, ...stages.map((x) => x.value || 0));
  return (
    <section>
      <Heading title="Data pipeline" sub="How companies move from your database to people you can contact" />
      <div className={cx(CARD, "grid grid-cols-2 @min-[760px]:grid-cols-3 overflow-hidden", stages.length > 3 && "@min-[1100px]:grid-cols-6")}>
        {stages.map((x, i) => {
          const prev = i > 0 ? stages[i - 1].value : null;
          const conv = prev && x.value !== null && x.value <= prev ? Math.round((x.value / prev) * 100) : null;
          const w = x.value ? Math.max(2, Math.round((x.value / top) * 100)) : 0;
          return (
            <button key={x.key} type="button" onClick={x.onClick}
              className="group relative text-left px-5 py-4 border-b border-r border-slate-100 -mb-px -mr-px hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-slate-500 truncate">{x.label}</p>
                <ArrowUpRight size={13} className="text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
              </div>
              <p className="text-[24px] leading-none font-semibold tracking-[-0.02em] text-slate-900 tabular-nums mt-3">{x.value === null ? "–" : x.value.toLocaleString()}</p>
              <div className="h-1 rounded-full bg-slate-100 mt-3.5 overflow-hidden">
                <div className={cx("h-full rounded-full", i === 0 ? "bg-slate-400" : "bg-[#C94C1E]")} style={{ width: `${w}%` }} />
              </div>
              <p className="text-[12px] text-slate-500 mt-2 tabular-nums">
                {i === 0 ? "All companies" : conv === null ? "No change yet" : <><span className="font-semibold text-slate-700">{conv}%</span> of previous</>}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}

const STATE: Record<string, { label: string; pill: string; dot: string }> = {
  queued: { label: "Starting", pill: "bg-slate-100 text-slate-700 ring-slate-200", dot: "bg-slate-400" },
  running: { label: "Running", pill: "bg-blue-50 text-blue-700 ring-blue-200", dot: "bg-blue-500" },
  done: { label: "Ready", pill: "bg-emerald-50 text-emerald-700 ring-emerald-200", dot: "bg-emerald-500" },
  partial: { label: "Ready, some steps failed", pill: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-500" },
  error: { label: "Draft", pill: "bg-slate-100 text-slate-600 ring-slate-200", dot: "bg-slate-400" },
  cancelled: { label: "Draft", pill: "bg-slate-100 text-slate-600 ring-slate-200", dot: "bg-slate-400" },
  draft: { label: "Draft", pill: "bg-slate-100 text-slate-600 ring-slate-200", dot: "bg-slate-400" },
};

function Pill({ cls, dot, pulse, children }: { cls: string; dot: string; pulse?: boolean; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 h-6 px-2 rounded-md text-[12px] font-medium ring-1 ring-inset whitespace-nowrap", cls)}>
      <span className={cx("w-1.5 h-1.5 rounded-full", dot, pulse && "animate-pulse")} />{children}
    </span>
  );
}

function ListsTable({ runs, ctx }: { runs: Run[] | null; ctx: Ctx }) {
  const th = "px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 whitespace-nowrap";
  if (runs === null) return <div className={cx(CARD, "p-4 space-y-2")}>{[0, 1, 2].map((i) => <div key={i} className="h-10 rounded-md bg-slate-100 animate-pulse" />)}</div>;
  if (runs.length === 0) {
    return (
      <div className={cx(CARD, "px-6 py-12 flex flex-col items-center text-center")}>
        <span className="grid place-items-center w-10 h-10 rounded-lg bg-slate-50 ring-1 ring-slate-200 text-slate-400"><ListChecks size={18} /></span>
        <p className="text-[14px] font-semibold text-slate-900 mt-3">No lists yet</p>
        <p className="text-[13px] text-slate-500 mt-1 max-w-[46ch]">Enrich a file you already have, or create a list from your Target Profile.</p>
      </div>
    );
  }
  return (
    <div className={cx(CARD, "overflow-hidden")}>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className={th}>Name</th>
              <th className={th}>Status</th>
              <th className={cx(th, "hidden @min-[820px]:table-cell")}>Created</th>
              <th className={cx(th, "text-right")}>Companies</th>
              <th className={cx(th, "text-right hidden @min-[700px]:table-cell")}>People</th>
              {!DATA_BUILDING_ONLY && <th className={cx(th, "text-right")}>In Target List</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {runs.map((r) => {
              const s = summary(r);
              const st = STATE[r.status] || STATE.queued;
              const open = () => ctx.go("builds", { build: r.id });
              const Icon = r.journey === "enrich" ? FileUp : Sparkles;
              return (
                <tr key={r.id} onClick={open} onKeyDown={(e) => { if (e.key === "Enter") open(); }} tabIndex={0}
                  className="group cursor-pointer hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50 transition-colors">
                  <td className="px-4 py-3 max-w-0 w-[40%]">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="grid place-items-center w-8 h-8 rounded-lg bg-slate-50 ring-1 ring-slate-200 text-slate-500 shrink-0"><Icon size={15} /></span>
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium text-slate-900 truncate group-hover:text-[#C94C1E] transition-colors" title={r.name}>{r.name}</p>
                        <p className="text-[12px] text-slate-500 truncate" title={s.criteria}>{r.journey === "enrich" ? "Enrichment" : "New list"}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {s.live
                      ? <Pill cls={STATE.running.pill} dot={STATE.running.dot} pulse>{s.step}, {s.pct}%</Pill>
                      : <Pill cls={st.pill} dot={st.dot}>{st.label}</Pill>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-[13px] text-slate-600 hidden @min-[820px]:table-cell">
                    {fmtAgo(r.createdAt)}{r.actorName ? <span className="text-slate-400"> by {r.actorName}</span> : null}
                  </td>
                  <td className="px-4 py-3 text-right text-[13.5px] font-medium text-slate-900 tabular-nums">{s.stats[0].value.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right text-[13.5px] text-slate-700 tabular-nums hidden @min-[700px]:table-cell">{s.stats[1].value.toLocaleString()}</td>
                  {!DATA_BUILDING_ONLY && <td className="px-4 py-3 text-right text-[13.5px] text-slate-700 tabular-nums">{s.stats[2].value.toLocaleString()}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type AttentionItem = { key: string; count: number; text: string; none: string; action: string; icon: React.ComponentType<{ size?: number }>; onClick: () => void };

function Attention({ items }: { items: AttentionItem[] }) {
  const open = items.filter((x) => x.count > 0).length;
  return (
    <section>
      <Heading title="Needs your attention" sub={open ? `${open} ${open === 1 ? "item" : "items"} to act on` : "You're all caught up"} />
      <ul className={cx(CARD, "divide-y divide-slate-100 overflow-hidden")}>
        {items.map((x) => {
          const Icon = x.count ? x.icon : CheckCircle2;
          return (
            <li key={x.key} className="flex items-center gap-4 px-4 py-3.5">
              <span className={cx("grid place-items-center w-9 h-9 rounded-lg shrink-0 ring-1",
                x.count ? "bg-amber-50 text-amber-700 ring-amber-200" : "bg-emerald-50 text-emerald-600 ring-emerald-200")}>
                <Icon size={16} />
              </span>
              <div className="flex-1 min-w-0">
                {x.count > 0
                  ? <p className="text-[13.5px] text-slate-700"><span className="font-semibold text-slate-900 tabular-nums">{x.count.toLocaleString()}</span> {x.text}</p>
                  : <p className="text-[13.5px] text-slate-500">{x.none}</p>}
              </div>
              {x.count > 0 && (
                <button type="button" onClick={x.onClick}
                  className={cx("inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors", RING)}>
                  {x.action}<ArrowRight size={13} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Profiles({ profiles, loading, onEdit, onNew }: { profiles: ProfileOption[]; loading: boolean; onEdit: (id: string) => void; onNew: () => void }) {
  return (
    <section>
      <Heading title="Target Profiles" link={{ label: "New profile", onClick: onNew }} />
      <div className={cx(CARD, "overflow-hidden")}>
        {loading ? <div className="p-4 space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-8 rounded-md bg-slate-100 animate-pulse" />)}</div>
          : profiles.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <span className="inline-grid place-items-center w-9 h-9 rounded-lg bg-slate-50 ring-1 ring-slate-200 text-slate-400"><Target size={16} /></span>
              <p className="text-[13px] text-slate-500 mt-2.5">No Target Profiles yet. A profile describes the companies and people you sell to.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {profiles.slice(0, 6).map((p) => {
                const on = p.status === "active";
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => onEdit(p.id)} className="group w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50 transition-colors">
                      <span className="grid place-items-center w-7 h-7 rounded-md bg-orange-50 text-[#C94C1E] ring-1 ring-orange-200 text-[12px] font-semibold shrink-0">
                        {(p.name || "U").trim().charAt(0).toUpperCase()}
                      </span>
                      <p className="flex-1 min-w-0 text-[13.5px] font-medium text-slate-800 truncate">{p.name || "Untitled profile"}</p>
                      <span className={cx("inline-flex items-center gap-1 text-[11.5px] font-medium shrink-0", on ? "text-emerald-700" : "text-slate-500")}>
                        <span className={cx("w-1.5 h-1.5 rounded-full", on ? "bg-emerald-500" : "bg-slate-300")} />{on ? "Active" : "Paused"}
                      </span>
                      <Pencil size={13} className="text-slate-300 group-hover:text-slate-600 shrink-0 transition-colors" />
                    </button>
                  </li>
                );
              })}
              {profiles.length > 6 && <li className="px-4 py-2.5 text-[12.5px] text-slate-500">+{profiles.length - 6} more</li>}
            </ul>
          )}
      </div>
    </section>
  );
}

function ActivityList({ items, onAll }: { items: Activity[]; onAll: () => void }) {
  return (
    <section>
      <Heading title="Recent activity" link={{ label: "View all", onClick: onAll }} />
      <div className={CARD}>
        {items.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <span className="inline-grid place-items-center w-9 h-9 rounded-lg bg-slate-50 ring-1 ring-slate-200 text-slate-400"><Clock size={16} /></span>
            <p className="text-[13px] text-slate-500 mt-2.5">No activity yet. Uploads, list builds and Target List changes appear here.</p>
          </div>
        ) : (
          <ol className="px-4 py-3">
            {items.slice(0, 6).map((x, i, all) => {
              const ic = ACTIVITY_ICON[x.kind] || { icon: Clock, cls: "bg-slate-100 text-slate-600" };
              const Icon = ic.icon;
              return (
                <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
                  {i < all.length - 1 && <span aria-hidden className="absolute left-[13px] top-8 bottom-1 w-px bg-slate-200" />}
                  <span className={cx("relative grid place-items-center w-[27px] h-[27px] rounded-full shrink-0", ic.cls)}><Icon size={13} /></span>
                  <div className="flex-1 min-w-0 pt-0.5">
                    <div className="flex items-baseline gap-3">
                      <p className="flex-1 min-w-0 text-[13px] font-medium text-slate-900 truncate">{x.title}</p>
                      <span className="text-[11.5px] text-slate-400 whitespace-nowrap tabular-nums">{fmtAgo(x.at)}</span>
                    </div>
                    {(x.detail || x.actor) && <p className="text-[12.5px] text-slate-500 truncate mt-0.5">{x.detail || `by ${x.actor}`}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

export default function Overview({ ctx, data, error, onStart }: { ctx: Ctx; data: OverviewResp | null; loading: boolean; error: string; onStart: (j?: "enrich" | "generate") => void }) {
  const allRuns = useRuns(ctx.actor, ctx.version, 50);
  const runs = allRuns ? allRuns.slice(0, 6) : null;
  const m = data?.metrics;
  const a = data?.attention;
  const sm = data?.summary;
  const empty = !!m && m.active === 0;

  const allStages = [
    { key: "db", label: "In your database", value: sm ? sm.accounts : null, onClick: () => ctx.go("candidates") },
    { key: "scored", label: "Scored", value: sm ? sm.scored : null, onClick: () => ctx.go("candidates") },
    { key: "fit", label: "High fit", value: sm ? sm.relevant : null, onClick: () => ctx.go("candidates", { status: "relevant" }) },
    { key: "tal", label: "In Target List", value: m ? m.active : null, onClick: () => ctx.go("tal") },
    { key: "people", label: "People mapped", value: m ? m.stakeholders : null, onClick: () => ctx.go("leads") },
    { key: "contact", label: "Contactable", value: m ? m.contactable : null, onClick: () => ctx.go("leads") },
  ];
  const stages = DATA_BUILDING_ONLY ? allStages.filter((x) => x.key === "db" || x.key === "scored" || x.key === "fit") : allStages;

  const allAttention: AttentionItem[] = [
    { key: "recs", icon: Sparkles, count: a?.recommendations || 0, text: "new companies match your Target Profile and are ready for review", none: "No new matches to review", action: "Review matches", onClick: () => ctx.go("candidates", { status: "relevant" }) },
    { key: "review", icon: AlertTriangle, count: a?.review || 0, text: "Target List companies no longer meet your criteria or are missing key data", none: empty ? "No companies in your Target List yet" : "Target List companies are up to date", action: "Review companies", onClick: () => ctx.go("tal", { card: "review" }) },
    { key: "people", icon: Users, count: a?.noStakeholders || 0, text: "Target List companies have no relevant people mapped", none: empty ? "People are mapped once companies are in your Target List" : "Every Target List company has people mapped", action: "Find people", onClick: () => ctx.go("tal", { card: "nostake" }) },
  ];
  const attention = DATA_BUILDING_ONLY ? allAttention.filter((x) => x.key === "recs") : allAttention;

  return (
    <div className="space-y-8">
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      <StartPanel onStart={onStart} />

      <Pipeline stages={stages} />

      <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1fr)_360px] gap-8 items-start">
        <div className="space-y-8 min-w-0">
          <section>
            <Heading title="Recent lists" link={{ label: "View all lists", onClick: () => ctx.go("builds") }} />
            <ListsTable runs={runs} ctx={ctx} />
          </section>
          <Attention items={attention} />
        </div>
        <div className="space-y-8 min-w-0">
          <Profiles profiles={data?.profileOptions || []} loading={!data} onEdit={ctx.editProfile} onNew={() => ctx.createProfile()} />
          <ActivityList items={data?.activity || []} onAll={() => ctx.go("activity")} />
        </div>
      </div>
    </div>
  );
}
