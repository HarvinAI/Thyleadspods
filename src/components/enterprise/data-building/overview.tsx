"use client";

import type { ReactNode } from "react";
import {
  Archive, BadgeCheck, FileUp, ShieldBan, Sparkles, Target, UserCheck, UserMinus, Users, XCircle,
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

const BOX = "bg-white border border-slate-200 rounded-lg min-w-0";
const BRAND = "#C94C1E";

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

function Heading({ children, link }: { children: ReactNode; link?: { label: string; onClick: () => void } }) {
  return (
    <div className="flex items-baseline justify-between gap-4 mb-2.5">
      <h2 className="text-[15px] font-semibold text-slate-900">{children}</h2>
      {link && <button type="button" onClick={link.onClick} className="text-[13px] font-medium text-slate-500 hover:text-slate-900 underline-offset-4 hover:underline">{link.label}</button>}
    </div>
  );
}

const START = [
  {
    key: "enrich" as const, title: "Enrich existing data",
    body: "Upload a company or people list you already have. Harvin fills missing information, scores the companies and helps you find the right people.",
    steps: ["Upload a file", "Choose job titles", "Review and start"], cta: "Enrich my data", primary: false,
  },
  {
    key: "generate" as const, title: "Create a new list",
    body: "Tell Harvin who you want to target. Harvin finds matching companies, helps you review the right ones and finds the people you should contact.",
    steps: ["Describe target companies", "Pick accounts", "Choose lead details"], cta: "Create a list", primary: true,
  },
];

function StartPanel({ onStart }: { onStart: (j: "enrich" | "generate") => void }) {
  return (
    <section className={cx(BOX, "grid grid-cols-1 @min-[900px]:grid-cols-2 divide-y @min-[900px]:divide-y-0 @min-[900px]:divide-x divide-slate-200")}>
      {START.map((j) => (
        <div key={j.key} className="px-7 py-6 flex flex-col">
          <h3 className="text-[17px] font-semibold text-slate-900">{j.title}</h3>
          <p className="text-[13.5px] leading-[1.6] text-slate-600 mt-1.5 max-w-[60ch]">{j.body}</p>
          <ol className="flex flex-wrap gap-x-5 gap-y-1.5 mt-4 text-[12.5px] text-slate-500">
            {j.steps.map((st, i) => (
              <li key={st} className="flex items-baseline gap-1.5"><span className="font-semibold text-slate-900 tabular-nums">{i + 1}</span>{st}</li>
            ))}
          </ol>
          <div className="mt-6">
            <button type="button" onClick={() => onStart(j.key)} data-tour={j.key === "generate" ? "tour-create-list" : "tour-enrich"}
              className={cx("h-9 px-4 rounded-md text-[13.5px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#C94C1E]/40",
                j.primary ? "bg-[#C94C1E] text-white hover:bg-[#A93D18]" : "bg-white text-slate-800 border border-slate-300 hover:bg-slate-50")}>
              {j.cta}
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
      <Heading>Data pipeline</Heading>
      <div className={cx(BOX, "grid grid-cols-2 @min-[760px]:grid-cols-3 overflow-hidden", stages.length > 3 && "@min-[1100px]:grid-cols-6")}>
        {stages.map((x, i) => {
          const prev = i > 0 ? stages[i - 1].value : null;
          const conv = prev && x.value !== null && x.value <= prev ? Math.round((x.value / prev) * 100) : null;
          const w = x.value ? Math.max(2, Math.round((x.value / top) * 100)) : 0;
          return (
            <button key={x.key} type="button" onClick={x.onClick}
              className="text-left px-5 py-4 border-b border-r border-slate-100 -mb-px -mr-px hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50">
              <p className="text-[12.5px] text-slate-500 truncate">{x.label}</p>
              <p className="text-[22px] leading-none font-semibold text-slate-900 tabular-nums mt-2.5">{x.value === null ? "–" : x.value.toLocaleString()}</p>
              <div className="h-[3px] bg-slate-100 mt-3"><div className="h-full" style={{ width: `${w}%`, background: i === 0 ? "#0f172a" : BRAND }} /></div>
              <p className="text-[12px] text-slate-500 mt-2 tabular-nums">{i === 0 ? "All companies" : conv === null ? "No change yet" : `${conv}% of previous`}</p>
            </button>
          );
        })}
      </div>
    </section>
  );
}

const STATE: Record<string, { label: string; dot: string }> = {
  queued: { label: "Starting", dot: "bg-slate-400" },
  running: { label: "Running", dot: "bg-blue-500" },
  done: { label: "Ready", dot: "bg-emerald-500" },
  partial: { label: "Ready, some steps failed", dot: "bg-amber-500" },
  error: { label: "Draft", dot: "bg-slate-300" },
  cancelled: { label: "Draft", dot: "bg-slate-300" },
  draft: { label: "Draft", dot: "bg-slate-300" },
};

function ListsTable({ runs, ctx }: { runs: Run[] | null; ctx: Ctx }) {
  const th = "px-4 py-2.5 text-[12px] font-medium text-slate-500 whitespace-nowrap";
  if (runs === null) return <div className={cx(BOX, "p-4 space-y-2")}>{[0, 1, 2].map((i) => <div key={i} className="h-9 rounded bg-slate-100 animate-pulse" />)}</div>;
  if (runs.length === 0) {
    return <div className={cx(BOX, "px-6 py-10 text-center text-[13.5px] text-slate-500")}>No lists yet. Enrich a file you already have, or create a list from your Target Profile.</div>;
  }
  return (
    <div className={cx(BOX, "overflow-x-auto")}>
      <table className="w-full text-left">
        <thead className="border-b border-slate-200">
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
            return (
              <tr key={r.id} onClick={open} onKeyDown={(e) => { if (e.key === "Enter") open(); }} tabIndex={0}
                className="cursor-pointer hover:bg-slate-50 focus:outline-none focus-visible:bg-slate-50">
                <td className="px-4 py-3 max-w-0 w-[40%]">
                  <p className="text-[13.5px] font-medium text-slate-900 truncate" title={r.name}>{r.name}</p>
                  <p className="text-[12px] text-slate-500 truncate" title={s.criteria}>{r.journey === "enrich" ? "Enrichment" : "New list"}</p>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-[13px] text-slate-700">
                  {s.live ? (
                    <span className="inline-flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />{s.step}, {s.pct}%</span>
                  ) : (
                    <span className="inline-flex items-center gap-2"><span className={cx("w-1.5 h-1.5 rounded-full", st.dot)} />{st.label}</span>
                  )}
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-[13px] text-slate-600 hidden @min-[820px]:table-cell">
                  {fmtAgo(r.createdAt)}{r.actorName ? <span className="text-slate-400"> by {r.actorName}</span> : null}
                </td>
                <td className="px-4 py-3 text-right text-[13.5px] text-slate-900 tabular-nums">{s.stats[0].value.toLocaleString()}</td>
                <td className="px-4 py-3 text-right text-[13.5px] text-slate-900 tabular-nums hidden @min-[700px]:table-cell">{s.stats[1].value.toLocaleString()}</td>
                {!DATA_BUILDING_ONLY && <td className="px-4 py-3 text-right text-[13.5px] text-slate-900 tabular-nums">{s.stats[2].value.toLocaleString()}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Attention({ items }: { items: Array<{ key: string; count: number; text: string; none: string; action: string; onClick: () => void }> }) {
  return (
    <section>
      <Heading>Needs your attention</Heading>
      <ul className={cx(BOX, "divide-y divide-slate-100")}>
        {items.map((x) => (
          <li key={x.key} className="flex items-center gap-4 px-4 py-3.5">
            <span className={cx("w-16 text-[15px] font-semibold tabular-nums shrink-0", x.count ? "text-slate-900" : "text-slate-300")}>{x.count.toLocaleString()}</span>
            <p className={cx("flex-1 min-w-0 text-[13.5px]", x.count ? "text-slate-700" : "text-slate-400")}>{x.count ? x.text : x.none}</p>
            {x.count > 0 && (
              <button type="button" onClick={x.onClick} className="h-8 px-3 rounded-md border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0">{x.action}</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Profiles({ profiles, loading, onEdit, onNew }: { profiles: ProfileOption[]; loading: boolean; onEdit: (id: string) => void; onNew: () => void }) {
  return (
    <section>
      <Heading link={{ label: "New profile", onClick: onNew }}>Target Profiles</Heading>
      <div className={BOX}>
        {loading ? <div className="p-4 space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-7 rounded bg-slate-100 animate-pulse" />)}</div>
          : profiles.length === 0 ? <p className="px-4 py-6 text-[13px] text-slate-500">No Target Profiles yet. A profile describes the companies and people you sell to.</p>
            : (
              <ul className="divide-y divide-slate-100">
                {profiles.slice(0, 6).map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                    <span className={cx("w-1.5 h-1.5 rounded-full shrink-0", p.status === "active" ? "bg-emerald-500" : "bg-slate-300")} title={p.status === "active" ? "Active" : "Paused"} />
                    <p className="flex-1 min-w-0 text-[13.5px] text-slate-800 truncate">{p.name || "Untitled profile"}</p>
                    <button type="button" onClick={() => onEdit(p.id)} className="text-[12.5px] font-medium text-slate-500 hover:text-slate-900 shrink-0">Edit</button>
                  </li>
                ))}
                {profiles.length > 6 && <li className="px-4 py-2.5 text-[12.5px] text-slate-500">{profiles.length - 6} more</li>}
              </ul>
            )}
      </div>
    </section>
  );
}

function ActivityList({ items, onAll }: { items: Activity[]; onAll: () => void }) {
  return (
    <section>
      <Heading link={{ label: "View all", onClick: onAll }}>Recent activity</Heading>
      <div className={BOX}>
        {items.length === 0 ? <p className="px-4 py-6 text-[13px] text-slate-500">No activity yet. Uploads, list builds and Target List changes appear here.</p> : (
          <ul className="divide-y divide-slate-100">
            {items.slice(0, 6).map((x, i) => (
              <li key={i} className="px-4 py-3">
                <div className="flex items-baseline gap-3">
                  <p className="flex-1 min-w-0 text-[13px] font-medium text-slate-900 truncate">{x.title}</p>
                  <span className="text-[12px] text-slate-400 whitespace-nowrap">{fmtAgo(x.at)}</span>
                </div>
                {(x.detail || x.actor) && <p className="text-[12.5px] text-slate-500 truncate mt-0.5">{x.detail || `by ${x.actor}`}</p>}
              </li>
            ))}
          </ul>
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

  const allAttention = [
    { key: "recs", count: a?.recommendations || 0, text: "new companies match your Target Profile and are ready for review", none: "No new matches to review", action: "Review matches", onClick: () => ctx.go("candidates", { status: "relevant" }) },
    { key: "review", count: a?.review || 0, text: "Target List companies no longer meet your criteria or are missing key data", none: empty ? "No companies in your Target List yet" : "Target List companies are up to date", action: "Review companies", onClick: () => ctx.go("tal", { card: "review" }) },
    { key: "people", count: a?.noStakeholders || 0, text: "Target List companies have no relevant people mapped", none: empty ? "People are mapped once companies are in your Target List" : "Every Target List company has people mapped", action: "Find people", onClick: () => ctx.go("tal", { card: "nostake" }) },
  ];
  const attention = DATA_BUILDING_ONLY ? allAttention.filter((x) => x.key === "recs") : allAttention;

  return (
    <div className="space-y-8">
      {error && <p className="rounded-md border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      <StartPanel onStart={onStart} />

      <Pipeline stages={stages} />

      <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1fr)_340px] gap-8 items-start">
        <div className="space-y-8 min-w-0">
          <section>
            <Heading link={{ label: "View all lists", onClick: () => ctx.go("builds") }}>Recent lists</Heading>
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
