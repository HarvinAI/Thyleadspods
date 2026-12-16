"use client";

import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useTheme, type ThemeMode } from "@/lib/theme";
import { cx } from "@/components/enterprise/head/kit";
import { useRef } from "react";
import { GlideIndicator } from "@/components/ui/motion";

const THEME_OPTIONS: Array<{ mode: ThemeMode; label: string; icon: LucideIcon }> = [
  { mode: "light", label: "Light", icon: Sun },
  { mode: "dark", label: "Dark", icon: Moon },
  { mode: "system", label: "System", icon: Monitor },
];

export default function ThemeSwitch({ collapsed }: { collapsed: boolean }) {
  const { mode, setMode } = useTheme();
  const group = useRef<HTMLDivElement>(null);
  if (collapsed) {
    const i = THEME_OPTIONS.findIndex((o) => o.mode === mode);
    const cur = THEME_OPTIONS[i] ?? THEME_OPTIONS[0];
    const next = THEME_OPTIONS[(i + 1) % THEME_OPTIONS.length];
    const Icon = cur.icon;
    return (
      <button type="button" onClick={() => setMode(next.mode)} title={`Theme: ${cur.label} (switch to ${next.label})`}
        className="grid place-items-center w-10 h-9 mx-auto rounded-md text-slate-400 hover:bg-white/[0.05] hover:text-slate-100">
        <Icon size={17} strokeWidth={1.75} />
      </button>
    );
  }
  return (
    <div className="flex items-center justify-between h-9 pl-2.5 pr-0.5">
      <span className="text-[13.5px] text-slate-400">Theme</span>
      <div ref={group} role="radiogroup" aria-label="Theme" className="relative flex items-center gap-0.5 p-0.5 rounded-md bg-white/[0.05]">
        <GlideIndicator containerRef={group} activeKey={mode} className="rounded bg-white/[0.12]" />
        {THEME_OPTIONS.map((o) => {
          const Icon = o.icon;
          const on = mode === o.mode;
          return (
            <button key={o.mode} type="button" role="radio" aria-checked={on} data-glide-on={on} onClick={() => setMode(o.mode)} title={o.label}
              className={cx("relative grid place-items-center w-7 h-6 rounded transition-colors", on ? "text-white" : "text-slate-500 hover:text-slate-200")}>
              <Icon size={14} strokeWidth={1.9} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

