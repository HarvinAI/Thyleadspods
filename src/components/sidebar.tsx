"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import Image from "next/image";
import { LayoutDashboard, CalendarCheck, FolderKanban, ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, Clock, Send, Shield, Inbox, Megaphone, Building2, FileText, FileSignature, Mail, Users, BarChart3, Trophy, KeyRound, CalendarClock, Activity, Settings, Phone, BadgeCheck, Star, Target, Sparkles, Search } from "lucide-react";
import { UserAvatar } from "@/components/user-avatar";
import { usePods } from "@/lib/pod-context";
import { useData } from "@/lib/data-context";
import { useAuth } from "@/lib/auth-context";
import { useSidebar } from "@/lib/sidebar-context";
import { SDR_SECTIONS, sdrWorkspaceId } from "@/lib/sdr-workspace";



export default function Sidebar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, logout } = useAuth();
  // Pods still colour and label a member row; nothing here edits them any more.
  const { pods } = usePods();
  const { projects } = useData();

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
  const isAdmin = user?.role === "admin" || user?.role === "superadmin";
  const isSuperadmin = user?.role === "superadmin";
  const isEnterprise = user?.accountType === "enterprise";
  const workspaceName = isEnterprise ? (user?.company?.name || "Workspace") : "Harvin";
  // Name the job, not the account tier. "Member" is the agency's word for a pod user, and
  // every enterprise person carries role "pod" by design — so the ternary that only knew
  // about ent_admin told an SDR they were a "Member" and an AE the same. Each role reads
  // back as the thing that person actually is.
  const ENTERPRISE_STANDING: Record<string, string> = {
    ent_admin: "Admin",
    sdr: "SDR",
    ae: "Account Executive",
  };
  const standing = isEnterprise
    ? (ENTERPRISE_STANDING[String(user?.entRole || "")] || "SDR")
    : (user?.role === "superadmin" ? "Super Admin" : isAdmin ? "Admin" : user?.name || "");

  // "Master X" is what these screens are called on our side, where they span every
  // client. Inside one company they span nothing — they are simply that company's
  // meetings, inbox and team, and reading "Master" implies a scope they do not have.
  const ENTERPRISE_LABELS: Record<string, string> = {
    // Not "Dashboard": for the head of sales this screen is where the day is run from —
    // the alerts, the funnel and today's calls — and the nav should say so.
    dashboard: "Command Center",
    "master-meetings": "Meeting Details",
    inbox: "Inbox",
    campaigns: "Campaigns",
    templates: "Templates",
    accounts: "Accounts",
    mailboxes: "Mailboxes",
    reports: "Reports",
    members: "Team",
    attendance: "Team Attendance",
  };
  // The platform side of the product — never an enterprise tenant.
  const isPlatformSide = user?.accountType !== "enterprise" || !!user?.impersonating;
  const isPod = user?.role === "pod";
  const [pendingCount, setPendingCount] = useState(0);
  const { collapsed, toggle } = useSidebar();
  const [podsOpen, setPodsOpen] = useState(false);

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
    { key: "dialer", href: "/dialer", icon: Phone, label: "Dialer", exact: false, roles: ["superadmin", "admin", "pod"] },
    { key: "attendance", href: "/attendance", icon: Clock, label: "Attendance", exact: false, roles: ["superadmin", "admin", "pod"] },
    { key: "leaderboard", href: "/leaderboard", icon: Trophy, label: "Leaderboard", exact: false, roles: ["superadmin", "admin", "pod"] },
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
  // An SDR's whole job lives inside one project — their own. Those sections used to appear
  // as a second rail inside the page, which meant two sidebars offering different things.
  // The sections come up here instead, pointing at that project, so there is one nav and
  // everything in it is already scoped to this person.
  const SDR_ICONS: Record<string, typeof Inbox> = {
    CalendarClock, Inbox, Megaphone, Users, Building2, BadgeCheck, Star, Target, Sparkles,
    Search, FileText, BarChart3, Mail, Phone,
  };
  const isEntSdr = isEnterprise && user?.entRole === "sdr";
  const sdrHome = isEntSdr ? sdrWorkspaceId(projects, user) : "";
  const activeTabParam = searchParams.get("tab") || "meetings";
  const sdrNav = SDR_SECTIONS.map((sec) => ({
    key: sec.tab,
    // Meeting Details is where an SDR starts, so it is also what "home" means for them.
    href: `/client/${sdrHome}?tab=${sec.tab}`,
    icon: SDR_ICONS[sec.icon] || FolderKanban,
    label: sec.label,
    exact: false,
    roles: [] as string[],
  }));

  // Team is not in the section list because it is not a section — it is the only way an SDR
  // adds an account executive, and without it the AE flow has no entry point at all.
  // Not "Team" — an SDR is not looking at the company's team, they are looking at the
  // account executives on their own patch, which is the only roster they administer.
  sdrNav.push({ key: "members", href: "/members", icon: Shield, label: "My AEs", exact: true, roles: [] });
  sdrNav.push({ key: "settings", href: "/settings", icon: Settings, label: "Settings", exact: true, roles: [] });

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

  // Falling back to the catalog when the project cannot be resolved is deliberate: an SDR
  // with no workspace yet still needs a way around the product.
  // The Command Center's detail screens hang off it in the nav. They are not tab grants —
  // they are part of the head of sales' own dashboard — so they are inserted here rather
  // than added to the catalog, where the accessTabs filter would drop them.
  const isEntHead = isEnterprise && user?.entRole === "ent_admin";
  const items = isEntSdr && sdrHome ? sdrNav : navItems;
  if (isEntHead) {
    const at = items.findIndex((it) => it.key === "dashboard");
    if (at !== -1) {
      items.splice(at + 1, 0, {
        key: "meetings-booked",
        href: "/command-center/meetings-booked",
        icon: CalendarCheck,
        label: "Meetings Booked",
        exact: true,
        roles: [],
      });
    }
  }

  // Every SDR section shares one pathname and differs only by ?tab=, so "which page am I
  // on" is the tab, not the path.
  const isItemActive = (item: { key: string; href: string; exact: boolean }) => {
    if (isEntSdr && sdrHome && item.href.startsWith("/client/")) {
      return pathname === `/client/${sdrHome}` && activeTabParam === item.key;
    }
    return item.exact ? pathname === item.href : pathname.startsWith(item.href);
  };

  if (collapsed) {
    return (
      <aside className="w-16 bg-[#0D0D0C] text-slate-300 h-screen flex flex-col items-center border-r border-neutral-800 py-3 shrink-0 z-10 transition-all duration-200">
        <img src="/harvin-logo.png" alt="Harvin" width={36} height={36} className="mb-2" />

        <button onClick={toggle} className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 transition-colors mb-2" title="Expand sidebar">
          <PanelLeftOpen size={18} />
        </button>

        <div className="space-y-1">
          {items.map((item) => {
            const isActive = isItemActive(item);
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
              product, and says what this person does in it — SDR, Account Executive or
              Admin — rather than their agency account tier. */}
          <h1 className="text-base font-bold text-white tracking-wide truncate">{workspaceName}</h1>
          <p className="text-[11px] text-slate-400 truncate">{standing}</p>
        </div>
        <button onClick={toggle} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors" title="Collapse sidebar">
          <PanelLeftClose size={16} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <nav className="p-3 space-y-0.5">
          {items.map((item) => {
            const isActive = isItemActive(item);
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


                {/* The pod editor that used to live here is gone. The agency is organised
                    as people, not teams: every screen that reads a pod already falls back
                    to the member, and the only thing this panel still did was let you
                    build groupings nothing consumed. Members are managed on the Members
                    page, which is where the accounts actually are. */}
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
