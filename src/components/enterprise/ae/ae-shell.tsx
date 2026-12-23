"use client";

import TaskAlerts from "@/components/enterprise/task-alerts";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import {
  BarChart3, CalendarDays, Globe2, CalendarRange, CircleHelp, ClipboardList, Inbox as InboxIcon, LogOut, MessageSquareText,
  PanelLeftClose, PanelLeftOpen, Phone, Search, Target, User, Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useModuleGate, useModules } from "@/lib/enterprise/use-modules";
import { navAllowed } from "@/lib/enterprise/modules";
import { useSidebar } from "@/lib/sidebar-context";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import WorkspaceBanner from "@/components/workspace-banner";
import NotificationBell from "@/components/enterprise/head/notification-bell";
import { HARVIN_LOGO } from "@/lib/base-path";
import NavWatchdog from "@/components/nav-watchdog";

type Item = { key: string; label: string; href: string; icon: LucideIcon; match: (path: string) => boolean };

const starts = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export const AE_NAV: Item[] = [
  { key: "calendar", label: "My calendar", href: "/ae", icon: CalendarRange, match: (p) => p === "/ae" },
  { key: "inbox", label: "Inbox", href: "/ae/inbox", icon: InboxIcon, match: (p) => starts(p, "/ae/inbox") },
  { key: "meetings", label: "Meetings", href: "/ae/meetings", icon: CalendarDays, match: (p) => starts(p, "/ae/meetings") || starts(p, "/ae/accounts") || starts(p, "/ae/signals") },
  { key: "opportunities", label: "Opportunities", href: "/ae/opportunities", icon: Target, match: (p) => starts(p, "/ae/opportunities") },
  { key: "tasks", label: "Tasks", href: "/ae/tasks", icon: ClipboardList, match: (p) => starts(p, "/ae/tasks") },
  { key: "workspaces", label: "SDR workspaces", href: "/ae/workspaces", icon: Users, match: (p) => starts(p, "/ae/workspaces") },
  { key: "dialer", label: "Dialer", href: "/ae/dialer", icon: Phone, match: (p) => starts(p, "/ae/dialer") },
  { key: "calling", label: "Intl calling", href: "/ae/calling", icon: Globe2, match: (p) => starts(p, "/ae/calling") },
  { key: "aePerformance", label: "Performance", href: "/ae/performance", icon: BarChart3, match: (p) => starts(p, "/ae/performance") },
  { key: "feedback", label: "Feedback", href: "/ae/feedback", icon: MessageSquareText, match: (p) => starts(p, "/ae/feedback") },
];

function Sidebar() {
  const modules = useModules();
  const { user, logout } = useAuth();
  const { collapsed, toggle } = useSidebar();
  const pathname = usePathname() || "/ae";
  const [aeName, setAeName] = useState("");
  useEffect(() => {
    if (!user?.email) return;
    let off = false;
    fetch(`/api/ae/me?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!off && j?.name) setAeName(String(j.name)); })
      .catch(() => undefined);
    return () => { off = true; };
  }, [user?.email]);
  const shownName = aeName || user?.name || "You";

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
        <Link href="/ae" className="flex items-center gap-2.5 min-w-0" title="Harvin">
          <img src={HARVIN_LOGO} alt="" width={collapsed ? 28 : 30} height={collapsed ? 28 : 30} />
          {!collapsed && <span className="text-[20px] font-bold text-white tracking-tight">Harvin</span>}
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
      <nav className="flex-1 overflow-y-auto py-2 px-3 space-y-1">
        {AE_NAV.map((item) => {
          const on = item.match(pathname);
          const Icon = item.icon;
          if (!navAllowed(modules, item.key)) return null;
          return (
            <Link key={item.key} href={item.href} title={collapsed ? item.label : undefined}
              className={cx("relative flex items-center h-12 rounded-xl text-[15.5px] transition-colors",
                collapsed ? "justify-center px-0" : "gap-3.5 px-4",
                on ? "bg-[var(--select-soft)] text-white" : "text-slate-200 hover:bg-white/5 hover:text-white")}>
              {on && <span className="absolute -left-3 top-2 bottom-2 w-1 rounded-r bg-[#D98A95]" />}
              <Icon size={21} strokeWidth={1.6} className="shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}
      </nav>
      <div className={cx("border-t border-white/10 py-4 flex items-center", collapsed ? "flex-col gap-2 px-2" : "gap-3 px-4")}>
        <div className={cx("flex items-center gap-3 min-w-0", !collapsed && "flex-1")} title={collapsed ? `${shownName} · Account Executive` : undefined}>
          <Avatar name={shownName} size={collapsed ? 36 : 40} />
          {!collapsed && (
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-white truncate">{shownName}</span>
              <span className="block text-[12px] text-slate-400">Account Executive</span>
            </span>
          )}
        </div>
        <button type="button" onClick={logout} title="Sign out" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"><LogOut size={18} /></button>
      </div>
    </aside>
  );
}

function TopBar() {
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
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/ae/meetings?q=${encodeURIComponent(q.trim())}`); }}
        className="flex items-center gap-2.5 h-11 w-full max-w-[640px] px-4 rounded-xl border border-slate-200 bg-white">
        <Search size={17} className="text-slate-400" />
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies, contacts and meetings"
          className="flex-1 min-w-0 bg-transparent text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
      </form>
      <div className="ml-auto flex items-center gap-3">
        <NotificationBell />
        <button type="button" onClick={() => window.dispatchEvent(new Event("harvin:support"))} className="p-2 rounded-xl text-slate-600 hover:bg-slate-100" title="Help and support" aria-label="Help and support"><CircleHelp size={21} /></button>
        <div ref={menuRef} className="relative">
          <button type="button" onClick={() => setMenu((m) => !m)} className="flex items-center"><Avatar name={name} size={40} /></button>
          {menu && (
            <div className="absolute right-0 mt-2 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-40">
              <span className="flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-slate-500"><User size={15} /> {name}</span>
              <button type="button" onClick={logout} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-rose-600 hover:bg-rose-50"><LogOut size={15} /> Sign out</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

export default function AeShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const inWorkspace = pathname === "/ae" || pathname.startsWith("/ae/");
  const blocked = useModuleGate(pathname, AE_NAV);
  useEffect(() => {
    if (!inWorkspace) router.replace("/ae");
  }, [inWorkspace, router]);
  return (
    <div className="ent-canvas fixed inset-0 flex">
      <Sidebar />
      <NavWatchdog /><main id="app-scroll-main" className="head-main sdr-main @container flex-1 min-w-0 overflow-auto flex flex-col">
        <WorkspaceBanner />
        <TopBar />
        <div className="flex-1 min-h-0">
          <Suspense fallback={null}>{inWorkspace && !blocked ? children : null}</Suspense>
        </div>
      </main>
      <TaskAlerts />
    </div>
  );
}
