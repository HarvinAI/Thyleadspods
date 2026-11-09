"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { THEME_STORE_KEY as STORE_KEY } from "@/lib/theme-boot";

export type ThemeMode = "light" | "dark" | "system";

const listeners = new Set<() => void>();

function readMode(): ThemeMode {
  try {
    const v = localStorage.getItem(STORE_KEY);
    return v === "dark" || v === "system" ? v : "light";
  } catch {
    return "light";
  }
}

function systemDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function apply(mode: ThemeMode) {
  const dark = mode === "dark" || (mode === "system" && systemDark());
  const el = document.documentElement;
  if (dark) el.setAttribute("data-theme", "dark");
  else el.removeAttribute("data-theme");
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystem = () => {
    if (readMode() === "system") apply("system");
    cb();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORE_KEY) return;
    apply(readMode());
    cb();
  };
  mq.addEventListener("change", onSystem);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    mq.removeEventListener("change", onSystem);
    window.removeEventListener("storage", onStorage);
  };
}

export function useTheme(): { mode: ThemeMode; setMode: (m: ThemeMode) => void } {
  const mode = useSyncExternalStore(subscribe, readMode, () => "light" as ThemeMode);
  const setMode = useCallback((m: ThemeMode) => {
    try { localStorage.setItem(STORE_KEY, m); } catch {}
    apply(m);
    listeners.forEach((l) => l());
  }, []);
  return { mode, setMode };
}

export function useDefaultTheme(fallback: ThemeMode) {
  useEffect(() => {
    try {
      if (localStorage.getItem(STORE_KEY) !== null) return;
      localStorage.setItem(STORE_KEY, fallback);
    } catch {
      return;
    }
    apply(fallback);
    listeners.forEach((l) => l());
  }, [fallback]);
}
