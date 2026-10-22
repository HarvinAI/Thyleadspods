"use client";

import { AlertTriangle, ArrowRight, CheckCircle2, ClipboardCheck, FlaskConical, Globe, Inbox, Route, UserCheck } from "lucide-react";
import type { LucideIcon } from "lucide-react";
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

function Step({ n, icon: Icon, title, state, ok, onClick }: { n: number; icon: LucideIcon; title: string; state: string; ok: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="group flex-1 min-w-[180px] flex items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-white/70 transition-colors">
      <span className={cx("relative w-10 h-10 rounded-xl grid place-items-center shrink-0", ok ? "bg-slate-900 text-white" : "bg-white border border-dashed border-slate-300 text-slate-400")}>
        <Icon size={18} />
        <span className="absolute -top-1.5 -left-1.5 w-5 h-5 rounded-full bg-[#C94C1E] text-white text-[10.5px] font-bold grid place-items-center">{n}</span>
      </span>
      <span className="min-w-0">
        <span className="block text-[13.5px] font-bold text-slate-900">{title}</span>
        <span className={cx("block text-[12px] truncate", ok ? "text-emerald-700" : "text-amber-700")}>{state}</span>
      </span>
    </button>
  );
}

function SectionCard({ icon: Icon, title, body, status, statusTone, cta, onCta, secondary, onSecondary }: {
  icon: LucideIcon; title: string; body: string; status: string; statusTone: "green" | "amber" | "red" | "slate"; cta: string; onCta: () => void; secondary?: string; onSecondary?: () => void;
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <span className="w-11 h-11 rounded-xl bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><Icon size={20} /></span>
        <span className={cx("inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11.5px] font-semibold border",
          statusTone === "green" && "bg-emerald-50 text-emerald-700 border-emerald-200", statusTone === "amber" && "bg-amber-50 text-amber-700 border-amber-200",
          statusTone === "red" && "bg-rose-50 text-rose-700 border-rose-200", statusTone === "slate" && "bg-slate-100 text-slate-600 border-slate-200")}>
          <span className={cx("w-1.5 h-1.5 rounded-full", statusTone === "green" ? "bg-emerald-500" : statusTone === "amber" ? "bg-amber-500" : statusTone === "red" ? "bg-rose-500" : "bg-slate-400")} />{status}
        </span>
      </div>
      <h3 className="mt-4 text-[16px] font-bold text-slate-900">{title}</h3>
      <p className="mt-1 text-[13px] text-slate-500 leading-relaxed flex-1">{body}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Btn variant="primary" icon={ArrowRight} onClick={onCta}>{cta}</Btn>
        {secondary && <Btn onClick={onSecondary}>{secondary}</Btn>}
      </div>
    </div>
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
    { label: "Assigned to SDRs", value: String(stats.assigned), sub: "Added to their leads", tab: "enquiries", extra: { status: "assigned" } },
    { label: "Needs review", value: String(stats.review), sub: "Between the thresholds", tab: "enquiries", extra: { status: "review" } },
    { label: "Manager queue", value: String(stats.queue), sub: "Waiting for a decision", tab: "enquiries", extra: { status: "queue" } },
    { label: "Time to assign", value: stats.avgAssignMins == null ? "—" : stats.avgAssignMins < 1 ? "< 1 min" : `${stats.avgAssignMins} min`, sub: "Average, last 30 days", tab: "enquiries" },
  ];

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[#F3E3D3] bg-[#FBF6EF] px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1">
          <Step n={1} icon={Globe} title="Lead source" ok={srcOk} state={srcOk ? `${s.sources.connected} connected · ${s.sources.events} received` : s.sources.total ? "Waiting for the first event" : "Not connected"} onClick={() => ctx.go("connect")} />
          <ArrowRight size={16} className="text-slate-300 hidden md:block" />
          <Step n={2} icon={ClipboardCheck} title="Qualification" ok={profOk} state={profOk ? s.profiles.names.join(", ") : "No active profile"} onClick={() => ctx.go("qualification")} />
          <ArrowRight size={16} className="text-slate-300 hidden md:block" />
          <Step n={3} icon={Route} title="Routing" ok={ruleOk} state={ruleOk ? `${s.routing.enabled} active rule${s.routing.enabled === 1 ? "" : "s"} · fallback: ${s.routing.fallback}` : `No active rule · fallback: ${s.routing.fallback}`} onClick={() => ctx.go("routing")} />
          <ArrowRight size={16} className="text-slate-300 hidden md:block" />
          <Step n={4} icon={UserCheck} title="SDR assignment" ok={s.routing.sdrs - s.routing.paused > 0} state={`${s.routing.sdrs - s.routing.paused} of ${s.routing.sdrs} SDRs taking leads`} onClick={() => ctx.go("routing")} />
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map((k) => (
          <button key={k.label} type="button" onClick={() => ctx.go(k.tab, k.extra)} className="text-left bg-white rounded-2xl border border-slate-200/80 px-4 py-3.5 hover:border-slate-300 transition-colors">
            <span className="block text-[12px] font-semibold text-slate-500">{k.label}</span>
            <span className="block text-[24px] font-bold text-slate-900 tabular-nums mt-0.5">{k.value}</span>
            <span className="block text-[11.5px] text-slate-400 mt-0.5">{k.sub}</span>
          </button>
        ))}
      </div>

      {data.attention.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/80">
          <div className="px-5 pt-4 pb-2 flex items-center gap-2"><AlertTriangle size={15} className="text-amber-500" /><h3 className="text-[15px] font-bold text-slate-900">Needs attention</h3></div>
          <ul className="divide-y divide-slate-100">
            {data.attention.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span className={cx("mt-1.5 w-2 h-2 rounded-full shrink-0", a.tone === "red" ? "bg-rose-500" : "bg-amber-500")} />
                  <div className="min-w-0"><p className="text-[13.5px] font-semibold text-slate-800">{a.title}</p><p className="text-[12.5px] text-slate-500">{a.detail}</p></div>
                </div>
                <Btn size="sm" onClick={() => ctx.go(a.tab, a.tab === "enquiries" ? { status: a.tone === "red" ? "error" : "queue" } : undefined)}>Open</Btn>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.attention.length === 0 && (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800"><CheckCircle2 size={16} />Everything is connected and running. New enquiries are qualified and routed automatically.</div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <SectionCard icon={ClipboardCheck} title="Qualification Rules" body="Define how incoming leads are evaluated: business email, company size, seniority, region and any field your form sends."
          status={profOk ? `${s.profiles.active} active` : s.profiles.total ? "None active" : "Not set up"} statusTone={profOk ? "green" : "amber"}
          cta={s.profiles.total ? "Manage profiles" : "Create a profile"} onCta={() => ctx.go("qualification", s.profiles.total ? undefined : { profile: "new" })} />
        <SectionCard icon={Route} title="Routing Rules" body="Choose which SDR gets each qualified lead, by region or any other field, with round robin or queue distribution."
          status={ruleOk ? `${s.routing.enabled} active` : s.routing.total ? "None active" : "Not set up"} statusTone={ruleOk ? "green" : "amber"}
          cta={s.routing.total ? "Manage rules" : "Create a rule"} onCta={() => ctx.go("routing", s.routing.total ? undefined : { rule: "new" })} />
        <SectionCard icon={Globe} title="Connect Your Lead Sources" body="Add the Harvin snippet to your website, or send your existing form to a Harvin webhook. Takes about five minutes."
          status={s.sources.failing ? `${s.sources.failing} failing` : srcOk ? `${s.sources.connected} connected` : s.sources.total ? "Not verified" : "Not connected"} statusTone={s.sources.failing ? "red" : srcOk ? "green" : "amber"}
          cta={s.sources.total ? "View sources" : "Connect a form"} onCta={() => ctx.go("connect", s.sources.total ? undefined : { new: "1" })} />
        <SectionCard icon={FlaskConical} title="Test Configuration" body="Try a sample lead against your qualification profile and routing rules. Tests never assign leads or notify anyone."
          status="Safe to run" statusTone="slate" cta="Test routing" onCta={() => ctx.go("routing", { test: "1" })}
          secondary={profOk ? "Test qualification" : undefined} onSecondary={() => ctx.go("qualification")} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className="xl:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-5">
          <div className="flex items-center justify-between mb-2"><h3 className="text-[15px] font-bold text-slate-900">Last 14 days</h3><ChartLegend items={[{ label: "Received", color: "#E7D5C3" }, { label: "Qualified", color: "#C94C1E" }]} /></div>
          {data.days.some((d) => d.received) ? (
            <BarChart height={220} valueLabels={false} labels={data.days.map((d) => new Date(d.day).toLocaleDateString("en-IN", { day: "numeric" }))}
              series={[{ name: "Received", color: "#E7D5C3", values: data.days.map((d) => d.received) }, { name: "Qualified", color: "#C94C1E", values: data.days.map((d) => d.qualified) }]} />
          ) : <p className="text-[13px] text-slate-500 py-16 text-center">No enquiries yet. They appear here as soon as a connected form sends one.</p>}
        </div>
        <div className="xl:col-span-3 bg-white rounded-2xl border border-slate-200/80">
          <div className="flex items-center justify-between px-5 pt-4 pb-2"><h3 className="text-[15px] font-bold text-slate-900">Recent enquiries</h3><Btn size="sm" variant="ghost" onClick={() => ctx.go("enquiries")}>View all</Btn></div>
          {data.recent.length === 0 ? (
            <div className="flex flex-col items-center text-center py-12 px-6"><Inbox size={22} className="text-slate-300" /><p className="text-[13px] text-slate-500 mt-2">No enquiries received yet.</p></div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.recent.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => ctx.go("enquiries", { enquiry: r.id })} className="w-full flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 text-left hover:bg-slate-50">
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-semibold text-slate-800 truncate">{r.name || r.email}</span>
                      <span className="block text-[12px] text-slate-500 truncate">{[r.company, r.source].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      {r.assignedName ? <span className="text-[12px] text-slate-600">→ {r.assignedName}</span> : r.inQueue ? <span className="text-[12px] text-amber-700">Manager queue</span> : null}
                      <StatusBadge status={r.status} />
                      <span className="text-[11.5px] text-slate-400 w-20 text-right">{ago(r.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
