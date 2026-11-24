"use client";

import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { Check, ChevronLeft, ChevronRight, Copy, Loader2, Save, Target } from "lucide-react";
import { Avatar, Badge, Button, Card, cx } from "@/components/enterprise/head/kit";

type Pair = { meetings: number; revenue: number };
type Row = {
  email: string; name: string; role: "sdr" | "ae"; region: string;
  target: Pair & { set: boolean }; achieved: Pair;
  previous: { target: Pair & { set: boolean }; achieved: Pair };
};
type Payload = { month: string; prevMonth: string; currentMonth: string; members: Row[] };
type Draft = { meetings: string; revenue: string };
type RowState = { saving?: boolean; error?: string; saved?: boolean };

function shift(key: string, n: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function label(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function inr(n: number): string {
  if (!n) return "₹0";
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(n % 1e7 === 0 ? 0 : 1)}Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(n % 1e5 === 0 ? 0 : 1)}L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

function draftOf(r: Row): Draft {
  return { meetings: r.target.set ? String(r.target.meetings) : "", revenue: r.role === "ae" && r.target.revenue ? String(r.target.revenue) : "" };
}

export default function MonthlyTargets({ actorEmail }: { actorEmail: string }) {
  const thisMonth = useMemo(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }, []);
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const anchor = useRef<HTMLDivElement | null>(null);
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || !data || window.location.hash !== "#monthly-targets") return;
    scrolled.current = true;
    anchor.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [data]);
  const [state, setState] = useState<Record<string, RowState>>({});
  const [savingAll, setSavingAll] = useState(false);

  const load = useCallback(async (m: string) => {
    if (!actorEmail) return;
    const r = await fetch(`/api/enterprise/targets?actor=${encodeURIComponent(actorEmail)}&month=${m}`, { cache: "no-store" }).catch(() => null);
    if (!r) { setError("Couldn't connect. Check your connection and try again."); return; }
    const j = await r.json().catch(() => ({}));
    if (r.status === 403) { setForbidden(true); return; }
    if (!r.ok) { setError(j.error || "Couldn't load targets. Try again."); return; }
    const p = j as Payload;
    setError("");
    setData(p);
    setDrafts(Object.fromEntries(p.members.map((row) => [row.email, draftOf(row)])));
    setState({});
  }, [actorEmail]);

  useEffect(() => {
    let off = false;
    const t = setTimeout(() => { if (!off) void load(month); }, 0);
    return () => { off = true; clearTimeout(t); };
  }, [load, month]);

  const dirty = (r: Row) => {
    const d = drafts[r.email];
    if (!d) return false;
    const base = draftOf(r);
    return d.meetings !== base.meetings || d.revenue !== base.revenue;
  };

  function validate(r: Row): { meetings: number; revenue: number } | string {
    const d = drafts[r.email] || { meetings: "", revenue: "" };
    const meetings = d.meetings.trim() === "" ? 0 : Number(d.meetings);
    const revenue = d.revenue.trim() === "" ? 0 : Number(d.revenue);
    if (!Number.isFinite(meetings) || meetings < 0 || !Number.isInteger(meetings)) return "Enter a whole number of 0 or more";
    if (r.role === "ae" && (!Number.isFinite(revenue) || revenue < 0)) return "Enter a revenue of 0 or more";
    return { meetings, revenue: r.role === "ae" ? revenue : 0 };
  }

  async function save(rows: Row[]): Promise<void> {
    const items: Array<{ email: string; meetings: number; revenue: number }> = [];
    const bad: Record<string, RowState> = {};
    for (const r of rows) {
      const v = validate(r);
      if (typeof v === "string") bad[r.email] = { error: v };
      else items.push({ email: r.email, ...v });
    }
    setState((s) => ({ ...s, ...bad, ...Object.fromEntries(items.map((i) => [i.email, { saving: true }])) }));
    if (!items.length) return;
    const r = await fetch("/api/enterprise/targets", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: actorEmail, month, targets: items }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    const errs = new Map<string, string>((j.errors || []).map((e: { email: string; error: string }) => [e.email, e.error]));
    const saved = new Set<string>(j.saved || []);
    setState((s) => ({
      ...s,
      ...Object.fromEntries(items.map((i) => [i.email, saved.has(i.email)
        ? { saved: true }
        : { error: errs.get(i.email) || (r ? j.error || "Couldn't save. Try again." : "Couldn't connect. Try again.") }])),
    }));
    if (saved.size) {
      setData((d) => d ? {
        ...d,
        members: d.members.map((m) => {
          const it = items.find((i) => i.email === m.email);
          return it && saved.has(m.email) ? { ...m, target: { meetings: it.meetings, revenue: it.revenue, set: true } } : m;
        }),
      } : d);
    }
  }

  async function saveAll() {
    if (!data) return;
    setSavingAll(true);
    await save(data.members.filter(dirty));
    setSavingAll(false);
  }

  function copyLast() {
    if (!data) return;
    setDrafts((ds) => {
      const next = { ...ds };
      for (const r of data.members) {
        if (!r.previous.target.set) continue;
        next[r.email] = { meetings: String(r.previous.target.meetings), revenue: r.role === "ae" && r.previous.target.revenue ? String(r.previous.target.revenue) : "" };
      }
      return next;
    });
  }

  if (forbidden) return null;
  const rows = data?.members || [];
  const anyDirty = rows.some(dirty);
  const anyPrev = rows.some((r) => r.previous.target.set);
  const minMonth = shift(thisMonth, -12);
  const maxMonth = shift(thisMonth, 3);

  return (
    <div id="monthly-targets" ref={anchor} className="scroll-mt-6">
    <Card className="mb-5" bodyClassName="px-0 pb-0 pt-0">
      <div className="flex items-center gap-3 flex-wrap px-5 py-4 border-b border-slate-100">
        <Target size={17} className="text-slate-600" />
        <div className="mr-auto">
          <h3 className="text-[15px] font-bold text-slate-900">Monthly targets</h3>
          <p className="text-[12px] text-slate-500">SDRs are measured on meetings held. AEs are measured on meetings held and revenue won. This month&apos;s targets feed Command Center, Team and Performance.</p>
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-1 h-10">
          <button type="button" aria-label="Previous month" disabled={month <= minMonth} onClick={() => setMonth((m) => shift(m, -1))} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronLeft size={16} /></button>
          <span className="min-w-[132px] text-center text-[13.5px] font-semibold text-slate-800">{label(month)}{month === thisMonth ? " · Current" : ""}</span>
          <button type="button" aria-label="Next month" disabled={month >= maxMonth} onClick={() => setMonth((m) => shift(m, 1))} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ChevronRight size={16} /></button>
        </div>
        <Button icon={Copy} onClick={copyLast} className={cx(!anyPrev && "opacity-50 pointer-events-none")}>Copy last month</Button>
        <Button variant="primary" icon={Save} onClick={() => void saveAll()} className={cx((!anyDirty || savingAll) && "opacity-50 pointer-events-none")}>{savingAll ? "Saving…" : "Save all"}</Button>
      </div>
      {error && <p className="px-5 py-3 text-[13px] text-rose-700 bg-rose-50 border-b border-rose-100">{error}</p>}
      {!data && !error ? (
        <p className="px-5 py-10 text-center text-[13.5px] text-slate-500">Loading targets…</p>
      ) : rows.length === 0 ? (
        <p className="px-5 py-10 text-center text-[13.5px] text-slate-500">No SDRs or AEs on your team yet. Invite members to set targets.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="text-[11.5px] uppercase tracking-wide text-slate-500 bg-slate-50/70">
              <tr>
                <th className="px-5 py-2.5 text-left font-semibold">Member</th>
                <th className="px-3 py-2.5 text-left font-semibold">Meetings target</th>
                <th className="px-3 py-2.5 text-left font-semibold">Revenue target (₹)</th>
                <th className="px-3 py-2.5 text-left font-semibold">Achieved · {label(month).split(" ")[0]}</th>
                <th className="px-3 py-2.5 text-left font-semibold">Last month</th>
                <th className="px-5 py-2.5 text-right font-semibold" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const d = drafts[r.email] || { meetings: "", revenue: "" };
                const st = state[r.email] || {};
                const isDirty = dirty(r);
                const pct = r.target.set && r.target.meetings > 0 ? Math.round((r.achieved.meetings / r.target.meetings) * 100) : null;
                return (
                  <tr key={r.email} className="align-middle">
                    <td className="px-5 py-3">
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Avatar name={r.name} size={30} />
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-800 truncate">{r.name}</span>
                          <span className="flex items-center gap-1.5 mt-0.5"><Badge tone={r.role === "ae" ? "green" : "blue"}>{r.role === "ae" ? "AE" : "SDR"}</Badge>{r.region && <span className="text-[11.5px] text-slate-400">{r.region}</span>}</span>
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <input inputMode="numeric" value={d.meetings} placeholder="0"
                        onChange={(e) => { setDrafts((s) => ({ ...s, [r.email]: { ...d, meetings: e.target.value.replace(/[^\d]/g, "") } })); setState((s) => ({ ...s, [r.email]: {} })); }}
                        className="w-24 h-9 px-2.5 rounded-lg border border-slate-200 text-[13px] tabular-nums focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/15" />
                      <span className="ml-1.5 text-[11.5px] text-slate-400">held</span>
                    </td>
                    <td className="px-3 py-3">
                      {r.role === "ae" ? (
                        <input inputMode="numeric" value={d.revenue} placeholder="0"
                          onChange={(e) => { setDrafts((s) => ({ ...s, [r.email]: { ...d, revenue: e.target.value.replace(/[^\d]/g, "") } })); setState((s) => ({ ...s, [r.email]: {} })); }}
                          className="w-32 h-9 px-2.5 rounded-lg border border-slate-200 text-[13px] tabular-nums focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/15" />
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-3 tabular-nums text-slate-700">
                      {r.achieved.meetings} held{pct !== null && <span className={cx("ml-1.5 text-[11.5px] font-semibold", pct >= 100 ? "text-emerald-600" : pct >= 60 ? "text-amber-600" : "text-slate-400")}>{pct}%</span>}
                      {r.role === "ae" && <span className="block text-[11.5px] text-slate-500">{inr(r.achieved.revenue)} won</span>}
                    </td>
                    <td className="px-3 py-3 text-[12px] text-slate-500 tabular-nums">
                      {r.previous.target.set ? <>{r.previous.target.meetings} target · {r.previous.achieved.meetings} held</> : <>{r.previous.achieved.meetings} held · no target</>}
                      {r.role === "ae" && (r.previous.target.revenue > 0 || r.previous.achieved.revenue > 0) && <span className="block">{inr(r.previous.achieved.revenue)} of {inr(r.previous.target.revenue)}</span>}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      {st.error && <span className="mr-2 text-[12px] text-rose-600">{st.error}</span>}
                      {st.saved && !isDirty && <span className="mr-2 inline-flex items-center gap-1 text-[12px] text-emerald-600"><Check size={13} />Saved</span>}
                      <button type="button" disabled={!isDirty || st.saving} onClick={() => void save([r])}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12.5px] font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                        {st.saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}Save
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
    </div>
  );
}
