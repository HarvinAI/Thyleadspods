"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Flag, Loader2, Mail, Phone, RotateCcw } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

type FlagRow = {
  id: string; workspace: string; kind: "email" | "phone"; value: string; name: string; title: string; company: string; domain: string; linkedin: string;
  credits: number; freeReveal: boolean; source: string; flaggedBy: string; flaggedAt: string | null; status: string; resolvedBy: string; resolvedAt: string | null; note: string; revealedAt: string | null;
};

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(" ");
const when = (d: string | null) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

export default function ContactFlags() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [show, setShow] = useState<"review" | "settled">("review");
  const [rows, setRows] = useState<FlagRow[] | null>(null);
  const [pending, setPending] = useState(0);
  const [busy, setBusy] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/admin/contact-flags?actor=${encodeURIComponent(actor)}&show=${show}`, { cache: "no-store" })
      .then((r) => r.json()).catch(() => null)
      .then((j) => { if (off) return; setRows(j?.flags || []); setPending(j?.pending || 0); });
    return () => { off = true; };
  }, [actor, show, tick]);

  async function settle(row: FlagRow, decision: "refund" | "keep") {
    setBusy(`${row.id}:${decision}`);
    const r = await fetch("/api/admin/contact-flags", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, id: row.id, decision, note: notes[row.id] || "" }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy("");
    setMsg({ ok: !!r?.ok, text: j.message || j.error || "Something went wrong." });
    if (r?.ok) setRows((list) => (list || []).filter((x) => x.id !== row.id));
    load();
  }

  return (
    <div className="p-6 lg:p-8 max-w-[1300px]">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-slate-900 flex items-center gap-2.5"><Flag size={21} className="text-[#8B2E3A]" />Flagged contacts</h1>
          <p className="text-[13.5px] text-slate-500 mt-1">Emails and phone numbers that users flagged as wrong. Check each one, then refund the credits or keep it as correct. The user is told either way.</p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {(["review", "settled"] as const).map((k) => (
            <button key={k} type="button" onClick={() => { setShow(k); setRows(null); }}
              className={cx("h-8 px-3.5 rounded-md text-[13px] font-medium", show === k ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900")}>
              {k === "review" ? `Under review${pending ? ` (${pending})` : ""}` : "Settled"}
            </button>
          ))}
        </div>
      </div>

      {msg && <div className={cx("mb-4 rounded-lg border px-4 py-2.5 text-[13px]", msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700")}>{msg.text}</div>}

      {rows === null ? (
        <div className="flex items-center gap-2 text-[13px] text-slate-500"><Loader2 size={15} className="animate-spin" />Loading</div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-[14px] text-slate-500">{show === "review" ? "Nothing to review. New flags appear here." : "No settled flags yet."}</div>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => {
            const Icon = r.kind === "email" ? Mail : Phone;
            return (
              <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] gap-4 items-start">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-[15px] font-semibold text-slate-900"><Icon size={15} className="text-slate-400 shrink-0" /><span className="truncate">{r.value}</span></p>
                  <p className="text-[13px] text-slate-600 mt-1">{[r.name, r.title].filter(Boolean).join(", ")}{r.company || r.domain ? ` · ${r.company || r.domain}` : ""}</p>
                  {r.linkedin && <a href={r.linkedin.startsWith("http") ? r.linkedin : `https://${r.linkedin}`} target="_blank" rel="noreferrer" className="text-[12.5px] text-[#8B2E3A] hover:underline">LinkedIn profile</a>}
                </div>
                <div className="text-[12.5px] text-slate-500 space-y-0.5">
                  <p><span className="text-slate-700 font-medium">{r.workspace}</span></p>
                  <p>Flagged by {r.flaggedBy}{r.flaggedAt ? ` · ${when(r.flaggedAt)}` : ""}</p>
                  <p>{r.freeReveal ? "Free reveal" : `${r.credits} credit${r.credits === 1 ? "" : "s"}`}{r.source ? ` · source ${r.source}` : ""}{r.revealedAt ? ` · revealed ${when(r.revealedAt)}` : ""}</p>
                  {show === "settled" && <p className={r.status === "refunded" ? "text-emerald-700" : "text-slate-700"}>{r.status === "refunded" ? "Refunded" : "Kept as correct"} by {r.resolvedBy}{r.resolvedAt ? ` · ${when(r.resolvedAt)}` : ""}{r.note ? ` · "${r.note}"` : ""}</p>}
                </div>
                {show === "review" && (
                  <div className="flex flex-col gap-2 lg:w-[300px]">
                    <input value={notes[r.id] || ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} placeholder="Note for the user (optional)"
                      className="h-9 px-3 rounded-lg border border-slate-200 text-[13px] focus:outline-none focus:border-[#8B2E3A]" />
                    <div className="flex gap-2">
                      <button type="button" disabled={!!busy} onClick={() => void settle(r, "refund")}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#8B2E3A] text-white text-[13px] font-semibold hover:bg-[#70232E] disabled:opacity-60">
                        {busy === `${r.id}:refund` ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}Wrong · refund
                      </button>
                      <button type="button" disabled={!!busy} onClick={() => void settle(r, "keep")}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                        {busy === `${r.id}:keep` ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}Correct · keep
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
