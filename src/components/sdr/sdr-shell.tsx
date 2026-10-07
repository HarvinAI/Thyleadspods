"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft, BarChart3, Bell, Eye, Building2, CalendarDays, CircleHelp, ClipboardList, FileText, Home, LogOut, Mail, Megaphone,
  PanelLeftClose, PanelLeftOpen, Phone, Radio, Search, Trophy, User, Inbox as InboxIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useSidebar } from "@/lib/sidebar-context";
import { Avatar, cx } from "@/components/head/kit";
import WorkspaceBanner from "@/components/workspace-banner";
import { HeadRail } from "@/components/head/head-shell";
import { exitSdrView, useSdrView, type SdrView } from "@/lib/sdr-view";

type Sub = { label: string; href: string; match: (path: string, q: URLSearchParams) => boolean };
type Item = { key: string; label: string; href: string; icon: LucideIcon; match: (path: string) => boolean; subs?: Sub[] };

const starts = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

export const SDR_NAV: Item[] = [
  { key: "home", label: "Home", href: "/", icon: Home, match: (p) => p === "/" },
  {
    key: "inbox", label: "Inbox", href: "/inbox", icon: InboxIcon, match: (p) => starts(p, "/inbox"),
    subs: [
      { label: "Email", href: "/inbox", match: (p, q) => starts(p, "/inbox") && q.get("ch") !== "linkedin" },
      { label: "LinkedIn", href: "/inbox?ch=linkedin", match: (p, q) => starts(p, "/inbox") && q.get("ch") === "linkedin" },
    ],
  },
  { key: "meetings", label: "Meetings", href: "/meetings", icon: CalendarDays, match: (p) => starts(p, "/meetings") },
  {
    key: "database", label: "Database", href: "/accounts", icon: Building2,
    match: (p) => starts(p, "/accounts") || starts(p, "/leads") || starts(p, "/watchlists"),
    subs: [
      { label: "Accounts", href: "/accounts", match: (p) => starts(p, "/accounts") },
      { label: "Leads", href: "/leads", match: (p) => starts(p, "/leads") },
      { label: "Watchlists", href: "/watchlists", match: (p) => starts(p, "/watchlists") },
    ],
  },
  { key: "intelligence", label: "Intelligence", href: "/signals", icon: Radio, match: (p) => starts(p, "/signals") },
  { key: "tasks", label: "Tasks", href: "/tasks", icon: ClipboardList, match: (p) => starts(p, "/tasks") },
  {
    key: "campaigns", label: "Campaigns", href: "/campaigns", icon: Megaphone, match: (p) => starts(p, "/campaigns"),
    subs: [
      { label: "Email", href: "/campaigns", match: (p, q) => starts(p, "/campaigns") && q.get("ch") !== "linkedin" },
      { label: "LinkedIn", href: "/campaigns?ch=linkedin", match: (p, q) => starts(p, "/campaigns") && q.get("ch") === "linkedin" },
    ],
  },
  { key: "dialer", label: "Dialer", href: "/dialer", icon: Phone, match: (p) => starts(p, "/dialer") },
  { key: "templates", label: "Templates", href: "/templates", icon: FileText, match: (p) => starts(p, "/templates") },
  { key: "mailboxes", label: "Mailboxes", href: "/mailboxes", icon: Mail, match: (p) => starts(p, "/mailboxes") },
  { key: "performance", label: "Performance", href: "/performance", icon: BarChart3, match: (p) => starts(p, "/performance") },
  { key: "leaderboard", label: "LeaderBoard", href: "/leaderboard", icon: Trophy, match: (p) => starts(p, "/leaderboard") },
];

function SidebarNav({ collapsed }: { collapsed: boolean }) {
  const pathname = usePathname() || "/";
  const params = useSearchParams();
  const q = new URLSearchParams(params?.toString() || "");
  return (
    <nav className="flex-1 overflow-y-auto py-2 px-3 space-y-0.5">
      {SDR_NAV.map((item) => {
        const on = item.match(pathname);
        const Icon = item.icon;
        return (
          <div key={item.key}>
            <Link href={item.href} title={collapsed ? item.label : undefined}
              className={cx("relative flex items-center h-11 rounded-xl text-[15px] transition-colors",
                collapsed ? "justify-center px-0" : "gap-3.5 px-4",
                on ? "bg-[#7A4A3A]/70 text-white" : "text-slate-200 hover:bg-white/5 hover:text-white")}>
              {on && <span className="absolute -left-3 top-2 bottom-2 w-1 rounded-r bg-[#E56B2C]" />}
              <Icon size={20} strokeWidth={1.6} className="shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
            {!collapsed && item.subs && (
              <ul className="mt-0.5 mb-1.5 ml-[52px] space-y-0.5">
                {item.subs.map((s) => {
                  const subOn = on && s.match(pathname, q);
                  return (
                    <li key={s.label}>
                      <Link href={s.href} className={cx("flex items-center gap-2.5 h-7 text-[14px] rounded-md",
                        subOn ? "text-[#F08A55] font-semibold" : "text-slate-300 hover:text-white")}>
                        <span className={cx("w-1.5 h-1.5 rounded-full", subOn ? "bg-[#F08A55]" : "bg-slate-500")} />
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
  const { collapsed, toggle } = useSidebar();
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
    <aside className={cx("shrink-0 h-full bg-[#14161B] text-slate-300 flex flex-col transition-[width] duration-200", collapsed ? "w-[76px]" : "w-[240px]")}>
      <div className={cx("flex items-center h-[68px] shrink-0", collapsed ? "flex-col justify-center gap-1 px-2" : "justify-between pl-6 pr-3")}>
        <Link href="/" className="flex items-center gap-2.5 min-w-0" title="Harvin">
          <img src="/harvin-logo.png" alt="" width={collapsed ? 28 : 30} height={collapsed ? 28 : 30} />
          {!collapsed && (
            <span className="leading-tight">
              <span className="block text-[20px] font-bold text-white tracking-tight">Harvin</span>
              <span className="block text-[11px] text-slate-400 -mt-0.5">SDR</span>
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
        <Link href="/profile" className={cx("flex items-center gap-3 min-w-0", !collapsed && "flex-1")} title={collapsed ? `${shownName} · SDR` : undefined}>
          <Avatar name={name} size={collapsed ? 36 : 40} />
          {!collapsed && (
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-white truncate">{shownName}</span>
              <span className="block text-[12px] text-slate-400">SDR</span>
            </span>
          )}
        </Link>
        {viewing
          ? <button type="button" onClick={onExitView} title="Back to your head view" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"><ArrowLeft size={18} /></button>
          : <button type="button" onClick={logout} title="Sign out" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"><LogOut size={18} /></button>}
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
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/accounts?q=${encodeURIComponent(q.trim())}`); }}
        className="flex items-center gap-2.5 h-11 w-full max-w-[640px] px-4 rounded-xl border border-slate-200 bg-white">
        <Search size={17} className="text-slate-400" />
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for accounts, contacts, campaigns, meetings..."
          className="flex-1 min-w-0 bg-transparent text-[14px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
        <kbd className="hidden @min-[700px]:inline text-[11px] text-slate-400 border border-slate-200 rounded px-1.5 py-0.5">⌘ K</kbd>
      </form>
      <div className="ml-auto flex items-center gap-3">
        <Link href="/tasks" className="relative p-2 rounded-xl text-slate-600 hover:bg-slate-100" title="Notifications">
          <Bell size={21} />
        </Link>
        <a href="mailto:support@harvin.ai" className="p-2 rounded-xl text-slate-600 hover:bg-slate-100" title="Help"><CircleHelp size={21} /></a>
        <div ref={menuRef} className="relative">
          <button type="button" onClick={() => setMenu((m) => !m)} className="flex items-center"><Avatar name={name} size={40} /></button>
          {menu && (
            <div className="absolute right-0 mt-2 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-40">
              <Link href="/profile" onClick={() => setMenu(false)} className="flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50"><User size={15} /> Profile Settings</Link>
              <button type="button" onClick={logout} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-rose-600 hover:bg-rose-50"><LogOut size={15} /> Sign out</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

const HEAD_ONLY = ["/team", "/members", "/command-center", "/settings"];

function ViewStrip({ view, onExit }: { view: SdrView; onExit: () => void }) {
  return (
    <div className="sticky top-0 z-40 bg-slate-900 text-white px-5 py-2 flex items-center justify-between gap-3 flex-wrap">
      <span className="inline-flex items-center gap-2 text-[12.5px]">
        <Eye size={14} className="text-[#F08A55]" />
        You&apos;re viewing <b>{view.name}</b>&apos;s SDR workspace as their head of sales
      </span>
      <button type="button" onClick={onExit} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[12px] font-semibold">
        <ArrowLeft size={13} /> Back to Team
      </button>
    </div>
  );
}

export default function SdrShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname() || "/";
  const viewing = useSdrView(user?.email);
  const moved = useRef(false);
  useEffect(() => {
    if (!viewing) { moved.current = false; return; }
    if (viewing.from && pathname === viewing.from && !moved.current) return;
    moved.current = true;
    if (HEAD_ONLY.some((p) => pathname === p || pathname.startsWith(`${p}/`))) exitSdrView();
  }, [viewing, pathname]);
  const leave = (href: string) => { exitSdrView(); router.push(href); };
  return (
    <div className="fixed inset-0 flex bg-[#F6F7F9]">
      {viewing && <HeadRail onLeave={leave} />}
      <Sidebar viewing={viewing} onExitView={() => leave("/team")} />
      <main id="app-scroll-main" className="head-main sdr-main @container flex-1 min-w-0 overflow-auto flex flex-col">
        {viewing && <ViewStrip view={viewing} onExit={() => leave("/team")} />}
        <WorkspaceBanner />
        <TopBar />
        <div className="flex-1 min-h-0">{children}</div>
      </main>
    </div>
  );
}
