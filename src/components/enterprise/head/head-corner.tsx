"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronRight, CircleHelp, ListChecks, LogOut, Monitor, Moon, Puzzle, Rocket, SlidersHorizontal, Sun, SunMoon, Table2, User, type LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import NotificationBell from "@/components/enterprise/head/notification-bell";
import { TopThemeSwitch } from "@/components/theme-switch";
import { CreditsPill, DATA_PAGE } from "@/components/enterprise/reveal-contact";
import { OriginPop, useClickOrigin } from "@/components/ui/motion";
import { useTheme, type ThemeMode } from "@/lib/theme";

type CornerCtx = { claim: () => () => void };
const Ctx = createContext<CornerCtx | null>(null);

const CHROME_EXTENSION_URL = "https://chromewebstore.google.com/detail/harvinai-tech-scanner/blmojockpggdpchlonagnhmgecbiapng";

function Sep() {
  return <div className="my-1.5 h-px bg-slate-100" />;
}

function MenuLink({ href, icon: Icon, onGo, external, newTab, children }: { href: string; icon: LucideIcon; onGo: () => void; external?: boolean; newTab?: boolean; children: ReactNode }) {
  const cls = "flex items-center gap-3 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50";
  const inner = <><Icon size={16} className="text-slate-500 shrink-0" />{children}</>;
  if (external) return <a href={href} onClick={onGo} className={cls} {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{inner}</a>;
  return <Link href={href} onClick={onGo} className={cls}>{inner}</Link>;
}

const THEMES: Array<{ mode: ThemeMode; label: string; icon: LucideIcon }> = [
  { mode: "light", label: "Light", icon: Sun },
  { mode: "dark", label: "Dark", icon: Moon },
  { mode: "system", label: "System", icon: Monitor },
];

function ThemeItem() {
  const { mode, setMode } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        className={cx("w-full flex items-center gap-3 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50", open && "bg-slate-50")}>
        <SunMoon size={16} className="text-slate-500" />Theme<ChevronRight size={15} className="ml-auto text-slate-400" />
      </button>
      {open && (
        <div role="menu" className="absolute right-full top-0 pr-1.5">
          <div className="w-40 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5">
            {THEMES.map((t) => (
              <button key={t.mode} type="button" role="menuitemradio" aria-checked={mode === t.mode} onClick={() => setMode(t.mode)}
                className="w-full flex items-center gap-3 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50">
                <t.icon size={15} className="text-slate-500" />{t.label}{mode === t.mode && <Check size={15} className="ml-auto text-[var(--select)]" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Cluster() {
  const pathname = usePathname() || "/";
  const { user, logout } = useAuth();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const origin = useClickOrigin();
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  const name = user?.name || user?.email || "";
  const workspace = (user?.email || "").split("@")[1] || "";
  const close = () => setMenu(false);
  return (
    <div className="flex items-center gap-3 shrink-0">
      <TopThemeSwitch />
      {DATA_PAGE.test(pathname) && <CreditsPill compact />}
      <NotificationBell />
      <div ref={menuRef} className="relative">
        <button type="button" onPointerDown={origin.capture} onClick={() => setMenu((m) => !m)} className="grid place-items-center rounded-full p-0.5 hover:ring-2 hover:ring-slate-200 transition-shadow" aria-label="Account menu" aria-expanded={menu}>
          <Avatar name={name} size={38} />
        </button>
        {menu && (
          <OriginPop origin={origin.point} className="absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-50">
            <MenuLink href="/profile" icon={User} onGo={close}>Your profile</MenuLink>
            <Sep />
            <ThemeItem />
            <Sep />
            <MenuLink href="/data-building/build?getstarted=1" icon={ListChecks} onGo={close}>Getting started</MenuLink>
            <button type="button" onClick={() => { close(); window.dispatchEvent(new Event("harvin:support")); }} className="w-full flex items-center gap-3 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50 text-left"><CircleHelp size={16} className="text-slate-500 shrink-0" />Help &amp; support</button>
            <Sep />
            {workspace && <p className="px-3.5 pt-1.5 pb-1 text-[12px] text-slate-500 truncate">Workspace: {workspace}</p>}
            <MenuLink href="/credits" icon={Table2} onGo={close}>View credit usage</MenuLink>
            <MenuLink href="/billing" icon={Rocket} onGo={close}>Upgrade Plan</MenuLink>
            <MenuLink href={CHROME_EXTENSION_URL} icon={Puzzle} onGo={close} external newTab>Get the Chrome Extension</MenuLink>
            <MenuLink href="/members" icon={SlidersHorizontal} onGo={close}>Workspace overview</MenuLink>
            <Sep />
            <button type="button" onClick={logout} className="w-full flex items-center gap-3 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50"><LogOut size={16} className="text-slate-500" /> Log out</button>
          </OriginPop>
        )}
      </div>
    </div>
  );
}

export function HeadCorner() {
  const ctx = useContext(Ctx);
  useLayoutEffect(() => (ctx ? ctx.claim() : undefined), [ctx]);
  if (!ctx) return null;
  return <Cluster />;
}

export function HeadCornerProvider({ children }: { children: ReactNode }) {
  const [claims, setClaims] = useState(0);
  const claim = useCallback(() => { setClaims((n) => n + 1); return () => setClaims((n) => n - 1); }, []);
  const value = useMemo(() => ({ claim }), [claim]);
  return (
    <Ctx.Provider value={value}>
      <div className="relative">
        {claims === 0 && <div className="absolute right-8 top-4 z-30"><Cluster /></div>}
        {children}
      </div>
    </Ctx.Provider>
  );
}
