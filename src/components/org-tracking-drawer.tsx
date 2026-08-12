"use client";

import { useEffect, useState } from "react";
import { X, Loader2, Building2, Users, Check, Clock, ShieldCheck, Eye, History } from "lucide-react";

type Member = { email: string; name: string; status: string; access: string; target: number; invitedBy: string; invitedAt: string | null; lastLoginAt: string | null; createdAt: string | null };
type Audit = { action: string; actorEmail: string; targetEmail: string; meta: unknown; at: string | null };
type Detail = {
  org: { orgId: string; projectId: string; name: string; plan: string; seats: number; used: number; available: number; createdAt: string | null; createdBy: string; archived: boolean; projectCreatedAt: string | null };
  admin: { email: string; name: string; status: string; lastLoginAt: string | null; createdAt: string | null };
  members: Member[];
  audit: Audit[];
};

function fmtDate(s: string | null): string {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}
function fmtDay(s: string | null): string {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function auditLabel(a: Audit): string {
  const m = (a.meta || {}) as Record<string, unknown>;
  const t = a.targetEmail;
  switch (a.action) {
    case "org.created": return "Organization created";
    case "seats.updated": {
      const s = m.seats as { from?: number; to?: number } | undefined;
      const p = m.plan as { from?: string; to?: string } | undefined;
      const parts: string[] = [];
      if (s) parts.push(`seats ${s.from} → ${s.to}`);
      if (p) parts.push(`plan ${p.from} → ${p.to}`);
      return `Updated ${parts.join(", ") || "subscription"}`;
    }
    case "member.invited": return `Invited ${t}`;
    case "member.reinvited": return `Re-invited ${t}`;
    case "member.removed": return `Removed ${t}`;
    case "member.access": return `Set ${t} access → ${(m.access as string) || "?"}`;
    case "member.target": return `Set ${t} target → ${(m.target as number) ?? "?"}`;
    case "meeting.assigned": return `Assigned a meeting to ${t}`;
    case "meeting.unassigned": return "Unassigned a meeting";
    default: return a.action;
  }
}

export default function OrgTrackingDrawer({ actorEmail, orgId, orgName, onClose }: { actorEmail: string; orgId: string; orgName: string; onClose: () => void }) {
  const [data, setData] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const r = await fetch(`/api/org/detail?actor=${encodeURIComponent(actorEmail)}&orgId=${encodeURIComponent(orgId)}`, { cache: "no-store" });
        const j = await r.json();
        if (off) return;
        if (!r.ok) throw new Error(j.error || "Failed to load");
        setData(j);
      } catch (e) { if (!off) setErr(e instanceof Error ? e.message : "Network error"); } finally { if (!off) setLoading(false); }
    })();
    return () => { off = true; };
  }, [actorEmail, orgId]);

  const org = data?.org;

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[60] top-0 right-0 h-full w-full max-w-3xl bg-[#F8F8F7] shadow-2xl flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#C94C1E] flex items-center gap-1.5"><Building2 size={12} /> Organization tracking</p>
            <h2 className="text-[18px] font-bold text-slate-900 truncate mt-0.5">{org?.name || orgName}</h2>
            <p className="text-[11.5px] text-slate-500 mt-0.5">{org ? <><span className="capitalize">{org.plan}</span> plan · {org.projectId}{org.archived && <span className="ml-1.5 text-[9px] font-bold uppercase text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">archived</span>}</> : ""}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 shrink-0"><X size={18} /></button>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading && !data ? (
            <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
          ) : err ? (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-[12.5px] text-red-700">{err}</div>
          ) : data && org ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: "Seats used", value: `${org.used}/${org.seats}` },
                  { label: "Available", value: String(org.available) },
                  { label: "Org created", value: fmtDay(org.createdAt) },
                  { label: "Client since", value: fmtDay(org.projectCreatedAt) },
                ].map((c) => (
                  <div key={c.label} className="bg-white border border-slate-200 rounded-xl p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{c.label}</p>
                    <p className="text-[16px] font-bold text-slate-900 mt-1 tabular-nums">{c.value}</p>
                  </div>
                ))}
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <h3 className="text-[13px] font-bold text-slate-900 mb-2">Organization Admin</h3>
                <div className="flex items-center justify-between gap-3 flex-wrap text-[12.5px]">
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-full bg-[#C94C1E]/10 text-[#C94C1E] flex items-center justify-center text-[13px] font-bold">{(data.admin.name || data.admin.email || "?").charAt(0).toUpperCase()}</span>
                    <div><p className="font-semibold text-slate-900">{data.admin.name || "—"}</p><p className="text-slate-500">{data.admin.email}</p></div>
                  </div>
                  <div className="flex items-center gap-4 text-slate-500">
                    <span>{data.admin.status === "active" ? <span className="text-emerald-700 font-semibold">Active</span> : <span className="text-amber-700 font-semibold">Not signed in</span>}</span>
                    <span>Last login: <span className="text-slate-700">{fmtDate(data.admin.lastLoginAt)}</span></span>
                    <span>Created: <span className="text-slate-700">{fmtDay(data.admin.createdAt)}</span></span>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-100 text-[13px] font-bold text-slate-900 flex items-center gap-1.5"><Users size={14} /> Team members <span className="text-slate-400 font-semibold">({data.members.length})</span></div>
                {data.members.length === 0 ? (
                  <div className="py-10 text-center text-[12.5px] text-slate-400">No members invited yet.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[12.5px]">
                      <thead>
                        <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/70 border-b border-slate-100 whitespace-nowrap">
                          <th className="px-5 py-2.5">Member</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5">Access</th>
                          <th className="px-3 py-2.5 text-center">Target</th>
                          <th className="px-3 py-2.5">Invited by</th>
                          <th className="px-3 py-2.5">Invited</th>
                          <th className="px-3 py-2.5">Last login</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.members.map((m) => (
                          <tr key={m.email} className="border-b border-slate-50 last:border-0">
                            <td className="px-5 py-2.5"><p className="font-semibold text-slate-900 truncate max-w-[160px]">{m.name || m.email.split("@")[0]}</p><p className="text-[11px] text-slate-400 truncate max-w-[160px]">{m.email}</p></td>
                            <td className="px-3 py-2.5">{m.status === "active" ? <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700"><Check size={11} /> Active</span> : <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700"><Clock size={11} /> Invited</span>}</td>
                            <td className="px-3 py-2.5">{m.access === "write" ? <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C94C1E]"><ShieldCheck size={11} /> Write</span> : <span className="inline-flex items-center gap-1 text-[11px] text-slate-500"><Eye size={11} /> Read</span>}</td>
                            <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">{m.target || "—"}</td>
                            <td className="px-3 py-2.5 text-slate-500 truncate max-w-[150px]">{m.invitedBy || "—"}</td>
                            <td className="px-3 py-2.5 text-slate-500">{fmtDay(m.invitedAt)}</td>
                            <td className="px-3 py-2.5 text-slate-500">{fmtDate(m.lastLoginAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <h3 className="text-[13px] font-bold text-slate-900 mb-3 flex items-center gap-1.5"><History size={14} /> Activity log <span className="text-slate-400 font-semibold">({data.audit.length})</span></h3>
                {data.audit.length === 0 ? (
                  <p className="text-[12px] text-slate-400">No activity recorded yet.</p>
                ) : (
                  <ul className="space-y-0">
                    {data.audit.map((a, i) => (
                      <li key={i} className="flex items-start gap-3 py-2 border-b border-slate-50 last:border-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#C94C1E] mt-1.5 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] text-slate-800">{auditLabel(a)}</p>
                          <p className="text-[11px] text-slate-400">{a.actorEmail || "system"} · {fmtDate(a.at)}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
