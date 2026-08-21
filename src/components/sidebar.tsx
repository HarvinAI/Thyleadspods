"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { LayoutDashboard, FolderKanban, Plus, ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, Pencil, Check, Clock, Send, Shield, Inbox, Megaphone, Building2, FileText, FileSignature, Mail, Users, BarChart3, KeyRound, CalendarClock, Activity, Settings } from "lucide-react";
import { usePods } from "@/lib/pod-context";
import { useData } from "@/lib/data-context";
import { useAuth } from "@/lib/auth-context";
import { useNotifications } from "@/lib/notification-context";
import { useSidebar } from "@/lib/sidebar-context";
import ConfirmDelete from "@/components/confirm-delete";

interface UserRow { id: string; name: string; email: string; role: string; podId: string }

function UserAvatar({ src, name, size }: { src?: string; name?: string; size: number }) {
  const [errored, setErrored] = useState(false);
  const initial = name?.[0]?.toUpperCase() ?? "?";
  if (src && !errored) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name || "Profile"}
        width={size}
        height={size}
        referrerPolicy="no-referrer"
        onError={() => setErrored(true)}
        className="rounded-full object-cover ring-2 ring-white/10 shrink-0"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className="rounded-full bg-gradient-to-tr from-[#E56B2C] to-[#C94C1E] flex items-center justify-center font-semibold text-white ring-2 ring-white/10 shrink-0"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      title={name}
    >
      {initial}
    </div>
  );
}

export default function Sidebar() {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const { pods, addPod, deletePod, updatePodMembers } = usePods();
  const { projects } = useData();
  const { addNotification } = useNotifications();

  const allMembers = useMemo(() => {
    const m = new Map<string, { firstName: string; podId: string; podName: string; podColor: string }>();
    for (const pod of pods) {
      for (const member of pod.members) {
        const firstName = member.split(" ")[0];
        const key = firstName.toLowerCase();
        if (!m.has(key)) m.set(key, { firstName, podId: pod.id, podName: pod.name, podColor: pod.color });
      }
    }
    for (const p of projects) {
      for (const member of p.assignedMembers || []) {
        const firstName = member.split(" ")[0];
        const key = firstName.toLowerCase();
        if (!m.has(key)) m.set(key, { firstName, podId: "", podName: "", podColor: "bg-slate-500" });
      }
    }
    return Array.from(m.values()).sort((a, b) => a.firstName.localeCompare(b.firstName));
  }, [pods, projects]);
  const [editingPodId, setEditingPodId] = useState<string | null>(null);
  const [editMembers, setEditMembers] = useState("");
  const [allUsers, setAllUsers] = useState<UserRow[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const isAdmin = user?.role === "admin" || user?.role === "superadmin";
  const isSuperadmin = user?.role === "superadmin";
  const isEnterprise = user?.accountType === "enterprise";
  const workspaceName = isEnterprise ? (user?.company?.name || "Workspace") : "Harvin";
  const standing = isEnterprise
    ? (user?.entRole === "ent_admin" ? "Super Admin" : "Member")
    : (user?.role === "superadmin" ? "Super Admin" : isAdmin ? "Admin" : user?.name || "");

  // "Master X" is what these screens are called on our side, where they span every
  // client. Inside one company they span nothing — they are simply that company's
  // meetings, inbox and team, and reading "Master" implies a scope they do not have.
  const ENTERPRISE_LABELS: Record<string, string> = {
    dashboard: "Dashboard",
    "master-meetings": "Meeting Details",
    inbox: "Inbox",
    members: "Team",
    attendance: "Team Attendance",
  };
  // The platform side of the product — never an enterprise tenant.
  const isPlatformSide = user?.accountType !== "enterprise" || !!user?.impersonating;
  const isPod = user?.role === "pod";
  const [pendingCount, setPendingCount] = useState(0);
  const { collapsed, toggle } = useSidebar();
  const [podsOpen, setPodsOpen] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [podName, setPodName] = useState("");
  const [newPodMembers, setNewPodMembers] = useState<string[]>([]);
  const [newPodSearch, setNewPodSearch] = useState("");
  const [manageTeamsOpen, setManageTeamsOpen] = useState(false);

  useEffect(() => {
    if (!isAdmin || !user?.email) { setAllUsers([]); return; }
    if (!editingPodId && !showForm) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/users?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setAllUsers(data.users || []);
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [isAdmin, user?.email, editingPodId, showForm]);

  useEffect(() => {
    if (!isSuperadmin || !user?.email) { setPendingCount(0); return; }
    let cancelled = false;
    async function refresh() {
      try {
        const res = await fetch(`/api/auth/approvals?requester=${encodeURIComponent(user!.email)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setPendingCount((data.pending || []).length);
      } catch {}
    }
    refresh();
    const t = setInterval(refresh, 60_000);
    return () => { cancelled = true; clearInterval(t); };
  }, [isSuperadmin, user?.email]);

  function handleAddPod() {
    const name = podName.trim();
    if (!name || newPodMembers.length === 0) return;
    addPod(name, newPodMembers);
    setPodName("");
    setNewPodMembers([]);
    setNewPodSearch("");
    setShowForm(false);
  }

  const accessTabs = user?.accessTabs;
  const role = user?.role || "";
  const NAV_CATALOG: Array<{ key: string; href: string; icon: typeof Inbox; label: string; exact: boolean; roles: string[] }> = [
    { key: "dashboard", href: "/", icon: isAdmin ? LayoutDashboard : FolderKanban, label: isAdmin ? "Dashboard" : "My Projects", exact: true, roles: ["superadmin", "admin", "pod"] },
    { key: "master-meetings", href: "/master-meetings", icon: CalendarClock, label: "Master Meetings", exact: false, roles: ["superadmin", "admin"] },
    { key: "inbox", href: "/inbox", icon: Inbox, label: "Master Inbox", exact: false, roles: ["superadmin", "admin", "pod"] },
    { key: "campaigns", href: "/campaigns", icon: Megaphone, label: "Master Campaigns", exact: false, roles: ["superadmin", "admin"] },
    { key: "templates", href: "/templates", icon: FileText, label: "Template Library", exact: false, roles: ["superadmin", "admin"] },
    { key: "accounts", href: "/master-accounts", icon: Building2, label: "Master Accounts", exact: false, roles: ["superadmin", "admin", "pod"] },
    { key: "mailboxes", href: "/mailboxes", icon: Mail, label: "Master Infra", exact: false, roles: ["superadmin", "admin"] },
    { key: "execution", href: "/execution", icon: Activity, label: "Execution Health", exact: false, roles: ["superadmin", "admin"] },
    { key: "reports", href: "/reports", icon: BarChart3, label: "Master Report", exact: false, roles: ["superadmin", "admin"] },
    { key: "onboarding", href: "/onboarding/intake", icon: Send, label: "Onboarding", exact: false, roles: ["superadmin", "admin"] },
    { key: "attendance", href: "/attendance", icon: Clock, label: "Attendance", exact: false, roles: ["superadmin", "admin", "pod"] },
    { key: "signatures", href: "/signatures", icon: FileSignature, label: "Signatures", exact: false, roles: ["superadmin", "pod"] },
    { key: "organizations", href: "/organizations", icon: Users, label: "Organizations", exact: false, roles: ["superadmin", "admin"] },
    { key: "companies", href: "/companies", icon: Building2, label: "Companies", exact: false, roles: ["superadmin", "admin"] },
    { key: "members", href: "/members", icon: Shield, label: "Members", exact: false, roles: ["superadmin"] },
    { key: "access", href: "/access", icon: KeyRound, label: "Access Control", exact: false, roles: ["superadmin"] },
    // Everyone has an account, so everyone has settings for it. Kept out of the tab-grant
    // system on purpose: a grant that could remove it would lock someone out of their own
    // security controls.
    { key: "settings", href: "/settings", icon: Settings, label: "Settings", exact: false, roles: ["superadmin", "admin", "pod", "client"] },
  ];
  const navItems = NAV_CATALOG.map((it) => (
    isEnterprise && ENTERPRISE_LABELS[it.key] ? { ...it, label: ENTERPRISE_LABELS[it.key] } : it
  )).filter((it) => {
    if (it.key === "access") return isSuperadmin;
    // Enterprise tenants are a platform-owner concern; an enterprise user must never be
    // offered a list of the other companies on the platform.
    if (it.key === "companies") return isPlatformSide && it.roles.includes(role);
    if (it.key === "settings") return true;
    if (Array.isArray(accessTabs)) return accessTabs.includes(it.key);
    return it.roles.includes(role);
  });

  if (collapsed) {
    return (
      <aside className="w-16 bg-[#0D0D0C] text-slate-300 h-screen flex flex-col items-center border-r border-neutral-800 py-3 shrink-0 z-10 transition-all duration-200">
        <img src="/harvin-logo.png" alt="Harvin" width={36} height={36} className="mb-2" />

        <button onClick={toggle} className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 transition-colors mb-2" title="Expand sidebar">
          <PanelLeftOpen size={18} />
        </button>

        <div className="space-y-1">
          {navItems.map((item) => {
            const isActive = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link key={item.href} href={item.href} className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${isActive ? "bg-[#C94C1E]/20 text-[#E56B2C]" : "text-slate-400 hover:text-white hover:bg-white/5"}`} title={item.label === "Members" && pendingCount > 0 ? `Members · ${pendingCount} pending approval${pendingCount === 1 ? "" : "s"}` : item.label}>
                <Icon size={20} />
                {item.href === "/members" && pendingCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 text-[9px] font-bold bg-amber-500 text-white rounded-full">
                    {pendingCount}
                  </span>
                )}
              </Link>
            );
          })}
        </div>

        <div className="flex-1" />

        <div className="space-y-2 flex flex-col items-center">
          <UserAvatar src={user?.avatarUrl} name={user?.name} size={32} />
          <button onClick={logout} className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors" title="Sign out">
            <LogOut size={18} />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="w-64 bg-[#0D0D0C] text-slate-300 h-screen flex flex-col border-r border-neutral-800 font-sans z-10 transition-all duration-200">
      <div className="p-4 flex items-center gap-3 border-b border-neutral-800 shrink-0">
        <img src="/harvin-logo.png" alt="Harvin" width={32} height={32} />
        <div className="flex-1 min-w-0">
          {/* Inside a company's own workspace the header names the company, not the
              product, and says what this person is in it. Their agency role is "pod" by
              design — it exists so signing up implies nothing on our side — and reading
              that back to them said "Member" of a workspace they own. */}
          <h1 className="text-base font-bold text-white tracking-wide truncate">{workspaceName}</h1>
          <p className="text-[11px] text-slate-400 truncate">{standing}</p>
        </div>
        <button onClick={toggle} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors" title="Collapse sidebar">
          <PanelLeftClose size={16} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <nav className="p-3 space-y-0.5">
          {navItems.map((item) => {
            const isActive = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 relative ${
                  isActive ? "text-[#E56B2C] bg-[#C94C1E]/20 font-semibold" : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                {isActive && <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-[#E56B2C] rounded-r-full" />}
                <Icon size={18} />
                <span className="text-sm flex-1">{item.label}</span>
                {item.href === "/members" && pendingCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold bg-amber-500 text-white rounded-full">
                    {pendingCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Pods are the agency's own teams — who of ours works which client. Inside a
            company's workspace they describe nothing, and the names in them are our staff,
            so listing them there put Thyleads people in a customer's sidebar. */}
        {isAdmin && !isEnterprise && (
          <div className="p-3 pt-1">
            <button onClick={() => setPodsOpen(!podsOpen)} className="flex items-center justify-between w-full px-3 py-2 group cursor-pointer">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider group-hover:text-slate-300 transition-colors">Members ({allMembers.length})</span>
              <ChevronDown size={14} className={`text-slate-500 transition-transform duration-200 ${podsOpen ? "rotate-180" : ""}`} />
            </button>

            {podsOpen && (
              <div className="space-y-1 mt-1">
                {allMembers.map((m) => {
                  const projectsForMember = projects.filter((p) => (p.assignedMembers || []).some((x) => x.toLowerCase() === m.firstName.toLowerCase()));
                  return (
                    <Link
                      key={m.firstName}
                      href={`/?as=${encodeURIComponent(m.firstName)}`}
                      className="px-3 py-2 rounded-lg hover:bg-white/5 transition-all flex items-center gap-2.5 group/mem"
                    >
                      <div className={`w-2 h-2 rounded-full shrink-0 ${m.podColor}`} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-200 group-hover/mem:text-[#F48E56] transition-colors truncate">{m.firstName}</p>
                        <p className="text-[10px] text-slate-500 truncate">{projectsForMember.length} project{projectsForMember.length === 1 ? "" : "s"}{m.podName ? ` · ${m.podName}` : ""}</p>
                      </div>
                    </Link>
                  );
                })}

                <button
                  onClick={() => setManageTeamsOpen((v) => !v)}
                  className="flex items-center justify-between w-full px-3 py-2 mt-2 border-t border-neutral-800 text-[10px] font-semibold text-slate-500 hover:text-slate-300 uppercase tracking-wider transition-colors"
                >
                  <span>Manage teams ({pods.length})</span>
                  <ChevronDown size={12} className={`transition-transform ${manageTeamsOpen ? "rotate-180" : ""}`} />
                </button>

                {manageTeamsOpen && (<>
                {pods.map((pod) => (
                  <div key={pod.id}>
                    {editingPodId === pod.id ? (
                      <div className="px-3 py-2 rounded-lg bg-neutral-900 border border-neutral-800 space-y-2">
                        <p className="text-xs font-semibold text-slate-300">{pod.name} — Edit Members</p>
                        {pod.members.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {pod.members.map((mn) => {
                              const u = allUsers.find((x) => x.name.toLowerCase() === mn.toLowerCase() || x.name.split(" ")[0].toLowerCase() === mn.toLowerCase());
                              return (
                                <span key={mn} className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-neutral-900 border border-neutral-800 rounded text-[11px] text-slate-200" title={u?.email || ""}>
                                  {mn}
                                  <button
                                    onClick={() => updatePodMembers(pod.id, pod.members.filter((x) => x !== mn))}
                                    className="text-slate-500 hover:text-red-400"
                                    title={`Remove ${mn} from ${pod.name}`}
                                  >×</button>
                                </span>
                              );
                            })}
                          </div>
                        )}
                        <input
                          type="text"
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                          className="w-full px-2 py-1 bg-neutral-900 border border-neutral-800 rounded text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-[#E56B2C]"
                          placeholder="Search by name or email…"
                          autoFocus
                        />
                        <div className="max-h-48 overflow-y-auto border border-neutral-800 rounded bg-neutral-900">
                          {(() => {
                            const q = memberSearch.trim().toLowerCase();
                            const candidates = allUsers
                              .filter((u) => ["pod", "admin", "superadmin"].includes(u.role))
                              .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
                            if (candidates.length === 0) {
                              return <div className="px-2 py-3 text-[11px] text-slate-500 text-center">{allUsers.length === 0 ? "Loading users…" : "No matches"}</div>;
                            }
                            return candidates.map((u) => {
                              const firstName = u.name.split(" ")[0];
                              const isMember = pod.members.some((m) => m.toLowerCase() === firstName.toLowerCase() || m.toLowerCase() === u.name.toLowerCase());
                              return (
                                <button
                                  key={u.id}
                                  type="button"
                                  onClick={() => {
                                    if (isMember) {
                                      updatePodMembers(pod.id, pod.members.filter((m) => m.toLowerCase() !== firstName.toLowerCase() && m.toLowerCase() !== u.name.toLowerCase()));
                                    } else {
                                      updatePodMembers(pod.id, [...pod.members, firstName]);
                                      addNotification(`You've been added to ${pod.name}`, "pod", pod.id, u.email);
                                    }
                                  }}
                                  className={`w-full text-left px-2 py-1.5 text-xs flex items-center justify-between gap-2 hover:bg-white/5 transition-colors ${isMember ? "bg-[#C94C1E]/20" : ""}`}
                                >
                                  <div className="min-w-0">
                                    <p className="font-medium text-slate-100 truncate">{u.name}</p>
                                    <p className="text-[10px] text-slate-400 truncate font-mono">{u.email}</p>
                                  </div>
                                  {isMember ? (
                                    <span className="text-[10px] font-semibold text-[#F48E56] shrink-0">In pod ✓</span>
                                  ) : (
                                    <span className="text-[10px] font-semibold text-slate-500 shrink-0">+ Add</span>
                                  )}
                                </button>
                              );
                            });
                          })()}
                        </div>
                        <div className="flex gap-1.5">
                          <button onClick={() => { setEditingPodId(null); setMemberSearch(""); }} className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 text-slate-200 text-xs rounded transition-colors">Done</button>
                          {editMembers.trim() && (
                            <button onClick={() => { updatePodMembers(pod.id, editMembers.split(",").map((m) => m.trim()).filter(Boolean)); setEditingPodId(null); setMemberSearch(""); }} className="flex items-center gap-1 px-2 py-1 bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 text-slate-200 text-xs font-medium rounded transition-colors" title="Bulk replace via comma list"><Check size={11} /> Replace all</button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="px-3 py-2 rounded-lg hover:bg-white/5 transition-all group/pod flex items-start gap-2.5">
                        <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${pod.color}`} />
                        <div className="flex-1 min-w-0">
                          <Link href={`/pod/${pod.id}`} className="text-sm font-medium text-slate-200 group-hover/pod:text-[#F48E56] transition-colors hover:underline">{pod.name}</Link>
                          <p className="text-[11px] text-slate-500 line-clamp-1">{pod.members.join(", ")}</p>
                        </div>
                        <div className="shrink-0 flex items-center gap-0.5 opacity-0 group-hover/pod:opacity-100 transition-all" onClick={(e) => e.stopPropagation()}>
                          <button onClick={() => { setEditingPodId(pod.id); setEditMembers(pod.members.join(", ")); }} className="p-1 rounded text-slate-400 hover:text-[#F48E56] hover:bg-white/5 transition-colors"><Pencil size={11} /></button>
                          <ConfirmDelete onConfirm={() => deletePod(pod.id)} size={11} />
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                {showForm ? (
                  <div className="mx-1 mt-1 p-3 rounded-lg bg-neutral-900 border border-neutral-800 space-y-2">
                    <input type="text" placeholder="Team name" value={podName} onChange={(e) => setPodName(e.target.value)} className="w-full px-2.5 py-1.5 bg-neutral-900 border border-neutral-800 rounded-md text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-[#E56B2C]" />

                    {newPodMembers.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {newPodMembers.map((mn) => (
                          <span key={mn} className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-neutral-900 border border-neutral-800 rounded text-[11px] text-slate-200">
                            {mn}
                            <button
                              onClick={() => setNewPodMembers((prev) => prev.filter((x) => x !== mn))}
                              className="text-slate-500 hover:text-red-400"
                              title={`Remove ${mn}`}
                            >×</button>
                          </span>
                        ))}
                      </div>
                    )}

                    <input
                      type="text"
                      value={newPodSearch}
                      onChange={(e) => setNewPodSearch(e.target.value)}
                      placeholder="Search members by name or email…"
                      className="w-full px-2.5 py-1.5 bg-neutral-900 border border-neutral-800 rounded-md text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-[#E56B2C]"
                    />

                    <div className="max-h-48 overflow-y-auto border border-neutral-800 rounded bg-neutral-900">
                      {(() => {
                        const q = newPodSearch.trim().toLowerCase();
                        const candidates = allUsers
                          .filter((u) => ["pod", "admin", "superadmin"].includes(u.role))
                          .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
                        if (candidates.length === 0) {
                          return <div className="px-2 py-3 text-[11px] text-slate-500 text-center">{allUsers.length === 0 ? "Loading users…" : "No matches"}</div>;
                        }
                        return candidates.map((u) => {
                          const firstName = u.name.split(" ")[0];
                          const isSelected = newPodMembers.some((m) => m.toLowerCase() === firstName.toLowerCase() || m.toLowerCase() === u.name.toLowerCase());
                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => {
                                if (isSelected) {
                                  setNewPodMembers((prev) => prev.filter((m) => m.toLowerCase() !== firstName.toLowerCase() && m.toLowerCase() !== u.name.toLowerCase()));
                                } else {
                                  setNewPodMembers((prev) => [...prev, firstName]);
                                }
                              }}
                              className={`w-full text-left px-2 py-1.5 text-xs flex items-center justify-between gap-2 hover:bg-white/5 transition-colors ${isSelected ? "bg-[#C94C1E]/20" : ""}`}
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-slate-100 truncate">{u.name}</p>
                                <p className="text-[10px] text-slate-400 truncate font-mono">{u.email}</p>
                              </div>
                              {isSelected ? (
                                <span className="text-[10px] font-semibold text-[#F48E56] shrink-0">Selected ✓</span>
                              ) : (
                                <span className="text-[10px] font-semibold text-slate-500 shrink-0">+ Add</span>
                              )}
                            </button>
                          );
                        });
                      })()}
                    </div>

                    <div className="flex gap-2">
                      <button onClick={handleAddPod} disabled={!podName.trim() || newPodMembers.length === 0} className="flex-1 py-1.5 bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium rounded-md transition-colors">Add team</button>
                      <button onClick={() => { setShowForm(false); setPodName(""); setNewPodMembers([]); setNewPodSearch(""); }} className="px-3 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-slate-200 text-sm rounded-md transition-colors">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <button onClick={() => setShowForm(true)} className="flex items-center gap-2 w-full px-3 py-2 text-xs text-slate-500 hover:text-[#F48E56] hover:bg-white/5 rounded-lg transition-colors">
                    <Plus size={13} /> Add team
                  </button>
                )}
                </>)}
              </div>
            )}
          </div>
        )}

        {!isAdmin && user?.podId && (
          <div className="p-3 pt-1">
            <p className="px-3 py-1 text-xs font-semibold text-slate-500 uppercase tracking-wider">Your Team</p>
            {pods.filter((p) => p.id === user.podId).map((pod) => (
              <div key={pod.id} className="px-3 py-2 rounded-lg bg-white/5 flex items-center gap-2.5 mt-1">
                <div className={`w-2 h-2 rounded-full shrink-0 ${pod.color}`} />
                <div>
                  <p className="text-sm font-medium text-slate-200">{pod.name}</p>
                  <p className="text-[11px] text-slate-500">{pod.members.join(", ")}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-3 border-t border-neutral-800 shrink-0">
        <div className="flex items-center gap-3 px-2 py-1.5">
          <UserAvatar src={user?.avatarUrl} name={user?.name} size={32} />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-slate-100 truncate">{user?.name}</p>
            <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
          </div>
          <button onClick={logout} className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors" title="Sign out">
            <LogOut size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
}
