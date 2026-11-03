"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Building2, CalendarDays, Globe2, Target, FileText, LogOut, Mail, Megaphone, Phone,
  PanelLeftClose, PanelLeftOpen, Settings, SquareTerminal, Trophy, Users, Inbox as InboxIcon, Workflow,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useModuleGate, useModules } from "@/lib/enterprise/use-modules";
import { navAllowed } from "@/lib/enterprise/modules";
import { useSidebar } from "@/lib/sidebar-context";
import { DEFAULT_PRESET, resolveRange, type DateRange, type RangePreset } from "@/lib/enterprise/command-center";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import WorkspaceBanner from "@/components/workspace-banner";
import { HeadCornerProvider } from "@/components/enterprise/head/head-corner";
import { HARVIN_LOGO } from "@/lib/base-path";
import { LockedNavItem } from "@/components/enterprise/locked-nav";

export type HeadNavSub = { label: string; href: string; match: string[] };
export type HeadNavItem = { key: string; href: string; label: string; icon: LucideIcon; match: string[]; subs?: HeadNavSub[] };

export const HEAD_NAV: HeadNavItem[] = [
  { key: "command", href: "/", label: "Command Center", icon: SquareTerminal, match: ["/", "/command-center"] },
  { key: "team", href: "/team", label: "Team", icon: Users, match: ["/team"] },
  { key: "meetings", href: "/meetings", label: "Meetings", icon: CalendarDays, match: ["/meetings"] },
  { key: "inbox", href: "/inbox", label: "Inbox", icon: InboxIcon, match: ["/inbox"] },
  { key: "inbound", href: "/inbound", label: "Inbound", icon: Workflow, match: ["/inbound"] },
  {
    key: "database", href: "/data-building", label: "Data Building", icon: Building2, match: ["/data-building", "/accounts", "/leads", "/signals"],
  },
  { key: "tal", href: "/active-tal", label: "Target List", icon: Target, match: ["/active-tal"] },
  { key: "campaigns", href: "/campaigns", label: "Campaigns", icon: Megaphone, match: ["/campaigns"] },
  { key: "templates", href: "/templates", label: "Templates", icon: FileText, match: ["/templates"] },
  { key: "dialer", href: "/dialer", label: "Dialer", icon: Phone, match: ["/dialer"] },
  { key: "calling", href: "/calling", label: "Intl Calling", icon: Globe2, match: ["/calling"] },
  { key: "mailboxes", href: "/mailboxes", label: "Mailboxes", icon: Mail, match: ["/mailboxes"] },
  { key: "leaderboard", href: "/leaderboard", label: "Leaderboard", icon: Trophy, match: ["/leaderboard"] },
  { key: "settings", href: "/members", label: "Team Settings", icon: Settings, match: ["/members", "/settings"] },
];

type RangeState = { preset: RangePreset; range: DateRange; setRange: (next: { preset: RangePreset; range?: DateRange }) => void };
const HeadRangeContext = createContext<RangeState | null>(null);

export function useHeadRange(): RangeState {
  const ctx = useContext(HeadRangeContext);
  const [preset, setPreset] = useState<RangePreset>(DEFAULT_PRESET);
  const [range, setRangeState] = useState<DateRange>(() => resolveRange(DEFAULT_PRESET));
  return ctx ?? {
    preset, range,
    setRange: (next) => { setPreset(next.preset); setRangeState(next.range ?? resolveRange(next.preset === "custom" ? DEFAULT_PRESET : next.preset)); },
  };
}

export function isHeadUser(user: { accountType?: string; entRole?: string } | null | undefined): boolean {
  return !!user && user.accountType === "enterprise" && user.entRole === "ent_admin";
}

function matchesPath(pathname: string, match: string[]): boolean {
  return match.some((m) => (m === "/" ? pathname === "/" : pathname === m || pathname.startsWith(`${m}/`)));
}

function active(pathname: string, item: HeadNavItem): boolean {
  return matchesPath(pathname, item.match);
}

function Sidebar() {
  const modules = useModules();
  const pathname = usePathname() || "/";
  const { user, logout } = useAuth();
  const { collapsed, toggle } = useSidebar();
  const name = user?.name || user?.email || "";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        const t = e.target as HTMLElement | null;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  return (
    <aside className={cx("print:hidden shrink-0 h-full bg-[#14161B] text-slate-300 flex flex-col transition-[width] duration-200", collapsed ? "w-[76px]" : "w-[250px]")}>
      <div className={cx("flex items-center h-[72px] shrink-0", collapsed ? "flex-col justify-center gap-1 px-2" : "justify-between pl-6 pr-3")}>
        <Link href="/" className="flex items-center gap-2.5 min-w-0" title="Harvin">
          <img src={HARVIN_LOGO} alt="" width={collapsed ? 28 : 32} height={collapsed ? 28 : 32} />
          {!collapsed && <span className="text-[22px] font-bold text-white tracking-tight">Harvin</span>}
        </Link>
        {!collapsed && (
          <button type="button" onClick={toggle} title="Collapse sidebar (Ctrl/⌘ B)" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10">
            <PanelLeftClose size={18} />
          </button>
        )}
      </div>
      {collapsed && (
        <button type="button" onClick={toggle} title="Expand sidebar (Ctrl/⌘ B)" className="mx-auto mb-2 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10">
          <PanelLeftOpen size={18} />
        </button>
      )}
      <nav className={cx("flex-1 overflow-y-auto py-2 space-y-1", collapsed ? "px-3" : "px-3")}>
        {HEAD_NAV.map((item) => {
          const on = active(pathname, item);
          const Icon = item.icon;
          if (!navAllowed(modules, item.key)) return <LockedNavItem key={item.key} icon={Icon} label={item.label} collapsed={collapsed} iconSize={21} className="h-12 rounded-xl text-[15px]" />;
          return (
            <div key={item.key}>
              <Link href={item.href} title={collapsed ? item.label : undefined}
                className={cx("relative flex items-center h-12 rounded-xl text-[15px] transition-colors",
                  collapsed ? "justify-center px-0" : "gap-3.5 px-4",
                  on ? "bg-[#7A4A3A]/70 text-white" : "text-slate-200 hover:bg-white/5 hover:text-white")}>
                {on && <span className="absolute -left-3 top-2 bottom-2 w-1 rounded-r bg-[#E56B2C]" />}
                <Icon size={21} strokeWidth={1.6} className="shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
              {!collapsed && item.subs && (
                <ul className="mt-0.5 mb-1.5 ml-[52px] space-y-0.5">
                  {item.subs.map((sub) => {
                    const subOn = on && matchesPath(pathname, sub.match);
                    return (
                      <li key={sub.label}>
                        <Link href={sub.href} className={cx("flex items-center gap-2.5 h-7 text-[14px] rounded-md",
                          subOn ? "text-[#F08A55] font-semibold" : "text-slate-300 hover:text-white")}>
                          <span className={cx("w-1.5 h-1.5 rounded-full", subOn ? "bg-[#F08A55]" : "bg-slate-500")} />
                          {sub.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>
      <div className={cx("border-t border-white/10 py-4 flex items-center", collapsed ? "flex-col gap-2 px-2" : "gap-3 px-4")}>
        <Link href="/profile" className={cx("flex items-center gap-3 min-w-0", !collapsed && "flex-1")} title={collapsed ? `${user?.name || "You"} · SDR Head` : undefined}>
          <Avatar name={name} size={collapsed ? 36 : 40} />
          {!collapsed && (
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-white truncate">{user?.name || "You"}</span>
              <span className="block text-[12px] text-slate-400">SDR Head</span>
            </span>
          )}
        </Link>
        <button type="button" onClick={logout} title="Sign out" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"><LogOut size={18} /></button>
      </div>
    </aside>
  );
}

export default function HeadShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/";
  const blocked = useModuleGate(pathname, HEAD_NAV, "command");
  const [preset, setPreset] = useState<RangePreset>(DEFAULT_PRESET);
  const [range, setRange] = useState<DateRange>(() => resolveRange(DEFAULT_PRESET));
  const state = useMemo<RangeState>(() => ({
    preset, range,
    setRange: (next) => { setPreset(next.preset); setRange(next.range ?? resolveRange(next.preset === "custom" ? DEFAULT_PRESET : next.preset)); },
  }), [preset, range]);
  return (
    <HeadRangeContext.Provider value={state}>
      <div className="fixed inset-0 flex bg-white">
        <Sidebar />
        <div className="flex-1 min-w-0 flex flex-col">
          <main id="app-scroll-main" className="head-main @container flex-1 overflow-auto"><WorkspaceBanner /><HeadCornerProvider>{blocked ? null : children}</HeadCornerProvider></main>
        </div>
      </div>
    </HeadRangeContext.Provider>
  );
}

export function HeadRail({ onLeave }: { onLeave: (href: string) => void }) {
  const modules = useModules();
  const { user, logout } = useAuth();
  const name = user?.name || user?.email || "";
  return (
    <aside className="print:hidden shrink-0 h-full w-[68px] bg-[#0B0D11] text-slate-300 flex flex-col items-center border-r border-white/5">
      <button type="button" onClick={() => onLeave("/")} title="Harvin · SDR Head" className="h-[68px] grid place-items-center shrink-0">
        <img src={HARVIN_LOGO} alt="" width={28} height={28} />
      </button>
      <nav className="flex-1 overflow-y-auto overflow-x-hidden py-1 flex flex-col items-center gap-1 w-full px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {HEAD_NAV.map((item) => {
          const Icon = item.icon;
          if (!navAllowed(modules, item.key)) return <LockedNavItem key={item.key} icon={Icon} label={item.label} collapsed iconSize={19} className="w-11 h-11 rounded-xl" />;
          return (
            <button key={item.key} type="button" onClick={() => onLeave(item.href)} title={item.label}
              className={cx("group relative w-11 h-11 rounded-xl grid place-items-center transition-colors",
                item.key === "team" ? "bg-[#7A4A3A]/70 text-white" : "text-slate-400 hover:bg-white/5 hover:text-white")}>
              <Icon size={19} strokeWidth={1.6} />
            </button>
          );
        })}
      </nav>
      <div className="border-t border-white/10 py-3 flex flex-col items-center gap-2 w-full">
        <button type="button" onClick={() => onLeave("/profile")} title={`${user?.name || "You"} · SDR Head`}><Avatar name={name} size={34} /></button>
        <button type="button" onClick={logout} title="Sign out" className="p-1.5 rounded-lg text-slate-500 hover:text-white hover:bg-white/10"><LogOut size={16} /></button>
      </div>
    </aside>
  );
}
