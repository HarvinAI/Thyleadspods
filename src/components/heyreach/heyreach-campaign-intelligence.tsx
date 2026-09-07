"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, X, Users, UserCheck, MessageSquare, ThumbsUp, BarChart3, GitBranch, Inbox, Gauge, Send, ListChecks, Search, Download, ChevronLeft, ChevronRight, AlertCircle, ExternalLink } from "lucide-react";

type Intel = {
  configured: boolean;
  campaign?: { id: number; name: string; status: string; creationTime: string | null; startedAt: string | null; listName: string; totalUsers: number; finished: number; inProgress: number; failed: number };
  kpis?: { connectionsSent: number; connectionsAccepted: number; messageReplies: number; inmailReplies: number; interestedLeads: number; acceptanceRate: number; replyRate: number; inmailReplyRate: number };
  funnel?: { sent: number; accepted: number; messaged: number; replied: number; interested: number };
  series?: Array<{ date: string; connectionsSent: number; connectionsAccepted: number; replies: number }>;
  senders?: Array<{ id: number; name: string; authIsValid: boolean | null; active: boolean | null; activeCampaigns: number | null }>;
  steps?: Array<{ type: string; message: string; subject: string; delayDays: number }>;
  conversations?: Array<Record<string, unknown>>;
  conversationsTotal?: number;
  days?: number;
};

type Tab = "performance" | "analytics" | "sequence" | "leads" | "conversations";
const TABS: Array<{ key: Tab; label: string; icon: typeof Gauge }> = [
  { key: "performance", label: "Performance", icon: Gauge },
  { key: "analytics", label: "Analytics", icon: BarChart3 },
  { key: "sequence", label: "Sequence", icon: GitBranch },
  { key: "leads", label: "Lead Analytics", icon: ListChecks },
  { key: "conversations", label: "Conversations", icon: Inbox },
];

const fmt = (n: number) => (n || 0).toLocaleString();
function relTime(iso: string | null): string {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60); if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.floor(m / 60); if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24); if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  const mo = Math.floor(d / 30); if (mo < 12) return `${mo} month${mo === 1 ? "" : "s"} ago`;
  return `${Math.floor(mo / 12)} year${Math.floor(mo / 12) === 1 ? "" : "s"} ago`;
}
function str(o: Record<string, unknown> | undefined, keys: string[]): string {
  if (!o) return "";
  for (const k of keys) { const v = o[k]; if (typeof v === "string" && v.trim()) return v.trim(); if (typeof v === "number") return String(v); }
  return "";
}
function fmtDate(s: string | null): string {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function HeyReachCampaignIntelligence({ projectId, actorEmail, campaignId, campaignName, onClose, layout = "drawer" }: { projectId: string; actorEmail: string; campaignId: number; campaignName: string; onClose: () => void; layout?: "page" | "drawer" }) {
  const [tab, setTab] = useState<Tab>("performance");
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Intel | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let off = false;
    setLoading(true);
    (async () => {
      try {
        const r = await fetch(`/api/heyreach/campaign/${campaignId}/intelligence?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}&days=${days}`, { cache: "no-store" });
        const j = (await r.json()) as Intel;
        if (!off) setData(j);
      } catch { /* keep last */ } finally { if (!off) setLoading(false); }
    })();
    return () => { off = true; };
  }, [projectId, actorEmail, campaignId, days]);

  const c = data?.campaign;
  const status = (c?.status || "").toUpperCase();

  const isPage = layout === "page";

  const header = (
    <header className={`${isPage ? "" : "sticky top-0 z-10"} bg-white border-b border-slate-200 px-6 py-4 flex items-start justify-between gap-3`}>
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#C94C1E] flex items-center gap-1.5">
          {isPage && (
            <button onClick={onClose} className="inline-flex items-center gap-1 text-slate-500 hover:text-[#C94C1E] mr-1"><ChevronLeft size={13} /> Back</button>
          )}
          <Users size={12} /> LinkedIn Campaign Intelligence
        </p>
        <h2 className="text-[18px] font-bold text-slate-900 truncate mt-0.5">{c?.name || campaignName}</h2>
        <p className="text-[11.5px] text-slate-500 mt-0.5">
          {status && <span className="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-600 mr-2">{status}</span>}
          {c?.listName ? `${c.listName} · ` : ""}Created {fmtDate(c?.creationTime || null)}
        </p>
      </div>
      {!isPage && <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 shrink-0"><X size={18} /></button>}
    </header>
  );

  const tabsBar = (
    <div className="bg-white border-b border-slate-200 px-4 flex items-center gap-1">
      {TABS.map((t) => {
        const Icon = t.icon;
        const on = tab === t.key;
        return (
          <button key={t.key} onClick={() => setTab(t.key)} className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[12.5px] font-semibold border-b-2 transition-colors ${on ? "border-[#C94C1E] text-[#C94C1E]" : "border-transparent text-slate-500 hover:text-slate-700"}`}>
            <Icon size={13} /> {t.label}
          </button>
        );
      })}
    </div>
  );

  const body = (
    <div className="p-6">
      {loading && !data ? (
        <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
      ) : !data?.configured ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-[12.5px] text-amber-800">LinkedIn isn&apos;t configured, so there&apos;s nothing to show yet.</div>
      ) : tab === "performance" ? (
        <PerformanceTab data={data} />
      ) : tab === "analytics" ? (
        <AnalyticsTab data={data} days={days} setDays={setDays} loading={loading} />
      ) : tab === "sequence" ? (
        <SequenceTab data={data} />
      ) : tab === "leads" ? (
        <LeadAnalyticsTab projectId={projectId} actorEmail={actorEmail} campaignId={campaignId} />
      ) : (
        <ConversationsTab data={data} />
      )}
    </div>
  );

  if (isPage) {
    // Full-page (route) — full width, no client sections sidebar, like the email
    // Campaign Intelligence page.
    return (
      <div className="bg-[#F8F8F7] min-h-screen">
        {header}
        {tabsBar}
        {body}
      </div>
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-50 inset-y-0 right-0 w-full max-w-6xl bg-[#F8F8F7] shadow-2xl flex flex-col overflow-y-auto">
        {header}
        {tabsBar}
        {body}
      </div>
    </>
  );
}

function Card({ label, value, icon: Icon, accent }: { label: string; value: number; icon: typeof Users; accent: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
        <span className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ background: `${accent}14`, color: accent }}><Icon size={13} /></span>
      </div>
      <p className="text-[26px] font-extrabold text-slate-900 tabular-nums leading-none mt-2.5">{fmt(value)}</p>
    </div>
  );
}

function RateBar({ label, sub, value, color }: { label: string; sub: string; value: number; color: string }) {
  return (
    <div className="mb-3.5 last:mb-0">
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-[12px] font-semibold text-slate-700">{label} <span className="text-[10.5px] font-normal text-slate-400">{sub}</span></span>
        <span className="text-[15px] font-extrabold tabular-nums" style={{ color }}>{(value || 0).toFixed(1)}%</span>
      </div>
      <div className="h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(100, value || 0)}%`, background: color }} /></div>
    </div>
  );
}

function IntelRow({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between text-[12.5px]"><span className="text-slate-500">{label}</span><span className="font-bold text-slate-900 tabular-nums">{value}</span></div>;
}
function IntelCheck({ ok, label }: { ok: boolean; label: string }) {
  return <div className="flex items-center gap-2 text-[12px]"><UserCheck size={14} className={ok ? "text-emerald-500" : "text-slate-300"} /><span className={ok ? "text-slate-700" : "text-slate-400"}>{label}</span></div>;
}

// Mirrors the email campaign Performance tab exactly: completion + lead breakdown,
// Reach & outcomes, sending efficiency, then a sender-accounts table.
function PerformanceTab({ data }: { data: Intel }) {
  const k = data.kpis;
  const c = data.campaign;
  const total = c?.totalUsers ?? 0;
  const contacted = k?.connectionsSent ?? 0;
  const isDone = (c?.status || "").toUpperCase().includes("COMPLETE") || (c?.status || "").toUpperCase().includes("FINISH");
  const completion = isDone ? 100 : (total ? Math.min(100, Math.round(((c?.finished ?? 0) / total) * 100)) : 0);
  const replies = (k?.messageReplies ?? 0) + (k?.inmailReplies ?? 0);
  const pct = (n: number, d: number) => (d ? `${((n / d) * 100).toFixed(1)}%` : "—");
  const senders = data.senders || [];
  const badAuth = senders.filter((s) => s.authIsValid === false).length;
  const efficiency = senders.length ? Math.max(0, Math.round(10 - (badAuth / senders.length) * 10)) : 10;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Completion + lead breakdown */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-[26px] font-extrabold text-slate-900">{completion}%<span className="text-[13px] font-medium text-slate-500"> of Campaign Completed</span></div>
          <div className="mt-2 h-2.5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full bg-emerald-400 rounded-full" style={{ width: `${completion}%` }} /></div>
          <div className="mt-4 space-y-2.5">
            <IntelRow label="Total No. of Leads" value={total.toLocaleString()} />
            <IntelRow label="Connections Sent" value={contacted.toLocaleString()} />
            <IntelRow label="Accepted" value={(k?.connectionsAccepted ?? 0).toLocaleString()} />
            <IntelRow label="Replied" value={replies.toLocaleString()} />
            <IntelRow label="Interested" value={(k?.interestedLeads ?? 0).toLocaleString()} />
            <IntelRow label="In Progress" value={(c?.inProgress ?? 0).toLocaleString()} />
          </div>
        </div>
        {/* Reach & outcomes */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-3">Reach &amp; outcomes</h3>
          <div className="space-y-2.5">
            <IntelRow label="Acceptance Rate" value={pct(k?.connectionsAccepted ?? 0, k?.connectionsSent ?? 0)} />
            <IntelRow label="Reply Rate" value={pct(replies, k?.connectionsAccepted ?? 0)} />
            <IntelRow label="InMail Reply Rate" value={`${(k?.inmailReplyRate ?? 0).toFixed(1)}%`} />
            <IntelRow label="Finished" value={(c?.finished ?? 0).toLocaleString()} />
            <IntelRow label="Failed" value={(c?.failed ?? 0).toLocaleString()} />
          </div>
        </div>
        {/* Sending efficiency */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-baseline gap-1"><span className="text-[26px] font-extrabold text-emerald-600">{efficiency}</span><span className="text-[13px] text-slate-500">/10 sending efficiency</span></div>
          <div className="mt-3 space-y-2">
            <IntelCheck ok={badAuth === 0} label="No disconnected sender accounts" />
            <IntelCheck ok={senders.length > 0} label={`${senders.length} sender account${senders.length === 1 ? "" : "s"} active`} />
            <IntelCheck ok={(c?.failed ?? 0) === 0} label="No failed leads" />
          </div>
        </div>
      </div>

      {/* Sender accounts */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 text-sm font-bold text-slate-900">Sender Accounts {senders.length > 0 && <span className="text-slate-400 font-normal">({senders.length})</span>}</div>
        {senders.length === 0 ? (
          <div className="px-4 py-8 text-center text-[13px] text-slate-400">No sender accounts resolved for this campaign.</div>
        ) : (
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-[12.5px]">
              <thead className="text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky top-0 bg-slate-50"><tr>
                <th className="text-left px-4 py-2">Sender</th><th className="text-left px-4 py-2 w-40">Active Campaigns</th><th className="text-center px-4 py-2 w-32">Status</th>
              </tr></thead>
              <tbody>
                {senders.map((s, i) => (
                  <tr key={String(s.id) + i} className="border-b border-slate-50 hover:bg-slate-50/60">
                    <td className="px-4 py-2"><div className="font-semibold text-slate-800 truncate max-w-[260px]">{s.name}</div></td>
                    <td className="px-4 py-2 text-slate-600 tabular-nums">{s.activeCampaigns ?? "—"}</td>
                    <td className="px-4 py-2 text-center">{s.authIsValid === false ? <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700">Auth invalid</span> : <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">Connected</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function AnalyticsTab({ data, days, setDays, loading }: { data: Intel; days: number; setDays: (d: number) => void; loading: boolean }) {
  const f = data.funnel;
  const stages = [
    { label: "Connection requests sent", value: f?.sent ?? 0, color: "#94a3b8" },
    { label: "Connections accepted", value: f?.accepted ?? 0, color: "#C94C1E" },
    { label: "Messages started", value: f?.messaged ?? 0, color: "#6366f1" },
    { label: "Replies", value: f?.replied ?? 0, color: "#10b981" },
    { label: "Interested", value: f?.interested ?? 0, color: "#f59e0b" },
  ];
  const max = Math.max(1, ...stages.map((s) => s.value));
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-[13px] font-bold text-slate-900">Funnel &amp; activity {loading && <Loader2 size={12} className="animate-spin inline ml-1.5 text-slate-400" />}</h3>
        <div className="inline-flex items-center gap-1 bg-slate-100 rounded-lg p-0.5">
          {[7, 14, 30, 90].map((d) => (
            <button key={d} onClick={() => setDays(d)} className={`px-2.5 py-1 text-[11.5px] font-semibold rounded-md transition-colors ${days === d ? "bg-white text-[#C94C1E] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>{d}d</button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5 space-y-2.5">
        {stages.map((s, i) => {
          const prev = i > 0 ? stages[i - 1].value : 0;
          const conv = i > 0 && prev > 0 ? Math.round((s.value / prev) * 100) : null;
          return (
            <div key={s.label}>
              <div className="flex items-baseline justify-between mb-1">
                <span className="text-[12px] font-semibold text-slate-700">{s.label}</span>
                <span className="text-[12.5px] font-extrabold tabular-nums text-slate-900">{fmt(s.value)}{conv != null && <span className="text-[10.5px] font-normal text-slate-400 ml-1.5">{conv}%</span>}</span>
              </div>
              <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.max(2, (s.value / max) * 100)}%`, background: s.color }} /></div>
            </div>
          );
        })}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
        <h3 className="text-[13px] font-bold text-slate-900 mb-3">Daily activity</h3>
        <DailyChart series={data.series || []} />
      </div>
    </div>
  );
}

function SequenceTab({ data }: { data: Intel }) {
  const steps = data.steps || [];
  if (steps.length === 0) {
    return <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 text-center text-[12.5px] text-slate-400">Sequence steps for this campaign aren&apos;t exposed by the LinkedIn platform — open it on the LinkedIn platform to edit the sequence.</div>;
  }
  return (
    <div className="space-y-2.5">
      {steps.map((s, i) => (
        <div key={i} className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4">
          <div className="flex items-center gap-2.5 mb-1.5">
            <span className="w-6 h-6 rounded-full bg-[#C94C1E]/10 text-[#C94C1E] text-[11px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
            <span className="text-[13px] font-bold text-slate-900">{s.type.replace(/_/g, " ")}</span>
            {s.delayDays > 0 && <span className="text-[11px] text-slate-400">· wait {s.delayDays} day{s.delayDays === 1 ? "" : "s"}</span>}
          </div>
          {s.subject && <p className="text-[12.5px] font-semibold text-slate-700 ml-[34px]">{s.subject}</p>}
          {s.message ? <p className="text-[12.5px] text-slate-600 whitespace-pre-wrap ml-[34px] mt-0.5">{s.message}</p> : (!s.subject && <p className="text-[12px] text-slate-400 ml-[34px]">No message body.</p>)}
        </div>
      ))}
    </div>
  );
}

function ConversationsTab({ data }: { data: Intel }) {
  const convos = data.conversations || [];
  if (convos.length === 0) {
    return <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 text-center text-[12.5px] text-slate-400">No LinkedIn conversations for this campaign yet.</div>;
  }
  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
      <h3 className="text-[13px] font-bold text-slate-900 mb-3">Conversations <span className="text-[11px] font-normal text-slate-400">({fmt(data.conversationsTotal || convos.length)})</span></h3>
      <ul className="divide-y divide-slate-100">
        {convos.map((cv, i) => {
          const corr = (cv.correspondentProfile || cv.lead || cv.profile || {}) as Record<string, unknown>;
          const name = str(corr, ["name", "fullName", "firstName"]) || str(cv, ["name", "leadName"]) || "LinkedIn contact";
          const headline = str(corr, ["headline", "occupation", "position"]);
          const last = str(cv, ["lastMessageText", "lastMessage", "message", "snippet"]);
          return (
            <li key={i} className="py-2.5 flex items-start gap-2.5">
              <span className="w-8 h-8 rounded-full bg-[#C94C1E]/10 text-[#C94C1E] flex items-center justify-center text-[12px] font-bold shrink-0">{name.charAt(0).toUpperCase()}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-slate-900 truncate">{name}</p>
                {headline && <p className="text-[11px] text-slate-400 truncate">{headline}</p>}
                {last && <p className="text-[11.5px] text-slate-600 truncate mt-0.5">{last}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type LeadRow = { name: string; headline: string; company: string; profileUrl: string; imageUrl: string; sender: string; progress: string; issue: boolean; lastAction: string; lastActionAt: string | null; tags: string[] };

function LeadAnalyticsTab({ projectId, actorEmail, campaignId }: { projectId: string; actorEmail: string; campaignId: number }) {
  const LIMIT = 25;
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<LeadRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");

  useEffect(() => {
    let off = false; setLoading(true);
    (async () => {
      try {
        const r = await fetch(`/api/heyreach/campaign/${campaignId}/leads?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}&offset=${offset}&limit=${LIMIT}`, { cache: "no-store" });
        const j = await r.json();
        if (off) return;
        setRows(Array.isArray(j.items) ? j.items : []);
        setTotal(j.totalCount || 0);
      } catch { if (!off) setRows([]); } finally { if (!off) setLoading(false); }
    })();
    return () => { off = true; };
  }, [projectId, actorEmail, campaignId, offset]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((r) => `${r.name} ${r.company} ${r.headline} ${r.sender} ${r.progress}`.toLowerCase().includes(s));
  }, [rows, q]);

  function exportCsv() {
    const head = ["Lead", "Sender", "Progress", "Last Action", "When", "Company", "Headline", "Profile URL", "Tags"];
    const esc = (v: string) => `"${(v || "").replace(/"/g, '""')}"`;
    const lines = [head.join(",")].concat(filtered.map((r) => [r.name, r.sender, r.progress, r.lastAction, r.lastActionAt || "", r.company, r.headline, r.profileUrl, r.tags.join("; ")].map(esc).join(",")));
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `campaign-${campaignId}-leads.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  const start = total === 0 ? 0 : offset + 1;
  const end = offset + rows.length;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search leads on this page…" className="w-64 pl-8 pr-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]" />
        </div>
        <button onClick={exportCsv} disabled={filtered.length === 0} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50"><Download size={13} /> Export as CSV</button>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        {loading && rows.length === 0 ? (
          <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center text-[12.5px] text-slate-400">{rows.length === 0 ? "No leads found for this campaign." : "No leads match your search."}</div>
        ) : (
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/70 border-b border-slate-100">
                <th className="px-4 py-2.5">Lead</th>
                <th className="px-3 py-2.5">Progress</th>
                <th className="px-3 py-2.5">Last Action Taken</th>
                <th className="px-3 py-2.5">Tags</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, i) => (
                <tr key={i} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-full bg-[#C94C1E]/10 text-[#C94C1E] flex items-center justify-center text-[12px] font-bold shrink-0">{r.name.charAt(0).toUpperCase()}</span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-slate-900 truncate flex items-center gap-1">{r.name}{r.profileUrl && <a href={r.profileUrl} target="_blank" rel="noopener noreferrer" className="text-slate-300 hover:text-[#C94C1E]"><ExternalLink size={11} /></a>}</p>
                        {r.sender && <p className="text-[11px] text-slate-400 truncate">Sender: {r.sender}</p>}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    {r.progress ? (
                      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold ${r.issue ? "bg-rose-50 text-rose-600" : "bg-slate-100 text-slate-600"}`} title={r.progress}>
                        {r.issue && <AlertCircle size={11} />}{r.progress}
                      </span>
                    ) : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-3 py-3">
                    {r.lastAction ? <><p className="text-[12.5px] text-slate-700">{r.lastAction}</p>{r.lastActionAt && <p className="text-[11px] text-slate-400">{relTime(r.lastActionAt)}</p>}</> : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-3 py-3">
                    {r.tags.length ? <div className="flex flex-wrap gap-1">{r.tags.map((t, ti) => <span key={ti} className="inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FEF3EE] text-[#832F13]">{t}</span>)}</div> : <span className="text-slate-300">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] text-slate-500">Showing <b className="text-slate-700">{start}-{end}</b> of <b className="text-slate-700">{fmt(total)}</b></span>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setOffset((o) => Math.max(0, o - LIMIT))} disabled={offset === 0 || loading} className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50"><ChevronLeft size={13} /> Previous</button>
          <button onClick={() => setOffset((o) => o + LIMIT)} disabled={end >= total || loading} className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">Next <ChevronRight size={13} /></button>
        </div>
      </div>
    </div>
  );
}

function DailyChart({ series }: { series: Array<{ date: string; connectionsSent: number; connectionsAccepted: number; replies: number }> }) {
  if (series.length === 0) return <div className="h-[160px] flex items-center justify-center text-[11.5px] text-slate-400">No activity in this range.</div>;
  const w = 720, h = 180, padL = 28, padR = 12, padT = 12, padB = 22;
  const innerW = w - padL - padR, innerH = h - padT - padB;
  const max = Math.max(1, ...series.flatMap((s) => [s.connectionsSent, s.connectionsAccepted, s.replies]));
  const n = series.length;
  const xFor = (i: number) => padL + (i / Math.max(1, n - 1)) * innerW;
  const yFor = (v: number) => padT + innerH - (v / max) * innerH;
  const line = (key: "connectionsSent" | "connectionsAccepted" | "replies") => series.map((s, i) => `${i === 0 ? "M" : "L"}${xFor(i).toFixed(1)},${yFor(s[key]).toFixed(1)}`).join(" ");
  const lines = [
    { key: "connectionsSent" as const, color: "#cbd5e1", label: "Sent" },
    { key: "connectionsAccepted" as const, color: "#C94C1E", label: "Accepted" },
    { key: "replies" as const, color: "#10b981", label: "Replies" },
  ];
  return (
    <div>
      <div className="flex items-center gap-3 mb-1 text-[10.5px] justify-end">
        {lines.map((l) => <span key={l.key} className="inline-flex items-center gap-1 text-slate-500"><span className="w-2.5 h-2.5 rounded-full" style={{ background: l.color }} /> {l.label}</span>)}
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto">
        {Array.from({ length: 4 }, (_, i) => { const y = padT + (i / 3) * innerH; return <line key={i} x1={padL} x2={padL + innerW} y1={y} y2={y} stroke="#eef2f7" strokeDasharray="3 4" />; })}
        {lines.map((l) => <path key={l.key} d={line(l.key)} fill="none" stroke={l.color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />)}
      </svg>
    </div>
  );
}
