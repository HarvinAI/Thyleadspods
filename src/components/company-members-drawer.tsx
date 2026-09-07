"use client";

import { useCallback, useEffect, useState } from "react";
import { X, Loader2, Users, ShieldCheck, MapPin, Target, Clock, FolderKanban, AlertTriangle, Trash2 } from "lucide-react";

// The people inside one enterprise company.
//
// Reached by opening the company, never by browsing a global list of users — an
// enterprise's team is that company's business, and the agency's Members page is for the
// agency's own staff and clients.

type Member = {
  name: string; email: string; role: string; entRole: string;
  region: string; monthlyTarget: number; weeklyTarget: number;
  pending: boolean; status: string; lastLoginAt: string | null;
};
type CompanyDetail = {
  companyId: string; name: string; domain: string; logoUrl: string; ownerEmail: string;
  plan: string; seats: number; used: number; available: number; createdAt: string | null;
};

function when(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  return d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
}

export default function CompanyMembersDrawer({ actorEmail, companyId, canManage = false, onClose, onChanged }: {
  actorEmail: string; companyId: string; canManage?: boolean; onClose: () => void; onChanged?: () => void;
}) {
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyEmail, setBusyEmail] = useState("");
  const [rowError, setRowError] = useState<{ email: string; text: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/admin/companies/members?actor=${encodeURIComponent(actorEmail)}&companyId=${encodeURIComponent(companyId)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load this company"); return; }
      setCompany(j.company); setMembers(j.members || []); setProjects(j.projects || []); setError("");
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [actorEmail, companyId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Both writes go through one call so the guards (last admin, last member) live in one
  // place on the server and the drawer only has to render what it is told.
  const act = useCallback(async (email: string, body: Record<string, unknown>) => {
    setBusyEmail(email); setRowError(null);
    try {
      const r = await fetch("/api/admin/companies/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, companyId, email, ...body }),
      });
      const j = await r.json();
      if (!r.ok) { setRowError({ email, text: j.error || "That didn't work" }); return; }
      await load();
      onChanged?.();
    } catch { setRowError({ email, text: "Network error" }); } finally { setBusyEmail(""); setConfirmRemove(""); }
  }, [actorEmail, companyId, load, onChanged]);

  const overSeats = !!company && company.seats > 0 && company.used > company.seats;

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <aside className="fixed z-[70] top-0 right-0 h-full w-full max-w-2xl bg-white shadow-2xl border-l border-slate-200 flex flex-col">
        <header className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-slate-900 truncate">{company?.name || "Company"}</h2>
            <p className="text-[12px] text-slate-500 truncate">{company?.domain || companyId}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"><X size={18} /></button>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-red-50 border border-red-100 text-red-600 text-[13px]">
              <AlertTriangle size={15} className="shrink-0" /> {error}
            </div>
          )}

          {loading ? (
            <div className="space-y-3"><div className="skln h-20 rounded-2xl" /><div className="skln h-40 rounded-2xl" /></div>
          ) : company && (
            <>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: "Plan", value: company.plan, sub: "" },
                  { label: "Seats used", value: `${company.used} / ${company.seats || "—"}`, sub: company.seats ? `${company.available} available` : "no limit set" },
                  { label: "SDR rows", value: String(projects.length), sub: "" },
                ].map((c) => (
                  <div key={c.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{c.label}</p>
                    <p className="text-[16px] font-bold text-slate-900 mt-0.5 capitalize tabular-nums">{c.value}</p>
                    {c.sub && <p className="text-[11px] text-slate-400 mt-0.5">{c.sub}</p>}
                  </div>
                ))}
              </div>

              {overSeats && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>This company has <b>{company.used}</b> members against <b>{company.seats}</b> seats. Raise the seat count on the Organizations page, or the next invite will be over its plan.</span>
                </div>
              )}

              <section className="rounded-2xl border border-slate-200 overflow-hidden">
                <header className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
                  <Users size={15} className="text-slate-400" />
                  <h3 className="text-[13.5px] font-bold text-slate-900">Members</h3>
                  <span className="text-[11px] font-bold text-white bg-slate-700 px-2 py-0.5 rounded-full tabular-nums">{members.length}</span>
                </header>
                {members.length === 0 ? (
                  <p className="px-5 py-10 text-center text-[12.5px] text-slate-400">Nobody has joined this company yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-50">
                    {members.map((m) => (
                      <li key={m.email} className="px-5 py-3 flex items-start gap-3">
                        <span className={`w-9 h-9 rounded-xl grid place-items-center text-[12px] font-bold shrink-0 ${m.entRole === "ent_admin" ? "bg-violet-100 text-violet-700" : "bg-slate-100 text-slate-600"}`}>
                          {(m.name || m.email || "?").charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13.5px] font-semibold text-slate-900 truncate flex items-center gap-2">
                            {m.name || m.email}
                            {m.entRole === "ent_admin" && (
                              <span className="inline-flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-violet-700 bg-violet-50 border border-violet-200 rounded px-1.5 py-0.5">
                                <ShieldCheck size={9} /> Head of SDR
                              </span>
                            )}
                            {m.pending && (
                              <span className="text-[9.5px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">invited</span>
                            )}
                          </p>
                          <p className="text-[11.5px] text-slate-500 truncate">{m.email}</p>
                          <div className="mt-1 flex items-center gap-3 flex-wrap text-[11px] text-slate-400">
                            {!canManage && <span>{m.role}</span>}
                            {m.region && <span className="inline-flex items-center gap-1"><MapPin size={10} /> {m.region}</span>}
                            {m.monthlyTarget > 0 && <span className="inline-flex items-center gap-1"><Target size={10} /> {m.monthlyTarget}/mo</span>}
                            <span className="inline-flex items-center gap-1"><Clock size={10} /> {when(m.lastLoginAt)}</span>
                          </div>
                          {rowError?.email === m.email && (
                            <p className="mt-1.5 text-[11px] font-semibold text-red-600 inline-flex items-start gap-1">
                              <AlertTriangle size={11} className="mt-px shrink-0" /> {rowError.text}
                            </p>
                          )}
                        </div>
                        {canManage && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            {/* Three roles, which is what a company actually has. When this
                                offered only two, an account executive had no matching option
                                and the browser fell back to showing the first one — so every
                                AE in the list read as "Super Admin". */}
                            <select
                              value={m.entRole}
                              disabled={busyEmail === m.email}
                              onChange={(e) => void act(m.email, { action: "role", entRole: e.target.value })}
                              className="text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1 cursor-pointer focus:outline-none focus:ring-2 focus:ring-slate-200 disabled:opacity-40"
                              title="Set this person's standing in the company"
                            >
                              <option value="ent_admin">Head of SDR</option>
                              <option value="sdr">SDR</option>
                              <option value="ae">Account Executive</option>
                            </select>
                            {confirmRemove === m.email ? (
                              <>
                                <button onClick={() => void act(m.email, { action: "delete" })} disabled={busyEmail === m.email} className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-40">
                                  {busyEmail === m.email ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />} Remove
                                </button>
                                <button onClick={() => setConfirmRemove("")} disabled={busyEmail === m.email} className="px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">Cancel</button>
                              </>
                            ) : (
                              <button
                                onClick={() => { setConfirmRemove(m.email); setRowError(null); }}
                                disabled={busyEmail === m.email}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-40"
                                title="Remove this person's login — their workspace and its data stay with the company"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {canManage && members.length > 0 && (
                  <p className="px-5 py-2.5 border-t border-slate-100 text-[11px] text-slate-400">
                    Removing somebody deletes their login only — their workspace and everything in it stays with the company.
                  </p>
                )}
              </section>

              {projects.length > 0 && (
                <section className="rounded-2xl border border-slate-200 overflow-hidden">
                  <header className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
                    <FolderKanban size={15} className="text-slate-400" />
                    <h3 className="text-[13.5px] font-bold text-slate-900">SDR workspaces</h3>
                    <span className="text-[11px] font-bold text-white bg-slate-700 px-2 py-0.5 rounded-full tabular-nums">{projects.length}</span>
                  </header>
                  <ul className="divide-y divide-slate-50">
                    {projects.map((p) => (
                      <li key={p.id} className="px-5 py-2.5 text-[13px] text-slate-700 flex items-center justify-between gap-3">
                        <span className="truncate">{p.name}</span>
                        <span className="text-[11px] text-slate-400 shrink-0">{p.id}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  );
}
