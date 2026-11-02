"use client";

import { Lock, type LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";

export function LockedNavItem({ icon: Icon, label, collapsed, tone = "dark", className, iconSize = 20 }: {
  icon: LucideIcon; label: string; collapsed?: boolean; tone?: "dark" | "light"; className?: string; iconSize?: number;
}) {
  const dark = tone === "dark";
  return (
    <div title={`${label} · Coming soon`} aria-disabled="true"
      className={cx("relative flex items-center cursor-not-allowed select-none", collapsed ? "justify-center px-0" : "gap-3.5 px-4", dark ? "text-slate-500" : "text-slate-400", className)}>
      <Icon size={iconSize} strokeWidth={1.6} className="shrink-0" />
      {!collapsed && <span className="truncate flex-1">{label}</span>}
      {!collapsed && (
        <span className={cx("inline-flex items-center gap-1 h-5 px-1.5 rounded-md text-[10.5px] font-semibold whitespace-nowrap", dark ? "bg-white/10 text-slate-300" : "bg-slate-100 text-slate-500")}>
          <Lock size={10} />Soon
        </span>
      )}
      {collapsed && <Lock size={10} className={cx("absolute right-1.5 bottom-1.5", dark ? "text-slate-400" : "text-slate-500")} />}
    </div>
  );
}
