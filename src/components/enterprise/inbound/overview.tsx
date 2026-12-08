"use client";

import { Check, ChevronRight, FlaskConical } from "lucide-react";
import { BarChart, ChartLegend, cx } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound } from "@/components/enterprise/inbound/api";
import { Btn, ErrorBox, StatusBadge, ago } from "@/components/enterprise/inbound/ui";
import type { InCtx, InTab } from "@/components/enterprise/inbound/inbound";

type Row = { id: string; name: string; email: string; company: string; source: string; status: string; score: number; assignedName: string; inQueue: boolean; createdAt: string };

type Resp = {
  stats: { total: number; qualified: number; review: number; disqualified: number; error: number; assigned: number; queue: number; avgAssignMins: number | null };
  days: Array<{ day: string; received: number; qualified: number }>;
  attention: Array<{ tone: string; title: string; detail: string; tab: InTab }>;
  sections: {
    sources: { total: number; connected: number; failing: number; events: number };
    profiles: { total: number; active: number; names: string[] };
    routing: { total: number; enabled: number; sdrs: number; paused: number; fallback: string };
  };
  recent: Row[];
};

const BOX = "bg-white border border-slate-200 rounded-lg min-w-0";

function Panel({ title, meta, action, children, className }: { title: string; meta?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx(BOX, "flex flex-col", className)}>
      <header className="flex items-center justify-between gap-3 h-12 px-5 border-b border-slate-200">
        <div className="flex items-baseline gap-2 min-w-0">
          <h3 className="text-[14px] font-semibold text-slate-900 truncate">{title}</h3>
          {meta && <span className="text-[12.5px] text-slate-500 truncate">{meta}</span>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function PanelLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="text-[12.5px] font-medium text-slate-600 hover:text-slate-900">{children}</button>;
}

type SetupStep = { title: string; state: string; ok: boolean; warn?: boolean; action: string; onClick: () => void };

function Setup({ steps }: { steps: SetupStep[] }) {
  const done = steps.filter((x) => x.ok).length;
  return (
    <Panel title="Setup" meta={`${done} of ${steps.length} complete`}>
      <ol>
        {steps.map((x, i) => (
          <li key={x.title} className="border-t border-slate-100 first:border-t-0">
            <button type="button" onClick={x.onClick} className="w-full flex items-start gap-3 px-5 py-3 text-left hover:bg-slate-50 transition-colors group">
              <span className={cx("mt-0.5 w-5 h-5 rounded-full grid place-items-center shrink-0 text-[11px] font-semibold",
                x.ok ? "bg-emerald-600 text-white" : "border border-slate-300 text-slate-500")}>
                {x.ok ? <Check size={12} strokeWidth={3} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium text-slate-900">{x.title}</span>
                <span className={cx("block text-[12.5px] truncate", x.warn ? "text-rose-600" : x.ok ? "text-slate-500" : "text-amber-700")}>{x.state}</span>
              </span>
              <span className="shrink-0 self-center text-[12.5px] font-medium text-[#8B2E3A] group-hover:underline">{x.action}</span>
            </button>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export default function Overview({ ctx }: { ctx: InCtx }) {
  const { data, error, loading } = useInbound<Resp>(ctx.actor, { view: "overview" }, ctx.version);
  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (loading && !data) return <PageLoader variant="cards" />;
  if (!data) return null;
  const { stats, sections: s } = data;
  const srcOk = s.sources.connected > 0;
  const profOk = s.profiles.active > 0;
  const ruleOk = s.routing.enabled > 0;
  const kpis: Array<{ label: string; value: string; sub: string; tab: InTab; extra?: Record<string, string> }> = [
    { label: "Enquiries", value: String(stats.total), sub: "Last 30 days", tab: "enquiries" },
    { label: "Qualified", value: String(stats.qualified), sub: stats.total ? `${Math.round((stats.qualified / stats.total) * 100)}% of enquiries` : "—", tab: "enquiries", extra: { status: "qualified" } },
    { label: "Assigned to SDRs", value: String(stats.assigned), sub: "Added to SDR lead lists", tab: "enquiries", extra: { status: "assigned" } },
    { label: "Needs review", value: String(stats.review), sub: "Scored between thresholds", tab: "enquiries", extra: { status: "review" } },
    { label: "Manager queue", value: String(stats.queue), sub: "Awaiting a decision", tab: "enquiries", extra: { status: "queue" } },
    { label: "Time to assign", value: stats.avgAssignMins == null ? "—" : stats.avgAssignMins < 1 ? "< 1 min" : `${stats.avgAssignMins} min`, sub: "Average, last 30 days", tab: "enquiries" },
  ];

  const steps: SetupStep[] = [
    {
      title: "Connect a lead source", ok: srcOk, warn: s.sources.failing > 0,
      state: s.sources.failing ? `${s.sources.failing} source${s.sources.failing === 1 ? "" : "s"} failing` : srcOk ? `${s.sources.connected} connected · ${s.sources.events} received` : s.sources.total ? "Awaiting the first enquiry" : "No form or website connected yet",
      action: s.sources.total ? "View" : "Connect", onClick: () => ctx.go("connect", s.sources.total ? undefined : { new: "1" }),
    },
    {
      title: "Qualification rules", ok: profOk,
      state: profOk ? s.profiles.names.join(", ") : s.profiles.total ? "No profile is active" : "All enquiries go to manual review",
      action: s.profiles.total ? "Manage" : "Create", onClick: () => ctx.go("qualification", s.profiles.total ? undefined : { profile: "new" }),
    },
    {
      title: "Routing rules", ok: ruleOk,
      state: ruleOk ? `${s.routing.enabled} active · fallback ${s.routing.fallback}` : `Qualified leads go to ${s.routing.fallback}`,
      action: s.routing.total ? "Manage" : "Create", onClick: () => ctx.go("routing", s.routing.total ? undefined : { rule: "new" }),
    },
    {
      title: "SDRs accepting leads", ok: s.routing.sdrs - s.routing.paused > 0,
      state: `${s.routing.sdrs - s.routing.paused} of ${s.routing.sdrs} available`,
      action: "Manage", onClick: () => ctx.go("routing"),
    },
  ];
  const hasDays = data.days.some((d) => d.received);

  return (
    <div className="space-y-4">
      <section className={cx(BOX, "grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 overflow-hidden")}>
        {kpis.map((k) => (
          <button key={k.label} type="button" onClick={() => ctx.go(k.tab, k.extra)} className="text-left px-5 py-4 border-r border-b border-slate-200 -mr-px -mb-px hover:bg-slate-50 transition-colors min-w-0">
            <span className="block text-[12.5px] text-slate-500 truncate">{k.label}</span>
            <span className="block mt-2 text-[26px] leading-none font-semibold text-slate-900 tabular-nums tracking-tight">{k.value}</span>
            <span className="block mt-2 text-[11.5px] text-slate-400 truncate">{k.sub}</span>
          </button>
        ))}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-4 items-start">
        <div className="flex flex-col gap-4 min-w-0">
          <Panel title="Enquiries" meta="Last 14 days" action={<ChartLegend items={[{ label: "Received", color: "var(--color-slate-300)" }, { label: "Qualified", color: "#8B2E3A" }]} />}>
            <div className="px-5 pt-4 pb-3">
              {hasDays ? (
                <BarChart height={220} valueLabels={false} overlay labels={data.days.map((d) => new Date(d.day).toLocaleDateString("en-IN", { day: "numeric", month: "short" }))}
                  series={[{ name: "Received", color: "var(--color-slate-300)", values: data.days.map((d) => d.received) }, { name: "Qualified", color: "#8B2E3A", values: data.days.map((d) => d.qualified) }]} />
              ) : <p className="text-[13px] text-slate-500 py-16 text-center">No enquiries yet. They&apos;ll appear here when a connected form submits one.</p>}
            </div>
          </Panel>

          <Panel title="Recent enquiries" action={<PanelLink onClick={() => ctx.go("enquiries")}>View all</PanelLink>}>
            {data.recent.length === 0 ? (
              <p className="px-5 py-10 text-center text-[13px] text-slate-500">No enquiries received yet.</p>
            ) : (
              <table className="w-full text-[13px] table-fixed">
                <thead>
                  <tr className="text-left text-[12px] text-slate-500">
                    <th className="font-medium pl-5 pr-3 h-9">Contact</th>
                    <th className="font-medium px-3 h-9 w-[150px]">Owner</th>
                    <th className="font-medium px-3 h-9 w-[130px]">Status</th>
                    <th className="font-medium pl-3 pr-5 h-9 w-[90px] text-right">Received</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id} onClick={() => ctx.go("enquiries", { enquiry: r.id })} className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer">
                      <td className="pl-5 pr-3 py-2.5">
                        <div className="font-medium text-slate-900 truncate">{r.name || r.email}</div>
                        <div className="text-[12px] text-slate-500 truncate">{[r.company, r.source].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td className="px-3 py-2.5 text-[12.5px] truncate">
                        {r.assignedName ? <span className="text-slate-700">{r.assignedName}</span> : r.inQueue ? <span className="text-slate-500">Manager queue</span> : <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-3 py-2.5"><StatusBadge status={r.status} /></td>
                      <td className="pl-3 pr-5 py-2.5 text-right text-[12px] text-slate-500 tabular-nums whitespace-nowrap">{ago(r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-4 min-w-0">
          <Panel title="Needs attention" meta={data.attention.length ? `${data.attention.length} open` : undefined}>
            {data.attention.length === 0 ? (
              <p className="px-5 py-6 text-[13px] text-slate-500">You&apos;re all set. New enquiries are qualified and routed automatically.</p>
            ) : (
              <ul>
                {data.attention.map((a, i) => (
                  <li key={i} className="border-t border-slate-100 first:border-t-0">
                    <button type="button" onClick={() => ctx.go(a.tab, a.tab === "enquiries" ? { status: a.tone === "red" ? "error" : "queue" } : undefined)}
                      className="w-full text-left flex items-start gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors group">
                      <span className={cx("mt-[7px] w-1.5 h-1.5 rounded-full shrink-0", a.tone === "red" ? "bg-rose-500" : "bg-amber-500")} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13.5px] font-medium text-slate-900">{a.title}</span>
                        <span className="block mt-0.5 text-[12.5px] text-slate-500 leading-snug">{a.detail}</span>
                      </span>
                      <ChevronRight size={15} className="shrink-0 mt-0.5 text-slate-400 group-hover:text-slate-600" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Setup steps={steps} />

          <Panel title="Test your setup">
            <div className="px-5 py-4">
              <p className="text-[12.5px] text-slate-500 leading-relaxed">Run a sample lead through your qualification and routing rules. Tests don&apos;t assign leads or notify anyone.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Btn size="sm" icon={FlaskConical} onClick={() => ctx.go("routing", { test: "1" })}>Test routing</Btn>
                {profOk && <Btn size="sm" onClick={() => ctx.go("qualification")}>Test qualification</Btn>}
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
