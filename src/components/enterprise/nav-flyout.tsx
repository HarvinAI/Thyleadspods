"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { softClick } from "@/lib/enterprise/soft-nav";

export default function NavFlyout({ label, subs, soft = false, children }: { label: string; subs: Array<{ label: string; href: string; on: boolean }>; soft?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const show = () => { window.clearTimeout(timer.current); const r = box.current?.getBoundingClientRect(); if (r) setAt({ left: r.right, top: r.top }); };
  const hide = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setAt(null), 120); };
  return (
    <div ref={box} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onKeyDown={(e) => { if (e.key === "Escape") setAt(null); }}>
      {children}
      {at && (
        <div className="fixed z-[80] pl-2" style={{ left: at.left, top: at.top }}>
          <div className="w-48 rounded-lg border border-white/[0.1] bg-[#1a1a1a] p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.45)]">
            <p className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-medium text-slate-500">{label}</p>
            {subs.map((s) => (
              <Link key={s.href} href={s.href} onClick={(e) => { setAt(null); softClick(s.href, soft)?.(e); }} aria-current={s.on ? "page" : undefined}
                className={`flex items-center h-8 px-2.5 rounded-md text-[13px] ${s.on ? "bg-white/[0.09] text-white" : "text-slate-300 hover:bg-white/[0.05] hover:text-white"}`}>{s.label}</Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
