"use client";

import { useEffect, useState } from "react";

const SCOPE = "aside a[href], nav a[href], [role=menu] a[href]";
const GIVE_UP_MS = 6000;

export default function NavWatchdog() {
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let from = "";
    let started = 0;
    let poll = 0;
    const stop = () => { window.clearInterval(poll); poll = 0; from = ""; setPending(false); };
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.(SCOPE) as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      const here = location.pathname + location.search;
      if (url.pathname + url.search === here || url.pathname === location.pathname && url.hash) return;
      window.clearInterval(poll);
      from = here;
      started = Date.now();
      setPending(true);
      const target = url.href;
      poll = window.setInterval(() => {
        if (location.pathname + location.search !== from) { stop(); return; }
        if (Date.now() - started > GIVE_UP_MS) { stop(); window.location.assign(target); }
      }, 100);
    };
    document.addEventListener("click", onClick, true);
    return () => { document.removeEventListener("click", onClick, true); window.clearInterval(poll); };
  }, []);
  if (!pending) return null;
  return (
    <div aria-hidden className="fixed top-0 inset-x-0 z-[200] h-[2px] overflow-hidden pointer-events-none">
      <div className="h-full w-1/3 bg-[var(--primary,#8B2E3A)] animate-[navbar_1.1s_ease-in-out_infinite]" />
      <style>{"@keyframes navbar{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}"}</style>
    </div>
  );
}
