"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, LogOut, Map as MapIcon, Settings, User } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar } from "@/components/enterprise/head/kit";
import NotificationBell from "@/components/enterprise/head/notification-bell";
import { CreditsPill, DATA_PAGE } from "@/components/enterprise/reveal-contact";
import { startTour } from "@/components/enterprise/product-tour";
import { OriginPop, useClickOrigin } from "@/components/ui/motion";

type CornerCtx = { claim: () => () => void };
const Ctx = createContext<CornerCtx | null>(null);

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
  return (
    <div className="flex items-center gap-3 shrink-0">
      {DATA_PAGE.test(pathname) && <CreditsPill compact />}
      <NotificationBell />
      <span className="w-px h-7 bg-slate-200" />
      <div ref={menuRef} className="relative">
        <button type="button" onPointerDown={origin.capture} onClick={() => setMenu((m) => !m)} className="flex items-center gap-1.5 rounded-xl pl-1 pr-1.5 py-1 hover:bg-slate-100 transition-colors" aria-label="Account menu">
          <Avatar name={name} size={34} />
          <ChevronDown size={15} className="text-slate-500" />
        </button>
        {menu && (
          <OriginPop origin={origin.point} className="absolute right-0 mt-2 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-50">
            <Link href="/profile" onClick={() => setMenu(false)} className="flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50"><User size={15} /> My profile</Link>
            <Link href="/members" onClick={() => setMenu(false)} className="flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50"><Settings size={15} /> Team settings</Link>
            <button type="button" onClick={() => { setMenu(false); startTour(); }} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-slate-700 hover:bg-slate-50"><MapIcon size={15} /> Take the tour</button>
            <button type="button" onClick={logout} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-rose-600 hover:bg-rose-50"><LogOut size={15} /> Sign out</button>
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
