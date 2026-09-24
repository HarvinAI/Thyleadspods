"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { NoteModal } from "@/components/notes/note-modal";
import { StarRow } from "@/components/dialer/star-row";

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
    } catch {  }
    close();
  }, [call, user?.email, rating, notes, client, close]);

  if (!call || !user || user.role === "client") return null;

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
