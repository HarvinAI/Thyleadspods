"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, KeyRound, ListChecks, Mail, Phone, Search, Target, Upload, Users, X, ListPlus, Zap } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { Pager, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import ScoreAccountsModal from "@/components/enterprise/sdr/accounts/score-accounts-modal";
import { Btn, dbPost, useDb, type Base } from "@/components/enterprise/data-building/shared";
import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { ACTIVITY_ICON } from "@/components/enterprise/data-building/overview";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

type Item = { kind: string; title: string; detail: string; actor: string; actorEmail: string; count: number; credits: number; at: string | null };
type Stat = { events: number; count: number; credits: number };
type Feed = {
  head: boolean; total: number; page: number; pages: number; per: number; items: Item[];
  groups: Record<string, Stat>; allEvents: number;
  people: Array<{ email: string; name: string; events: number; last: string | null }>;
};
type Health = Base & {
  enrichment: {
    tal: number; aiScored: number; withLeads: number;
    gaps: Array<{ field: string; missing: number }>;
    talAccounts: Array<{ company_name: string; domain: string; projectId: string }>;
  };
};

const GROUPS = [
  { key: "", label: "All activity", icon: ListChecks },
  { key: "exports", label: "Exports", icon: Download },
  { key: "reveals", label: "Reveals", icon: KeyRound },
  { key: "lists", label: "Lists", icon: ListPlus },
  { key: "target", label: "Target List", icon: Target },
  { key: "uploads", label: "Uploads", icon: Upload },
] as const;

const RANGES = [{ value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }, { value: "0", label: "All time" }];

const KIND_STYLE: Record<string, { icon: React.ComponentType<{ size?: number }>; cls: string; label: string }> = {
  export: { icon: Download, cls: "bg-sky-50 text-sky-600 ring-sky-200", label: "Export" },
  reveal: { icon: KeyRound, cls: "bg-violet-50 text-violet-600 ring-violet-200", label: "Reveal" },
};

const initials = (n: string) => n.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "?";
const HUES = ["bg-orange-100 text-orange-700", "bg-sky-100 text-sky-700", "bg-emerald-100 text-emerald-700", "bg-violet-100 text-violet-700", "bg-rose-100 text-rose-700", "bg-amber-100 text-amber-700"];
const hue = (s: string) => HUES[Array.from(s).reduce((n, c) => n + c.charCodeAt(0), 0) % HUES.length];

function dayLabel(iso: string | null): string {
  if (!iso) return "Earlier";
  const d = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - that.getTime()) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

export default function ActivityTab({ ctx }: { ctx: Ctx }) {
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(25);
  const [group, setGroup] = useState("");
  const [who, setWho] = useState("");
  const [days, setDays] = useState("30");
  const [q, setQ] = useState("");
  const [qd, setQd] = useState("");
  const [score, setScore] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => { setQd(q.trim()); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);
  const { data, loading, error } = useDb<Feed>(ctx.actor, { view: "activity", page, per, group, who, days, q: qd }, ctx.version);
  const health = useDb<Health>(ctx.actor, { view: "activity_health" }, ctx.version);
  const e = health.data?.enrichment;
  const pct = (n: number) => (e?.tal ? Math.round((n / e.tal) * 100) : 0);

  const days2 = useMemo(() => {
    const out: Array<{ label: string; items: Item[] }> = [];
    for (const it of data?.items || []) {
      const l = dayLabel(it.at);
      if (!out.length || out[out.length - 1].label !== l) out.push({ label: l, items: [] });
      out[out.length - 1].items.push(it);
    }
    return out;
  }, [data?.items]);

  const g = data?.groups || {};
  const cards = [
    { key: "", label: "Events", value: data?.allEvents ?? 0, sub: "Everything your team did", icon: ListChecks, tone: "text-slate-700 bg-slate-100" },
    { key: "exports", label: "Exports", value: g.exports?.events ?? 0, sub: `${(g.exports?.count ?? 0).toLocaleString()} rows downloaded`, icon: Download, tone: "text-sky-600 bg-sky-50" },
    { key: "reveals", label: "Reveals", value: g.reveals?.events ?? 0, sub: `${(g.reveals?.credits ?? 0).toLocaleString()} credits used`, icon: KeyRound, tone: "text-violet-600 bg-violet-50" },
    { key: "lists", label: "Lists built", value: g.lists?.events ?? 0, sub: "Lists, enrichments and profiles", icon: ListPlus, tone: "text-emerald-600 bg-emerald-50" },
  ];
  const range = RANGES.find((r) => r.value === days)?.label.toLowerCase() || "";
  const filtered = !!(group || who || qd);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 @min-[900px]:grid-cols-4 gap-3">
        {cards.map((c) => {
          const Icon = c.icon;
          const on = group === c.key && c.key !== "";
          return (
            <button key={c.label} type="button" onClick={() => { setGroup(on ? "" : c.key); setPage(1); }}
              className={cx("text-left rounded-2xl border bg-white p-4 transition-colors", on ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)]" : "border-slate-200 hover:border-slate-300")}>
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-slate-500">{c.label}</span>
                <span className={cx("grid place-items-center h-8 w-8 rounded-lg", c.tone)}><Icon size={16} /></span>
              </div>
              <p className="mt-2 text-[26px] font-bold leading-none tabular-nums text-slate-900">{loading && !data ? <span className="inline-block h-6 w-12 rounded bg-slate-100 animate-pulse" /> : c.value.toLocaleString()}</p>
              <p className="mt-1.5 text-[12px] text-slate-500 truncate">{c.sub} · {range}</p>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 @min-[1100px]:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
        <section className="bg-white rounded-2xl border border-slate-200 min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
            <div className="flex flex-wrap gap-1.5">
              {GROUPS.map((x) => {
                const Icon = x.icon;
                const n = x.key ? g[x.key]?.events ?? 0 : data?.allEvents ?? 0;
                return (
                  <button key={x.key || "all"} type="button" onClick={() => { setGroup(x.key); setPage(1); }}
                    className={cx("inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-[12.5px] font-medium transition-colors",
                      group === x.key ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
                    <Icon size={13} />{x.label}<span className="tabular-nums opacity-70">{n.toLocaleString()}</span>
                  </button>
                );
              })}
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <label className="relative">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input value={q} onChange={(ev) => setQ(ev.target.value)} placeholder="Search activity…" aria-label="Search activity"
                  className="h-8 w-48 pl-8 pr-2.5 rounded-lg border border-slate-200 bg-white text-[12.5px] focus:outline-none focus:border-[#8B2E3A]" />
              </label>
              <Dropdown variant="compact" value={days} onChange={(v) => { setDays(v); setPage(1); }} ariaLabel="Date range" options={RANGES} menuWidth={160} />
            </div>
          </div>
          {who && (
            <div className="flex items-center gap-2 px-4 py-2 border-b border-slate-100 bg-slate-50/60 text-[12.5px] text-slate-600">
              Showing activity by <b className="text-slate-800">{data?.people.find((p) => p.email === who)?.name || who}</b>
              <button type="button" onClick={() => { setWho(""); setPage(1); }} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-slate-200/60"><X size={12} />Clear</button>
            </div>
          )}
          {error && <p className="m-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}
          <div className="px-4 py-2">
            {loading && !data && Array.from({ length: 6 }, (_, i) => <div key={i} className="my-3 h-12 rounded-xl bg-slate-100 animate-pulse" />)}
            {data && data.items.length === 0 && (
              <div className="py-14 text-center">
                <ListChecks size={22} className="mx-auto text-slate-300" />
                <p className="mt-2 text-[13.5px] font-medium text-slate-700">{filtered ? "No activity matches these filters" : "No activity yet"}</p>
                <p className="mt-1 text-[12.5px] text-slate-500">{filtered ? "Try another type, person or date range." : "Building a list, exporting or revealing a contact shows up here."}</p>
              </div>
            )}
            {days2.map((d) => (
              <div key={d.label} className="py-2">
                <p className="sticky top-0 z-[1] bg-white py-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">{d.label}</p>
                <ol className="relative ml-4 border-l border-slate-200">
                  {d.items.map((a, i) => {
                    const special = KIND_STYLE[a.kind];
                    const meta = special || ACTIVITY_ICON[a.kind] || ACTIVITY_ICON.icp;
                    const Icon = meta.icon;
                    const Sub = a.kind === "reveal" ? (/phone/i.test(a.title) ? Phone : Mail) : null;
                    return (
                      <li key={`${a.at}-${i}`} className="relative pl-7 pr-1 py-2.5 group">
                        <span className={cx("absolute -left-[15px] top-3 grid place-items-center h-[30px] w-[30px] rounded-full ring-4 ring-white", meta.cls)}><Icon size={14} /></span>
                        <div className="flex items-start gap-3 rounded-xl px-3 py-2 -mx-3 group-hover:bg-slate-50">
                          <div className="min-w-0 flex-1">
                            <p className="text-[13.5px] font-medium text-slate-900 break-words">
                              {Sub && <Sub size={13} className="inline -mt-0.5 mr-1.5 text-violet-500" />}{a.title}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500">
                              {a.actor && (
                                <button type="button" onClick={() => { setWho(a.actorEmail); setPage(1); }} className="inline-flex items-center gap-1.5 hover:text-slate-800" title={`Show only ${a.actor}`}>
                                  <span className={cx("grid place-items-center h-5 w-5 rounded-full text-[9.5px] font-bold", hue(a.actorEmail || a.actor))}>{initials(a.actor)}</span>{a.actor}
                                </button>
                              )}
                              {a.detail && <><span className="text-slate-300">·</span><span className="break-words">{a.detail}</span></>}
                            </div>
                          </div>
                          <div className="shrink-0 flex flex-col items-end gap-1">
                            <span className="text-[12px] text-slate-400 whitespace-nowrap" title={a.at ? new Date(a.at).toLocaleString() : ""}>{a.at ? new Date(a.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : ""}</span>
                            {special && <span className={cx("rounded-full px-2 py-px text-[10.5px] font-semibold ring-1", special.cls)}>{special.label}</span>}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
          </div>
          {data && data.total > 0 && <Pager page={data.page} pages={data.pages} onPage={setPage} per={per} onPer={(n) => { setPer(n); setPage(1); }} summary={`${data.total.toLocaleString()} event${data.total === 1 ? "" : "s"}`} />}
        </section>

        <div className="space-y-5 min-w-0">
          <section className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-center gap-2"><Users size={15} className="text-slate-500" /><h3 className="text-[14px] font-semibold text-slate-900">People</h3></div>
            <p className="text-[12px] text-slate-500 mt-0.5">Who did what, {range}. Click a person to see only their activity.</p>
            <ul className="mt-3 space-y-1 max-h-[300px] overflow-y-auto">
              {(data?.people || []).length === 0 && <li className="py-4 text-center text-[12.5px] text-slate-500">No one yet.</li>}
              {(data?.people || []).map((p) => (
                <li key={p.email}>
                  <button type="button" onClick={() => { setWho(who === p.email ? "" : p.email); setPage(1); }}
                    className={cx("w-full flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left", who === p.email ? "bg-[var(--select-soft)]" : "hover:bg-slate-50")}>
                    <span className={cx("grid place-items-center h-8 w-8 rounded-full text-[11px] font-bold shrink-0", hue(p.email))}>{initials(p.name)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-slate-800">{p.name}</span>
                      <span className="block truncate text-[11.5px] text-slate-500">Last active {fmtAgo(p.last)}</span>
                    </span>
                    <span className="text-[12px] tabular-nums text-slate-500">{p.events.toLocaleString()}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 p-4">
            <h3 className="text-[14px] font-semibold text-slate-900">Target List health</h3>
            <div className="grid grid-cols-3 gap-2 mt-3">
              {([["Accounts", e?.tal ?? 0, ""], ["AI scored", e?.aiScored ?? 0, `${pct(e?.aiScored || 0)}%`], ["With leads", e?.withLeads ?? 0, `${pct(e?.withLeads || 0)}%`]] as Array<[string, number, string]>).map(([l, v, p]) => (
                <div key={l} className="rounded-xl bg-slate-50 px-2.5 py-2.5 min-w-0">
                  <p className="text-[17px] font-bold text-slate-900 tabular-nums leading-none">{v.toLocaleString()}</p>
                  <p className="text-[11px] text-slate-500 mt-1 truncate">{l}{p ? ` · ${p}` : ""}</p>
                </div>
              ))}
            </div>
            {(e?.tal || 0) > 0 && (
              <ul className="mt-3 space-y-2">
                {(e?.gaps || []).map((gp) => {
                  const p = pct(gp.missing);
                  return (
                    <li key={gp.field} className="grid grid-cols-[100px_minmax(0,1fr)_36px] items-center gap-2 text-[12px]">
                      <span className="text-slate-600 truncate">{gp.field}</span>
                      <span className="h-1.5 rounded-full bg-slate-100 overflow-hidden"><span className={cx("block h-full rounded-full", p > 40 ? "bg-rose-400" : p > 15 ? "bg-amber-400" : "bg-emerald-500")} style={{ width: `${Math.max(p, gp.missing ? 3 : 0)}%` }} /></span>
                      <span className="text-right text-slate-500 tabular-nums">{p}%</span>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Btn variant="soft" disabled={!e?.tal} onClick={() => setScore(true)} icon={<Zap size={14} />} className="h-8 px-3 text-[12.5px]">Score with AI</Btn>
              <Btn onClick={ctx.openUpload} icon={<FileSpreadsheet size={14} />} className="h-8 px-3 text-[12.5px]">Fill gaps from a file</Btn>
            </div>
          </section>
        </div>
      </div>

      {score && e && (
        <ScoreAccountsModal actor={ctx.actor} companies={e.talAccounts} defaultCompanyName={health.data?.projects?.[0]?.clientName || "Harvin"}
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
