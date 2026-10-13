"use client";

import { useSyncExternalStore } from "react";
import { clearCachedFetch } from "@/lib/use-cached-fetch";

export type SdrView = { email: string; name: string; owner: string; from?: string };

const KEY = "harvin_sdr_view";
export const SDR_VIEW_HEADER = "x-harvin-as-sdr";

let current: SdrView | null = null;
const subs = new Set<() => void>();

function read(): SdrView | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as SdrView) : null;
    return v && v.email && v.owner ? v : null;
  } catch {
    return null;
  }
}

function emit() { for (const fn of subs) fn(); }

if (typeof window !== "undefined") {
  current = read();
  const w = window as unknown as { __harvinFetchPatched?: boolean };
  if (!w.__harvinFetchPatched) {
    w.__harvinFetchPatched = true;
    const original = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const v = current;
      if (!v) return original(input, init);
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const sameOrigin = url.startsWith("/") || url.startsWith(window.location.origin);
      if (!sameOrigin || !/\/api\//.test(url)) return original(input, init);
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      headers.set(SDR_VIEW_HEADER, v.email);
      return original(input, { ...init, headers });
    };
  }
}

export function sdrViewFor(ownerEmail: string | undefined | null): SdrView | null {
  const v = current;
  if (!v || !ownerEmail) return null;
  return v.owner.toLowerCase() === ownerEmail.toLowerCase() ? v : null;
}

export function enterSdrView(v: SdrView): void {
  current = { email: v.email.toLowerCase(), name: v.name, owner: v.owner.toLowerCase(), from: v.from || "" };
  try { window.sessionStorage.setItem(KEY, JSON.stringify(current)); } catch {}
  clearCachedFetch();
  emit();
}

export function exitSdrView(): void {
  current = null;
  try { window.sessionStorage.removeItem(KEY); } catch {}
  clearCachedFetch();
  emit();
}

export function useSdrView(ownerEmail: string | undefined | null): SdrView | null {
  const v = useSyncExternalStore(
    (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
    () => current,
    () => null,
  );
  if (!v || !ownerEmail) return null;
  return v.owner.toLowerCase() === ownerEmail.toLowerCase() ? v : null;
}
