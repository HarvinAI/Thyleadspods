"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { LayoutDashboard, CalendarCheck, FolderKanban, ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, Clock, Send, Shield, Inbox, Megaphone, Building2, FileText, FileSignature, Mail, Users, BarChart3, Trophy, KeyRound, CalendarClock, Activity, Settings, Phone, PhoneCall, BadgeCheck, Star, Target, Search, Headphones, CreditCard, Database, PenLine, SearchCode, Flag, ScrollText, UserSearch, Wallet, Briefcase, Receipt, Calculator, Award, Landmark, Radar } from "lucide-react";
import { UserAvatar } from "@/components/user-avatar";
import { usePods } from "@/lib/thyleads/pod-context";
import { useData } from "@/lib/data-context";
import { teamRows, useTeamMembers } from "@/lib/thyleads/team-members";
import { useAuth } from "@/lib/auth-context";
import { useSidebar } from "@/lib/sidebar-context";
import { SDR_SECTIONS, sdrWorkspaceId } from "@/lib/enterprise/sdr-workspace";
import { HARVIN_LOGO } from "@/lib/base-path";
import { useDefaultTheme } from "@/lib/theme";
import ThemeSwitch from "@/components/theme-switch";
import WorkspaceSwitch, { inSubtrack, useRememberThyleadsPath } from "@/components/subtrack/workspace-switch";
import { canUseSubtrack } from "@/components/subtrack/access";
import { canUsePayroll } from "@/components/payroll/access";

export default function Sidebar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user, logout } = useAuth();
  const { pods } = usePods();
  const { projects } = useData();

  const team = useTeamMembers(user?.email);
  const allMembers = useMemo(() => teamRows(team, projects), [team, projects]);
  const isAdmin = user?.role === "admin" || user?.role === "superadmin";
  const isSuperadmin = user?.role === "superadmin";
  const isEnterprise = user?.accountType === "enterprise";
  const workspaceName = isEnterprise ? (user?.company?.name || "Workspace") : "Harvin";
  const ENTERPRISE_STANDING: Record<string, string> = {
    ent_admin: "Admin",
    sdr: "SDR",
    ae: "Account Executive",
  };
  const standing = isEnterprise
    ? (ENTERPRISE_STANDING[String(user?.entRole || "")] || "SDR")
    : (user?.role === "superadmin" ? "Super Admin" : isAdmin ? "Admin" : user?.name || "");

  const ENTERPRISE_LABELS: Record<string, string> = {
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
  const isPlatformSide = user?.accountType !== "enterprise" || !!user?.impersonating;
  const isPod = user?.role === "pod";
  const [pendingCount, setPendingCount] = useState(0);
  const { collapsed, toggle } = useSidebar();
  useDefaultTheme("dark");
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

  const [support, setSupport] = useState<{ agent: boolean; waiting: number }>({ agent: false, waiting: 0 });
  useEffect(() => {
    if (!user?.email || user.accountType === "enterprise") return;
    let off = false;
    const check = () => fetch(`/api/support/agent?view=me&actor=${encodeURIComponent(user.email)}`, { cache: "no-store" }).then((r) => r.json()).then((j) => { if (!off) setSupport({ agent: !!j.agent, waiting: Number(j.waiting) || 0 }); }).catch(() => null);
    void check();
    const t = setInterval(check, 30_000);
    return () => { off = true; clearInterval(t); };
  }, [user?.email, user?.accountType]);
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
    { key: "execution", href: "/execution", icon: Activity, label: "Execution Health", exact: false, roles: ["superadmin"] },
    { key: "reports", href: "/reports", icon: BarChart3, label: "Master Report", exact: false, roles: ["superadmin", "admin"] },
    { key: "onboarding", href: "/onboarding/intake", icon: Send, label: "Onboarding", exact: false, roles: ["superadmin", "admin"] },
    { key: "dialer", href: "/dialer", icon: Phone, label: "Dialer", exact: false, roles: ["superadmin", "admin", "pod"] },
    { key: "twilio", href: "/twilio", icon: PhoneCall, label: "Calling", exact: false, roles: ["superadmin", "admin"] },
    { key: "attendance", href: "/attendance", icon: Clock, label: "Attendance", exact: false, roles: ["superadmin", "admin", "pod"] },
    { key: "leaderboard", href: "/leaderboard", icon: Trophy, label: "Leaderboard", exact: false, roles: ["superadmin", "admin", "pod"] },
    { key: "signatures", href: "/signatures", icon: FileSignature, label: "Signatures", exact: false, roles: ["superadmin", "pod"] },
    { key: "harvin-signature", href: "/harvin-signature", icon: PenLine, label: "Harvin Signature", exact: false, roles: ["superadmin", "admin", "pod"] },
    { key: "organizations", href: "/organizations", icon: Users, label: "Organizations", exact: false, roles: ["superadmin", "admin"] },
    { key: "companies", href: "/companies", icon: Building2, label: "Companies", exact: false, roles: ["superadmin", "admin"] },
    { key: "members", href: "/members", icon: Shield, label: "Members", exact: false, roles: ["superadmin"] },
    { key: "hr-letters", href: "/hr-letters", icon: ScrollText, label: "HR Letters", exact: false, roles: ["superadmin"] },
    { key: "access", href: "/access", icon: KeyRound, label: "Access Control", exact: false, roles: ["superadmin"] },
    { key: "billing", href: "/billing-admin", icon: CreditCard, label: "Billing", exact: false, roles: ["superadmin"] },
    { key: "data-harvest", href: "/data-harvest", icon: Database, label: "Data Harvest", exact: false, roles: ["superadmin"] },
    { key: "people-harvest", href: "/people-harvest", icon: UserSearch, label: "People Harvest", exact: false, roles: ["superadmin"] },
    { key: "harvest-search", href: "/harvest-search", icon: SearchCode, label: "Harvest Search", exact: false, roles: ["superadmin"] },
    { key: "harvin-search", href: "/harvin-search", icon: SearchCode, label: "Harvin Search", exact: false, roles: ["superadmin"] },
    { key: "contact-flags", href: "/contact-flags", icon: Flag, label: "Flagged Contacts", exact: false, roles: ["superadmin"] },
    { key: "support", href: "/support", icon: Headphones, label: "Support Inbox", exact: false, roles: [] },
    { key: "settings", href: "/settings", icon: Settings, label: "Settings", exact: false, roles: ["superadmin", "admin", "pod", "client"] },
  ];
  const SDR_ICONS: Record<string, typeof Inbox> = {
    CalendarClock, Inbox, Megaphone, Users, Building2, BadgeCheck, Star, Target, Radar,
    Search, FileText, BarChart3, Mail, Phone,
  };
  const isEntSdr = isEnterprise && user?.entRole === "sdr";
  const sdrHome = isEntSdr ? sdrWorkspaceId(projects, user) : "";
  const activeTabParam = searchParams.get("tab") || "meetings";
  const sdrNav = SDR_SECTIONS.map((sec) => ({
    key: sec.tab,
    href: `/client/${sdrHome}?tab=${sec.tab}`,
    icon: SDR_ICONS[sec.icon] || FolderKanban,
    label: sec.label,
    exact: false,
    roles: [] as string[],
  }));

  sdrNav.push({ key: "members", href: "/members", icon: Shield, label: "My AEs", exact: true, roles: [] });
  sdrNav.push({ key: "settings", href: "/settings", icon: Settings, label: "Settings", exact: true, roles: [] });

  const navItems = NAV_CATALOG.map((it) => (
    isEnterprise && ENTERPRISE_LABELS[it.key] ? { ...it, label: ENTERPRISE_LABELS[it.key] } : it
  )).filter((it) => {
    if (it.key === "support") return isPlatformSide && support.agent;
    if (it.key === "access") return isSuperadmin;
    if (it.key === "hr-letters") return isPlatformSide && (isSuperadmin || (Array.isArray(accessTabs) && accessTabs.includes(it.key)));
    if (it.key === "billing") return isSuperadmin && isPlatformSide;
    if (it.key === "companies") return isPlatformSide && it.roles.includes(role);
    if (it.key === "settings") return true;
    if (it.key === "execution") return isSuperadmin && isPlatformSide;
    if (it.key === "harvin-signature" && !isPlatformSide) return false;
    if (it.key === "twilio" && isEnterprise) return false;
    if (Array.isArray(accessTabs)) return accessTabs.includes(it.key);
    return it.roles.includes(role);
  });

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

  const subsAccess = canUseSubtrack(user);
  const onlySubs = subsAccess && navItems.every((it) => it.key === "settings");
  const subsMode = subsAccess && (onlySubs || inSubtrack(pathname));
  const SUBS_NAV = [
    { key: "subs", href: "/subscriptions", icon: Wallet, label: "Subscriptions", exact: true, roles: [] as string[] },
    { key: "subs-clients", href: "/subscriptions/clients", icon: Briefcase, label: "Clients", exact: false, roles: [] as string[] },
    { key: "subs-invoices", href: "/subscriptions/invoices", icon: Receipt, label: "Invoices", exact: false, roles: [] as string[] },
    { key: "subs-salary", href: "/subscriptions/salary", icon: Calculator, label: "Salary", exact: false, roles: [] as string[] },
    { key: "subs-incentives", href: "/subscriptions/incentives", icon: Award, label: "Incentive Tracker", exact: false, roles: [] as string[] },
    ...(canUsePayroll(user) ? [{ key: "subs-payroll", href: "/subscriptions/payroll", icon: Landmark, label: "Payroll", exact: false, roles: [] as string[] }] : []),
  ];
  const shown = subsMode ? SUBS_NAV : items;
  const router = useRouter();
  useRememberThyleadsPath();
  useEffect(() => {
    if (onlySubs && pathname && !inSubtrack(pathname)) router.replace("/subscriptions");
  }, [onlySubs, pathname, router]);

  const isItemActive = (item: { key: string; href: string; exact: boolean }) => {
    if (isEntSdr && sdrHome && item.href.startsWith("/client/")) {
      return pathname === `/client/${sdrHome}` && activeTabParam === item.key;
    }
    return item.exact ? pathname === item.href : pathname.startsWith(item.href);
  };

  if (collapsed) {
    return (
      <aside className="theme-static w-16 bg-[#0D0D0C] text-slate-300 h-screen max-h-screen overflow-y-auto overflow-x-hidden [scrollbar-width:none] flex flex-col items-center border-r border-neutral-800 py-3 shrink-0 z-10 transition-all duration-200">
        <img src={HARVIN_LOGO} alt="Harvin" width={36} height={36} className="mb-2" />

        <button onClick={toggle} className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 transition-colors mb-2" title="Expand sidebar">
          <PanelLeftOpen size={18} />
        </button>
        {subsAccess && !onlySubs && <div className="mb-2"><WorkspaceSwitch collapsed /></div>}

        <div className="space-y-1">
          {shown.map((item) => {
            const isActive = isItemActive(item);
            const Icon = item.icon;
            return (
              <Link key={item.href} href={item.href} className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${isActive ? "bg-[var(--select-soft)] text-[#B65463]" : "text-slate-400 hover:text-white hover:bg-white/5"}`} title={item.label === "Members" && pendingCount > 0 ? `Members · ${pendingCount} pending approval${pendingCount === 1 ? "" : "s"}` : item.label}>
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
          <ThemeSwitch collapsed />
          <UserAvatar src={user?.avatarUrl} name={user?.name} size={32} />
          <button onClick={logout} className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors" title="Sign out">
            <LogOut size={18} />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="theme-static w-64 bg-[#0D0D0C] text-slate-300 h-screen max-h-screen overflow-hidden flex flex-col border-r border-neutral-800 font-sans z-10 transition-all duration-200 shrink-0">
      <div className="p-4 flex items-center gap-3 border-b border-neutral-800 shrink-0">
        <img src={HARVIN_LOGO} alt="Harvin" width={32} height={32} />
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold text-white tracking-wide truncate">{workspaceName}</h1>
          <p className="text-[11px] text-slate-400 truncate">{standing}</p>
        </div>
        <button onClick={toggle} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors" title="Collapse sidebar">
          <PanelLeftClose size={16} />
        </button>
      </div>
      {subsAccess && !onlySubs && <div className="px-3 pt-3 shrink-0"><WorkspaceSwitch /></div>}

      <div className="flex-1 overflow-y-auto">
        <nav className="p-3 space-y-0.5">
          {shown.map((item) => {
            const isActive = isItemActive(item);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200 relative ${
                  isActive ? "text-[#B65463] bg-[var(--select-soft)] font-semibold" : "text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                {isActive && <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 bg-[#B65463] rounded-r-full" />}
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

        {isAdmin && !isEnterprise && !subsMode && (
          <div className="p-3 pt-1">
            <button onClick={() => setPodsOpen(!podsOpen)} className="flex items-center justify-between w-full px-3 py-2 group cursor-pointer">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider group-hover:text-slate-300 transition-colors">Members ({allMembers.length})</span>
              <ChevronDown size={14} className={`text-slate-500 transition-transform duration-200 ${podsOpen ? "rotate-180" : ""}`} />
            </button>

            {podsOpen && (
              <div className="space-y-1 mt-1">
                {allMembers.map((m) => (
                  <Link
                    key={m.email}
                    href={`/?as=${encodeURIComponent(m.first)}`}
                    className="px-3 py-2 rounded-lg hover:bg-white/5 transition-all flex items-center gap-2.5 group/mem"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-slate-200 group-hover/mem:text-[#D98A95] transition-colors truncate">{m.first}</p>
                      <p className="text-[10px] text-slate-500 truncate">{m.projects} active client{m.projects === 1 ? "" : "s"}</p>
                    </div>
                  </Link>
                ))}

              </div>
            )}
          </div>
        )}

        {!isAdmin && user?.podId && !subsMode && (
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

      <div className="px-3 py-2 border-t border-neutral-800 shrink-0">
        <ThemeSwitch collapsed={false} />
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
