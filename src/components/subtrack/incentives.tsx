"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, Download, CalendarCheck, IndianRupee, Trophy, PhoneOutgoing, Info } from "lucide-react";
import type { Meeting } from "@/lib/subtrack/types";
import { HAPPENED, INCENTIVE_RULES, RATE, happened, kindOf, payoutsFor, repMonth } from "@/lib/subtrack/incentives";
import { Btn, Card, CardHeader, Empty, ErrorNote, IconBtn, Loading, MON, MONTHS, Page, PageHeader, Segmented, Stat, cx, inputBase, inr, thCls, Toolbar, SearchBox, useSubtrackApi } from "@/components/subtrack/ui";

const STATUS_LABEL: Record<string, string> = {
  done: "Meeting happened", dealWon: "Deal won", opportunity: "Opportunity", firstTransactionDone: "First transaction", signupCompleted: "Signup completed",
  signupInitiated: "Signup initiated", demoLinkShared: "Demo link shared", scheduled: "Scheduled", pipeline: "Pipeline", notInterested: "Not interested", noShow: "No show",
};
const SOURCE_LABEL: Record<string, string> = { email: "Email", coldCall: "Cold call", linkedin: "LinkedIn" };
const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const shift = (ym: string, by: number) => { const [y, m] = ym.split("-").map(Number); return ymOf(new Date(y, m - 1 + by, 1)); };
const ymLabel = (ym: string) => { const [y, m] = ym.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };
const fmtDay = (iso: string) => { if (!iso) return "—"; const [y, m, d] = iso.split("-").map(Number); return `${d} ${MON[m - 1]} ${y}`; };
const tone = (s: string) => (HAPPENED.has(s) ? "bg-emerald-50 text-emerald-700" : s === "scheduled" || s === "pipeline" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600");
const planText = Object.values(INCENTIVE_RULES).map((r) => (r.minMeetings ? `${r.name} (after ${r.minMeetings} meetings in the month)` : r.name)).join(", ");

export default function Incentives() {
  const { get, actor } = useSubtrackApi();
  const [all, setAll] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [fetchedAt, setFetchedAt] = useState("");
  const [ym, setYm] = useState(() => ymOf(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)));
  const [scope, setScope] = useState<"happened" | "all">("happened");
  const [rep, setRep] = useState("");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true); setError("");
    try { const j = await get<{ meetings: Meeting[]; fetchedAt: string }>("/incentives"); setAll(j.meetings); setFetchedAt(j.fetchedAt); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load meetings."); }
    setLoading(false);
  }, [get, actor]);
  useEffect(() => { void load(); }, [load]);

  const month = useMemo(() => all.filter((m) => m.ym === ym), [all, ym]);
  const pay = useMemo(() => payoutsFor(month), [month]);
  const visible = useMemo(() => month.filter((m) => scope === "all" || happened(m)), [month, scope]);

  const board = useMemo(() => {
    const by = new Map<string, { rep: string; count: number; out: number; inb: number; amount: number }>();
    for (const m of visible) {
      const r = by.get(m.rep) || { rep: m.rep, count: 0, out: 0, inb: 0, amount: 0 };
      r.count += 1; r.amount += pay.get(m.id) || 0;
      if (happened(m)) { if (kindOf(m) === "outbound") r.out += 1; else r.inb += 1; }
      by.set(m.rep, r);
    }
    return [...by.values()].map((r) => ({ ...r, status: repMonth(r.rep, month) })).sort((a, b) => b.amount - a.amount || b.count - a.count || a.rep.localeCompare(b.rep));
  }, [visible, pay, month]);

  const reps = useMemo(() => [...new Set(all.map((m) => m.rep))].sort(), [all]);
  const q = query.trim().toLowerCase();
  const rows = visible.filter((m) => !rep || m.rep === rep).filter((m) => !q || `${m.company} ${m.client} ${m.contact} ${m.rep}`.toLowerCase().includes(q)).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  const inScope = rep ? visible.filter((m) => m.rep === rep) : visible;
  const totalPay = inScope.reduce((a, m) => a + (pay.get(m.id) || 0), 0);
  const outN = inScope.filter((m) => happened(m) && kindOf(m) === "outbound").length;
  const inN = inScope.filter((m) => happened(m) && kindOf(m) === "inbound").length;
  const top = board.find((b) => b.amount > 0);
  const planCards = Object.values(INCENTIVE_RULES).map((rule) => {
    const b = board.find((x) => x.status.rule?.name === rule.name);
    const st = b?.status;
    return { name: rule.name, rep: b?.rep || rule.name, rule, amount: b?.amount || 0, out: b?.out || 0, inb: b?.inb || 0, happened: st?.happened || 0, eligible: st ? st.eligible : rule.minMeetings === 0 };
  });
  const others = board.filter((b) => !b.status.rule && b.rep !== "Unassigned").sort((a, b) => b.count - a.count || a.rep.localeCompare(b.rep));
  const noun = scope === "happened" ? "meetings happened" : "meetings";

  function exportCsv() {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const head = ["Date", "Time", "Rep", "Client", "Company", "Contact", "Title", "Type", "Source", "Status", "Incentive (INR)"];
    const lines = [head.join(","), ...rows.map((m) => [m.date, m.time, m.rep, m.client, m.company, m.contact, m.title, kindOf(m) === "outbound" ? "Outbound" : "Inbound", SOURCE_LABEL[m.source] || m.source, STATUS_LABEL[m.status] || m.status, String(pay.get(m.id) || 0)].map(esc).join(","))];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.download = `incentives-${ym}${rep ? `-${rep.replace(/\s+/g, "_")}` : ""}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <Page>
      <PageHeader title="Incentive tracker" subtitle="Meetings booked by the Thyleads team and the incentive each one earns."
        actions={<>
          <div className="flex items-center gap-1">
            <IconBtn title="Previous month" onClick={() => setYm(shift(ym, -1))}><ChevronLeft size={16} /></IconBtn>
            <input type="month" value={ym} onChange={(e) => e.target.value && setYm(e.target.value)} className={cx(inputBase, "w-[150px]")} aria-label="Month" />
            <IconBtn title="Next month" onClick={() => setYm(shift(ym, 1))}><ChevronRight size={16} /></IconBtn>
          </div>
          <Btn kind="secondary" onClick={load} disabled={loading}><RefreshCw size={14} className={loading ? "animate-spin" : ""} />Refresh</Btn>
        </>} />
      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
        <Info size={16} className="mt-0.5 shrink-0 text-[#8B2E3A]" />
        <p>Each meeting that happened earns <b className="text-slate-900">{inr(RATE.outbound)}</b> if it came from a cold call and <b className="text-slate-900">{inr(RATE.inbound)}</b> otherwise. Only {planText} earn an incentive; nobody else does.</p>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <Stat label={`${rep || "Team"} · ${ymLabel(ym)}`} icon={<CalendarCheck size={15} />} value={inScope.length} sub={noun} />
        <Stat label="Incentive payout" icon={<IndianRupee size={15} />} tone="good" value={inr(totalPay)} sub={rep ? `for ${rep}` : `across ${board.filter((b) => b.amount > 0).length} people`} />
        <Stat label="Top earner" icon={<Trophy size={15} />} value={top ? top.rep : "—"} sub={top ? `${top.count} ${noun} · ${inr(top.amount)}` : "No incentive earned this month"} />
        <Stat label="Outbound · inbound" icon={<PhoneOutgoing size={15} />} value={`${outN} · ${inN}`} sub="meetings that happened" />
      </div>

      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-slate-900">On the incentive plan</h2>
        <span className="text-xs text-slate-500">Click a person to see their meetings</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
        {planCards.map((c) => {
          const target = c.rule.minMeetings;
          const prog = target ? Math.min(100, Math.round((c.happened / target) * 100)) : 100;
          return (
            <button key={c.name} type="button" onClick={() => setRep(rep === c.rep ? "" : c.rep)}
              className={cx("text-left rounded-xl border bg-white p-4 transition-colors", rep === c.rep ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)]" : "border-slate-200 hover:border-slate-300")}>
              <div className="flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#8B2E3A]/10 text-sm font-bold text-[#8B2E3A]">{c.name.slice(0, 1)}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-900">{c.name}</div>
                  <div className="text-xs text-slate-500">{target ? `Earns after ${target} meetings` : "Earns on every meeting"}</div>
                </div>
                <span className={cx("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", c.eligible ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}>{c.eligible ? "Earning" : "Below target"}</span>
              </div>
              <div className="mt-4 flex items-end justify-between gap-2">
                <div>
                  <div className="text-[22px] font-bold tracking-tight text-slate-900 tabular-nums">{inr(c.amount)}</div>
                  <div className="text-xs text-slate-500">{c.out} outbound · {c.inb} inbound</div>
                </div>
                <div className="text-right">
                  <div className="text-base font-semibold text-slate-900 tabular-nums">{c.happened}{target ? <span className="text-slate-400 font-normal"> / {target}</span> : null}</div>
                  <div className="text-xs text-slate-500">meetings happened</div>
                </div>
              </div>
              {target > 0 && (
                <div className="mt-3">
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={cx("h-full rounded-full", c.eligible ? "bg-emerald-500" : "bg-amber-500")} style={{ width: `${prog}%` }} /></div>
                  <div className={cx("mt-1.5 text-[11px] font-medium", c.eligible ? "text-emerald-600" : "text-amber-600")}>{c.eligible ? `Target of ${target} reached` : `${target - c.happened} more to reach the target`}</div>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {others.length > 0 && (
        <Card className="mb-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2 px-5 py-3">
            <span className="mr-1 text-xs font-semibold text-slate-500">Not on the plan</span>
            {others.map((o) => (
              <button key={o.rep} type="button" onClick={() => setRep(rep === o.rep ? "" : o.rep)}
                className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors", rep === o.rep ? "border-[var(--select-border)] bg-[var(--select-soft)] text-slate-900" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
                <span className="font-medium">{o.rep}</span><span className="text-slate-400 tabular-nums">{o.count}</span>
              </button>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="Meetings" subtitle={`${rows.length} ${noun} · ${ymLabel(ym)}${rep ? ` · ${rep}` : ""}`} right={fetchedAt ? <span className="text-[11px] text-slate-400">Updated {new Date(fetchedAt).toLocaleString("en-IN")}</span> : undefined} />
        <Toolbar right={<><SearchBox value={query} onChange={setQuery} placeholder="Company or contact" /><Btn kind="secondary" onClick={exportCsv} disabled={!rows.length}><Download size={14} />Export CSV</Btn></>}>
          <Segmented value={scope} onChange={setScope} options={[{ value: "happened", label: "Happened" }, { value: "all", label: "All statuses" }]} />
          <select value={rep} onChange={(e) => setRep(e.target.value)} className={cx(inputBase, "w-auto")} aria-label="Rep"><option value="">Everyone</option>{reps.map((r) => <option key={r} value={r}>{r}</option>)}</select>
          {rep && <Btn kind="ghost" onClick={() => setRep("")}>Clear</Btn>}
        </Toolbar>
          {loading ? <Loading label="Loading meetings…" /> : rows.length === 0 ? <Empty icon={<CalendarCheck size={20} />} title="No meetings">No {noun} in {ymLabel(ym)}{rep ? ` for ${rep}` : ""}.</Empty> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr><th className={cx(thCls, "pl-5")}>Date</th><th className={thCls}>Rep</th><th className={thCls}>Client</th><th className={thCls}>Company</th><th className={thCls}>Contact</th><th className={thCls}>Source</th><th className={thCls}>Status</th><th className={cx(thCls, "pr-5 text-right")}>Incentive</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((m) => {
                    const amt = pay.get(m.id) || 0;
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/60 align-top">
                        <td className="px-5 py-2.5 whitespace-nowrap text-slate-900">{fmtDay(m.date)}{m.time && <div className="text-xs text-slate-400">{m.time}</div>}</td>
                        <td className="px-3 py-2.5 font-medium text-slate-900 whitespace-nowrap">{m.rep}</td>
                        <td className="px-3 py-2.5 text-slate-600">{m.client}</td>
                        <td className="px-3 py-2.5 text-slate-900 max-w-[200px]"><div className="truncate" title={m.company}>{m.company || "—"}</div>{m.geo && <div className="text-xs text-slate-400">{m.geo}</div>}</td>
                        <td className="px-3 py-2.5 text-slate-600 max-w-[200px]"><div className="truncate">{m.contact || "—"}</div>{m.title && <div className="truncate text-xs text-slate-400" title={m.title}>{m.title}</div>}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap"><span className={cx("rounded-full px-2 py-0.5 text-[11px] font-semibold", kindOf(m) === "outbound" ? "bg-[#8B2E3A]/10 text-[#8B2E3A]" : "bg-sky-50 text-sky-700")}>{kindOf(m) === "outbound" ? "Outbound" : "Inbound"}</span><div className="mt-0.5 text-xs text-slate-400">{SOURCE_LABEL[m.source] || m.source || "—"}</div></td>
                        <td className="px-3 py-2.5 whitespace-nowrap"><span className={cx("rounded-full px-2 py-0.5 text-[11px] font-semibold", tone(m.status))}>{STATUS_LABEL[m.status] || m.status || "—"}</span></td>
                        <td className={cx("px-5 py-2.5 text-right tabular-nums whitespace-nowrap", amt ? "font-semibold text-slate-900" : "text-slate-300")}>{amt ? inr(amt) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
    </Page>
  );
}

