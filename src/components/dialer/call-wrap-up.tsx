"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { NoteModal } from "@/components/notes/note-modal";
import { StarRow } from "@/components/dialer/star-row";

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
  const [notes, setNotes] = useState("");
  const [client, setClient] = useState("");
  const [clients, setClients] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onEnded = (e: Event) => {
      const d = (e as CustomEvent<CallEndedDetail>).detail;
      if (!d?.number) return;
      setCall(d); setRating(0); setNotes(""); setClient("");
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
  }, [call, user?.email, rating, notes, client, close]);

  // A client login has no calls of its own to wrap up.
  if (!call || !user || user.role === "client") return null;

  // The client is the one field that cannot be reconstructed later: the platform does not
  // know whose contact a number is, and inference only covers numbers somebody imported.
  // So it is required to save — Skip still closes without recording anything.
  const missingClient = !client;

  return (
    <NoteModal
      title="Call ended"
      subtitle={<>Notes for <span className="font-semibold text-slate-700">{call.name || call.number}</span>{call.name ? ` · ${call.number}` : ""} — how it went, and what happens next.</>}
      value={notes}
      onChange={setNotes}
      onClose={close}
      onSave={() => void save()}
      saving={saving}
      canSave={!missingClient}
      disabledHint="Pick the client this call was for"
      cancelLabel="Skip"
      saveLabel="Save note"
      hint={missingClient ? "Pick a client to save." : "Only you and an admin can see this."}
      above={
        <>
          <StarRow rating={rating} onRate={setRating} />
          <div>
            <label className="text-[12.5px] font-semibold text-slate-700">
              Client <span className="text-rose-500">*</span>
            </label>
            <select
              value={client}
              onChange={(e) => setClient(e.target.value)}
              className="mt-1.5 w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
            >
              <option value="">Which client was this for?</option>
              {clients.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </>
      }
    />
  );
}
