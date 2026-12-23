"use client";

import SelectBox from "@/components/enterprise/select-box";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUp, Ban, Check, Copy, Download, Link2, Loader2, Mail, MoreHorizontal, Plug, Plus, Send, ShoppingCart, Trash2,
  TriangleAlert, Users, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, BarChart, ChartLegend, Donut, Legend, SearchBox, SelectPill, cx } from "@/components/enterprise/head/kit";
import { EnterpriseMailboxes } from "@/components/client/enterprise-mailboxes";
import FloatingMenu from "@/components/floating-menu";

type Health = "Healthy" | "Issues" | "Banned" | "Unassigned";
type Provider = "google" | "microsoft" | "custom";
type Mailbox = {
  id: string; email: string; fromName: string; provider: Provider; domain: string; health: Health; issue: string;
  isPrimary: boolean; verified: boolean; dailyLimit: number; sentToday: number; sent7d: number; replyRate: number;
  owner: string; ownerEmail: string; campaigns: number; lastSync: string | null;
};
type Resp = {
  me: { email: string; name: string }; mailboxes: Mailbox[]; exportRows?: Mailbox[]; total: number; page: number; pages: number; domains: string[];
  stats: { total: number; totalDelta: number; healthy: number; issues: number; banned: number; unassigned: number; providers: Record<Provider, number> };
  activity: Array<{ date: string; sent: number; delivered: number; bounced: number }>;
};

const HEALTH_PILL: Record<Health, string> = {
  Healthy: "bg-emerald-50 text-emerald-600 border-emerald-100",
  Issues: "bg-amber-50 text-amber-600 border-amber-100",
  Banned: "bg-rose-50 text-rose-600 border-rose-100",
  Unassigned: "bg-slate-100 text-slate-500 border-slate-200",
};
const HEALTH_COLOR: Record<Health, string> = { Healthy: "#22C55E", Issues: "#F59E0B", Banned: "#EF4444", Unassigned: "#94A3B8" };
const PROVIDER_LABEL: Record<Provider, string> = { google: "Google", microsoft: "Microsoft", custom: "Custom" };
const PROVIDER_FROM_LABEL: Record<string, Provider> = { Google: "google", Microsoft: "microsoft", Custom: "custom" };
const RANGES = ["Last 7 days", "Last 14 days", "Last 30 days"];
const PER_PAGE = 8;

function ProviderMark({ p }: { p: Provider }) {
  if (p === "google") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#4285F4" d="M2 6.5v11A1.5 1.5 0 0 0 3.5 19H6V9.8L12 14l6-4.2V19h2.5a1.5 1.5 0 0 0 1.5-1.5v-11l-2.4-1.7L12 10 4.4 4.8z" />
        <path fill="#EA4335" d="M6 9.8 12 14l6-4.2V5.5L12 10 6 5.5z" />
        <path fill="#34A853" d="M18 19h2.5a1.5 1.5 0 0 0 1.5-1.5v-11l-4 3.3z" />
        <path fill="#FBBC05" d="M2 6.5v11A1.5 1.5 0 0 0 3.5 19H6V9.8z" />
      </svg>
    );
  }
  if (p === "microsoft") {
    return (
      <span className="grid grid-cols-2 gap-[1.5px] w-3.5 h-3.5 shrink-0">
        <span className="bg-[#F25022]" /><span className="bg-[#7FBA00]" /><span className="bg-[#00A4EF]" /><span className="bg-[#FFB900]" />
      </span>
    );
  }
  return <Link2 size={15} className="text-slate-500" />;
}

function ago(isoStr: string | null): string {
  if (!isoStr) return "";
  const s = Math.max(0, Math.round((Date.now() - new Date(isoStr).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

function Stat({ icon: Icon, iconCls, label, value, sub, active, onClick }: {
  icon: LucideIcon; iconCls: string; label: string; value: number; sub: ReactNode; active?: boolean; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick}
      className={cx("@container w-full min-w-0 text-left bg-white rounded-2xl border px-4 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors",
        active ? "border-[var(--select-border)] ring-2 ring-[var(--select-border)]" : "border-slate-200/80 hover:border-slate-300")}>
      <div className="flex items-center gap-4">
        <span className={cx("hidden @min-[180px]:grid w-14 h-14 rounded-2xl place-items-center shrink-0", iconCls)}><Icon size={26} strokeWidth={1.7} /></span>
        <div className="min-w-0">
          <p className="text-[13px] text-slate-600 truncate">{label}</p>
          <p className="text-[24px] leading-tight font-bold text-slate-900 tabular-nums">{value}</p>
          <div className="text-[12.5px] text-slate-500 truncate">{sub}</div>
        </div>
      </div>
    </button>
  );
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-slate-900/40" onClick={onClose} />
      <div className={cx("fixed z-[81] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-2rem)] max-h-[85vh] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-slate-200", wide ? "max-w-3xl" : "max-w-md")}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </>
  );
}

function DailyBar({ m }: { m: Mailbox }) {
  if (!m.dailyLimit) return <span className="text-slate-400 text-[12.5px]">Not in a campaign</span>;
  const pct = Math.min(100, (m.sentToday / m.dailyLimit) * 100);
  const color = m.health === "Issues" ? "#F59E0B" : m.health === "Banned" ? "#EF4444" : "#22C55E";
  return (
    <div className="w-28">
      <p className="text-[12.5px] text-slate-700 tabular-nums">{m.sentToday} / {m.dailyLimit}</p>
      <div className="h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} /></div>
    </div>
  );
}

export default function SdrMailboxes() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("All statuses");
  const [provider, setProvider] = useState("All providers");
  const [owner, setOwner] = useState("All SDRs");
  const [domain, setDomain] = useState("All domains");
  const [range, setRange] = useState(RANGES[0]);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState("");
  const [confirmRemove, setConfirmRemove] = useState("");
  const [manage, setManage] = useState(false);
  const [buy, setBuy] = useState(false);
  const [buyCount, setBuyCount] = useState(3);
  const [buyProvider, setBuyProvider] = useState("Any");
  const [buyNote, setBuyNote] = useState("");
  const [buyState, setBuyState] = useState<"idle" | "busy" | "done">("idle");
  const [buyErr, setBuyErr] = useState("");
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = useCallback((text: string, bad?: boolean) => {
    setToast({ text, bad });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { setQ(search.trim()); setPage(1); }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const params = useCallback((extra: Record<string, string> = {}) => {
    const qs = new URLSearchParams({ actor, page: String(page), limit: String(PER_PAGE), days: String(range === RANGES[2] ? 30 : range === RANGES[1] ? 14 : 7), ...extra });
    if (status !== "All statuses") qs.set("status", status);
    if (provider !== "All providers") qs.set("provider", PROVIDER_FROM_LABEL[provider] || "");
    if (domain !== "All domains") qs.set("domain", domain);
    if (owner !== "All SDRs") qs.set("owner", owner);
    if (q) qs.set("q", q);
    return qs;
  }, [actor, page, range, status, provider, domain, owner, q]);

  const load = useCallback(async () => {
    if (!actor) return;
    try {
      const r = await fetch(`/api/sdr/mailboxes?${params()}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error || "Couldn't load mailboxes. Try again."); return; }
      setData(j as Resp); setError("");
    } catch { setError("Couldn't load mailboxes. Check your connection and try again."); }
  }, [actor, params]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setSelected(new Set()); }, [status, provider, domain, owner, q, page]);

  const stats = data?.stats;
  const total = stats?.total || 0;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const rows = data?.mailboxes || [];
  const healthCount: Record<Health, number> = { Healthy: stats?.healthy || 0, Issues: stats?.issues || 0, Banned: stats?.banned || 0, Unassigned: stats?.unassigned || 0 };
  const prov = stats?.providers || { google: 0, microsoft: 0, custom: 0 };
  const activity = data?.activity || [];
  const every = activity.length > 14 ? 5 : activity.length > 7 ? 2 : 1;
  const labels = activity.map((a, i) => (i % every === 0 || i === activity.length - 1 ? new Date(`${a.date}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""));
  const hasActivity = activity.some((a) => a.sent > 0);
  const pickStatus = (h: Health) => { setStatus((s) => (s === h ? "All statuses" : h)); setPage(1); };

  async function exportCsv(only?: Set<string>) {
    try {
      const r = await fetch(`/api/sdr/mailboxes?${params({ export: "1", page: "1" })}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { say(j.error || "Couldn't export mailboxes. Try again.", true); return; }
      const list: Mailbox[] = (j.exportRows || []).filter((m: Mailbox) => !only || only.has(m.id));
      const head = ["Mailbox", "Provider", "Domain", "Health", "Issue", "Sent today", "Daily limit", "Sent (7D)", "Reply rate", "Owner", "Campaigns", "Last sync"];
      const body = list.map((m) => [m.email, PROVIDER_LABEL[m.provider], m.domain, m.health, m.issue, m.sentToday, m.dailyLimit, m.sent7d, `${m.replyRate}%`, m.owner, m.campaigns, m.lastSync || ""]);
      const csv = [head, ...body].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url; a.download = "mailboxes.csv"; a.click();
      URL.revokeObjectURL(url);
    } catch { say("Couldn't export mailboxes. Try again.", true); }
  }

  async function remove(m: Mailbox) {
    setMenu(""); setConfirmRemove("");
    try {
      const r = await fetch(`/api/enterprise/mailboxes?actor=${encodeURIComponent(actor)}&id=${encodeURIComponent(m.id)}`, { method: "DELETE" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say(j.error || "Couldn't remove the mailbox. Try again.", true); return; }
      say(`${m.email} removed`);
      void load();
    } catch { say("Network error. The mailbox wasn't removed.", true); }
  }

  async function removeSelected() {
    const list = rows.filter((m) => selected.has(m.id) && !m.isPrimary);
    let failed = 0;
    for (const m of list) {
      const r = await fetch(`/api/enterprise/mailboxes?actor=${encodeURIComponent(actor)}&id=${encodeURIComponent(m.id)}`, { method: "DELETE" }).catch(() => null);
      if (!r || !r.ok) failed += 1;
    }
    setSelected(new Set());
    say(failed ? `${failed} mailbox${failed === 1 ? "" : "es"} couldn't be removed` : `${list.length} mailbox${list.length === 1 ? "" : "es"} removed`, failed > 0);
    void load();
  }

  async function copy(text: string) {
    setMenu("");
    try { await navigator.clipboard.writeText(text); say("Address copied"); } catch { say("Couldn't copy the address", true); }
  }

  async function requestMailboxes() {
    setBuyState("busy"); setBuyErr("");
    try {
      const r = await fetch("/api/sdr/mailboxes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, action: "request", count: buyCount, provider: buyProvider, note: buyNote }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setBuyErr(j.error || "Couldn't send the request. Try again."); setBuyState("idle"); return; }
      setBuyState("done");
    } catch { setBuyErr("Network error. Your request wasn't sent."); setBuyState("idle"); }
  }

  const removable = rows.filter((m) => selected.has(m.id) && !m.isPrimary).length;

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex items-start justify-between gap-4 flex-wrap mb-5">
        <div className="flex items-center gap-4 min-w-0">
          <span className="w-14 h-14 rounded-2xl bg-orange-50 border border-orange-100 text-[#8B2E3A] grid place-items-center shrink-0"><Mail size={27} strokeWidth={1.8} /></span>
          <div className="min-w-0">
            <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">Mailboxes</h1>
            <p className="text-[15px] text-slate-500 mt-0.5">Connect sending mailboxes and monitor health and deliverability.</p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button type="button" onClick={() => setManage(true)} className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#8B2E3A] text-white text-[14px] font-semibold hover:bg-[#70232E] shadow-sm">
            <Plus size={17} />Add mailbox
          </button>
          <button type="button" onClick={() => { setBuyState("idle"); setBuyErr(""); setBuy(true); }}
            className="inline-flex items-center gap-2 h-11 px-5 rounded-xl border border-[#8B2E3A] bg-white text-[#8B2E3A] text-[14px] font-semibold hover:bg-[#FAEFF1]">
            <ShoppingCart size={17} />Buy mailboxes
          </button>
        </div>
      </div>

      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{error}</div>}

      <div className="grid grid-cols-2 @min-[820px]:grid-cols-3 @min-[1100px]:grid-cols-5 gap-4 mb-5">
        <Stat icon={Mail} iconCls="bg-orange-50 text-[#8B2E3A]" label="Total mailboxes" value={total} active={status === "All statuses" && !q && domain === "All domains" && provider === "All providers"}
          onClick={() => { setStatus("All statuses"); setProvider("All providers"); setDomain("All domains"); setSearch(""); setQ(""); setPage(1); }}
          sub={stats && stats.totalDelta !== 0
            ? <span className={cx("inline-flex items-center gap-1 font-semibold", stats.totalDelta > 0 ? "text-emerald-600" : "text-rose-600")}><ArrowUp size={12} className={stats.totalDelta < 0 ? "rotate-180" : ""} />{Math.abs(stats.totalDelta)}% from last week</span>
            : "Connected to your account"} />
        <Stat icon={Send} iconCls="bg-emerald-50 text-emerald-500" label="Healthy" value={healthCount.Healthy} sub={`${pct(healthCount.Healthy)}% of total`} active={status === "Healthy"} onClick={() => pickStatus("Healthy")} />
        <Stat icon={TriangleAlert} iconCls="bg-orange-50 text-orange-500" label="Issues" value={healthCount.Issues} sub={`${pct(healthCount.Issues)}% of total`} active={status === "Issues"} onClick={() => pickStatus("Issues")} />
        <Stat icon={Ban} iconCls="bg-rose-50 text-rose-500" label="Banned" value={healthCount.Banned} sub={`${pct(healthCount.Banned)}% of total`} active={status === "Banned"} onClick={() => pickStatus("Banned")} />
        <Stat icon={Users} iconCls="bg-blue-50 text-blue-500" label="Unassigned" value={healthCount.Unassigned} sub={`${pct(healthCount.Unassigned)}% of total`} active={status === "Unassigned"} onClick={() => pickStatus("Unassigned")} />
      </div>

      <div className="grid grid-cols-1 @min-[820px]:grid-cols-2 @min-[1100px]:grid-cols-3 gap-5 mb-5">
        <section className="@container bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 min-w-0">
          <h3 className="text-[16px] font-bold text-slate-900">Mailbox health</h3>
          <p className="text-[13px] text-slate-500 mt-0.5">Health distribution across all mailboxes.</p>
          <div className="flex flex-col @min-[380px]:flex-row items-center gap-6 mt-4">
            <Donut size={160} thickness={22} center={total} sub="Mailboxes" segments={(Object.keys(HEALTH_COLOR) as Health[]).map((h) => ({ value: healthCount[h], color: HEALTH_COLOR[h] }))} />
            <div className="flex-1 w-full min-w-0">
              <Legend items={(Object.keys(HEALTH_COLOR) as Health[]).map((h) => ({ label: h, color: HEALTH_COLOR[h], value: `${healthCount[h]} (${pct(healthCount[h])}%)` }))} />
            </div>
          </div>
        </section>
        <section className="@container bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 min-w-0">
          <h3 className="text-[16px] font-bold text-slate-900">Provider mix</h3>
          <p className="text-[13px] text-slate-500 mt-0.5">Mailboxes by email provider.</p>
          <div className="flex flex-col @min-[380px]:flex-row items-center gap-6 mt-4">
            <Donut size={160} thickness={22} center={total} sub="Mailboxes" segments={[
              { value: prov.google, color: "#EF4444" }, { value: prov.microsoft, color: "#3B82F6" }, { value: prov.custom, color: "#A855F7" },
            ]} />
            <div className="flex-1 w-full min-w-0">
              <Legend items={[
                { label: "Google", color: "#EF4444", value: `${prov.google} (${pct(prov.google)}%)` },
                { label: "Microsoft", color: "#3B82F6", value: `${prov.microsoft} (${pct(prov.microsoft)}%)` },
                { label: "Other", color: "#A855F7", value: `${prov.custom} (${pct(prov.custom)}%)` },
              ]} />
            </div>
          </div>
        </section>
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-5 min-w-0 @min-[820px]:col-span-2 @min-[1250px]:col-span-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[16px] font-bold text-slate-900">Sending activity</h3>
              <p className="text-[13px] text-slate-500 mt-0.5">Total emails sent from your mailboxes.</p>
            </div>
            <SelectPill value={range} options={RANGES} onChange={setRange} width={136} />
          </div>
          <div className="flex justify-end mt-2 mb-1">
            <ChartLegend items={[{ label: "Sent", color: "#F97316" }, { label: "Delivered", color: "#22C55E" }, { label: "Bounced", color: "#EF4444" }]} />
          </div>
          {hasActivity ? (
            <BarChart labels={labels} valueLabels={false} height={200}
              series={[
                { name: "Sent", color: "#F97316", values: activity.map((d) => d.sent) },
                { name: "Delivered", color: "#22C55E", values: activity.map((d) => d.delivered) },
                { name: "Bounced", color: "#EF4444", values: activity.map((d) => d.bounced) },
              ]} />
          ) : (
            <div className="h-[200px] grid place-items-center text-center rounded-xl bg-slate-50/70 border border-dashed border-slate-200">
              <div>
                <p className="text-[13.5px] font-semibold text-slate-700">No emails sent in this period</p>
                <p className="text-[12.5px] text-slate-500 mt-1">Activity appears once your mailboxes send from a campaign.</p>
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="@container bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-w-0">
        <div className="flex items-center gap-2.5 flex-wrap px-5 pt-5 pb-3">
          <SearchBox placeholder="Search by email, domain or owner..." value={search} onChange={setSearch} className="flex-1 min-w-[240px]" />
          <SelectPill value={status} options={["All statuses", "Healthy", "Issues", "Banned", "Unassigned"]} onChange={(v) => { setStatus(v); setPage(1); }} width={140} />
          <SelectPill value={provider} options={["All providers", "Google", "Microsoft", "Custom"]} onChange={(v) => { setProvider(v); setPage(1); }} width={140} />
          <SelectPill value={owner} options={["All SDRs", ...(data ? [data.me.name] : [])]} onChange={(v) => { setOwner(v); setPage(1); }} width={140} />
          <SelectPill value={domain} options={["All domains", ...(data?.domains || [])]} onChange={(v) => { setDomain(v); setPage(1); }} width={150} />
          <button type="button" onClick={() => void exportCsv()} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 @min-[1250px]:ml-auto">
            <Download size={15} />Export
          </button>
        </div>

        {selected.size > 0 && (
          <div className="mx-5 mb-3 flex items-center gap-3 flex-wrap rounded-xl bg-slate-900 text-white px-4 py-2.5">
            <span className="text-[13px] font-semibold">{selected.size} selected</span>
            <button type="button" onClick={() => void exportCsv(selected)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-[12.5px] font-semibold"><Download size={14} />Export selected</button>
            {removable > 0 && (
              <button type="button" onClick={() => void removeSelected()} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 hover:bg-rose-500 text-[12.5px] font-semibold"><Trash2 size={14} />Remove {removable}</button>
            )}
            <button type="button" onClick={() => setSelected(new Set())} className="ml-auto text-[12.5px] text-white/70 hover:text-white">Clear selection</button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-[13px] min-w-[1100px]">
            <thead>
              <tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 border-y border-slate-200 bg-slate-50/50">
                <th className="pl-5 pr-2 py-3 w-10"><SelectBox noun="mailboxes" rows={rows} total={rows.length} all={rows} isPicked={(r) => selected.has(r.id)} count={selected.size}
                    onPick={(list, replace) => setSelected((m) => { const n = new Set(replace ? [] : m); for (const r of list) n.add(r.id); return n; })} onClear={() => setSelected(new Set())} /></th>
                <th className="px-3 py-3">Mailbox</th><th className="px-3 py-3">Provider</th><th className="px-3 py-3">Domain</th>
                <th className="px-3 py-3">Health</th><th className="px-3 py-3">Daily limit</th><th className="px-3 py-3">Sent (7d)</th>
                <th className="px-3 py-3">Reply rate</th><th className="px-3 py-3">Owner</th><th className="px-3 py-3 text-center">Campaigns</th>
                <th className="px-3 py-3">Last sync</th><th className="px-3 pr-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!data && !error && Array.from({ length: 4 }).map((_, i) => (
                <tr key={i}><td colSpan={12} className="px-5 py-4"><div className="h-6 rounded-lg bg-slate-100 animate-pulse" /></td></tr>
              ))}
              {data && rows.length === 0 && (
                <tr><td colSpan={12} className="px-5 py-12 text-center">
                  <p className="text-[14px] font-semibold text-slate-800">{total === 0 ? "No mailboxes connected yet" : "No mailboxes match your filters"}</p>
                  {total === 0
                    ? <button type="button" onClick={() => setManage(true)} className="mt-3 inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#8B2E3A] text-white text-[13px] font-semibold"><Plus size={15} />Add mailbox</button>
                    : <button type="button" onClick={() => { setStatus("All statuses"); setProvider("All providers"); setOwner("All SDRs"); setDomain("All domains"); setSearch(""); setQ(""); }} className="mt-2 text-[13px] font-semibold text-[#8B2E3A] hover:underline">Clear filters</button>}
                </td></tr>
              )}
              {rows.map((m) => (
                <tr key={m.id} className={cx("hover:bg-slate-50/60", selected.has(m.id) && "bg-orange-50/40")}>
                  <td className="pl-5 pr-2 py-3"><input type="checkbox" className="w-4 h-4 accent-[var(--select)]" checked={selected.has(m.id)}
                    onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; })} /></td>
                  <td className="px-3 py-3">
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={m.fromName || m.owner || m.email} size={30} />
                      <span className="min-w-0">
                        <span className="block text-slate-800 truncate max-w-[220px]">{m.email}</span>
                        {m.isPrimary && <span className="block text-[11px] text-slate-400">Login address</span>}
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-3"><span className="inline-flex items-center gap-2 whitespace-nowrap"><ProviderMark p={m.provider} />{PROVIDER_LABEL[m.provider]}</span></td>
                  <td className="px-3 py-3 text-slate-600">{m.domain}</td>
                  <td className="px-3 py-3">
                    <span title={m.issue || (m.health === "Unassigned" ? "Not used in any campaign yet" : "")}
                      className={cx("inline-flex items-center px-2.5 h-7 rounded-lg border text-[12.5px] font-semibold whitespace-nowrap", HEALTH_PILL[m.health])}>{m.health}</span>
                  </td>
                  <td className="px-3 py-3"><DailyBar m={m} /></td>
                  <td className="px-3 py-3 tabular-nums">{m.sent7d}</td>
                  <td className="px-3 py-3 tabular-nums">{m.replyRate.toFixed(1)}%</td>
                  <td className="px-3 py-3"><span className="inline-flex items-center gap-2 whitespace-nowrap"><Avatar name={m.owner} size={26} />{m.owner}</span></td>
                  <td className="px-3 py-3 tabular-nums text-center">{m.campaigns}</td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {m.lastSync
                      ? <span className="inline-flex items-center gap-1.5"><span className={cx("w-2 h-2 rounded-full", m.health === "Healthy" ? "bg-emerald-500" : m.health === "Banned" ? "bg-rose-500" : "bg-amber-400")} />{ago(m.lastSync)}</span>
                      : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="px-3 pr-5 py-3 text-right relative">
                    <button type="button" aria-label="Mailbox actions" onClick={() => { setMenu(menu === m.id ? "" : m.id); setConfirmRemove(""); }} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"><MoreHorizontal size={17} /></button>
                    {menu === m.id && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setMenu("")} />
                        <FloatingMenu onClose={() => setMenu("")} className="z-40 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
                          {confirmRemove === m.id ? (
                            <div className="px-3.5 py-2.5">
                              <p className="text-[12.5px] text-slate-700 mb-2">Remove {m.email}?</p>
                              <div className="flex gap-2">
                                <button type="button" onClick={() => void remove(m)} className="flex-1 h-8 rounded-lg bg-rose-600 text-white text-[12.5px] font-semibold hover:bg-rose-700">Remove</button>
                                <button type="button" onClick={() => setConfirmRemove("")} className="flex-1 h-8 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700">Cancel</button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <button type="button" onClick={() => { setMenu(""); setManage(true); }} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50"><Plug size={14} />Manage connection</button>
                              <button type="button" onClick={() => void copy(m.email)} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50"><Copy size={14} />Copy address</button>
                              <button type="button" onClick={() => { setMenu(""); setDomain(m.domain); setPage(1); }} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50"><Link2 size={14} />Show this domain</button>
                              {!m.isPrimary && <button type="button" onClick={() => setConfirmRemove(m.id)} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] text-rose-600 hover:bg-rose-50"><Trash2 size={14} />Remove</button>}
                            </>
                          )}
                        </FloatingMenu>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap px-5 py-4">
          <span className="text-[13px] text-slate-500">
            {(data?.total || 0) === 0 ? "No mailboxes" : `Showing ${(page - 1) * PER_PAGE + 1}–${Math.min(page * PER_PAGE, data!.total)} of ${data!.total} mailbox${data!.total === 1 ? "" : "es"}`}
          </span>
          <div className="flex items-center gap-1.5">
            <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-40">‹</button>
            {Array.from({ length: data?.pages || 1 }, (_, i) => i + 1).slice(Math.max(0, Math.min(page - 3, (data?.pages || 1) - 5)), Math.max(0, Math.min(page - 3, (data?.pages || 1) - 5)) + 5).map((n) => (
              <button key={n} type="button" onClick={() => setPage(n)}
                className={cx("w-9 h-9 rounded-lg text-[13px] font-semibold", n === page ? "border border-[var(--select-border)] text-[var(--select)] bg-[var(--select-soft)]" : "text-slate-600 hover:bg-slate-50")}>{n}</button>
            ))}
            <button type="button" disabled={page >= (data?.pages || 1)} onClick={() => setPage((p) => Math.min(data?.pages || 1, p + 1))} className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-40">›</button>
          </div>
        </div>
      </section>

      {manage && (
        <Modal title="Add and manage mailboxes" onClose={() => { setManage(false); void load(); }} wide>
          <EnterpriseMailboxes actorEmail={actor} />
        </Modal>
      )}

      {buy && (
        <Modal title="Buy mailboxes" onClose={() => setBuy(false)}>
          {buyState === "done" ? (
            <div className="text-center py-2">
              <span className="mx-auto w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 grid place-items-center mb-3"><Check size={24} /></span>
              <p className="text-[15px] font-bold text-slate-900">Request sent</p>
              <p className="text-[13.5px] text-slate-600 mt-1.5">Your head of sales has a task to set up {buyCount} mailbox{buyCount === 1 ? "" : "es"} for you. New mailboxes are warmed up before they appear here.</p>
              <button type="button" onClick={() => setBuy(false)} className="mt-5 h-10 px-5 rounded-xl bg-slate-900 text-white text-[13.5px] font-semibold">Done</button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-[13.5px] text-slate-600 leading-relaxed">Your workspace admin purchases and warms up mailboxes. Send a request and your head of sales will set them up for you.</p>
              <label className="block text-[13px] font-semibold text-slate-700">How many mailboxes?
                <input type="number" min={1} max={100} value={buyCount} onChange={(e) => setBuyCount(Math.min(100, Math.max(1, Number(e.target.value) || 1)))}
                  className="mt-1.5 w-full h-10 px-3 rounded-xl border border-slate-200 text-[14px] focus:outline-none focus:border-[#8B2E3A]" />
              </label>
              <div>
                <p className="text-[13px] font-semibold text-slate-700 mb-1.5">Provider</p>
                <div className="grid grid-cols-3 gap-2">
                  {["Any", "Google", "Microsoft"].map((p) => (
                    <button key={p} type="button" onClick={() => setBuyProvider(p)}
                      className={cx("h-9 rounded-lg border text-[13px] font-semibold", buyProvider === p ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{p}</button>
                  ))}
                </div>
              </div>
              <label className="block text-[13px] font-semibold text-slate-700">Note (optional)
                <textarea value={buyNote} onChange={(e) => setBuyNote(e.target.value)} rows={2} placeholder="e.g. For the new EMEA campaign"
                  className="mt-1.5 w-full px-3 py-2 rounded-xl border border-slate-200 text-[13.5px] resize-none focus:outline-none focus:border-[#8B2E3A]" />
              </label>
              {buyErr && <p className="text-[12.5px] text-rose-600">{buyErr}</p>}
              <button type="button" onClick={() => void requestMailboxes()} disabled={buyState === "busy"}
                className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-[#8B2E3A] text-white text-[14px] font-semibold hover:bg-[#70232E] disabled:opacity-60">
                {buyState === "busy" ? <Loader2 size={16} className="animate-spin" /> : <ShoppingCart size={16} />}Request mailboxes
              </button>
            </div>
          )}
        </Modal>
      )}

      {toast && (
        <div className={cx("fixed z-[90] bottom-6 right-6 flex items-center gap-2.5 rounded-xl px-4 py-3 text-[13.5px] font-medium shadow-lg", toast.bad ? "bg-rose-600 text-white" : "bg-slate-900 text-white")}>
          {toast.bad ? <X size={15} /> : <Check size={15} />}{toast.text}
        </div>
      )}
    </div>
  );
}
