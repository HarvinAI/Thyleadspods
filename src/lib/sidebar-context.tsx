"use client";

import { createContext, useContext, useState, useEffect, useCallback, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

interface SidebarContextType {
  collapsed: boolean;
  toggle: () => void;
  setCollapsed: (value: boolean) => void;
}

const SidebarContext = createContext<SidebarContextType | null>(null);

export function SidebarProvider({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsedState] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem("thyleads_sidebar_collapsed");
    if (stored === "true") setCollapsedState(true);
  }, []);

  function toggle() {
    setCollapsedState((prev) => {
      localStorage.setItem("thyleads_sidebar_collapsed", String(!prev));
      return !prev;
    });
  }

  const setCollapsed = useCallback((value: boolean) => {
    setCollapsedState(value);
    localStorage.setItem("thyleads_sidebar_collapsed", String(value));
  }, []);

  return (
    <SidebarContext.Provider value={{ collapsed, toggle, setCollapsed }}>
      {children}
    </SidebarContext.Provider>
  );
}

export function useSidebar() {
  const ctx = useContext(SidebarContext);
  if (!ctx) throw new Error("useSidebar must be used within SidebarProvider");
  return ctx;
}

const TIGHT = "(max-width: 1599px)";
const WIDE_PAGES = ["/data-building/build", "/data-building/lists"];
const watchTight = (done: () => void) => { const m = window.matchMedia(TIGHT); m.addEventListener("change", done); return () => m.removeEventListener("change", done); };

export function useFittedSidebar() {
  const { collapsed, toggle } = useSidebar();
  const pathname = usePathname() || "";
  const tight = useSyncExternalStore(watchTight, () => window.matchMedia(TIGHT).matches, () => false) && WIDE_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const [opened, setOpened] = useState(false);
  return tight ? { collapsed: !opened, toggle: () => setOpened((o) => !o) } : { collapsed, toggle };
}
