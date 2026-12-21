"use client";

import { GlideTabs } from "@/components/ui/motion";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, CalendarDays, Coins, Download, LayoutGrid, Users } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Dropdown } from "@/components/enterprise/data-building/dropdown";
import { HARVIN_LOGO } from "@/lib/base-path";
import { CREDIT_RATES, FREE_PLAN, LOOKALIKE_RATE_TEXT, PEOPLE_RATE_TEXT, PLAN_TIERS, SCORING_RATE_TEXT, creditsLabel } from "@/lib/enterprise/pricing";
import { ACCOUNT_FIELDS, DEEP_KEYS, premiumPrice } from "@/lib/enterprise/build-fields";

type Group = { key: string; credits: number; name?: string };
type Row = { at: string; feature: string; action: string; description: string; credits: number; user: string };
type Bucket = { week: string; features: Record<string, number> };
type Usage = {
  head: boolean; tier: string;
  team: { available: number; used: number; total: number; renewsAt: string };
  mine: { limited: boolean; available: number; allocated: number };
  used: number; refunded: number;
  byFeature: Group[]; byAction: Group[]; byMember: Group[];
  weekly: Bucket[]; bucket: "day" | "week"; range: { key: string; from: string; to: string };
  rows: Row[]; members: Array<{ email: string; name: string }>; features: string[];
};

const TABS = [["overview", "Overview"], ["details", "Usage details"], ["about", "About credits"]] as const;
type Tab = (typeof TABS)[number][0];

const RANGE_OPTIONS = [
  { value: "cycle", label: "Current billing cycle" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "365d", label: "Last 12 months" },
];

const CATEGORY_COLORS: Record<string, string> = {
  Email: "#7F9CC4", Phone: "#C4917C", Exports: "#C9A47E", Lists: "#9A8EC2", Signals: "#BF8CA4", Refund: "#86AEB6", "Other charges": "#8C8984",
};
const VIVID = ["#7F9CC4", "#C4917C", "#C9A47E", "#9A8EC2", "#BF8CA4", "#86AEB6", "#A87C9A", "#8FA6BA", "#B3A07A", "#C2A08F", "#9E95B8", "#B89A9A"];
const CATEGORY_ORDER = ["Email", "Phone", "Exports", "Lists", "Signals"];
const AVAILABLE = "var(--color-slate-300)";
const colorOfCategory = (k: string, i = 0) => CATEGORY_COLORS[k] || VIVID[i % VIVID.length];

const fmt = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US");
const fmtDate = (iso: string, withTime = false) => new Date(iso).toLocaleString("en-US", withTime ? { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", year: "numeric" });

function useColors(keys: string[]) {
  return useMemo(() => new Map(keys.map((k, i) => [k, colorOfCategory(k, i)])), [keys]);
}

function useVivid(keys: string[]) {
  return useMemo(() => new Map(keys.map((k, i) => [k, VIVID[i % VIVID.length]])), [keys]);
}

function Card({ title, right, children, className }: { title?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx("rounded-xl border border-slate-200 bg-white", className)}>
      {(title || right) && (
        <div className="flex items-center justify-between gap-3 px-6 pt-5">
          {title && <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Underline<T extends string>({ items, value, onChange, size = "md" }: { items: ReadonlyArray<readonly [T, string]>; value: T; onChange: (v: T) => void; size?: "md" | "sm" }) {
  return (
    <div role="tablist" className={cx("flex items-end gap-6", size === "md" && "border-b border-slate-200")}>
      {items.map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={cx("relative pb-2.5 font-medium transition-colors", size === "md" ? "text-[14px]" : "text-[13.5px]", value === k ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
          {label}
          {value === k && <span className="absolute left-0 right-0 -bottom-px h-0.5 rounded-full bg-[var(--select)]" />}
        </button>
      ))}
    </div>
  );
}

type Slice = { key: string; label: string; value: number; color: string };

function arcPath(cx0: number, cy0: number, r: number, a0: number, a1: number) {
  const p = (a: number) => [cx0 + r * Math.cos(a), cy0 + r * Math.sin(a)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M ${x0} ${y0} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1}`;
}

function Donut({ slices, used, total, hover, onHover }: { slices: Slice[]; used: number; total: number; hover: string | null; onHover: (k: string | null) => void }) {
  const R = 76, C = 100;
  const all = [...slices, { key: "__available", label: "Available", value: Math.max(0, total - used), color: AVAILABLE }];
  const sumAll = all.reduce((n, s) => n + s.value, 0) || 1;
  const gap = slices.length > 0 ? 0.012 : 0;
  let a = -Math.PI / 2;
  const arcs = all.filter((s) => s.value > 0).map((s) => {
    const sweep = (s.value / sumAll) * Math.PI * 2;
    const arc = { ...s, a0: a + gap, a1: a + Math.max(sweep - gap, gap * 1.5) };
    a += sweep;
    return arc;
  });
  const focus = hover ? all.find((s) => s.key === hover) : null;
  return (
    <div className="relative w-[260px] h-[260px] shrink-0" onMouseLeave={() => onHover(null)}>
      <svg viewBox="0 0 200 200" className="w-full h-full" role="img" aria-label={`${fmt(used)} of ${fmt(total)} credits used`}>
        <circle cx={C} cy={C} r={R} fill="none" stroke={AVAILABLE} strokeWidth="20" opacity={arcs.length ? 0 : 1} />
        {arcs.map((s) => {
          const on = hover === s.key;
          const dim = hover && !on;
          return (
            <path key={s.key} d={arcs.length === 1 ? `M ${C} ${C - R} A ${R} ${R} 0 1 1 ${C - 0.01} ${C - R}` : arcPath(C, C, R, s.a0, s.a1)} fill="none" stroke={s.color}
              strokeWidth={on ? 26 : 20} strokeLinecap="butt" opacity={dim ? 0.35 : 1}
              className="cursor-pointer transition-[stroke-width,opacity] duration-150" onMouseEnter={() => onHover(s.key)} />
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center px-12">
        {focus ? (
          <div>
            <p className="text-[15px] text-slate-500 truncate max-w-[200px]">{focus.label}</p>
            <p className="mt-0.5 text-[24px] leading-tight font-semibold text-slate-900 tabular-nums">{fmt(focus.value)}</p><p className="text-[12.5px] text-slate-500">credits</p>
            <p className="text-[13px] text-slate-500 tabular-nums">{focus.key === "__available" ? `${Math.round((focus.value / (total || 1)) * 100)}% of total` : `${Math.round((focus.value / (used || 1)) * 100)}% of used`}</p>
          </div>
        ) : (
          <div><p className="text-[26px] leading-tight font-semibold text-slate-900 tabular-nums">{fmt(used)}</p><p className="mt-0.5 text-[13px] text-slate-500">of {fmt(total)} credits used</p></div>
        )}
      </div>
    </div>
  );
}

function Overview({ d }: { d: Usage }) {
  const [by, setBy] = useState<"features" | "members">("features");
  const [split, setSplit] = useState<"features" | "actions">("features");
  const [desc, setDesc] = useState(true);
  const [hover, setHover] = useState<string | null>(null);
  const actionColors = useMemo(() => {
    const seen = new Set<string>();
    let extra = 0;
    const spare = VIVID.filter((c) => !Object.values(CATEGORY_COLORS).includes(c));
    return new Map(d.byAction.map((a) => {
      const cat = a.key.split(" · ")[0];
      if (!seen.has(cat)) { seen.add(cat); return [a.key, colorOfCategory(cat)]; }
      return [a.key, spare[extra++ % spare.length]];
    }));
  }, [d.byAction]);
  const actionName = (k: string) => { const [cat, act] = k.split(" · "); return !act || act === "Credits used" ? cat : act; };
  const memberColors = useVivid(d.byMember.map((m) => m.key));
  const groups = by === "members" ? d.byMember : split === "actions" ? d.byAction : d.byFeature;
  const colorOf = (g: Group, i: number) => by === "members" ? memberColors.get(g.key) || VIVID[i % VIVID.length] : split === "actions" ? actionColors.get(g.key) || VIVID[i % VIVID.length] : colorOfCategory(g.key, i);
  const slices: Slice[] = groups.map((g, i) => ({ key: g.key, label: g.name || (by === "features" && split === "actions" ? actionName(g.key) : g.key), value: g.credits, color: colorOf(g, i) }));
  const total = d.used + d.team.available;
  const ordered = [...slices].sort((a, b) => desc ? b.value - a.value : a.value - b.value);
  const legend: Slice[] = [{ key: "__available", label: "Available", value: d.team.available, color: AVAILABLE }, ...ordered];
  const switchView = (fn: () => void) => { setHover(null); fn(); };
  const renew = new Date(d.team.renewsAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.9fr)_minmax(340px,1fr)] gap-5">
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 px-7 pt-5">
          <h2 className="text-[16px] text-slate-900">{d.head ? "Team credit usage" : "Your credit usage"}</h2>
          <button type="button" onClick={() => setDesc((v) => !v)} title={desc ? "Largest first" : "Smallest first"} aria-label="Change sort order"
            className="grid place-items-center w-8 h-8 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800">
            {desc ? <ArrowDownWideNarrow size={17} /> : <ArrowUpNarrowWide size={17} />}
          </button>
        </div>
        <div className="px-7 pt-3">
          {d.head && <Underline size="sm" items={[["features", "Features"], ["members", "Team members"]] as const} value={by} onChange={(v) => switchView(() => setBy(v))} />}
        </div>
        <div className="flex flex-col @min-[900px]:flex-row items-center gap-8 px-7 pt-5 pb-6">
          <Donut slices={slices} used={d.used} total={total} hover={hover} onHover={setHover} />
          <div className="flex-1 min-w-0 w-full space-y-3">
            {by === "features" && (
              <GlideTabs label="Split usage by" fill value={split} onChange={(k) => switchView(() => setSplit(k))}
                options={[{ key: "features", label: "Features" }, { key: "actions", label: "Action" }]} />
            )}
            <ul className="grid grid-cols-1 @min-[1100px]:grid-cols-2 gap-2.5" onMouseLeave={() => setHover(null)}>
              {legend.map((it) => (
                <li key={it.key} onMouseEnter={() => setHover(it.key)}
                  className={cx("flex items-center gap-4 rounded-xl border px-4 py-3 transition-colors cursor-default", hover === it.key ? "border-slate-300 bg-slate-50" : "border-slate-200", hover && hover !== it.key && "opacity-55")}>
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: it.color }} />
                  <span className="min-w-0">
                    <span className="block text-[14px] text-slate-900 truncate">{it.label}</span>
                    <span className="block text-[12.5px] text-slate-500 tabular-nums">{creditsLabel(Math.round(it.value * 100) / 100)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
      <section className="rounded-xl border border-slate-200 bg-white flex flex-col">
        <h2 className="px-7 pt-5 text-[16px] text-slate-900">Overview</h2>
        <div className="px-7 py-4 flex-1 flex flex-col gap-3">
          <div className="flex-1 flex flex-col justify-between gap-3 rounded-xl bg-slate-50 px-5 py-4">
            <p className="text-[14.5px] text-slate-800">Team credit usage</p>
            <p><span className="text-[32px] leading-none font-normal text-slate-900 tabular-nums">{fmt(d.team.available)}</span><span className="text-[16px] text-slate-500"> / {fmt(d.team.total)} available</span></p>
            <div><p className="text-[14px] text-slate-500">Team credits will renew on</p><p className="mt-1 text-[14.5px] font-medium text-slate-800">{renew}</p></div>
          </div>
          <div className="flex-1 flex flex-col justify-between gap-3 rounded-xl bg-slate-50 px-5 py-4">
            <div><p className="text-[14.5px] text-slate-800">Your credit usage</p>
            <p className="mt-3 text-[13.5px] leading-relaxed text-slate-500">{d.mine.limited ? "You have a credit limit set. It caps how many credits you can use from the team's pool." : d.head ? "You use the team's pool directly. Set limits for teammates in Users." : "You can use any of the team's credits."}</p></div>
            <p><span className="text-[32px] leading-none font-normal text-slate-900 tabular-nums">{fmt(d.mine.available)}</span><span className="text-[16px] text-slate-500"> / {fmt(d.mine.limited ? d.mine.allocated : d.team.total)} available</span></p>
            <p className="text-[14px] text-slate-500">Renews <span className="font-medium text-slate-800">{fmtDate(d.team.renewsAt)}</span></p>
          </div>
        </div>
        {d.head && (
          <div className="flex justify-end border-t border-slate-200 px-7 py-3">
            <Link href="/billing?view=plans" className="inline-flex items-center h-9 px-4 rounded-lg bg-[#8B2E3A] text-[14px] font-medium text-white hover:bg-[#7A2833]">Add more credits</Link>
          </div>
        )}
      </section>
    </div>
  );
}

function fillBuckets(d: Usage): Bucket[] {
  const have = new Map(d.weekly.map((b) => [b.week, b]));
  const out: Bucket[] = [];
  const start = new Date(d.range.from);
  const cur = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  if (d.bucket === "week") cur.setUTCDate(cur.getUTCDate() - cur.getUTCDay());
  const end = new Date(d.range.to).getTime();
  while (cur.getTime() <= end && out.length < 400) {
    const k = cur.toISOString().slice(0, 10);
    out.push(have.get(k) || { week: k, features: {} });
    cur.setUTCDate(cur.getUTCDate() + (d.bucket === "week" ? 7 : 1));
  }
  return out;
}

function Bars({ d, colors }: { d: Usage; colors: Map<string, string> }) {
  const [hover, setHover] = useState<number | null>(null);
  const series = useMemo(() => fillBuckets(d), [d]);
  const totals = series.map((w) => Object.values(w.features).reduce((a, b) => a + b, 0));
  const max = Math.max(1, ...totals);
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(top * t));
  const order = (f: Record<string, number>) => Object.entries(f).sort(([a], [b]) => (CATEGORY_ORDER.indexOf(a) + 99) % 99 - (CATEGORY_ORDER.indexOf(b) + 99) % 99);
  const day = d.bucket === "day";
  const label = (k: string, long = false) => new Date(`${k}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC", ...(long ? { year: "numeric" } : {}) });
  const every = Math.max(1, Math.ceil(series.length / 12));
  if (totals.every((t) => t === 0)) return <p className="px-6 py-16 text-center text-[13px] text-slate-500">No credits used in this period.</p>;
  const tip = hover != null ? series[hover] : null;
  return (
    <div className="px-6 pb-2">
      <div className="relative h-[300px] ml-12" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <div key={t} className="absolute left-0 right-0 border-t border-dashed border-slate-200" style={{ bottom: `${(t / top) * 100}%` }}>
            <span className="absolute -left-12 -translate-y-1/2 w-10 text-right text-[11.5px] text-slate-400 tabular-nums">{t.toLocaleString("en-US")}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex items-end gap-[3px]">
          {series.map((w, i) => (
            <div key={w.week} onMouseEnter={() => setHover(i)} className={cx("relative flex-1 h-full flex flex-col-reverse items-center rounded-md", hover === i && "bg-slate-100/70")}>
              <div className="w-[84%] flex flex-col-reverse" style={{ height: `${(totals[i] / top) * 100}%` }}>
                {order(w.features).map(([f, v], j, arr) => (
                  <div key={f} style={{ height: `${(v / (totals[i] || 1)) * 100}%`, background: colors.get(f) || colorOfCategory(f) }}
                    className={cx("w-full transition-opacity", j === arr.length - 1 && "rounded-t-[4px]", hover != null && hover !== i && "opacity-50")} />
                ))}
              </div>
            </div>
          ))}
        </div>
        {tip && hover != null && (
          <div className="pointer-events-none absolute z-10 top-2 w-[230px] rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-lg"
            style={hover / series.length > 0.6 ? { right: `${((series.length - hover) / series.length) * 100}%` } : { left: `${((hover + 1) / series.length) * 100}%` }}>
            <p className="text-[12.5px] font-semibold text-slate-900">{day ? label(tip.week, true) : `Week of ${label(tip.week, true)}`}</p>
            <ul className="mt-2 space-y-1.5">
              {order(tip.features).length === 0 && <li className="text-[12.5px] text-slate-500">No credits used</li>}
              {order(tip.features).map(([f, v]) => (
                <li key={f} className="flex items-center gap-2 text-[12.5px]">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: colors.get(f) || colorOfCategory(f) }} />
                  <span className="flex-1 text-slate-600">{f}</span><span className="font-medium text-slate-900 tabular-nums">{fmt(v)}</span>
                </li>
              ))}
            </ul>
            {totals[hover] > 0 && <p className="mt-2 pt-2 border-t border-slate-100 flex justify-between text-[12.5px]"><span className="text-slate-500">Total</span><span className="font-semibold text-slate-900 tabular-nums">{fmt(totals[hover])}</span></p>}
          </div>
        )}
      </div>
      <div className="flex gap-[3px] ml-12 mt-2">
        {series.map((w, i) => <span key={w.week} className="flex-1 text-center text-[11px] text-slate-500 whitespace-nowrap overflow-visible">{i % every === 0 ? label(w.week) : ""}</span>)}
      </div>
      <p className="mt-1 text-center text-[12px] text-slate-400">{day ? "Day" : "Week"}</p>
    </div>
  );
}

function Details({ d, colors }: { d: Usage; colors: Map<string, string> }) {
  const [refunds, setRefunds] = useState(false);
  const rows = refunds ? d.rows : d.rows.filter((r) => r.credits > 0);
  return (
    <div className="space-y-5">
      <Card title={d.head ? "Team historical credit usage" : "Your historical credit usage"}>
        <div className="px-6 pt-4 pb-3">
          <span className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-slate-200 text-[13.5px] text-slate-800"><Coins size={15} className="text-slate-500" /><b className="font-semibold tabular-nums">{fmt(Math.max(0, d.used - d.refunded))}</b> credits used</span>
        </div>
        <Bars d={d} colors={colors} />
        <div className="flex flex-wrap gap-x-5 gap-y-2 px-6 pb-5 pt-2">
          {d.byFeature.map((f) => <span key={f.key} className="inline-flex items-center gap-2 text-[12.5px] text-slate-600"><span className="w-2.5 h-2.5 rounded-full" style={{ background: colors.get(f.key) }} />{f.key}</span>)}
        </div>
      </Card>
      <Card title="Credit history" right={
        <label className="inline-flex items-center gap-2.5 text-[13px] text-slate-600 cursor-pointer">
          <button type="button" role="switch" aria-checked={refunds} onClick={() => setRefunds((v) => !v)}
            className={cx("relative w-9 h-5 rounded-full transition-colors", refunds ? "bg-[var(--select-fill)] ring-1 ring-[var(--select-border)]" : "bg-slate-200")}>
            <span className={cx("absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all", refunds ? "left-[18px]" : "left-0.5")} />
          </button>
          Show refunds{d.refunded > 0 && <span className="text-slate-400 tabular-nums">({fmt(d.refunded)})</span>}
        </label>
      }>
        <div className="mt-4 max-h-[561px] overflow-auto border-t border-slate-200 rounded-b-xl">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 z-[1] bg-white">
              <tr className="h-10 text-left text-[11.5px] font-medium uppercase tracking-wide text-slate-500 shadow-[inset_0_-1px_0_var(--color-slate-200)]">
                <th className="pl-6 pr-3 font-medium">Date</th><th className="px-3 font-medium">Feature</th><th className="px-3 font-medium">Action</th>
                <th className="px-3 font-medium">Description</th><th className="px-3 font-medium text-right">Credits</th><th className="pl-3 pr-6 font-medium">User</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 && <tr><td colSpan={6} className="px-6 py-12 text-center text-slate-500">No credits used in this period.</td></tr>}
              {rows.map((r, i) => (
                <tr key={`${r.at}-${i}`} className="h-[52px] hover:bg-slate-50">
                  <td className="pl-6 pr-3 whitespace-nowrap"><span className="block text-slate-900">{fmtDate(r.at)}</span><span className="block text-[11.5px] text-slate-500">{new Date(r.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span></td>
                  <td className="px-3"><span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md border border-slate-200 text-[12px] text-slate-700 whitespace-nowrap"><span className="w-2 h-2 rounded-full" style={{ background: colors.get(r.feature) || colorOfCategory(r.feature) }} />{r.feature}</span></td>
                  <td className="px-3 text-slate-700 whitespace-nowrap">{r.action}</td>
                  <td className="px-3 text-slate-600 max-w-[320px] truncate" title={r.description}>{r.description || "—"}</td>
                  <td className={cx("px-3 text-right tabular-nums font-medium", r.credits < 0 ? "text-emerald-600" : "text-slate-900")}>{r.credits < 0 ? `+${fmt(-r.credits)}` : fmt(r.credits)}</td>
                  <td className="pl-3 pr-6 text-slate-700 whitespace-nowrap">{r.user}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between px-6 py-3 border-t border-slate-200 text-[12px] text-slate-500">
          <span>{rows.length.toLocaleString("en-US")} {rows.length === 1 ? "entry" : "entries"}{d.rows.length >= 500 ? " · latest 500 shown" : ""}</span>
          {d.rows.length >= 500 && <span>Download the CSV for the full period.</span>}
        </div>
      </Card>
    </div>
  );
}

function About() {
  const rate = (label: string, cost: string, note?: string) => ({ label, cost, note });
  const paid = [
    rate("Finding people", PEOPLE_RATE_TEXT, "Per company where Harvin finds people, however many it finds there. Nothing is charged when no one is found."),
    rate("Verified email", creditsLabel(CREDIT_RATES.verifiedEmail), "Per email found. Nothing is charged when no email is found."),
    rate("Phone number", creditsLabel(CREDIT_RATES.phone), "Per number found. Nothing is charged when no number is found."),
    rate("Fit scoring", SCORING_RATE_TEXT),
    rate("Look-alike companies", LOOKALIKE_RATE_TEXT),
    rate("Premium filters", "See the table below", "Per company, charged only when a value is found."),
    rate("Signal monitoring", `${creditsLabel(CREDIT_RATES.signalMonitorMonth)} per company per month`),
  ];
  const premium = ACCOUNT_FIELDS.filter((f) => f.premium).map((f) => ({ label: f.label, deep: (DEEP_KEYS as readonly string[]).includes(f.key), cost: premiumPrice(f.key) }))
    .sort((a, b) => Number(a.deep) - Number(b.deep) || a.label.localeCompare(b.label));
  const free = ["Finding companies by industry", "Creating Target Profiles", "Exporting companies and people", "Previewing look-alike companies", `${FREE_PLAN.freeReveals} contact reveals on the Free plan`];
  return (
    <div className="space-y-8">
      <div className="rounded-2xl bg-slate-100 px-8 py-14 text-center">
        <img src={HARVIN_LOGO} alt="Harvin" width={56} height={56} className="mx-auto w-14 h-14" />
        <h2 className="mt-6 text-[34px] leading-tight font-semibold tracking-tight text-slate-900">What are Harvin credits?</h2>
        <p className="mt-3 max-w-[620px] mx-auto text-[15px] leading-relaxed text-slate-600">Credits pay for the work Harvin does for you: finding people and verified contacts, and scoring and researching companies. Finding companies and exporting your lists is free.</p>
      </div>
      <div>
        <h3 className="text-center text-[24px] font-semibold tracking-tight text-slate-900">How it works</h3>
        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-5">
          {[["Find companies for free", "Search by industry for free. Finding people uses 1 credit per company, however many people Harvin finds there."],
            ["Pay for what you use", "Credits are spent only when Harvin returns something: people at a company, a verified email, a phone number, a score or a premium filter value."],
            ["Share credits with your team", "Your plan's credits are shared by your team. Admins can cap how many credits each person uses."]].map(([t, s]) => (
            <div key={t} className="rounded-xl border border-slate-200 bg-white px-6 py-6 text-center">
              <p className="text-[16px] font-semibold text-slate-900">{t}</p>
              <p className="mt-2 text-[13.5px] leading-relaxed text-slate-600">{s}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)] gap-5 items-stretch">
        <Card title="What uses credits" className="flex flex-col">
          <ul className="mt-3 flex-1 flex flex-col divide-y divide-slate-100">
            {paid.map((p) => (
              <li key={p.label} className="flex-1 flex items-center justify-between gap-6 px-6 py-3.5">
                <span className="min-w-0"><span className="block text-[13.5px] font-medium text-slate-900">{p.label}</span>{p.note && <span className="block text-[12.5px] text-slate-500 mt-0.5">{p.note}</span>}</span>
                <span className="shrink-0 text-right text-[13px] font-medium text-slate-800 max-w-[280px]">{p.cost}</span>
              </li>
            ))}
          </ul>
        </Card>
        <div className="flex flex-col gap-5">
          <Card title="Free">
            <ul className="mt-3 px-6 pb-5 space-y-2">
              {free.map((f) => <li key={f} className="flex items-center gap-2.5 text-[13.5px] text-slate-700"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />{f}</li>)}
            </ul>
          </Card>
          <Card title="Credits by plan" className="flex-1 flex flex-col">
            <ul className="mt-3 flex-1 divide-y divide-slate-100">
              {PLAN_TIERS.map((t) => (
                <li key={t.key} className="flex items-center justify-between px-6 py-3 text-[13.5px]">
                  <span className="font-medium text-slate-900">{t.name}</span>
                  <span className="text-slate-700 tabular-nums">{t.credits == null ? "Custom" : t.key === "free" ? `${t.credits.toLocaleString("en-US")} credits` : `${t.credits.toLocaleString("en-US")} / month`}</span>
                </li>
              ))}
            </ul>
            <div className="px-6 pb-5 pt-2"><Link href="/billing?view=plans" className="text-[13px] font-medium text-[var(--select)] hover:underline">Compare plans</Link></div>
          </Card>
        </div>
        <Card title="Premium filters" className="xl:col-span-2" right={<span className="text-[12.5px] text-slate-500">Per company, charged only when a value is found</span>}>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 md:divide-x divide-slate-100 border-t border-slate-100">
            {[["Standard", premium.filter((f) => !f.deep)], ["Advanced", premium.filter((f) => f.deep)]].map(([group, rows]) => {
              const list = rows as typeof premium;
              return (
                <div key={group as string} className="flex flex-col">
                  <div className="flex items-center justify-between px-6 py-2.5 bg-slate-50 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
                    <span>{group as string}</span>
                    <span>{list[0] ? `${creditsLabel(list[0].cost)} each` : ""}</span>
                  </div>
                  <ul className="flex-1 flex flex-col divide-y divide-slate-100">
                    {list.map((f) => (
                      <li key={f.label} className="flex-1 flex items-center justify-between px-6 py-3 text-[13.5px]">
                        <span className="font-medium text-slate-900">{f.label}</span>
                        <span className="tabular-nums text-slate-700">{creditsLabel(f.cost)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <p className="px-6 py-3.5 border-t border-slate-100 text-[12.5px] text-slate-500">Industry, employee size, headquarters and country are free.</p>
        </Card>
      </div>
    </div>
  );
}

function toCsv(rows: Row[]): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  return [["Date", "Feature", "Action", "Description", "Credits", "User"], ...rows.map((r) => [r.at, r.feature, r.action, r.description, r.credits, r.user])].map((l) => l.map(esc).join(",")).join("\n");
}

export default function CreditUsage({ actor, initialTab }: { actor: string; initialTab?: string }) {
  const [tab, setTab] = useState<Tab>(TABS.some(([k]) => k === initialTab) ? (initialTab as Tab) : "overview");
  const [range, setRange] = useState("cycle");
  const [member, setMember] = useState("");
  const [feature, setFeature] = useState("");
  const [data, setData] = useState<Usage | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const q = new URLSearchParams({ actor, range, member, feature });
    let live = true;
    fetch(`/api/enterprise/credit-usage?${q}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!live) return; if (r.ok) { setData(j as Usage); setError(""); } else setError(j.error || "Couldn't load credit usage."); })
      .catch(() => { if (live) setError("Couldn't connect. Try again."); });
    return () => { live = false; };
  }, [actor, range, member, feature]);

  const go = (t: Tab) => { setTab(t); const u = new URL(window.location.href); u.searchParams.set("tab", t); window.history.replaceState(null, "", u); };
  const colors = useColors(data?.features || []);
  const download = () => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([toCsv(data.rows)], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `credit-usage-${range}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-full">
      <div className="px-8 pt-6 pb-10 max-w-[1680px] space-y-5">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-slate-900">Credit usage</h1>
          <div className="flex items-center gap-3">
            {tab !== "about" && <button type="button" onClick={download} disabled={!data} title="Download as CSV" aria-label="Download as CSV" className="grid place-items-center w-10 h-10 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50"><Download size={16} /></button>}
            <HeadCorner />
          </div>
        </div>
        <Underline items={TABS} value={tab} onChange={go} />
        {tab !== "about" && (
          <div className="flex flex-wrap items-center gap-2.5">
            <Dropdown value={range} onChange={setRange} options={RANGE_OPTIONS} ariaLabel="Date range" className="!w-auto min-w-[250px]" prefix={<span className="inline-flex items-center gap-1.5 mr-2 text-slate-500"><CalendarDays size={15} />Date</span>} />
            {data?.head && <Dropdown value={member} onChange={setMember} searchable options={[{ value: "", label: "All team members" }, ...data.members.map((m) => ({ value: m.email, label: m.name }))]} ariaLabel="Team member" className="!w-auto min-w-[230px]" prefix={<Users size={15} className="mr-2 text-slate-500" />} />}
            <Dropdown value={feature} onChange={setFeature} options={[{ value: "", label: "All features" }, ...(data?.features || []).map((f) => ({ value: f, label: f }))]} ariaLabel="Feature" className="!w-auto min-w-[200px]" prefix={<LayoutGrid size={15} className="mr-2 text-slate-500" />} />
          </div>
        )}
        {error && tab !== "about" && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{error}</p>}
        {tab === "about" ? <About /> : !data ? (
          <div className="grid grid-cols-1 xl:grid-cols-[1.6fr_1fr] gap-5" aria-busy><div className="h-[420px] rounded-xl skln" /><div className="h-[420px] rounded-xl skln" /></div>
        ) : tab === "overview" ? <Overview d={data} /> : <Details d={data} colors={colors} />}
      </div>
    </div>
  );
}
