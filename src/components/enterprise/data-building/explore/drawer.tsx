"use client";

import { useEffect } from "react";

export function Drawer({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-[55] bg-slate-900/20" onClick={onClose} aria-hidden />
      <aside className="fixed right-0 top-0 z-[60] h-full w-full max-w-[640px] bg-white border-l border-slate-200 shadow-2xl" role="dialog" aria-modal="true">{children}</aside>
    </>
  );
}
