"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Clock, MoreHorizontal, Phone, PhoneIncoming, PhoneMissed } from "lucide-react";
import { Card, ChartLegend, LineChart, PersonCell, SearchBox, SelectPill, cx } from "@/components/enterprise/head/kit";
import { StatTile } from "@/components/enterprise/head/dialer/stat-tile";
import { DEMO_DIALER } from "@/lib/enterprise/head-demo-ops";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";

type Totals = { totalCalls: number; answered: number; unanswered: number; durationMinutes: number };
type Series = { date: string; total: number; answered: number; unanswered: number };
type ByUser = { user: string; name?: string; team: string; totalCalls: number; minutes: number; answered: number; unanswered: number };
type Payload = { totals: Totals | null; series: Series[]; byUser: ByUser[]; users: string[]; teams: string[] };

function isoDay(d: Date): string { return d.toISOString().slice(0, 10); }

function talk(minutes: number): string {
  const m = Math.round(Number(minutes) || 0);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

function dayLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : iso;
}

function nameOf(email: string): string {
  return email.split("@")[0].split(/[._-]/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(" ");
}

export function HeadDialerDashboard({ actorEmail, scopeQs }: { actorEmail: string; scopeQs: string }) {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const [range, setRange] = useState<"Today" | "Yesterday" | "Custom">("Yesterday");
  const [from, setFrom] = useState(() => isoDay(new Date(Date.now() - 86_400_000)));
  const [to, setTo] = useState(() => isoDay(new Date(Date.now() - 86_400_000)));
  const [userFilter, setUserFilter] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [tableTeam, setTableTeam] = useState("All teams");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (range === "Custom") return;
    const day = isoDay(new Date(Date.now() - (range === "Yesterday" ? 86_400_000 : 0)));
    setFrom(day);
    setTo(day);
  }, [range]);

  const load = useCallback(async () => {
    setLoading(true);
    const qs = new URLSearchParams({ from: `${from}T00:00:00`, to: `${to}T23:59:59`, actor: actorEmail });
    if (userFilter) qs.set("user", userFilter);
    if (teamFilter) qs.set("team", teamFilter);
    try {
      const r = await fetch(`/api/dialer/dashboard?${qs}${scopeQs}`, { cache: "no-store" });
      const j = await r.json();
      setData(r.ok ? j : null);
    } catch { setData(null); } finally { setLoading(false); }
  }, [from, to, userFilter, teamFilter, actorEmail, scopeQs]);
  useEffect(() => { void load(); }, [load]);

  const hasCalls = !!data?.totals && (data.totals.totalCalls > 0 || (data.byUser || []).length > 0);
  const live = hasCalls || !demo;
  const emptyTotals = { users: 0, totalCalls: 0, uniqueCalls: 0, answered: 0, unanswered: 0, durationMinutes: 0 };
  const totals = live ? (data?.totals || emptyTotals) : DEMO_DIALER.totals;
  const series = live ? ((data?.series || []).length > 0 || !demo ? (data?.series || []) : DEMO_DIALER.series) : DEMO_DIALER.series;
  const byUser: ByUser[] = live ? (data?.byUser || []) : DEMO_DIALER.users;
  const users = live ? (data?.users || []) : DEMO_DIALER.users.map((u) => u.user);
  const teams = live ? (data?.teams || []) : Array.from(new Set(DEMO_DIALER.users.map((u) => u.team)));

  const connect = totals.totalCalls > 0 ? (totals.answered / totals.totalCalls) * 100 : 0;
  const missed = totals.totalCalls > 0 ? (totals.unanswered / totals.totalCalls) * 100 : 0;

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return byUser.filter((r) => {
      if (tableTeam !== "All teams" && r.team !== tableTeam) return false;
      if (!q) return true;
      return `${r.name || ""} ${r.user}`.toLowerCase().includes(q);
    });
  }, [byUser, search, tableTeam]);

  const userOptions = ["All users", ...users.map((u) => byUser.find((b) => b.user === u)?.name || nameOf(u))];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2.5 flex-wrap">
        <SelectPill label="Users" value={userFilter ? (byUser.find((b) => b.user === userFilter)?.name || nameOf(userFilter)) : "Users"} options={userOptions}
          onChange={(v) => setUserFilter(v === "All users" ? "" : (users.find((u) => (byUser.find((b) => b.user === u)?.name || nameOf(u)) === v) || ""))} />
        <SelectPill label="Team" value={teamFilter || "Team"} options={["All teams", ...teams]} onChange={(v) => setTeamFilter(v === "All teams" ? "" : v)} />
        <SelectPill label="List" value="List" />
        <div className="ml-auto flex items-center gap-2">
          {(["Today", "Yesterday", "Custom"] as const).map((r) => (
            <button key={r} type="button" onClick={() => setRange(r)}
              className={cx("h-10 px-4 rounded-xl border text-[13.5px] font-semibold transition-colors",
                range === r ? "border-[#C94C1E]/50 bg-[#FEF3EE] text-[#C94C1E]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50")}>
              {r}
            </button>
          ))}
          {range === "Custom" && (
            <span className="inline-flex items-center gap-1.5 h-10 px-3 bg-white border border-slate-200 rounded-xl text-[13px]">
              <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="bg-transparent focus:outline-none" />
              <span className="text-slate-300">–</span>
              <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="bg-transparent focus:outline-none" />
            </span>
          )}
        </div>
      </div>

      <div className={cx("grid grid-cols-1 @min-[420px]:grid-cols-2 @min-[1060px]:grid-cols-4 gap-4", loading && "opacity-60")}>
        <StatTile icon={Phone} tone="orange" label="Total Calls" value={totals.totalCalls.toLocaleString()}
          delta={live ? undefined : { value: DEMO_DIALER.deltas.totalCalls, suffix: "%", plain: "from last week" }}
          sub={live ? `${byUser.length} ${byUser.length === 1 ? "person" : "people"} calling` : undefined} />
        <StatTile icon={PhoneIncoming} tone="green" label="Answered" value={totals.answered.toLocaleString()} sub={`${connect.toFixed(1)}% connect rate`} />
        <StatTile icon={PhoneMissed} tone="red" label="Unanswered" value={totals.unanswered.toLocaleString()} sub={`${missed.toFixed(1)}%`} />
        <StatTile icon={Clock} tone="blue" label="Total Talk Time" value={talk(totals.durationMinutes)}
          delta={live ? undefined : { value: DEMO_DIALER.deltas.durationMinutes, suffix: "%", plain: "from last week" }}
          sub={live ? "Connected calls only" : undefined} />
      </div>

      <Card title="Call volume" subtitle="Total calls, answered and unanswered over time."
        action={
          <div className="flex items-center gap-4">
            <ChartLegend items={[{ label: "Total Calls", color: "#F97316" }, { label: "Answered", color: "#22C55E" }, { label: "Unanswered", color: "#A855F7" }]} />
            <SelectPill value="Daily" options={["Daily"]} width={110} />
          </div>
        }>
        {series.length === 0 ? (
          <div className="h-[240px] grid place-items-center text-center px-6">
            <div>
              <p className="text-[14px] font-semibold text-slate-800">No calls in this period</p>
              <p className="mt-1 text-[12.5px] text-slate-500">Call volume appears here once your team starts dialing.</p>
            </div>
          </div>
        ) : (
        <LineChart
          labels={series.map((s) => dayLabel(s.date))}
          series={[
            { name: "Total Calls", color: "#F97316", values: series.map((s) => s.total), area: true },
            { name: "Answered", color: "#22C55E", values: series.map((s) => s.answered), area: true },
            { name: "Unanswered", color: "#A855F7", values: series.map((s) => s.unanswered), area: true },
          ]}
          height={240}
        />
        )}
      </Card>

      <Card title="Users" action={<SelectPill value={tableTeam} options={["All teams", ...teams]} onChange={setTableTeam} width={150} />}>
        <SearchBox placeholder="Search users by name or email..." value={search} onChange={setSearch} className="max-w-md mb-3" />
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="px-3 py-2.5">User</th><th className="px-3 py-2.5">Team</th>
                <th className="px-3 py-2.5 text-right">Total Calls</th><th className="px-3 py-2.5 text-right">Answered</th>
                <th className="px-3 py-2.5 text-right">Unanswered</th><th className="px-3 py-2.5 text-right">Total Duration</th>
                <th className="px-3 py-2.5 text-right">Connect Rate</th><th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && (
                <tr><td colSpan={8} className="px-3 py-10 text-center text-slate-400">Nobody made a call in this period.</td></tr>
              )}
              {rows.map((r) => {
                const rate = r.totalCalls > 0 ? (r.answered / r.totalCalls) * 100 : 0;
                const on = userFilter === r.user;
                return (
                  <tr key={r.user} onClick={() => setUserFilter(on ? "" : r.user)} className={cx("cursor-pointer", on ? "bg-[#FEF3EE]" : "hover:bg-slate-50")}>
                    <td className="px-3 py-3"><PersonCell name={r.name || nameOf(r.user)} sub={r.user} size={36} /></td>
                    <td className="px-3 py-3 text-slate-600">{r.team || "—"}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-800">{r.totalCalls.toLocaleString()}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-emerald-600">{r.answered.toLocaleString()}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-rose-600">{r.unanswered.toLocaleString()}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-800">{talk(r.minutes)}</td>
                    <td className="px-3 py-3 text-right tabular-nums text-slate-800">{rate.toFixed(1)}%</td>
                    <td className="px-3 py-3 text-right text-slate-400"><MoreHorizontal size={16} className="inline" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
