"use client";

import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { Avatar, BarChart, ChartLegend, cx } from "@/components/enterprise/head/kit";
import { DEMO_DIALER } from "@/lib/enterprise/head-demo-ops";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { FIELD, Metrics, Section, Switch } from "@/components/enterprise/head/dialer/ui";

type Totals = { totalCalls: number; answered: number; unanswered: number; durationMinutes: number };
type Series = { date: string; total: number; answered: number; unanswered: number };
type ByUser = { user: string; name?: string; team: string; totalCalls: number; minutes: number; answered: number; unanswered: number };
type Payload = { totals: Totals | null; series: Series[]; byUser: ByUser[]; users: string[]; teams: string[] };
type Range = "today" | "yesterday" | "7d" | "30d" | "custom";

const RANGES: Array<{ key: Range; label: string }> = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "custom", label: "Custom" },
];

function isoDay(d: Date): string { return d.toISOString().slice(0, 10); }

function span(range: Range): { from: string; to: string } | null {
  const day = 86_400_000;
  const now = Date.now();
  if (range === "today") return { from: isoDay(new Date(now)), to: isoDay(new Date(now)) };
  if (range === "yesterday") return { from: isoDay(new Date(now - day)), to: isoDay(new Date(now - day)) };
  if (range === "7d") return { from: isoDay(new Date(now - 6 * day)), to: isoDay(new Date(now)) };
  if (range === "30d") return { from: isoDay(new Date(now - 29 * day)), to: isoDay(new Date(now)) };
  return null;
}

function talk(minutes: number): string {
  const m = Math.round(Number(minutes) || 0);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

function dayLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : iso;
}

function nameOf(email: string): string {
  return email.split("@")[0].split(/[._-]/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(" ");
}

function pct(n: number, d: number): string {
  return d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "0%";
}

export function HeadDialerDashboard({ actorEmail, scopeQs }: { actorEmail: string; scopeQs: string }) {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const [range, setRange] = useState<Range>("7d");
  const [custom, setCustom] = useState(() => span("7d")!);
  const [userFilter, setUserFilter] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);

  const { from, to } = span(range) || custom;

  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams({ from: `${from}T00:00:00`, to: `${to}T23:59:59`, actor: actorEmail });
    if (userFilter) qs.set("user", userFilter);
    if (teamFilter) qs.set("team", teamFilter);
    fetch(`/api/dialer/dashboard?${qs}${scopeQs}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (alive) setData(r.ok ? j : null); })
      .catch(() => { if (alive) setData(null); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [from, to, userFilter, teamFilter, actorEmail, scopeQs]);

  const hasCalls = !!data?.totals && (data.totals.totalCalls > 0 || (data.byUser || []).length > 0);
  const live = hasCalls || !demo;
  const emptyTotals = { totalCalls: 0, answered: 0, unanswered: 0, durationMinutes: 0 };
  const totals = live ? (data?.totals || emptyTotals) : DEMO_DIALER.totals;
  const series = live ? ((data?.series || []).length > 0 || !demo ? (data?.series || []) : DEMO_DIALER.series) : DEMO_DIALER.series;
  const byUser: ByUser[] = live ? (data?.byUser || []) : DEMO_DIALER.users;
  const users = live ? (data?.users || []) : DEMO_DIALER.users.map((u) => u.user);
  const teams = live ? (data?.teams || []) : Array.from(new Set(DEMO_DIALER.users.map((u) => u.team)));
  const displayName = (email: string) => byUser.find((b) => b.user === email)?.name || nameOf(email);

  const avgTalk = totals.answered > 0 ? totals.durationMinutes / totals.answered : 0;
  const needle = search.trim().toLowerCase();
  const rows = byUser
    .filter((r) => !needle || `${r.name || ""} ${r.user}`.toLowerCase().includes(needle))
    .sort((a, b) => b.totalCalls - a.totalCalls);
  const topCalls = Math.max(1, ...rows.map((r) => r.totalCalls));
  const filtered = !!(userFilter || teamFilter);

  function pickRange(r: Range) {
    if (r === "custom") setCustom({ from, to });
    setLoading(true);
    setRange(r);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        <Switch options={RANGES} value={range} onChange={pickRange} />
        {range === "custom" && (
          <span className={cx(FIELD, "inline-flex items-center gap-1.5")}>
            <input type="date" value={custom.from} max={custom.to} onChange={(e) => { setLoading(true); setCustom((c) => ({ ...c, from: e.target.value })); }} className="bg-transparent focus:outline-none" />
            <span className="text-slate-400">to</span>
            <input type="date" value={custom.to} min={custom.from} onChange={(e) => { setLoading(true); setCustom((c) => ({ ...c, to: e.target.value })); }} className="bg-transparent focus:outline-none" />
          </span>
        )}
        <div className="ml-auto flex items-center gap-2 flex-wrap">
          <select value={userFilter} onChange={(e) => { setLoading(true); setUserFilter(e.target.value); }} className={FIELD} aria-label="Person">
            <option value="">Everyone</option>
            {users.map((u) => <option key={u} value={u}>{displayName(u)}</option>)}
          </select>
          {teams.length > 0 && (
            <select value={teamFilter} onChange={(e) => { setLoading(true); setTeamFilter(e.target.value); }} className={FIELD} aria-label="Team">
              <option value="">All teams</option>
              {teams.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          )}
          {filtered && (
            <button type="button" onClick={() => { setLoading(true); setUserFilter(""); setTeamFilter(""); }}
              className="inline-flex items-center gap-1 h-8 px-2 rounded-md text-[12.5px] text-slate-500 hover:text-slate-900 hover:bg-slate-100">
              <X size={13} />Clear
            </button>
          )}
        </div>
      </div>

      <Metrics dim={loading} items={[
        { label: "Calls", value: totals.totalCalls.toLocaleString(), sub: live ? `${byUser.length} ${byUser.length === 1 ? "person" : "people"} dialing` : `${DEMO_DIALER.deltas.totalCalls}% more than last week` },
        { label: "Connected", value: totals.answered.toLocaleString(), sub: `${pct(totals.answered, totals.totalCalls)} connect rate` },
        { label: "Not connected", value: totals.unanswered.toLocaleString(), sub: `${pct(totals.unanswered, totals.totalCalls)} of calls` },
        { label: "Talk time", value: talk(totals.durationMinutes), sub: totals.answered > 0 ? `${talk(avgTalk)} per connected call` : "Based on connected calls" },
      ]} />

      <Section title="Call volume" meta={series.length > 0 ? `${dayLabel(from)}${from !== to ? ` to ${dayLabel(to)}` : ""}` : undefined}
        action={<ChartLegend items={[{ label: "All calls", color: "var(--color-slate-300)", kind: "square" }, { label: "Connected", color: "#C94C1E", kind: "square" }]} />}>
        {series.length === 0 ? (
          <div className="h-[220px] grid place-items-center text-center">
            <div>
              <p className="text-[13.5px] text-slate-700">No calls in this period</p>
              <p className="mt-1 text-[12.5px] text-slate-500">Call volume appears here once your team starts dialing.</p>
            </div>
          </div>
        ) : (
          <div className={cx(loading && "opacity-60")}>
            <BarChart height={220} valueLabels={false} overlay labels={series.map((s) => dayLabel(s.date))}
              series={[
                { name: "All calls", color: "var(--color-slate-300)", values: series.map((s) => s.total) },
                { name: "Connected", color: "#C94C1E", values: series.map((s) => s.answered) },
              ]} />
          </div>
        )}
      </Section>

      <Section title="By person" meta={`${rows.length} ${rows.length === 1 ? "person" : "people"}`} flush
        action={
          <label className={cx(FIELD, "inline-flex items-center gap-1.5 w-[240px]")}>
            <Search size={13} className="text-slate-400 shrink-0" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search people"
              className="flex-1 min-w-0 bg-transparent text-[12.5px] placeholder:text-slate-400 focus:outline-none" />
          </label>
        }>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="h-10 border-b border-slate-200 text-left text-[12px] text-slate-500">
                <th className="pl-5 pr-3 font-medium">Person</th>
                <th className="px-3 font-medium">Team</th>
                <th className="px-3 font-medium text-right w-[220px]">Calls</th>
                <th className="px-3 font-medium text-right">Connected</th>
                <th className="px-3 font-medium text-right">Not connected</th>
                <th className="px-3 font-medium text-right">Connect rate</th>
                <th className="pl-3 pr-5 font-medium text-right">Talk time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && (
                <tr><td colSpan={7} className="px-5 py-12 text-center text-[13px] text-slate-500">{needle ? "No one matches your search." : "No calls were made in this period."}</td></tr>
              )}
              {rows.map((r) => {
                const on = userFilter === r.user;
                return (
                  <tr key={r.user} onClick={() => { setLoading(true); setUserFilter(on ? "" : r.user); }} title={on ? "Show everyone" : "Show only this person"}
                    className={cx("h-[52px] cursor-pointer", on ? "bg-slate-50" : "hover:bg-slate-50")}>
                    <td className="pl-5 pr-3">
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <Avatar name={r.name || nameOf(r.user)} size={28} />
                        <span className="min-w-0">
                          <span className="block font-medium text-slate-900 truncate">{r.name || nameOf(r.user)}</span>
                          <span className="block text-[11.5px] text-slate-500 truncate">{r.user}</span>
                        </span>
                      </span>
                    </td>
                    <td className="px-3 text-slate-600">{r.team || "—"}</td>
                    <td className="px-3">
                      <span className="flex items-center justify-end gap-3">
                        <span className="w-24 h-1 rounded-full bg-slate-100 overflow-hidden">
                          <span className="block h-full rounded-full bg-slate-400" style={{ width: `${(r.totalCalls / topCalls) * 100}%` }} />
                        </span>
                        <span className="w-10 text-right font-semibold text-slate-900 tabular-nums">{r.totalCalls.toLocaleString()}</span>
                      </span>
                    </td>
                    <td className="px-3 text-right tabular-nums text-slate-700">{r.answered.toLocaleString()}</td>
                    <td className="px-3 text-right tabular-nums text-slate-700">{r.unanswered.toLocaleString()}</td>
                    <td className="px-3 text-right tabular-nums text-slate-900">{pct(r.answered, r.totalCalls)}</td>
                    <td className="pl-3 pr-5 text-right tabular-nums text-slate-700">{talk(r.minutes)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
