"use client";

import type { ReactNode } from "react";
import {
  Archive, ArrowRight, BadgeCheck, ChevronRight, Clock, FileUp, ListChecks,
  ShieldBan, Sparkles, Target, UserCheck, UserMinus, Users, XCircle,
} from "lucide-react";
import { SkeletonHandoff } from "@/components/ui/motion";
import { cx } from "@/components/enterprise/head/kit";
import { GhostBtn, Modal, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import type { Base, Summary } from "@/components/enterprise/data-building/shared";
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
const BRAND_BTN = "bg-[#8B2E3A] text-white hover:bg-[#70232E]";
const RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#8B2E3A]/40";

export function CapacityModal({ used, limit, onClose }: { used: number; limit: number; onClose: () => void }) {
  return (
    <Modal title="Add Target List capacity" subtitle={`You're using ${used.toLocaleString()} of ${limit.toLocaleString()} Target List slots.`} onClose={onClose}
      footer={<GhostBtn onClick={onClose}>Close</GhostBtn>}>
      <div className="space-y-3 text-[13.5px] text-slate-600">
        <p>Your plan includes {limit.toLocaleString()} actively maintained companies and {(1000).toLocaleString()} Target List changes a month.</p>
        <p>To raise either limit, email <b className="text-slate-900 select-all">support@harvin.ai</b> with your company name and the capacity you need.</p>
        <p className="text-[12.5px] text-slate-500">Need space now? Archive or replace low-fit companies in the Target List tab to free up slots.</p>
      </div>
    </Modal>
  );
}

function Panel({ title, sub, link, children, className }: { title: string; sub?: string; link?: { label: string; onClick: () => void }; children: ReactNode; className?: string }) {
  return (
    <section className={cx(CARD, "overflow-hidden", className)}>
      <header className="flex items-center justify-between gap-4 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="text-[14.5px] font-semibold tracking-[-0.01em] text-slate-900">{title}</h2>
          {sub && <p className="text-[12.5px] text-slate-500 mt-0.5">{sub}</p>}
        </div>
        {link && (
          <button type="button" onClick={link.onClick}
            className={cx("group inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#8B2E3A] hover:opacity-80 rounded shrink-0", RING)}>
            {link.label}<ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
          </button>
        )}
      </header>
      {children}
    </section>
  );
}

const START = [
  {
    key: "generate" as const, title: "Create a new list",
    body: "Describe your ideal customer. Harvin finds matching companies, helps you shortlist the best fits and surfaces the right contacts.",
    steps: ["Describe target companies", "Pick accounts", "Choose lead details"], cta: "Create list", primary: true,
  },
  {
    key: "enrich" as const, title: "Enrich existing data",
    body: "Upload an existing company or contact list. Harvin fills missing data, scores every company and finds the right decision makers.",
    steps: ["Upload a file", "Choose job titles", "Review and start"], cta: "Enrich data", primary: false,
  },
];

function StartPanel({ onStart }: { onStart: (j: "enrich" | "generate") => void }) {
  return (
    <section className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-4">
      {START.map((j) => (
        <div key={j.key}
          className={cx(CARD, "relative overflow-hidden p-6 flex flex-col @min-[900px]:grid @min-[900px]:row-span-4 @min-[900px]:grid-rows-subgrid @min-[900px]:gap-y-0",
            j.primary && "border-orange-200")}>
          {j.primary && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#FAEFF1] to-transparent" />}
          <div className="relative flex items-center gap-2 min-h-6">
            <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-slate-900">{j.title}</h3>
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

type Stage = { key: string; label: string; value: number | null; onClick: () => void };

function Funnel({ stages }: { stages: Stage[] }) {
  return (
    <Panel title="Data pipeline" sub="From every company in your database to the ones worth reaching">
      <div className="flex flex-col @min-[760px]:flex-row border-t border-slate-100">
        {stages.map((x, i) => {
          const prev = i > 0 ? stages[i - 1].value : null;
          const conv = prev && x.value !== null && x.value <= prev ? Math.round((x.value / prev) * 100) : null;
          return (
            <div key={x.key} className="relative flex-1 min-w-0 flex">
              {i > 0 && (
                <span aria-hidden className="hidden @min-[760px]:grid absolute -left-3 top-1/2 -translate-y-1/2 z-10 place-items-center w-6 h-6 rounded-full bg-white ring-1 ring-slate-200 text-slate-400">
                  <ChevronRight size={13} />
                </span>
              )}
              <button type="button" onClick={x.onClick}
                className={cx("group flex-1 min-w-0 text-left px-5 py-4 hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50 transition-colors",
                  i > 0 && "border-t @min-[760px]:border-t-0 @min-[760px]:border-l border-slate-100")}>
                <p className="text-[12px] font-medium text-slate-500 truncate group-hover:text-slate-800 transition-colors">{x.label}</p>
                <p className="text-[26px] leading-none font-semibold tracking-[-0.02em] text-slate-900 tabular-nums mt-2.5">{x.value === null ? "–" : x.value.toLocaleString()}</p>
                <p className="text-[12px] text-slate-500 mt-2 tabular-nums h-[18px]">
                  {i === 0 ? "Total" : conv === null ? "" : (
                    <span className={cx("inline-flex items-center h-[18px] px-1.5 rounded font-semibold",
                      conv >= 100 ? "bg-slate-100 text-slate-600" : "bg-[#8B2E3A]/10 text-[#8B2E3A]")}>{conv}% kept</span>
                  )}
                </p>
              </button>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

const STATE: Record<string, { label: string; pill: string; dot: string }> = {
  queued: { label: "Starting", pill: "bg-slate-100 text-slate-700 ring-slate-200", dot: "bg-slate-400" },
  running: { label: "Running", pill: "bg-blue-50 text-blue-700 ring-blue-200", dot: "bg-blue-500" },
  done: { label: "Ready", pill: "bg-emerald-50 text-emerald-700 ring-emerald-200", dot: "bg-emerald-500" },
  partial: { label: "Ready with errors", pill: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-500" },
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

function Empty({ icon: Icon, title, text }: { icon: React.ComponentType<{ size?: number }>; title?: string; text: string }) {
  return (
    <div className="px-6 py-10 flex flex-col items-center text-center border-t border-slate-100">
      <span className="grid place-items-center w-10 h-10 rounded-lg bg-slate-50 ring-1 ring-slate-200 text-slate-400"><Icon size={18} /></span>
      {title && <p className="text-[14px] font-semibold text-slate-900 mt-3">{title}</p>}
      <p className="text-[13px] text-slate-500 mt-1 max-w-[46ch]">{text}</p>
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function RecentLists({ runs, ctx }: { runs: Run[] | null; ctx: Ctx }) {
  return (
    <Panel title="Recent lists" link={{ label: "View all lists", onClick: () => ctx.go("builds") }}>
      <SkeletonHandoff ready={runs !== null} skeleton={
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <li key={i} className="flex items-center gap-3.5 px-5 py-3">
              <span className="w-9 h-9 rounded-lg skln shrink-0" />
              <div className="flex-1 space-y-1.5"><div className="h-3.5 w-1/3 rounded skln" /><div className="h-3 w-1/2 rounded skln" /></div>
              <span className="w-16 h-6 rounded-md skln" />
            </li>
          ))}
        </ul>}>
      {runs === null ? null : runs.length === 0 ? (
        <Empty icon={ListChecks} title="No lists yet" text="Create a list from your Target Profile, or enrich a file you already have." />
      ) : (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {runs.map((r) => {
            const s = summary(r);
            const st = STATE[r.status] || STATE.queued;
            const open = () => ctx.go("builds", { build: r.id });
            const Icon = r.journey === "enrich" ? FileUp : Sparkles;
            const companies = s.stats[0].value;
            const people = s.stats[1].value;
            const inTal = s.stats[2]?.value || 0;
            return (
              <li key={r.id}>
                <button type="button" onClick={open}
                  className="group w-full flex items-center gap-3.5 px-5 py-3 text-left hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50 transition-colors">
                  <span className={cx("grid place-items-center w-9 h-9 rounded-lg ring-1 shrink-0",
                    r.journey === "enrich" ? "bg-amber-50 text-amber-600 ring-amber-200" : "bg-[#8B2E3A]/10 text-[#8B2E3A] ring-[#8B2E3A]/20")}>
                    <Icon size={15} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13.5px] font-medium text-slate-900 truncate group-hover:text-[#8B2E3A] transition-colors" title={r.name}>{r.name}</p>
                    <p className="text-[12px] text-slate-500 truncate mt-0.5">
                      {r.journey === "enrich" ? "Enrichment" : "New list"} · {fmtAgo(r.createdAt)}{r.actorName ? ` by ${r.actorName}` : ""}
                    </p>
                  </div>
                  <div className="hidden @min-[620px]:block text-right shrink-0">
                    <p className="text-[13px] font-medium text-slate-900 tabular-nums">{plural(companies, "company", "companies")}</p>
                    <p className="text-[12px] text-slate-500 tabular-nums mt-0.5">
                      {plural(people, "person", "people")}{!DATA_BUILDING_ONLY && inTal ? ` · ${inTal.toLocaleString()} in Target List` : ""}
                    </p>
                  </div>
                  <div className="w-[132px] flex justify-end shrink-0">
                    {s.live
                      ? <Pill cls={STATE.running.pill} dot={STATE.running.dot} pulse>{s.step}, {s.pct}%</Pill>
                      : <Pill cls={st.pill} dot={st.dot}>{st.label}</Pill>}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      </SkeletonHandoff>
    </Panel>
  );
}

function collapse(items: Activity[]) {
  const out: Array<Activity & { times: number }> = [];
  for (const x of items) {
    const last = out[out.length - 1];
    if (last && last.kind === x.kind && last.title === x.title) last.times++;
    else out.push({ ...x, times: 1 });
  }
  return out;
}

function ActivityList({ items, onAll }: { items: Activity[]; onAll: () => void }) {
  const list = collapse(items).slice(0, 5);
  return (
    <Panel title="Recent activity" link={{ label: "View all", onClick: onAll }}>
      {list.length === 0 ? (
        <Empty icon={Clock} text="No activity yet. Uploads, list builds and Target List changes appear here." />
      ) : (
        <ol className="border-t border-slate-100 px-5 py-4">
          {list.map((x, i) => {
            const ic = ACTIVITY_ICON[x.kind] || { icon: Clock, cls: "bg-slate-100 text-slate-600" };
            const Icon = ic.icon;
            return (
              <li key={i} className="relative flex gap-3 pb-4 last:pb-0">
                {i < list.length - 1 && <span aria-hidden className="absolute left-[13px] top-8 bottom-1 w-px bg-slate-200" />}
                <span className={cx("relative grid place-items-center w-[27px] h-[27px] rounded-full shrink-0", ic.cls)}><Icon size={13} /></span>
                <div className="flex-1 min-w-0 pt-0.5">
                  <div className="flex items-baseline gap-2">
                    <p className="flex-1 min-w-0 text-[13px] font-medium text-slate-900 truncate">
                      {x.title}{x.times > 1 && <span className="ml-1.5 text-[11.5px] font-medium text-slate-400 tabular-nums">×{x.times}</span>}
                    </p>
                    <span className="text-[11.5px] text-slate-400 whitespace-nowrap tabular-nums">{fmtAgo(x.at)}</span>
                  </div>
                  {(x.detail || x.actor) && <p className="text-[12.5px] text-slate-500 truncate mt-0.5">{x.detail || `by ${x.actor}`}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

export default function Overview({ ctx, data, error, onStart }: { ctx: Ctx; data: OverviewResp | null; loading: boolean; error: string; onStart: (j?: "enrich" | "generate") => void }) {
  const allRuns = useRuns(ctx.actor, ctx.version, 50);
  const runs = allRuns ? allRuns.slice(0, 6) : null;
  const m = data?.metrics;
  const sm = data?.summary;

  const allStages: Stage[] = [
    { key: "db", label: "In your database", value: sm ? sm.accounts : null, onClick: () => ctx.go("candidates") },
    { key: "scored", label: "Scored", value: sm ? sm.scored : null, onClick: () => ctx.go("candidates") },
    { key: "fit", label: "High fit", value: sm ? sm.relevant : null, onClick: () => ctx.go("candidates", { status: "relevant" }) },
    { key: "tal", label: "In Target List", value: m ? m.active : null, onClick: () => ctx.go("tal") },
    { key: "people", label: "People mapped", value: m ? m.stakeholders : null, onClick: () => ctx.go("leads") },
    { key: "contact", label: "Contactable", value: m ? m.contactable : null, onClick: () => ctx.go("leads") },
  ];
  const stages = DATA_BUILDING_ONLY ? allStages.filter((x) => x.key === "db" || x.key === "scored" || x.key === "fit") : allStages;

  return (
    <div className="space-y-6">
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      <StartPanel onStart={onStart} />

      <Funnel stages={stages} />

      <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
        <RecentLists runs={runs} ctx={ctx} />
        <ActivityList items={data?.activity || []} onAll={() => ctx.go("activity")} />
      </div>
    </div>
  );
}
