"use client";

import { useEffect, useState } from "react";
import { Info, X } from "lucide-react";
import { NOTICE_REASONS, isNoticeReason, nightShutdown, type SystemNotice } from "@/lib/system-notice";

const POLL_MS = 45_000;
const DISMISSED = "systemNoticeDismissed";
export const NOTICE_CHANGED = "system-notice-changed";

export default function SystemNoticeBanner() {
  const [notice, setNotice] = useState<SystemNotice | null>(null);
  const [dismissed, setDismissed] = useState("");
  const [night, setNight] = useState<{ off: Date; on: Date } | null>(null);

  useEffect(() => {
    const check = () => setNight(nightShutdown(new Date()));
    const first = window.setTimeout(check, 0);
    const timer = window.setInterval(check, 20_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    let off = false;
    let timer = 0;
    const check = async () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") {
        const r = await fetch("/api/system-notice", { cache: "no-store" }).catch(() => null);
        const j = r?.ok ? await r.json().catch(() => null) as { notice?: SystemNotice | null } | null : null;
        if (off) return;
        if (j) {
          try { setDismissed(sessionStorage.getItem(DISMISSED) || ""); } catch {}
          setNotice(j.notice || null);
        }
      }
      window.clearTimeout(timer);
      if (!off) timer = window.setTimeout(check, POLL_MS + Math.random() * 10_000);
    };
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    const onChanged = (e: Event) => setNotice((e as CustomEvent<SystemNotice | null>).detail);
    void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(NOTICE_CHANGED, onChanged);
    return () => { off = true; window.clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener(NOTICE_CHANGED, onChanged); };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), Math.max(0, Date.parse(notice.until) - Date.now()));
    return () => window.clearTimeout(t);
  }, [notice]);

  const clock = (d: Date) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const nightId = night ? `night-${night.off.getTime()}` : "";
  const shown = night && dismissed !== nightId
    ? { id: nightId, text: `Harvin goes offline at ${clock(night.off)} and is back by ${clock(night.on)}. Please save your work before then.` }
    : notice && dismissed !== notice.id && isNoticeReason(notice.reason)
      ? { id: notice.id, text: `${NOTICE_REASONS[notice.reason].text} It should be back to normal by about ${clock(new Date(notice.until))}.` }
      : null;
  if (!shown) return null;
  const dismiss = () => { setDismissed(shown.id); try { sessionStorage.setItem(DISMISSED, shown.id); } catch {} };
  return (
    <div role="status" className="fixed bottom-5 left-1/2 z-[150] flex w-max max-w-[min(640px,calc(100vw-160px))] -translate-x-1/2 items-start gap-3 rounded-xl border border-slate-300 bg-white py-3 pl-4 pr-2.5 text-slate-900 shadow-xl">
      <Info size={17} className="mt-0.5 shrink-0 text-[var(--primary)]" />
      <p className="text-[13.5px] leading-snug">{shown.text}</p>
      <button type="button" onClick={dismiss} aria-label="Dismiss" className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"><X size={14} /></button>
    </div>
  );
}
