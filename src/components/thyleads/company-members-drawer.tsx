"use client";

import { useCallback, useEffect, useState } from "react";
import { X, Loader2, Users, ShieldCheck, MapPin, Target, Clock, FolderKanban, AlertTriangle, Trash2, LayoutGrid, Search } from "lucide-react";
import CompanyModulesCard from "@/components/thyleads/company-modules";
import type { CompanyModules } from "@/lib/enterprise/modules";

type Member = {
  name: string; email: string; role: string; entRole: string;
  region: string; monthlyTarget: number; weeklyTarget: number;
  pending: boolean; status: string; lastLoginAt: string | null;
};
type CompanyDetail = {
  companyId: string; name: string; domain: string; logoUrl: string; ownerEmail: string;
  plan: string; seats: number; used: number; available: number; createdAt: string | null;
};
export type DrawerTab = "members" | "modules" | "workspaces";

const ROLE_TONE: Record<string, string> = {
  ent_admin: "bg-violet-50 text-violet-700 border-violet-200",
  sdr: "bg-sky-50 text-sky-700 border-sky-200",
  ae: "bg-emerald-50 text-emerald-700 border-emerald-200",
};
const ROLE_NAME: Record<string, string> = { ent_admin: "Head of SDR", sdr: "SDR", ae: "Account Executive" };

function when(iso: string | null): string {
  if (!iso) return "never";
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  return d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
}

export default function CompanyMembersDrawer({ actorEmail, companyId, canManage = false, initialTab = "members", onClose, onChanged, onModulesSaved }: {
  actorEmail: string; companyId: string; canManage?: boolean; initialTab?: DrawerTab;
  onClose: () => void; onChanged?: () => void; onModulesSaved?: (m: CompanyModules) => void;
}) {
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [modules, setModules] = useState<CompanyModules | undefined>(undefined);
  const [tab, setTab] = useState<DrawerTab>(initialTab);
  const [q, setQ] = useState("");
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
    if (!canManage) return;
    let cancelled = false;
    fetch(`/api/admin/company-modules?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { modules?: Record<string, CompanyModules> } | null) => { if (!cancelled && j?.modules) setModules(j.modules[companyId]); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [actorEmail, companyId, canManage]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
  const needle = q.trim().toLowerCase();
  const shown = needle ? members.filter((m) => `${m.name} ${m.email} ${m.region}`.toLowerCase().includes(needle)) : members;
  const tabs: Array<{ key: DrawerTab; label: string; icon: typeof Users; count?: number }> = [
    { key: "members", label: "Members", icon: Users, count: members.length },
    ...(canManage ? [{ key: "modules" as const, label: "Modules", icon: LayoutGrid }] : []),
    { key: "workspaces", label: "SDR workspaces", icon: FolderKanban, count: projects.length },
  ];

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <aside className="fixed z-[70] top-0 right-0 h-full w-full max-w-2xl bg-white shadow-2xl border-l border-slate-200 flex flex-col">
        <header className="px-6 pt-5 pb-0 border-b border-slate-100 shrink-0">
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-xl bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center text-[16px] font-bold shrink-0 overflow-hidden">
              {company?.logoUrl ? <img src={company.logoUrl} alt="" className="w-full h-full object-cover" /> : (company?.name || "?").charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[17px] font-bold text-slate-900 truncate">{company?.name || "Company"}</h2>
              <p className="text-[12px] text-slate-500 truncate">{company?.domain || companyId}{company?.ownerEmail ? ` · admin ${company.ownerEmail}` : ""}</p>
            </div>
            <button onClick={onClose} className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0" title="Close"><X size={18} /></button>
          </div>

          {company && (
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                { label: "Plan", value: company.plan || "—", sub: "" },
                { label: "Seats", value: `${company.used} / ${company.seats || "∞"}`, sub: company.seats ? `${company.available} free` : "no limit" },
                { label: "SDR workspaces", value: String(projects.length), sub: "" },
              ].map((c) => (
                <div key={c.label} className="rounded-xl bg-slate-50 px-3.5 py-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{c.label}</p>
                  <p className="text-[15px] font-bold text-slate-900 mt-0.5 capitalize tabular-nums truncate">{c.value}</p>
                  {c.sub && <p className="text-[11px] text-slate-400">{c.sub}</p>}
                </div>
              ))}
            </div>
          )}

          <nav className="mt-4 -mb-px flex items-center gap-1">
            {tabs.map((t) => {
              const on = tab === t.key;
              return (
                <button key={t.key} onClick={() => setTab(t.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-[13px] font-semibold border-b-2 transition-colors ${on ? "border-[var(--select-border)] text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
                  <t.icon size={14} className={on ? "text-[var(--select)]" : "text-slate-400"} />
                  {t.label}
                  {typeof t.count === "number" && <span className={`text-[10.5px] font-bold px-1.5 py-px rounded-full tabular-nums ${on ? "bg-[var(--select-soft)] text-[var(--select)]" : "bg-slate-100 text-slate-500"}`}>{t.count}</span>}
                </button>
              );
            })}
          </nav>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-red-50 border border-red-100 text-red-600 text-[13px]">
              <AlertTriangle size={15} className="shrink-0" /> {error}
            </div>
          )}

          {overSeats && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>This company has <b>{company!.used}</b> members against <b>{company!.seats}</b> seats. Raise the seat count on the Organizations page, or the next invite will be over its plan.</span>
            </div>
          )}

          {loading ? (
            <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skln h-16 rounded-xl" />)}</div>
          ) : !company ? null : tab === "members" ? (
            <>
              {members.length > 4 && (
                <div className="relative">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or region"
                    className="w-full pl-9 pr-3 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#8B2E3A] focus:ring-2 focus:ring-[#8B2E3A]/10" />
                </div>
              )}
              {shown.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-5 py-12 text-center">
                  <Users size={22} className="mx-auto text-slate-300" />
                  <p className="mt-2 text-[13px] font-semibold text-slate-600">{members.length === 0 ? "Nobody has joined this company yet" : "No one matches that search"}</p>
                </div>
              ) : (
                <ul className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                  {shown.map((m) => (
                    <li key={m.email} className="px-4 py-3 flex items-center gap-3 hover:bg-slate-50/60">
                      <span className={`w-9 h-9 rounded-full grid place-items-center text-[12.5px] font-bold shrink-0 ${m.entRole === "ent_admin" ? "bg-violet-100 text-violet-700" : "bg-slate-100 text-slate-600"}`}>
                        {(m.name || m.email || "?").charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-semibold text-slate-900 truncate flex items-center gap-1.5">
                          {m.name || m.email}
                          {m.entRole === "ent_admin" && <ShieldCheck size={13} className="text-violet-600 shrink-0" />}
                          {m.pending && <span className="text-[9.5px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-px">invited</span>}
                        </p>
                        <p className="text-[11.5px] text-slate-500 truncate">{m.email}</p>
                        <div className="mt-1 flex items-center gap-3 flex-wrap text-[11px] text-slate-400">
                          {m.region && <span className="inline-flex items-center gap-1"><MapPin size={10} /> {m.region}</span>}
                          {m.monthlyTarget > 0 && <span className="inline-flex items-center gap-1"><Target size={10} /> {m.monthlyTarget}/mo</span>}
                          <span className="inline-flex items-center gap-1"><Clock size={10} /> last seen {when(m.lastLoginAt)}</span>
                        </div>
                        {rowError?.email === m.email && (
                          <p className="mt-1.5 text-[11px] font-semibold text-red-600 inline-flex items-start gap-1">
                            <AlertTriangle size={11} className="mt-px shrink-0" /> {rowError.text}
                          </p>
                        )}
                      </div>
                      {canManage ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <select
                            value={m.entRole}
                            disabled={busyEmail === m.email}
                            onChange={(e) => void act(m.email, { action: "role", entRole: e.target.value })}
                            className={`text-[11px] font-semibold border rounded-full px-2.5 py-1 cursor-pointer focus:outline-none focus:ring-2 focus:ring-slate-200 disabled:opacity-40 ${ROLE_TONE[m.entRole] || "bg-white text-slate-700 border-slate-200"}`}
                            title="Set this person's role in the company"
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
                              title="Remove this person's login. Their workspace and its data stay with the company."
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className={`text-[11px] font-semibold border rounded-full px-2.5 py-1 shrink-0 ${ROLE_TONE[m.entRole] || "bg-slate-50 text-slate-600 border-slate-200"}`}>{ROLE_NAME[m.entRole] || m.role}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {canManage && members.length > 0 && (
                <p className="text-[11.5px] text-slate-400">Removing somebody deletes their login only. Their workspace and everything in it stays with the company.</p>
              )}
            </>
          ) : tab === "modules" ? (
            <div>
              <p className="text-[12.5px] text-slate-500">Choose which parts of Harvin this company&apos;s team can use. Changes apply to every member of {company.name}.</p>
              {modules ? (
                <CompanyModulesCard actor={actorEmail} companyId={companyId} value={modules}
                  onSaved={(m) => { setModules(m); onModulesSaved?.(m); }} />
              ) : (
                <div className="skln h-40 rounded-xl mt-3" />
              )}
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 px-5 py-12 text-center">
              <FolderKanban size={22} className="mx-auto text-slate-300" />
              <p className="mt-2 text-[13px] font-semibold text-slate-600">No SDR workspaces yet</p>
            </div>
          ) : (
            <ul className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {projects.map((p) => (
                <li key={p.id} className="px-4 py-3 text-[13px] text-slate-800 flex items-center justify-between gap-3 hover:bg-slate-50/60">
                  <span className="truncate font-medium">{p.name}</span>
                  <span className="text-[11px] text-slate-400 font-mono shrink-0">{p.id}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}
