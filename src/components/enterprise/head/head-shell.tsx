"use client";

import { softClick } from "@/lib/enterprise/soft-nav";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Building2, CalendarDays, CreditCard, Eye, Globe2, Target, FileText, LogOut, Mail, Megaphone, Phone,
  PanelLeftClose, PanelLeftOpen, Radio, Settings, SquareTerminal, Trophy, Users, Inbox as InboxIcon, Workflow,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useModuleGate, useModules } from "@/lib/enterprise/use-modules";
import { DATA_BUILDING_ONLY, navAllowed } from "@/lib/enterprise/modules";
import { DB_SECTIONS, dbHref, dbSectionOf, navOrigin } from "@/lib/enterprise/db-nav";
import { warmTeam } from "@/lib/enterprise/team-cache";
import { useSidebar } from "@/lib/sidebar-context";
import { DEFAULT_PRESET, resolveRange, type DateRange, type RangePreset } from "@/lib/enterprise/command-center";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import WorkspaceBanner from "@/components/workspace-banner";
import { HeadCornerProvider } from "@/components/enterprise/head/head-corner";
import { HARVIN_LOGO } from "@/lib/base-path";
import { UpgradeHost } from "@/components/enterprise/upgrade-gate";
import { useDefaultTheme } from "@/lib/theme";
import ThemeSwitch from "@/components/theme-switch";
import ProductTour from "@/components/enterprise/product-tour";

export type HeadNavSub = { label: string; href: string; match: string[] };
export type HeadNavItem = { key: string; href: string; label: string; icon: LucideIcon; match: string[]; subs?: HeadNavSub[] };

export const HEAD_NAV: HeadNavItem[] = [
  { key: "command", href: "/", label: "Command Center", icon: SquareTerminal, match: ["/", "/command-center"] },
  { key: "team", href: "/team", label: "Team", icon: Users, match: ["/team"] },
  { key: "meetings", href: "/meetings", label: "Meetings", icon: CalendarDays, match: ["/meetings"] },
  { key: "inbox", href: "/inbox", label: "Inbox", icon: InboxIcon, match: ["/inbox"] },
  { key: "inbound", href: "/inbound", label: "Inbound", icon: Workflow, match: ["/inbound"] },
  {
    key: "database", href: "/data-building", label: "Data Building", icon: Building2, match: ["/data-building", "/accounts", "/leads"],
  },
  { key: "intelligence", href: "/signals", label: "Account Intelligence", icon: Radio, match: ["/signals"] },
  { key: "watchlists", href: "/watchlists", label: "Watchlists", icon: Eye, match: ["/watchlists"] },
  { key: "tal", href: "/active-tal", label: "Target List", icon: Target, match: ["/active-tal"] },
  { key: "campaigns", href: "/campaigns", label: "Campaigns", icon: Megaphone, match: ["/campaigns"] },
  { key: "templates", href: "/templates", label: "Templates", icon: FileText, match: ["/templates"] },
  { key: "dialer", href: "/dialer", label: "Dialer", icon: Phone, match: ["/dialer"] },
  { key: "calling", href: "/calling", label: "International calling", icon: Globe2, match: ["/calling"] },
  { key: "mailboxes", href: "/mailboxes", label: "Mailboxes", icon: Mail, match: ["/mailboxes"] },
  { key: "leaderboard", href: "/leaderboard", label: "Leaderboard", icon: Trophy, match: ["/leaderboard"] },
  { key: "settings", href: "/members", label: "Team settings", icon: Settings, match: ["/members", "/settings"] },
  { key: "billing", href: "/billing", label: "Account & billing", icon: CreditCard, match: ["/billing"] },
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

const DB_ITEMS: HeadNavItem[] = DB_SECTIONS.map((s) => ({ key: `db-${s.tab}`, href: dbHref(s.tab), label: s.label, icon: s.icon, match: [] }));

const NAV_GROUPS: Array<{ label: string; keys: string[] }> = DATA_BUILDING_ONLY ? [
  { label: "Data Building", keys: DB_ITEMS.map((i) => i.key) },
  { label: "Accounts", keys: ["intelligence", "watchlists"] },
] : [
  { label: "", keys: ["command", "inbox"] },
  { label: "Prospect", keys: ["database", "intelligence", "tal", "inbound"] },
  { label: "Engage", keys: ["campaigns", "templates", "mailboxes", "dialer", "calling"] },
  { label: "Team", keys: ["team", "meetings", "leaderboard"] },
];
const FOOTER_KEYS = ["settings", "billing"];
const NAV_BY_KEY = new Map([...HEAD_NAV, ...DB_ITEMS].map((i) => [i.key, i]));
const gateOf = (key: string) => (key.startsWith("db-") || key === "watchlists" ? "database" : key);

function NavLink({ item, on, collapsed, onWarm }: { item: HeadNavItem; on: boolean; collapsed: boolean; onWarm?: () => void }) {
  const Icon = item.icon;
  return (
    <Link href={item.href} onClick={softClick(item.href, item.key.startsWith("db-"))} onMouseEnter={item.key === "settings" ? onWarm : undefined} title={collapsed ? item.label : undefined} aria-current={on ? "page" : undefined} data-tour={`nav-${item.key}`}
      className={cx("flex items-center h-9 rounded-md text-[13.5px] transition-colors",
        collapsed ? "justify-center w-10 mx-auto" : "gap-3 px-2.5",
        on ? "bg-white/[0.09] text-white font-medium" : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-100")}>
      <Icon size={17} strokeWidth={1.75} className={cx("shrink-0", on && "text-[#E7B2B9]")} />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </Link>
  );
}

function Sidebar() {
  const modules = useModules();
  const pathname = usePathname() || "/";
  const params = useSearchParams();
  const section = dbSectionOf(pathname, params);
  const navPath = navOrigin(pathname, params).path;
  const isOn = (item: HeadNavItem) => (item.key.startsWith("db-") ? section === item.key.slice(3) : active(navPath, item));
  const { user, logout } = useAuth();
  const { collapsed, toggle } = useSidebar();
  const name = user?.name || user?.email || "";
  useDefaultTheme("dark");
  const actorEmail = user?.email || "";

  useEffect(() => {
    if (!actorEmail) return;
    const t = window.setTimeout(() => warmTeam(actorEmail), 1500);
    return () => window.clearTimeout(t);
  }, [actorEmail]);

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

  const pick = (keys: string[]) => keys
    .map((k) => NAV_BY_KEY.get(k))
    .filter((i): i is HeadNavItem => !!i && navAllowed(modules, gateOf(i.key)));
  const footer = pick(FOOTER_KEYS);
  const groups = [...NAV_GROUPS.map((g) => ({ label: g.label, items: pick(g.keys) })), { label: "Settings", items: footer }].filter((g) => g.items.length > 0);

  return (
    <aside className={cx("theme-static print:hidden shrink-0 h-full bg-[#15171C] text-slate-300 flex flex-col border-r border-black/20 transition-[width] duration-200", collapsed ? "w-[64px]" : "w-[232px]")}>
      <div className={cx("flex items-center h-14 shrink-0", collapsed ? "justify-center" : "justify-between pl-4 pr-2")}>
        {collapsed ? (
          <button type="button" onClick={toggle} title="Expand sidebar (Ctrl/⌘ B)" className="group relative grid place-items-center w-10 h-10 rounded-md hover:bg-white/[0.06]">
            <img src={HARVIN_LOGO} alt="Harvin" width={24} height={24} className="group-hover:opacity-0 transition-opacity" />
            <PanelLeftOpen size={17} className="absolute text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity" />
          </button>
        ) : (
          <>
            <Link href={DATA_BUILDING_ONLY ? "/data-building" : "/"} className="flex items-center gap-2 min-w-0" title="Harvin AI">
              <img src={HARVIN_LOGO} alt="" width={24} height={24} />
              <span className="text-[17px] font-semibold text-white tracking-tight">Harvin AI</span>
            </Link>
            <button type="button" onClick={toggle} title="Collapse sidebar (Ctrl/⌘ B)" className="p-1.5 rounded-md text-slate-500 hover:text-white hover:bg-white/[0.06]">
              <PanelLeftClose size={16} />
            </button>
          </>
        )}
      </div>
      <nav className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {groups.map((g, gi) => (
          <div key={g.label || gi} className={cx(gi > 0 && (collapsed ? "mt-2 pt-2 border-t border-white/[0.06]" : "mt-5"))}>
            {g.label && !collapsed && <div className="px-2.5 mb-1 text-[11.5px] font-medium text-slate-500">{g.label}</div>}
            <div className="space-y-0.5">
              {g.items.map((item) => <NavLink key={item.key} item={item} on={isOn(item)} collapsed={collapsed} onWarm={() => warmTeam(actorEmail, 5000)} />)}
            </div>
          </div>
        ))}
      </nav>
      <div className="px-2.5 py-2 border-t border-white/[0.06]">
        <ThemeSwitch collapsed={collapsed} />
      </div>
      <div className={cx("border-t border-white/[0.06] p-2.5 flex items-center", collapsed ? "flex-col gap-1.5" : "gap-2.5")}>
        <Link href="/profile" className={cx("flex items-center gap-2.5 min-w-0 rounded-md p-1.5 hover:bg-white/[0.05]", !collapsed && "flex-1")} title={collapsed ? `${user?.name || "You"} · Admin` : undefined}>
          <Avatar name={name} size={30} />
          {!collapsed && (
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-white truncate leading-tight">{user?.name || "You"}</span>
              <span className="block text-[11.5px] text-slate-500 leading-tight mt-0.5">Admin</span>
            </span>
          )}
        </Link>
        <button type="button" onClick={logout} title="Sign out" className="p-1.5 rounded-md text-slate-500 hover:text-white hover:bg-white/[0.06]"><LogOut size={16} /></button>
      </div>
    </aside>
  );
}

export default function HeadShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/";
  const { user } = useAuth();
  const blocked = useModuleGate(pathname, HEAD_NAV, "command");
  const [preset, setPreset] = useState<RangePreset>(DEFAULT_PRESET);
  const [range, setRange] = useState<DateRange>(() => resolveRange(DEFAULT_PRESET));
  const state = useMemo<RangeState>(() => ({
    preset, range,
    setRange: (next) => { setPreset(next.preset); setRange(next.range ?? resolveRange(next.preset === "custom" ? DEFAULT_PRESET : next.preset)); },
  }), [preset, range]);
  return (
    <HeadRangeContext.Provider value={state}>
      <div className="ent-canvas fixed inset-0 flex">
        <Sidebar />
        <div className="flex-1 min-w-0 flex flex-col">
          <main id="app-scroll-main" className="head-main @container flex-1 overflow-auto"><WorkspaceBanner /><HeadCornerProvider>{blocked ? null : children}</HeadCornerProvider><UpgradeHost canBuy /></main>
          <ProductTour role="admin" auto={isHeadUser(user)} />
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
    <aside className="theme-static print:hidden shrink-0 h-full w-[68px] bg-[#0B0D11] text-slate-300 flex flex-col items-center border-r border-white/5">
      <button type="button" onClick={() => onLeave("/")} title="Harvin · Admin" className="h-[68px] grid place-items-center shrink-0">
        <img src={HARVIN_LOGO} alt="" width={28} height={28} />
      </button>
      <nav className="flex-1 overflow-y-auto overflow-x-hidden py-1 flex flex-col items-center gap-1 w-full px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {HEAD_NAV.map((item) => {
          const Icon = item.icon;
          if (!navAllowed(modules, item.key)) return null;
          return (
            <button key={item.key} type="button" onClick={() => onLeave(item.href)} title={item.label}
              className={cx("group relative w-10 h-10 rounded-md grid place-items-center transition-colors",
                item.key === "team" ? "bg-white/[0.09] text-[#E7B2B9]" : "text-slate-400 hover:bg-white/[0.05] hover:text-white")}>
              <Icon size={19} strokeWidth={1.6} />
            </button>
          );
        })}
      </nav>
      <div className="border-t border-white/10 py-3 flex flex-col items-center gap-2 w-full">
        <button type="button" onClick={() => onLeave("/profile")} title={`${user?.name || "You"} · Admin`}><Avatar name={name} size={34} /></button>
        <button type="button" onClick={logout} title="Sign out" className="p-1.5 rounded-lg text-slate-500 hover:text-white hover:bg-white/10"><LogOut size={16} /></button>
      </div>
    </aside>
  );
}
