"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bell, Check } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

type Note = { id: string; message: string; read: boolean; timestamp: string; actionLabel?: string; actionUrl?: string; meta?: { detail?: string } };

function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export default function NotificationBell() {
  const { user } = useAuth();
  const email = (user?.email || "").toLowerCase();
  const [notes, setNotes] = useState<Note[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!email) return;
    let off = false;
    fetch(`/api/notifications?email=${encodeURIComponent(email)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!off) setNotes(Array.isArray(j?.notifications) ? (j.notifications as Note[]).slice(0, 30) : []); })
      .catch(() => undefined);
    return () => { off = true; };
  }, [email, tick]);

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    const now = () => setTick((n) => n + 1);
    window.addEventListener("harvin:notes", now);
    return () => { clearInterval(t); window.removeEventListener("harvin:notes", now); };
  }, []);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const unread = notes.filter((n) => !n.read).length;

  async function markAll() {
    setNotes((ns) => ns.map((n) => ({ ...n, read: true })));
    await fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, ids: notes.filter((n) => !n.read).map((n) => n.id) }) }).catch(() => undefined);
  }

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="relative p-2 rounded-xl text-slate-600 hover:bg-slate-100" title="Notifications">
        <Bell size={21} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold grid place-items-center">{unread > 99 ? "99+" : unread}</span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-lg z-40 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
            <span className="text-[13.5px] font-semibold text-slate-900">Notifications</span>
            {unread > 0 && (
              <button type="button" onClick={() => void markAll()} className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#8B2E3A] hover:underline"><Check size={12} /> Mark all as read</button>
            )}
          </div>
          <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-100">
            {notes.length === 0 ? (
              <p className="px-4 py-8 text-center text-[13px] text-slate-500">You&apos;re all caught up.</p>
            ) : notes.map((n) => (
              <div key={n.id} className={`px-4 py-3 ${n.read ? "" : "bg-[#FAEFF1]/50"}`}>
                <p className="text-[13px] text-slate-800 leading-snug">{n.message}</p>
                {n.meta?.detail && <p className="mt-0.5 text-[12px] text-slate-500 leading-snug">{n.meta.detail}</p>}
                <div className="mt-1 flex items-center gap-3">
                  <span className="text-[11.5px] text-slate-400">{ago(n.timestamp)}</span>
                  {n.actionUrl && (
                    <Link href={n.actionUrl} onClick={() => setOpen(false)} className="text-[11.5px] font-semibold text-[#8B2E3A] hover:underline">{n.actionLabel || "Open"}</Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
