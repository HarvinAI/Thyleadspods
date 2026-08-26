"use client";

import { useCallback, useEffect, useState } from "react";
import { Star, X, Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

/**
 * The wrap-up prompt, asked the moment a call ends.
 *
 * Timing is the whole design. A rating collected an hour later is a guess; asked while the
 * call is still in the caller's head it is worth something. That also means it has to be
 * quick to dismiss — a prompt people learn to close on reflex collects worse data than no
 * prompt at all, so Skip is a real option and an empty answer is simply not stored.
 *
 * Mounted at the app shell rather than on the Dialer page, because a call can be running
 * anywhere in the product and ends wherever the person happens to be.
 */

/** Both call paths announce the end of a call this way — the floating softphone and the
 *  in-page panel that network calls use. One listener serves both. */
export const CALL_ENDED_EVENT = "dialer:call-ended";

export type CallEndedDetail = { number: string; name?: string; callId?: string };

export function announceCallEnded(detail: CallEndedDetail): void {
  if (typeof window === "undefined" || !detail.number) return;
  window.dispatchEvent(new CustomEvent<CallEndedDetail>(CALL_ENDED_EVENT, { detail }));
}

export function CallWrapUp() {
  const { user } = useAuth();
  const [call, setCall] = useState<CallEndedDetail | null>(null);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [notes, setNotes] = useState("");
  const [client, setClient] = useState("");
  const [clients, setClients] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onEnded = (e: Event) => {
      const d = (e as CustomEvent<CallEndedDetail>).detail;
      if (!d?.number) return;
      setCall(d); setRating(0); setHover(0); setNotes(""); setClient("");
    };
    window.addEventListener(CALL_ENDED_EVENT, onEnded);
    return () => window.removeEventListener(CALL_ENDED_EVENT, onEnded);
  }, []);

  // Fetched once the panel opens rather than on every page load — this component is
  // mounted for the whole session and is silent almost all of it.
  useEffect(() => {
    if (!call || !user?.email || clients.length > 0) return;
    let off = false;
    void fetch(`/api/dialer/clients?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!off) setClients(j.clients || []); })
      .catch(() => undefined);
    return () => { off = true; };
  }, [call, user?.email, clients.length]);

  const close = useCallback(() => { setCall(null); setSaving(false); }, []);

  const save = useCallback(async () => {
    if (!call || !user?.email) return close();
    setSaving(true);
    try {
      await fetch("/api/dialer/call-note", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: user.email, number: call.number, callId: call.callId || "",
          contactName: call.name || "", rating, notes, client,
        }),
      });
    } catch { /* a lost note is not worth blocking the next call over */ }
    close();
  }, [call, user?.email, rating, notes, close]);

  // A client login has no calls of its own to wrap up.
  if (!call || !user || user.role === "client") return null;

  // The client is the one field that cannot be reconstructed later: the platform does not
  // know whose contact a number is, and inference only covers numbers somebody imported.
  // So it is required to save — Skip still closes without recording anything.
  const missingClient = !client;

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-slate-900/40 px-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Call ended</p>
            <p className="text-[15px] font-bold text-slate-900 truncate mt-0.5">{call.name || call.number}</p>
            {call.name && <p className="text-[12px] text-slate-400 truncate">{call.number}</p>}
          </div>
          <button onClick={close} className="ml-auto p-1 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4">
          <div>
            <p className="text-[12.5px] font-semibold text-slate-700 mb-2">How did it go?</p>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  onClick={() => setRating(n === rating ? 0 : n)}
                  onMouseEnter={() => setHover(n)}
                  onMouseLeave={() => setHover(0)}
                  aria-label={`${n} out of 5`}
                  className="p-1 rounded-lg hover:bg-amber-50 transition-colors"
                >
                  <Star
                    size={24}
                    className={(hover || rating) >= n ? "text-amber-400" : "text-slate-200"}
                    fill={(hover || rating) >= n ? "currentColor" : "none"}
                  />
                </button>
              ))}
              {rating > 0 && <span className="ml-2 text-[12px] text-slate-500 tabular-nums">{rating}/5</span>}
            </div>
          </div>

          <div>
            <label className="text-[12.5px] font-semibold text-slate-700">
              Client <span className="text-rose-500">*</span>
            </label>
            <select
              value={client}
              onChange={(e) => setClient(e.target.value)}
              className="mt-1.5 w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20"
            >
              <option value="">Which client was this for?</option>
              {clients.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div>
            <label className="text-[12.5px] font-semibold text-slate-700">Notes</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !missingClient) void save(); }}
              rows={6}
              placeholder={"e.g. Walked through pricing. They want a security review before signing — follow up Thursday."}
              className="mt-1.5 w-full px-3.5 py-3 border border-slate-200 rounded-xl text-[13.5px] leading-relaxed text-slate-900 resize-y focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20 focus:border-[#6800FF]"
            />
            <p className="mt-1.5 text-[11px] text-slate-400">{notes.trim().length} characters · ⌘↵ to save</p>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-100 flex items-center gap-2">
          <p className="text-[11.5px] text-slate-400">{missingClient ? "Pick a client to save." : "Only you and an admin can see this."}</p>
          <button onClick={close} className="ml-auto px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">
            Skip
          </button>
          <button
            onClick={() => void save()}
            disabled={saving || missingClient}
            title={missingClient ? "Pick the client this call was for" : undefined}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-40"
          >
            {saving && <Loader2 size={12} className="animate-spin" />} Save
          </button>
        </div>
      </div>
    </div>
  );
}
