"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, ChevronLeft, Building2, CheckCircle2, Clock, Target, Search } from "lucide-react";
import CompanyAvatar from "@/components/company-avatar";
import { ORG_OUTCOME_LABEL, outcomePillClass } from "@/lib/meeting-status";

type Company = { id: string; company: string; domain: string; contact: string; contactTitle: string; contactEmail: string; contactNumber: string; geo: string; thyleadsRep: string; meetingDate: string; outcome: string; assignedAt: string | null };
type Member = { email: string; name: string; target: number; weeklyTarget: number; status: string; lastLoginAt: string | null; invitedAt: string | null; createdAt: string | null };
type Detail = { member: Member; stats: { assigned: number; onboarded: number; lost: number; pending: number }; companies: Company[] };

function fmtDate(s: string | null): string {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export default function OrgMemberDetail({ actorEmail, memberEmail, memberName, onBack }: { actorEmail: string; memberEmail: string; memberName: string; onBack: () => void }) {
  const [data, setData] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch(`/api/org/member-detail?actor=${encodeURIComponent(actorEmail)}&memberEmail=${encodeURIComponent(memberEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Failed to load");
      setData(j);
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); } finally { setLoading(false); }
  }, [actorEmail, memberEmail]);

  useEffect(() => { load(); }, [load]);

  const companies = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = data?.companies || [];
    return s ? list.filter((c) => `${c.company} ${c.contact} ${c.geo}`.toLowerCase().includes(s)) : list;
  }, [data, q]);

  const stats = data?.stats || { assigned: 0, onboarded: 0, lost: 0, pending: 0 };
  const cards = [
    { label: "Accounts Handled", value: stats.assigned, icon: Building2, bg: "bg-[#FEF3EE]", border: "border-[#e0ccff]", accent: "text-[#C94C1E]" },
    { label: "Clients Onboarded", value: stats.onboarded, icon: CheckCircle2, bg: "bg-emerald-50", border: "border-emerald-100", accent: "text-emerald-600" },
    { label: "Pending", value: stats.pending, icon: Clock, bg: "bg-amber-50", border: "border-amber-100", accent: "text-amber-600" },
    { label: "Monthly Target", value: data?.member.target ?? 0, icon: Target, bg: "bg-sky-50", border: "border-sky-100", accent: "text-sky-600" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-2 rounded-lg text-slate-500 bg-white border border-slate-200 hover:bg-slate-50" title="Back"><ChevronLeft size={16} /></button>
          <span className="w-11 h-11 rounded-full bg-[#C94C1E] text-white flex items-center justify-center text-[16px] font-bold shrink-0">{(data?.member.name || memberName).charAt(0).toUpperCase()}</span>
          <div>
            <p className="text-sm font-medium text-[#C94C1E] tracking-wide uppercase">Team member</p>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight leading-tight">{data?.member.name || memberName}</h1>
            <p className="text-[12px] text-slate-500 mt-0.5">
              {data?.member.status === "active" ? <span className="text-emerald-600 font-semibold">Active</span> : <span className="text-amber-600 font-semibold">Invited</span>}
              {data?.member.lastLoginAt ? ` · last login ${fmtDate(data.member.lastLoginAt)}` : ""}
              {data?.member.createdAt ? ` · joined ${fmtDate(data.member.createdAt)}` : ""}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => { const Icon = c.icon; return (
          <div key={c.label} className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div><p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">{c.label}</p><p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums tracking-tight">{c.value.toLocaleString()}</p></div>
              <div className={`p-2.5 rounded-xl ${c.bg} border ${c.border}`}><Icon size={18} className={c.accent} /></div>
            </div>
          </div>
        ); })}
      </div>

      {err && <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700">{err}</div>}

      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-sm">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">Accounts handled by {data?.member.name || memberName}</h2>
            <p className="text-[12px] text-slate-500 mt-0.5">{companies.length} account{companies.length === 1 ? "" : "s"} assigned</p>
          </div>
          <div className="relative"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts…" className="w-56 pl-8 pr-2 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]" /></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px] border-separate border-spacing-0 [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
            <thead>
              <tr className="text-left text-[10px] font-semibold uppercase tracking-wider text-slate-500 bg-slate-50/60 whitespace-nowrap">
                <th className="px-5 py-3 border-b border-slate-200">Account</th>
                <th className="px-3 py-3 border-b border-slate-200">Contact</th>
                <th className="px-3 py-3 border-b border-slate-200">Geo</th>
                <th className="px-3 py-3 border-b border-slate-200">Thyleads Rep</th>
                <th className="px-3 py-3 border-b border-slate-200">Meeting Date</th>
                <th className="px-3 py-3 border-b border-slate-200">Assigned On</th>
                <th className="px-3 py-3 border-b border-slate-200">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr><td colSpan={7} className="px-4 py-4"><div className="space-y-2.5"><div className="skln h-3 w-full rounded" /><div className="skln h-3 w-11/12 rounded" /><div className="skln h-3 w-4/5 rounded" /></div></td></tr>
              ) : companies.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-16 text-center text-slate-400">{(data?.companies.length || 0) === 0 ? "No accounts assigned to this member yet. Assign companies from Meeting Details." : "No accounts match your search."}</td></tr>
              ) : companies.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-5 py-3 border-b border-slate-100">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CompanyAvatar domain={c.domain} company={c.company} size={28} />
                      <span className="font-semibold text-slate-900 truncate max-w-[220px]">{c.company || "—"}</span>
                    </div>
                  </td>
                  <td className="px-3 py-3 border-b border-slate-100">
                    <p className="text-slate-800 truncate max-w-[180px]">{c.contact || "—"}</p>
                    {c.contactEmail && <p className="text-[11px] text-slate-400 truncate max-w-[180px]">{c.contactEmail}</p>}
                  </td>
                  <td className="px-3 py-3 border-b border-slate-100 text-slate-600 whitespace-nowrap">{c.geo || "—"}</td>
                  <td className="px-3 py-3 border-b border-slate-100 text-slate-600 whitespace-nowrap">{c.thyleadsRep || "—"}</td>
                  <td className="px-3 py-3 border-b border-slate-100 text-slate-600 whitespace-nowrap">{c.meetingDate || "—"}</td>
                  <td className="px-3 py-3 border-b border-slate-100 text-slate-600 whitespace-nowrap">{fmtDate(c.assignedAt)}</td>
                  <td className="px-3 py-3 border-b border-slate-100 whitespace-nowrap">
                    <span className={`inline-flex items-center text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${outcomePillClass(c.outcome)}`}>{ORG_OUTCOME_LABEL[c.outcome] || "Pending"}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
