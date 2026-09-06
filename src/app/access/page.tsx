"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { ADMIN_TABS, tabsForRole, type ClientAccessLevel } from "@/lib/admin-tabs";
import { ALL_PORTAL_TABS, PORTAL_TAB_LABELS, effectivePortalTabs } from "@/lib/data-types";
import { Shield, Search, Check, Loader2, Eye, Pencil, Ban, Lock } from "lucide-react";

type AccessUser = {
  name: string;
  email: string;
  role: string;
  projectId: string;
  accessTabs: string[] | null;
  clientAccess: Record<string, string>;
  canViewAllAttendance: boolean;
  /**
   * A member of a customer's workspace rather than of ours.
   *
   * Held in the same list so selecting, granting and clearing all work the same way, but
   * marked, because the tabs that mean anything to them are the company surface and their
   * default comes from their company role rather than an agency one.
   */
  isEnterprise?: boolean;
  entRole?: string;
  companyName?: string;
  roleTabs?: string[];
};
type ProjectLite = { id: string; clientName: string; clientPortalTabs: string[] | null };

const ROLE_LABEL: Record<string, string> = { superadmin: "Super Admin", admin: "Admin", pod: "Member", client: "Client" };
const ENT_ROLE_LABEL: Record<string, string> = { ent_admin: "Head of SDR", sdr: "SDR", ae: "Account Exec" };
const ENTERPRISE_TAB_LABEL: Record<string, string> = {
  dashboard: "Dashboard", "master-meetings": "Meeting Details", inbox: "Inbox",
  campaigns: "Campaigns", templates: "Templates", accounts: "Accounts",
  mailboxes: "Mailboxes", reports: "Reports", onboarding: "Onboarding",
  dialer: "Dialer", attendance: "Team Attendance", leaderboard: "Leaderboard",
  signatures: "Signatures", members: "Team",
};
const ROLE_BADGE: Record<string, string> = {
  superadmin: "bg-[#C94C1E]/10 text-[#C94C1E]",
  admin: "bg-sky-50 text-sky-700",
  pod: "bg-emerald-50 text-emerald-700",
  client: "bg-amber-50 text-amber-700",
};

export default function AccessControlPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const [users, setUsers] = useState<AccessUser[]>([]);
  const [projects, setProjects] = useState<ProjectLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedEmail, setSelectedEmail] = useState<string>("");
  const [search, setSearch] = useState("");
  const [savingEmail, setSavingEmail] = useState<string>("");
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    if (hydrated && user && user.role !== "superadmin") router.push("/");
  }, [hydrated, user, router]);

  const load = useCallback(async () => {
    if (!user?.email) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/access?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load"); return; }
      // One list, agency first. A company's people are appended so the same selection,
      // grant and clear machinery covers them without a parallel screen.
      const ent: AccessUser[] = (json.enterpriseUsers || []).map((u: Record<string, unknown>) => ({
        name: String(u.name || ""),
        email: String(u.email || ""),
        role: "pod",
        projectId: "",
        accessTabs: Array.isArray(u.accessTabs) ? (u.accessTabs as string[]) : null,
        clientAccess: {},
        canViewAllAttendance: false,
        isEnterprise: true,
        entRole: String(u.entRole || "sdr"),
        companyName: String(u.companyName || ""),
        roleTabs: Array.isArray(u.roleTabs) ? (u.roleTabs as string[]) : [],
      }));
      setUsers([...(json.users || []), ...ent]);
      setProjects(json.projects || []);
      setError("");
      if (!selectedEmail && (json.users || []).length) {
        const firstStaff = (json.users as AccessUser[]).find((u) => u.role !== "client") || json.users[0];
        setSelectedEmail(firstStaff.email);
      }
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  }, [user?.email, selectedEmail]);

  useEffect(() => { void load(); }, [load]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => !q
      || u.name.toLowerCase().includes(q)
      || u.email.includes(q)
      || (u.companyName || "").toLowerCase().includes(q));
  }, [users, search]);

  const selected = users.find((u) => u.email === selectedEmail) || null;

  const saveUser = useCallback(async (target: AccessUser, patch: { accessTabs?: string[] | null; clientAccess?: Record<string, string>; canViewAllAttendance?: boolean }) => {
    setSavingEmail(target.email);
    setUsers((prev) => prev.map((u) => (u.email === target.email ? { ...u, ...patch } : u)));
    try {
      await fetch("/api/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user?.email, targetEmail: target.email, ...patch }),
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1400);
    } catch {} finally {
      setSavingEmail("");
    }
  }, [user?.email]);

  const isClientUser = selected?.role === "client";
  const tabCatalog = useMemo<Array<{ key: string; label: string }>>(() => {
    if (!selected) return [];
    if (selected.isEnterprise) {
      return Object.keys(ENTERPRISE_TAB_LABEL).map((k) => ({ key: k, label: ENTERPRISE_TAB_LABEL[k] }));
    }
    if (selected.role === "client") return ALL_PORTAL_TABS.map((k) => ({ key: k, label: PORTAL_TAB_LABELS[k] }));
    return ADMIN_TABS.map((t) => ({ key: t.key, label: t.label }));
  }, [selected]);
  const defaultKeys = useMemo<string[]>(() => {
    if (!selected) return [];
    // For a company member the default is what their company role grants, not an agency one.
    if (selected.isEnterprise) return selected.roleTabs || [];
    if (selected.role === "client") return [...ALL_PORTAL_TABS];
    return tabsForRole(selected.role).map((t) => t.key);
  }, [selected]);
  const clientProject = useMemo(() => (selected ? projects.find((p) => p.id === selected.projectId) || null : null), [selected, projects]);
  const effectiveTabs = useMemo(() => {
    if (!selected) return new Set<string>();
    if (selected.role === "client") return new Set<string>(effectivePortalTabs(clientProject ? { clientPortalTabs: clientProject.clientPortalTabs ?? undefined } : null));
    if (Array.isArray(selected.accessTabs)) return new Set(selected.accessTabs);
    return new Set(defaultKeys);
  }, [selected, defaultKeys, clientProject]);

  const saveClientPortalTabs = useCallback(async (projectId: string, tabs: string[]) => {
    setSavingEmail(selected?.email || "");
    setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, clientPortalTabs: tabs } : p)));
    try {
      await fetch("/api/projects", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: projectId, data: { clientPortalTabs: tabs } }),
      });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1400);
    } catch {} finally {
      setSavingEmail("");
    }
  }, [selected?.email]);

  const toggleTab = (key: string) => {
    if (!selected) return;
    const next = new Set(effectiveTabs);
    if (next.has(key)) next.delete(key); else next.add(key);
    if (selected.role === "client") {
      if (selected.projectId) void saveClientPortalTabs(selected.projectId, Array.from(next));
      return;
    }
    const allCatalog = tabCatalog.map((t) => t.key);
    const sameAsDefault = next.size === defaultKeys.length && defaultKeys.every((k) => next.has(k));
    void saveUser(selected, { accessTabs: sameAsDefault ? null : allCatalog.filter((k) => next.has(k)) });
  };

  const setClientLevel = (projectId: string, level: ClientAccessLevel) => {
    if (!selected) return;
    const next = { ...(selected.clientAccess || {}) };
    if (level === "write" && selected.role !== "client") delete next[projectId]; else next[projectId] = level;
    void saveUser(selected, { clientAccess: next });
  };

  if (!hydrated) return null;
  if (user && user.role !== "superadmin") return null;

  return (
    <div className="min-h-screen bg-[#F8F8F7] px-6 lg:px-10 py-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-center gap-2.5 mb-1">
          <span className="w-8 h-8 rounded-xl bg-[#C94C1E] text-white flex items-center justify-center"><Shield size={16} /></span>
          <div>
            <h1 className="text-[22px] font-bold text-slate-900">Access Control</h1>
            <p className="text-[12.5px] text-slate-500">Choose what each member can see and where they can write. Changes apply to their dashboard automatically.</p>
          </div>
          {savedFlash && <span className="ml-3 inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-600"><Check size={13} /> Saved</span>}
        </div>

        {error && <div className="mt-3 bg-rose-50 border border-rose-200 rounded-xl p-3 text-sm text-rose-700">{error}</div>}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-5">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col max-h-[78vh]">
            <div className="p-3 border-b border-slate-100">
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search members…" className="w-full pl-8 pr-2 py-2 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]" />
              </div>
            </div>
            <div className="overflow-y-auto flex-1">
              {loading ? (
                <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
              ) : filteredUsers.length === 0 ? (
                <div className="p-6 text-center text-[12px] text-slate-400">No members found.</div>
              ) : filteredUsers.map((u) => {
                const active = u.email === selectedEmail;
                const restricted = Array.isArray(u.accessTabs) || Object.keys(u.clientAccess || {}).length > 0;
                return (
                  <button key={u.email} onClick={() => setSelectedEmail(u.email)} className={`w-full text-left px-3.5 py-2.5 border-b border-slate-50 flex items-center gap-2.5 transition-colors ${active ? "bg-[#FEF3EE]" : "hover:bg-slate-50"}`}>
                    <span className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-[12px] font-bold shrink-0">{(u.name || u.email).charAt(0).toUpperCase()}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className={`text-[13px] font-semibold truncate ${active ? "text-[#C94C1E]" : "text-slate-900"}`}>{u.name || u.email}</p>
                        {restricted && <Lock size={10} className="text-amber-500 shrink-0" />}
                      </div>
                      <p className="text-[10.5px] text-slate-400 truncate">
                        {u.email}{u.isEnterprise && u.companyName ? ` · ${u.companyName}` : ""}
                      </p>
                    </div>
                    {u.isEnterprise ? (
                      <span className="text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 bg-violet-50 text-violet-700" title={u.companyName}>
                        {ENT_ROLE_LABEL[u.entRole || "sdr"] || "SDR"}
                      </span>
                    ) : (
                      <span className={`text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 ${ROLE_BADGE[u.role] || "bg-slate-100 text-slate-600"}`}>{ROLE_LABEL[u.role] || u.role}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-2 space-y-4">
            {!selected ? (
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-10 text-center text-[13px] text-slate-400">Select a member to manage their access.</div>
            ) : (
              <>
                <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3">
                      <span className="w-10 h-10 rounded-full bg-[#C94C1E]/10 text-[#C94C1E] flex items-center justify-center text-[15px] font-bold">{(selected.name || selected.email).charAt(0).toUpperCase()}</span>
                      <div>
                        <p className="text-[15px] font-bold text-slate-900">{selected.name || selected.email}</p>
                        <p className="text-[12px] text-slate-500">
                          {selected.email} · <span className="font-semibold">
                            {selected.isEnterprise
                              ? `${ENT_ROLE_LABEL[selected.entRole || "sdr"] || "SDR"}${selected.companyName ? ` · ${selected.companyName}` : ""}`
                              : (ROLE_LABEL[selected.role] || selected.role)}
                          </span>
                        </p>
                      </div>
                    </div>
                    {savingEmail === selected.email && <span className="inline-flex items-center gap-1 text-[11.5px] text-slate-400"><Loader2 size={12} className="animate-spin" /> Saving…</span>}
                  </div>
                  {selected.email === user?.email && (
                    <p className="mt-3 text-[11.5px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">You&apos;re editing your own access — don&apos;t hide tabs you still need.</p>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
                  <h3 className="text-[14px] font-bold text-slate-900 mb-1">{isClientUser ? "Visible Portal Tabs" : "Visible Tabs"}</h3>
                  <p className="text-[11.5px] text-slate-500 mb-3">
                    Tick every section this {isClientUser ? "client" : "member"} can open. Unticked tabs disappear from their {isClientUser ? "portal" : "sidebar"}.
                    {selected.isEnterprise && (
                      <> These are <span className="font-semibold">{selected.companyName}</span>&apos;s own tabs. Leave them all
                      at the default and this person keeps whatever their role grants.</>
                    )}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {tabCatalog.map((t) => {
                      const on = effectiveTabs.has(t.key);
                      return (
                        <button key={t.key} onClick={() => toggleTab(t.key)} className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors ${on ? "border-[#C94C1E]/40 bg-[#C94C1E]/5" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
                          <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${on ? "bg-[#C94C1E] text-white" : "bg-slate-100 text-transparent"}`}><Check size={13} /></span>
                          <span className={`text-[13px] font-medium ${on ? "text-slate-900" : "text-slate-500"}`}>{t.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {isClientUser ? (
                  <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
                    <h3 className="text-[14px] font-bold text-slate-900 mb-1">Write Access</h3>
                    <p className="text-[11.5px] text-slate-500 mb-3">Let this client edit &amp; create inside their own portal (campaigns, leads, statuses). Default is view-only.</p>
                    {!selected.projectId ? (
                      <p className="text-[12px] text-slate-400">This client isn&apos;t linked to a project yet.</p>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[13px] font-medium text-slate-800 truncate">{projects.find((p) => p.id === selected.projectId)?.clientName || selected.projectId}</span>
                        <div className="inline-flex bg-slate-100 rounded-lg p-0.5 shrink-0">
                          {([
                            { key: "write" as const, label: "Can Edit", icon: Pencil, cls: "text-[#C94C1E]" },
                            { key: "read" as const, label: "View Only", icon: Eye, cls: "text-sky-700" },
                          ]).map((opt) => {
                            const lvl = (selected.clientAccess?.[selected.projectId] as ClientAccessLevel) || "read";
                            const on = lvl === opt.key;
                            const Icon = opt.icon;
                            return (
                              <button key={opt.key} onClick={() => setClientLevel(selected.projectId, opt.key)} className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-semibold rounded-md transition-colors ${on ? `bg-white shadow-sm ${opt.cls}` : "text-slate-400 hover:text-slate-600"}`}>
                                <Icon size={11} /> {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : selected.isEnterprise ? null : (
                  <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
                    <h3 className="text-[14px] font-bold text-slate-900 mb-1">Client Write Access</h3>
                    <p className="text-[11.5px] text-slate-500 mb-3">Set per client: <span className="font-semibold text-[#C94C1E]">Write</span> = can edit &amp; create, <span className="font-semibold text-sky-700">Read</span> = view only, <span className="font-semibold text-rose-600">None</span> = hidden.</p>
                    {projects.length === 0 ? (
                      <p className="text-[12px] text-slate-400">No clients yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 max-h-[44vh] overflow-y-auto -mx-1 px-1">
                        {projects.map((p) => {
                          const lvl = (selected.clientAccess?.[p.id] as ClientAccessLevel) || "write";
                          return (
                            <div key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                              <span className="text-[13px] font-medium text-slate-800 truncate">{p.clientName}</span>
                              <div className="inline-flex bg-slate-100 rounded-lg p-0.5 shrink-0">
                                {([
                                  { key: "write" as const, label: "Write", icon: Pencil, cls: "text-[#C94C1E]" },
                                  { key: "read" as const, label: "Read", icon: Eye, cls: "text-sky-700" },
                                  { key: "none" as const, label: "None", icon: Ban, cls: "text-rose-600" },
                                ]).map((opt) => {
                                  const on = lvl === opt.key;
                                  const Icon = opt.icon;
                                  return (
                                    <button key={opt.key} onClick={() => setClientLevel(p.id, opt.key)} className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-semibold rounded-md transition-colors ${on ? `bg-white shadow-sm ${opt.cls}` : "text-slate-400 hover:text-slate-600"}`}>
                                      <Icon size={11} /> {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {!isClientUser && !selected.isEnterprise && selected.role !== "superadmin" && (
                  <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-5">
                    <h3 className="text-[14px] font-bold text-slate-900 mb-1">Attendance Visibility</h3>
                    <p className="text-[11.5px] text-slate-500 mb-3">Let this member open the <span className="font-semibold">Member Attendance</span> view and see everyone&apos;s punch-in/out — not just their own.</p>
                    <button
                      onClick={() => void saveUser(selected, { canViewAllAttendance: !selected.canViewAllAttendance })}
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors w-full ${selected.canViewAllAttendance ? "border-[#C94C1E]/40 bg-[#C94C1E]/5" : "border-slate-200 bg-white hover:bg-slate-50"}`}
                    >
                      <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${selected.canViewAllAttendance ? "bg-[#C94C1E] text-white" : "bg-slate-100 text-transparent"}`}><Check size={13} /></span>
                      <span className={`text-[13px] font-medium ${selected.canViewAllAttendance ? "text-slate-900" : "text-slate-500"}`}>Can view all members&apos; attendance</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
