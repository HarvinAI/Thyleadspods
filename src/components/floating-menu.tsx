"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

type Pos = { right: number; top?: number; bottom?: number };

export default function FloatingMenu({ className, children, onClose }: { className?: string; children: ReactNode; onClose?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<Pos | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    const anchor = el?.parentElement?.querySelector("button");
    if (!el || !anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const h = el.offsetHeight || 160;
      const up = window.innerHeight - r.bottom < h + 12 && r.top > h + 12;
      setPos({ right: Math.max(8, window.innerWidth - r.right), top: up ? undefined : r.bottom + 4, bottom: up ? window.innerHeight - r.top + 4 : undefined });
    };
    place();
    const close = () => onClose?.();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [onClose]);

  return (
    <div ref={ref} className={`fixed ${className || ""}`}
      style={pos ? { right: pos.right, top: pos.top, bottom: pos.bottom } : { right: 0, top: 0, visibility: "hidden" }}>
      {children}
    </div>
  );
}
