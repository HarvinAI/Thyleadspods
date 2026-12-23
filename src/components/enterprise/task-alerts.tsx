"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { EnrichProgressBar } from "@/components/enterprise/enrich-leads";
import { alertsNow, dismissTask, hostAlerts, notifyTask, subscribeAlerts, type TaskAlert } from "@/lib/enterprise/task-alerts";

type Note = { id: string; message: string; actionLabel?: string; actionUrl?: string; meta?: { detail?: string; problem?: boolean } };
type Seen = { since: string; ids: string[] };

const POLL_MS = 12_000;
const SHOW_MS = 20_000;
const NONE: TaskAlert[] = [];
const storeKey = (email: string) => `harvin:tasks-seen:${email}`;

function readSeen(email: string): Seen {
  try {
    const s = JSON.parse(window.localStorage.getItem(storeKey(email)) || "null") as Seen | null;
    if (s?.since) return { since: new Date(Math.max(Date.parse(s.since) || 0, Date.now() - 86_400_000)).toISOString(), ids: Array.isArray(s.ids) ? s.ids : [] };
  } catch {}
  return { since: "", ids: [] };
}

function Popup({ alert, email }: { alert: TaskAlert; email: string }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    let left = SHOW_MS;
    const t = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      left -= 1000;
      if (left <= 0) dismissTask(alert.id);
    }, 1000);
    return () => window.clearInterval(t);
  }, [held, alert.id]);
  const opened = () => {
    dismissTask(alert.id);
    if (alert.noteId) void fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, ids: [alert.noteId] }) }).then(() => window.dispatchEvent(new Event("harvin:notes"))).catch(() => undefined);
  };
  const problem = alert.tone === "problem";
  const Icon = problem ? AlertTriangle : CheckCircle2;
  return (
    <li onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} className="pointer-events-auto flex items-start gap-3 w-[360px] max-w-[calc(100vw-32px)] rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-2xl">
      <Icon size={18} className={cx("mt-px shrink-0", problem ? "text-amber-600" : "text-emerald-600")} />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-semibold leading-snug text-slate-900 break-words">{alert.title}</p>
        {alert.detail && <p className="mt-0.5 text-[12.5px] leading-snug text-slate-500 break-words">{alert.detail}</p>}
        {alert.href && <Link href={alert.href} onClick={opened} className="mt-1.5 inline-block text-[12.5px] font-semibold text-[#8B2E3A] underline-offset-2 hover:underline">{alert.action || "Open"}</Link>}
      </div>
      <button type="button" onClick={() => dismissTask(alert.id)} aria-label="Dismiss" className="-mr-1 shrink-0 text-slate-400 hover:text-slate-800"><X size={15} /></button>
    </li>
  );
}

export default function TaskAlerts() {
  const { user } = useAuth();
  const email = (user?.email || "").toLowerCase();
  const alerts = useSyncExternalStore(subscribeAlerts, alertsNow, () => NONE);
  useEffect(() => hostAlerts(), []);
  useEffect(() => {
    if (!email) return;
    let off = false;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      const seen = readSeen(email);
      const j = await fetch(`/api/notifications?email=${encodeURIComponent(email)}&tasks=1&since=${encodeURIComponent(seen.since)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null) as { notifications?: Note[]; now?: string } | null;
      busy = false;
      if (off || !j?.now) return;
      const fresh = (j.notifications || []).filter((n) => !seen.ids.includes(n.id));
      for (const n of fresh) notifyTask({ id: n.id, noteId: n.id, title: n.message, detail: n.meta?.detail, href: n.actionUrl, action: n.actionLabel, tone: n.meta?.problem ? "problem" : "done" });
      try { window.localStorage.setItem(storeKey(email), JSON.stringify({ since: j.now, ids: [...seen.ids, ...fresh.map((n) => n.id)].slice(-60) })); } catch {}
      if (fresh.length) window.dispatchEvent(new Event("harvin:notes"));
    };
    void check();
    const t = window.setInterval(() => void check(), POLL_MS);
    const back = () => void check();
    document.addEventListener("visibilitychange", back);
    return () => { off = true; window.clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [email]);
  return (
    <>
      <EnrichProgressBar />
      <ul role="status" aria-live="polite" aria-label="Finished tasks" className="pointer-events-none fixed right-5 bottom-[76px] z-[95] flex flex-col gap-2.5">
        {alerts.map((a) => <Popup key={a.id} alert={a} email={email} />)}
      </ul>
    </>
  );
}
