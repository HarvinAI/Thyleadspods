"use client";

import TaskAlerts from "@/components/enterprise/task-alerts";
import { softClick } from "@/lib/enterprise/soft-nav";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft, BarChart3, Building2, CalendarDays, CircleHelp, ClipboardList, Eye, FileText, Home, LogOut, Mail, Megaphone, Map as MapIcon,
  PanelLeftClose, PanelLeftOpen, Phone, Radio, Search, Target, Trophy, User, Inbox as InboxIcon, Globe2, KeyRound, Plug,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useModuleGate, useModules } from "@/lib/enterprise/use-modules";
import { DATA_BUILDING_ONLY, navAllowed } from "@/lib/enterprise/modules";
import { DB_SECTIONS, dbHref, dbSectionOf, navOrigin, subOf } from "@/lib/enterprise/db-nav";
import { useFittedSidebar, useSidebar } from "@/lib/sidebar-context";
import NavFlyout from "@/components/enterprise/nav-flyout";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import WorkspaceBanner from "@/components/workspace-banner";
import NotificationBell from "@/components/enterprise/head/notification-bell";
import { HeadRail } from "@/components/enterprise/head/head-shell";
import { exitSdrView, useSdrView, type SdrView } from "@/lib/enterprise/sdr-view";
import { CreditsPill, DATA_PAGE } from "@/components/enterprise/reveal-contact";
import { UpgradeHost } from "@/components/enterprise/upgrade-gate";
import { HARVIN_LOGO } from "@/lib/base-path";
import NavWatchdog from "@/components/nav-watchdog";

type Sub = { label: string; href: string; match: (path: string, q: URLSearchParams) => boolean };
type Item = { key: string; label: string; href: string; icon: LucideIcon; match: (path: string, q: URLSearchParams) => boolean; subs?: Sub[]; gate?: string };

const ROLE_LABEL = DATA_BUILDING_ONLY ? "Member" : "SDR";
const starts = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

const DB_ITEMS: Item[] = DB_SECTIONS.filter((s) => !s.navHidden).map((s) => ({
  key: `db-${s.tab}`, label: s.label, href: dbHref(s.tab), icon: s.icon, gate: "database", match: (p, q) => dbSectionOf(p, q) === s.tab,
  ...(s.subs ? { subs: s.subs.map((x) => ({ label: x.label, href: x.href, match: (p: string, q: URLSearchParams) => subOf(dbSectionOf(p, q), q) === x.key })) } : {}),
}));

const ALL_NAV: Item[] = [
  { key: "home", label: "Home", href: "/", icon: Home, match: (p) => p === "/" },
  ...(DATA_BUILDING_ONLY ? DB_ITEMS : []),
  {
    key: "inbox", label: "Inbox", href: "/inbox", icon: InboxIcon, match: (p) => starts(p, "/inbox"),
    subs: [
      { label: "Email", href: "/inbox", match: (p, q) => starts(p, "/inbox") && q.get("ch") !== "linkedin" },
      { label: "LinkedIn", href: "/inbox?ch=linkedin", match: (p, q) => starts(p, "/inbox") && q.get("ch") === "linkedin" },
    ],
  },
  { key: "meetings", label: "Meetings", href: "/meetings", icon: CalendarDays, match: (p) => starts(p, "/meetings") },
  {
    key: "database", label: "Data Building", href: "/data-building/build", icon: Building2,
    match: (p) => starts(p, "/data-building") || starts(p, "/accounts") || starts(p, "/leads") || starts(p, "/watchlists"),
    subs: [
      { label: "TAL Builder", href: "/data-building/build", match: (p) => starts(p, "/data-building") || starts(p, "/accounts") || starts(p, "/leads") },
      { label: "Watchlists", href: "/watchlists", match: (p) => starts(p, "/watchlists") },
    ],
  },
  { key: "tal", label: "Target List", href: "/active-tal", icon: Target, match: (p) => starts(p, "/active-tal") },
  { key: "intelligence", label: DATA_BUILDING_ONLY ? "Account Intelligence" : "Intelligence", href: "/signals", icon: Radio, match: (p) => starts(p, "/signals") },
  ...(DATA_BUILDING_ONLY ? [{ key: "watchlists", gate: "database", label: "Watchlists", href: "/watchlists", icon: Eye, match: (p: string) => starts(p, "/watchlists") }] : []),
  { key: "tasks", label: "Tasks", href: "/tasks", icon: ClipboardList, match: (p) => starts(p, "/tasks") },
  {
    key: "campaigns", label: "Campaigns", href: "/campaigns", icon: Megaphone, match: (p) => starts(p, "/campaigns"),
    subs: [
      { label: "Email", href: "/campaigns", match: (p, q) => starts(p, "/campaigns") && q.get("ch") !== "linkedin" },
      { label: "LinkedIn", href: "/campaigns?ch=linkedin", match: (p, q) => starts(p, "/campaigns") && q.get("ch") === "linkedin" },
    ],
  },
  { key: "dialer", label: "Dialer", href: "/dialer", icon: Phone, match: (p) => starts(p, "/dialer") },
  { key: "calling", label: "Intl calling", href: "/calling", icon: Globe2, match: (p) => starts(p, "/calling") },
  { key: "templates", label: "Templates", href: "/templates", icon: FileText, match: (p) => starts(p, "/templates") },
  { key: "mailboxes", label: "Mailboxes", href: "/mailboxes", icon: Mail, match: (p) => starts(p, "/mailboxes") },
  { key: "performance", label: "Performance", href: "/performance", icon: BarChart3, match: (p) => starts(p, "/performance") },
  { key: "leaderboard", label: "Leaderboard", href: "/leaderboard", icon: Trophy, match: (p) => starts(p, "/leaderboard") },
];

export const SDR_NAV: Item[] = ALL_NAV.filter((i) => !(DATA_BUILDING_ONLY && (i.key === "database" || i.key === "home")));

function SidebarNav({ collapsed }: { collapsed: boolean }) {
  const modules = useModules();
  const pathname = usePathname() || "/";
  const params = useSearchParams();
  const origin = navOrigin(pathname, new URLSearchParams(params?.toString() || ""));
  const q = origin.q || new URLSearchParams();
  return (
    <nav className="flex-1 overflow-y-auto py-2 px-3 space-y-0.5">
      {SDR_NAV.map((item) => {
        const on = item.match(origin.path, q);
        const Icon = item.icon;
        if (!navAllowed(modules, item.gate || item.key, "sdr")) return null;
        const link = (
            <Link href={item.href} onClick={softClick(item.href, item.key.startsWith("db-"))} title={collapsed ? item.label : undefined} data-tour={`nav-${item.key}`}
              className={cx("relative flex items-center h-11 rounded-xl text-[15px] transition-colors",
                collapsed ? "justify-center px-0" : "gap-3.5 px-4",
                on ? "bg-[var(--select-soft)] text-white" : "text-slate-200 hover:bg-white/5 hover:text-white")}>
              {on && <span className="absolute -left-3 top-2 bottom-2 w-1 rounded-r bg-[#D98A95]" />}
              <Icon size={20} strokeWidth={1.6} className="shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
        );
        return (
          <div key={item.key}>
            {collapsed && item.subs ? (
              <NavFlyout label={item.label} soft={item.key.startsWith("db-")} subs={item.subs.map((s) => ({ label: s.label, href: s.href, on: on && s.match(origin.path, q) }))}>{link}</NavFlyout>
            ) : link}
            {!collapsed && item.subs && (
              <ul className="mt-0.5 mb-1.5 ml-[52px] space-y-0.5">
                {item.subs.map((s) => {
                  const subOn = on && s.match(origin.path, q);
                  return (
                    <li key={s.label}>
                      <Link href={s.href} className={cx("flex items-center gap-2.5 h-7 text-[14px] rounded-md",
                        subOn ? "text-[#E7B2B9] font-semibold" : "text-slate-300 hover:text-white")}>
                        <span className={cx("w-1.5 h-1.5 rounded-full", subOn ? "bg-[#E7B2B9]" : "bg-slate-500")} />
                        {s.label}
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
  );
}

function Sidebar({ viewing, onExitView }: { viewing: SdrView | null; onExitView: () => void }) {
  const { user, logout } = useAuth();
  const { collapsed, toggle } = useFittedSidebar();
  const [sdrName, setSdrName] = useState("");
  useEffect(() => {
    if (!user?.email || !user.actingAs) return;
    let off = false;
    fetch(`/api/sdr/me?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!off && j?.name) setSdrName(String(j.name)); })
      .catch(() => undefined);
    return () => { off = true; };
  }, [user?.email, user?.actingAs]);
  const shownName = viewing?.name || sdrName || user?.name || "You";
  const name = viewing?.name || sdrName || user?.name || user?.email || "";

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
    <aside className={cx("theme-static side-dark shrink-0 h-full bg-[#111111] text-slate-300 flex flex-col border-r border-white/[0.09] transition-[width] duration-200", collapsed ? "w-[76px]" : "w-[240px]")}>
      <div className={cx("flex items-center h-[68px] shrink-0", collapsed ? "flex-col justify-center gap-1 px-2" : "justify-between pl-6 pr-3")}>
        <Link href={DATA_BUILDING_ONLY ? "/data-building/build" : "/"} className="flex items-center gap-2.5 min-w-0" title="Harvin AI">
          <img src={HARVIN_LOGO} alt="" width={collapsed ? 28 : 30} height={collapsed ? 28 : 30} />
          {!collapsed && (
            <span className="leading-tight">
              <span className="block text-[20px] font-bold text-white tracking-tight">Harvin AI</span>
              <span className="block text-[11px] text-slate-400 -mt-0.5">{ROLE_LABEL}</span>
            </span>
          )}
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
      <Suspense fallback={<div className="flex-1" />}><SidebarNav collapsed={collapsed} /></Suspense>
      <div className={cx("border-t border-white/10 py-4 flex items-center", collapsed ? "flex-col gap-2 px-2" : "gap-3 px-4")}>
        <Link href="/profile" className={cx("flex items-center gap-3 min-w-0", !collapsed && "flex-1")} title={collapsed ? `${shownName} · ${ROLE_LABEL}` : undefined}>
          <Avatar name={name} size={collapsed ? 36 : 40} />
          {!collapsed && (
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-white truncate">{shownName}</span>
              <span className="block text-[12px] text-slate-400">{ROLE_LABEL}</span>
            </span>
          )}
        </Link>
        {viewing
          ? <button type="button" onClick={onExitView} title="Back to your admin view" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"><ArrowLeft size={18} /></button>
          : <button type="button" onClick={logout} title="Sign out" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"><LogOut size={18} /></button>}
      </div>
    </aside>
  );
}

function TopBar() {
  const pathname = usePathname() || "/";
  const { user, logout } = useAuth();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false); };
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); inputRef.current?.focus(); } };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); window.removeEventListener("keydown", onKey); };
  }, []);
  const name = user?.name || user?.email || "";
  return (
    <header className="h-[64px] shrink-0 px-8 flex items-center gap-4">
      {DATA_BUILDING_ONLY ? <span className="flex-1" /> : <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/accounts?q=${encodeURIComponent(q.trim())}`); }}
        className="flex items-center gap-2.5 h-11 w-full max-w-[640px] px-4 rounded-xl border border-slate-200 bg-white">
        <Search size={17} className="text-slate-400" />
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts, contacts, campaigns and meetings"
          className="flex-1 min-w-0 bg-transparent text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
        <kbd className="hidden @min-[700px]:inline text-[11px] text-slate-400 border border-slate-200 rounded px-1.5 py-0.5">⌘ K</kbd>
      </form>}
      <div className="ml-auto flex items-center gap-3">
        {DATA_PAGE.test(pathname) && <CreditsPill />}
        <NotificationBell />
        <button type="button" onClick={() => window.dispatchEvent(new Event("harvin:support"))} className="p-2 rounded-xl text-slate-600 hover:bg-slate-100" title="Help and support" aria-label="Help and support"><CircleHelp size={21} /></button>
        <div ref={menuRef} className="relative">
          <button type="button" onClick={() => setMenu((m) => !m)} className="flex items-center"><Avatar name={name} size={40} /></button>
          {menu && (
            <div className="absolute right-0 mt-2 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-40">
              <Link href="/profile" onClick={() => setMenu(false)} className="flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50"><User size={15} /> Profile settings</Link>
              <Link href="/integrations" onClick={() => setMenu(false)} className="flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50"><Plug size={15} /> Integrations</Link>
              <Link href="/api-access" onClick={() => setMenu(false)} className="flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50"><KeyRound size={15} /> API & MCP</Link>
              <Link href="/data-building/build?getstarted=1" onClick={() => setMenu(false)} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50"><MapIcon size={15} /> Getting started</Link>
              <button type="button" onClick={logout} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-rose-600 hover:bg-rose-50"><LogOut size={15} /> Sign out</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

const HEAD_ONLY = ["/team", "/members", "/command-center", "/settings"];

function ViewSections({ viewing, onBack }: { viewing: SdrView; onBack: () => void }) {
  const modules = useModules();
  const { user } = useAuth();
  const { collapsed, toggle } = useSidebar();
  const pathname = usePathname() || "/";
  const params = useSearchParams();
  const q = new URLSearchParams(params?.toString() || "");
  return (
    <aside className={cx("shrink-0 h-full border-r-2 border-slate-300 bg-slate-50/60 pt-4 pb-6 overflow-y-auto overflow-x-hidden shadow-[inset_-1px_0_0_rgba(15,23,42,0.04)] transition-[width] duration-200",
      collapsed ? "w-14 px-2" : "w-60 pl-8 pr-6")}>
      <div className={cx("flex items-center mb-3 px-2", collapsed ? "justify-center" : "justify-between")}>
        {!collapsed && (
          <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-[#8B2E3A] transition-colors">
            <ArrowLeft size={12} /> {user?.entRole === "ae" ? "All SDR workspaces" : "Back"}
          </button>
        )}
        <button type="button" onClick={toggle} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="p-1 rounded text-slate-400 hover:text-[#8B2E3A] hover:bg-slate-100 transition-colors">
          {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
        </button>
      </div>
      {collapsed ? (
        <div className="flex flex-col items-center gap-2 mb-2">
          <Avatar name={viewing.name} size={34} />
          <button type="button" onClick={onBack} title="Back" className="w-full p-1.5 rounded-lg text-slate-400 hover:text-[#8B2E3A] hover:bg-slate-100 flex items-center justify-center"><ArrowLeft size={13} /></button>
        </div>
      ) : (
        <div className="px-2 pb-3 mb-2 border-b border-slate-200">
          <h1 className="text-[16px] font-bold text-slate-900 tracking-tight truncate" title={viewing.name}>{viewing.name}</h1>
          <p className="text-[11px] text-slate-400 mt-0.5 truncate">{DATA_BUILDING_ONLY ? "Member workspace" : "SDR workspace"}</p>
          <div className="mt-2 flex items-center gap-1 flex-wrap">
            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Handled by</span>
            <span className="inline-flex items-center px-1.5 py-0 bg-violet-50 border border-violet-200 text-violet-700 rounded text-[10px] font-semibold">{user?.name || "You"}</span>
          </div>
        </div>
      )}
      {!collapsed && <div className="px-2 pb-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Sections</div>}
      <nav className="space-y-0.5">
        {SDR_NAV.map((item) => {
          const Icon = item.icon;
          const on = item.match(pathname, q);
          if (!navAllowed(modules, item.gate || item.key, "sdr")) return null;
          if (collapsed) {
            return (
              <Link key={item.key} href={item.href} onClick={softClick(item.href, item.key.startsWith("db-"))} title={item.label}
                className={cx("w-full p-2 rounded-lg flex items-center justify-center transition-colors", on ? "bg-[var(--select-fill)] text-[var(--select-ink)] shadow-sm" : "text-slate-700 hover:bg-slate-100")}>
                <Icon size={16} />
              </Link>
            );
          }
          return (
            <div key={item.key}>
              <Link href={item.href} onClick={softClick(item.href, item.key.startsWith("db-"))}
                className={cx("w-full px-2.5 py-2 rounded-lg text-[13px] flex items-center gap-2 transition-colors",
                  on && !item.subs ? "bg-[#8B2E3A] text-white font-semibold shadow-sm" : on ? "text-[var(--select)] font-semibold" : "text-slate-700 hover:bg-slate-100")}>
                <Icon size={14} className="shrink-0" /><span className="truncate">{item.label}</span>
              </Link>
              {item.subs && (
                <div className="ml-6 mt-0.5 mb-1 space-y-0.5">
                  {item.subs.map((sub) => {
                    const subOn = on && sub.match(pathname, q);
                    return (
                      <Link key={sub.label} href={sub.href}
                        className={cx("w-full px-2.5 py-1.5 rounded-lg text-[12.5px] flex items-center gap-2 transition-colors",
                          subOn ? "bg-[var(--select-fill)] text-[var(--select-ink)] font-semibold shadow-sm" : "text-slate-600 hover:bg-slate-100")}>
                        <span className={cx("w-1.5 h-1.5 rounded-full", subOn ? "bg-white" : "bg-slate-300")} />{sub.label}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}


export default function SdrShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname() || "/";
  const blocked = useModuleGate(pathname, SDR_NAV, "home", user?.entRole === "ae" ? "" : "sdr");
  const viewing = useSdrView(user?.email);
  const moved = useRef(false);
  const asAe = user?.entRole === "ae";
  const home = asAe ? "/ae/workspaces" : "/team";
  useEffect(() => {
    if (!viewing) { moved.current = false; return; }
    if (viewing.from && pathname === viewing.from && !moved.current) return;
    moved.current = true;
    if ((asAe ? ["/ae"] : HEAD_ONLY).some((p) => pathname === p || pathname.startsWith(`${p}/`))) exitSdrView();
  }, [viewing, pathname, asAe]);
  const leave = (href: string) => {
    if (asAe && viewing) { router.push(href); return; }
    exitSdrView();
    router.push(href);
  };
  return (
    <div className="ent-canvas fixed inset-0 flex">
      {viewing && !asAe && <HeadRail onLeave={leave} />}
      {viewing
        ? <Suspense fallback={<div className="w-60 shrink-0" />}><ViewSections viewing={viewing} onBack={() => leave(home)} /></Suspense>
        : <Sidebar viewing={null} onExitView={() => leave(home)} />}
      <NavWatchdog /><main id="app-scroll-main" className="head-main sdr-main @container flex-1 min-w-0 overflow-auto flex flex-col">
        <WorkspaceBanner />
        <TopBar />
        <div className="flex-1 min-h-0">{blocked ? null : children}<UpgradeHost canBuy={false} /></div>
      </main>
      <TaskAlerts />
    </div>
  );
}
