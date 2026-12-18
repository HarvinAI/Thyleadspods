"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, Wallet } from "lucide-react";

const LAST_KEY = "harvin:last-thyleads-path";
export const SUBTRACK_HOME = "/subscriptions";
export const inSubtrack = (path: string | null | undefined) => !!path && (path === SUBTRACK_HOME || path.startsWith(`${SUBTRACK_HOME}/`));

export function useRememberThyleadsPath() {
  const path = usePathname();
  useEffect(() => {
    if (path && !inSubtrack(path)) {
      try { sessionStorage.setItem(LAST_KEY, `${path}${window.location.search}`); } catch {}
    }
  }, [path]);
}

function thyleadsHref() {
  if (typeof window === "undefined") return "/";
  try { return sessionStorage.getItem(LAST_KEY) || "/"; } catch { return "/"; }
}

export default function WorkspaceSwitch({ collapsed }: { collapsed?: boolean }) {
  const path = usePathname();
  const subs = inSubtrack(path);
  const item = (on: boolean, href: string, label: string, Icon: typeof Wallet) => (
    <Link href={href} title={label} aria-current={on ? "page" : undefined}
      className={`flex items-center justify-center gap-1.5 rounded-md text-[12px] font-semibold transition-colors ${collapsed ? "h-8 w-8" : "h-8 flex-1 px-2"} ${on ? "bg-[var(--select-fill)] text-[var(--select-ink)] shadow-sm" : "text-slate-400 hover:text-white"}`}>
      <Icon size={14} />{!collapsed && <span className="truncate">{label}</span>}
    </Link>
  );
  return (
    <div role="tablist" aria-label="Switch dashboard" className={`rounded-lg bg-white/5 p-0.5 ${collapsed ? "flex flex-col gap-0.5" : "flex gap-0.5"}`}>
      {item(!subs, subs ? thyleadsHref() : path || "/", "Thyleads", LayoutGrid)}
      {item(subs, SUBTRACK_HOME, "Subscriptions", Wallet)}
    </div>
  );
}
