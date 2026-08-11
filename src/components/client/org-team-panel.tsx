"use client";

import { useCallback, useEffect, useState } from "react";
import { Users, UserPlus, Loader2, Trash2, Mail, Check, AlertTriangle, ShieldCheck, Eye, Clock } from "lucide-react";

type Member = {
  email: string;
  name: string;
  status: "active" | "invited";
  access: "read" | "write";
  invitedBy: string;
  invitedAt: string | null;
  lastLoginAt: string | null;
};
type OrgInfo = { orgId: string; projectId: string; name: string; plan: string; seats: number; used: number; available: number };

function rel(iso: string | null): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24); if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function OrgTeamPanel({ actorEmail, orgName }: { projectId: string; actorEmail: string; orgName: string }) {
  const [org, setOrg] = useState<OrgInfo | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busyEmail, setBusyEmail] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setErr("");
    try {
      const r = await fetch(`/api/org/members?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Failed to load team");
      setOrg(j.org); setMembers(Array.isArray(j.members) ? j.members : []);
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); } finally { setLoading(false); }
  }, [actorEmail]);

  useEffect(() => { load(); }, [load]);

  const flash = (kind: "ok" | "err", text: string) => { setNotice({ kind, text }); window.setTimeout(() => setNotice(null), 4000); };

  async function invite() {
    const email = inviteEmail.trim().toLowerCase();
    if (!email) return;
    setInviting(true);
    try {
      const r = await fetch("/api/org/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, email }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Invite failed");
      flash("ok", j.reinvited ? `Re-sent invite to ${email}` : `Invited ${email}${j.invite?.sent ? "" : " (email not sent — check SMTP)"}`);
      setInviteEmail("");
      await load();
    } catch (e) { flash("err", e instanceof Error ? e.message : "Invite failed"); } finally { setInviting(false); }
  }

  async function setAccess(m: Member, access: "read" | "write") {
    if (m.access === access) return;
    setBusyEmail(m.email);
    try {
      const r = await fetch("/api/org/member/access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, email: m.email, access }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Update failed");
      setMembers((prev) => prev.map((x) => x.email === m.email ? { ...x, access } : x));
    } catch (e) { flash("err", e instanceof Error ? e.message : "Update failed"); } finally { setBusyEmail(""); }
  }

  async function remove(m: Member) {
    if (!window.confirm(`Remove ${m.email} from ${orgName}? This frees their seat.`)) return;
    setBusyEmail(m.email);
    try {
      const r = await fetch("/api/org/member/remove", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, email: m.email }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Remove failed");
      flash("ok", `Removed ${m.email}`);
      await load();
    } catch (e) { flash("err", e instanceof Error ? e.message : "Remove failed"); } finally { setBusyEmail(""); }
  }

  const full = !!org && org.available <= 0;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2.5">
        <span className="w-9 h-9 rounded-xl bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center"><Users size={18} /></span>
        <div>
          <h1 className="text-[20px] font-bold text-slate-900">Team</h1>
          <p className="text-[12px] text-slate-500">Invite your team into the {orgName} workspace. Each member takes one seat.</p>
        </div>
      </div>

      {org && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
            <div className="flex items-baseline gap-2">
              <span className="text-[26px] font-extrabold text-slate-900 tabular-nums">{org.used}</span>
              <span className="text-[14px] text-slate-400">/ {org.seats} seats used</span>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 ml-2">{org.plan} plan</span>
            </div>
            <span className={`text-[12px] font-semibold px-2.5 py-1 rounded-full ${org.available > 0 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{org.available} available</span>
          </div>
          <div className="h-2 bg-slate-100 rounded-full overflow-hidden"><div className="h-full rounded-full bg-[#C94C1E]" style={{ width: `${org.seats > 0 ? Math.min(100, (org.used / org.seats) * 100) : 0}%` }} /></div>
          {full && <p className="text-[11.5px] text-amber-600 mt-2 inline-flex items-center gap-1.5"><AlertTriangle size={12} /> All seats are used. Remove a member or ask your Thyleads admin to add seats.</p>}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Invite a team member</label>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[240px]">
            <Mail size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !inviting && !full) invite(); }} placeholder="teammate@company.com" className="w-full pl-8 pr-3 py-2.5 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]" />
          </div>
          <span className="text-[12px] font-semibold text-slate-500 bg-slate-100 px-3 py-2.5 rounded-lg">Team Member</span>
          <button onClick={invite} disabled={inviting || full || !inviteEmail.trim()} className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[13px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-40" title={full ? "No seats available" : "Send invite"}>
            {inviting ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />} Send invite
          </button>
        </div>
        {notice && <p className={`mt-2 text-[12px] font-medium ${notice.kind === "ok" ? "text-emerald-600" : "text-red-600"}`}>{notice.text}</p>}
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 text-[13px] font-bold text-slate-900">Members {org && <span className="text-slate-400 font-semibold">({members.length})</span>}</div>
        {err && <div className="m-4 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700">{err}</div>}
        {loading && members.length === 0 ? (
          <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
        ) : members.length === 0 ? (
          <div className="py-14 text-center text-[12.5px] text-slate-400">No team members yet. Invite someone above.</div>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/70 border-b border-slate-100">
                <th className="px-5 py-2.5">Member</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Last login</th>
                <th className="px-3 py-2.5 text-center">Access</th>
                <th className="px-3 py-2.5 text-right">Remove</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.email} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/50">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-full bg-[#C94C1E]/10 text-[#C94C1E] flex items-center justify-center text-[12px] font-bold shrink-0">{(m.name || m.email).charAt(0).toUpperCase()}</span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-slate-900 truncate">{m.name || m.email.split("@")[0]}</p>
                        <p className="text-[11px] text-slate-400 truncate">{m.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    {m.status === "active"
                      ? <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full"><Check size={11} /> Active</span>
                      : <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full"><Clock size={11} /> Invited</span>}
                  </td>
                  <td className="px-3 py-3 text-slate-500 tabular-nums">{rel(m.lastLoginAt)}</td>
                  <td className="px-3 py-3">
                    <div className="inline-flex items-center gap-0.5 bg-slate-100 rounded-lg p-0.5 mx-auto">
                      <button onClick={() => setAccess(m, "read")} disabled={busyEmail === m.email} className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-semibold rounded-md transition-colors ${m.access === "read" ? "bg-white text-slate-800 shadow-sm" : "text-slate-500"}`}><Eye size={11} /> Read</button>
                      <button onClick={() => setAccess(m, "write")} disabled={busyEmail === m.email} className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-semibold rounded-md transition-colors ${m.access === "write" ? "bg-white text-[#C94C1E] shadow-sm" : "text-slate-500"}`}><ShieldCheck size={11} /> Write</button>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button onClick={() => remove(m)} disabled={busyEmail === m.email} className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 disabled:opacity-40" title="Remove member">
                      {busyEmail === m.email ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
