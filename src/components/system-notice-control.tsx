"use client";

import { useEffect, useState } from "react";
import { Loader2, Megaphone } from "lucide-react";
import { DEFAULT_NOTICE_MINUTES, NOTICE_MINUTES, NOTICE_REASONS, type NoticeReason, type SystemNotice } from "@/lib/system-notice";
import { NOTICE_CHANGED } from "@/components/system-notice-banner";

const field = "h-9 rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-800 focus:border-slate-400 focus:outline-none";

export default function SystemNoticeControl({ actor }: { actor: string }) {
  const [notice, setNotice] = useState<SystemNotice | null>(null);
  const [reason, setReason] = useState<NoticeReason>("update");
  const [minutes, setMinutes] = useState(DEFAULT_NOTICE_MINUTES);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let off = false;
    void fetch("/api/system-notice", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j: { notice?: SystemNotice | null } | null) => { if (!off && j) setNotice(j.notice || null); }).catch(() => undefined);
    return () => { off = true; };
  }, []);

  const save = async (on: boolean) => {
    setBusy(true); setError("");
    const r = await fetch("/api/system-notice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, on, reason, minutes }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) as { notice?: SystemNotice | null; error?: string } : {};
    setBusy(false);
    if (!r?.ok) { setError(j.error || "Couldn't save the notice. Try again."); return; }
    setNotice(j.notice || null);
    window.dispatchEvent(new CustomEvent(NOTICE_CHANGED, { detail: j.notice || null }));
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="flex items-center gap-2 text-[15px] font-bold text-slate-900"><Megaphone size={16} className="text-[var(--primary)]" />Slow service notice</h2>
      <p className="mt-1 text-[13px] text-slate-500">Tells everyone using the product that pages may be slow, for example while you deploy. It hides by itself when the time is up.</p>
      {notice ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13.5px] text-slate-800">Showing to everyone until {new Date(notice.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.</p>
          <button type="button" onClick={() => void save(false)} disabled={busy} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 px-4 text-[13px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60">{busy && <Loader2 size={14} className="animate-spin" />}Hide notice</button>
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-[12.5px] text-slate-600">Reason
              <select value={reason} onChange={(e) => setReason(e.target.value as NoticeReason)} className={field}>{Object.entries(NOTICE_REASONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
            </label>
            <label className="grid gap-1 text-[12.5px] text-slate-600">Show for
              <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={field}>{NOTICE_MINUTES.map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : `${m / 60} hours`}</option>)}</select>
            </label>
            <button type="button" onClick={() => void save(true)} disabled={busy} className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--primary)] px-4 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-60">{busy && <Loader2 size={14} className="animate-spin" />}Show notice</button>
          </div>
          <p className="mt-3 text-[12.5px] text-slate-500">Users will see: “{NOTICE_REASONS[reason].text}”</p>
        </>
      )}
      {error && <p role="alert" className="mt-3 text-[13px] text-rose-600">{error}</p>}
    </section>
  );
}
