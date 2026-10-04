"use client";

import { useEffect, useState } from "react";
import { Phone, PhoneCall, PhoneIncoming, PhoneOff, Pause, Mic, MicOff, Copy, Check } from "lucide-react";
import type { useSoftphone } from "@/lib/use-softphone";

type Phone = ReturnType<typeof useSoftphone>;

function CopyNumber({ number }: { number?: string }) {
  const [done, setDone] = useState(false);
  if (!number) return null;
  return (
    <button
      onClick={async () => {
        try { await navigator.clipboard.writeText(number); setDone(true); setTimeout(() => setDone(false), 1500); }
        catch {  }
      }}
      title="Copy this number"
      className="shrink-0 p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
      aria-label="Copy this number"
    >
      {done ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
    </button>
  );
}

function Context({ company, role }: { company?: string; role?: string }) {
  const parts = [role, company].map((v) => (v || "").trim()).filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="text-[11.5px] text-slate-500 truncate">{parts.join(" · ")}</p>;
}

function duration(minutes: number): string {
  const total = Math.floor((Number(minutes) || 0) * 60);
  if (total <= 0) return "\u2014";
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
}

export function SoftphonePanel({ phone }: { phone: Phone }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const call = phone.call;
  if (!call) return null;

  if (phone.state === "incoming") {
    return (
      <div className="fixed z-[80] bottom-5 right-5 w-[min(340px,92vw)] rounded-2xl bg-slate-900 text-white shadow-2xl border border-slate-800 overflow-hidden">
        <div className="px-4 py-4">
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-full grid place-items-center shrink-0 bg-emerald-500 animate-pulse">
              <PhoneIncoming size={19} />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">Incoming call</p>
              <p className="text-[17px] font-bold truncate mt-0.5">{call.name || call.number || "Unknown number"}</p>
              <span className="flex items-center gap-1 min-w-0">
                {call.name && <p className="text-[12.5px] text-slate-400 truncate">{call.number}</p>}
                <CopyNumber number={call.number} />
              </span>
              <Context company={call.company} role={call.role} />
            </div>
          </div>
          {phone.error && <p className="mt-3 text-[11.5px] text-rose-300">{phone.error}</p>}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              onClick={() => void phone.decline()}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-800 hover:bg-rose-700 text-[13px] font-bold transition-colors"
            >
              <PhoneOff size={15} /> Decline
            </button>
            <button
              onClick={() => void phone.answer()}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-[13px] font-bold transition-colors"
            >
              <Phone size={15} /> Answer
            </button>
          </div>
        </div>
      </div>
    );
  }

  const talk = call.answeredAt ? Math.max(0, Math.floor((now - call.answeredAt) / 1000)) : 0;
  const clock = `${String(Math.floor(talk / 60)).padStart(2, "0")}:${String(talk % 60).padStart(2, "0")}`;
  const connected = phone.state === "on-call";
  const label = connected ? "On the call" : phone.state === "calling" ? "Calling…" : "Ringing…";

  return (
    <div className="fixed z-[80] bottom-5 right-5 w-[min(340px,92vw)] rounded-2xl bg-slate-900 text-white shadow-2xl border border-slate-800 overflow-hidden">
      <div className="px-4 py-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={`text-[10px] font-bold uppercase tracking-wider ${connected ? "text-emerald-400" : "text-amber-400"}`}>{label}</p>
            <p className="text-[17px] font-bold truncate mt-0.5">{call.name || call.number}</p>
            <span className="flex items-center gap-1 min-w-0">
              {call.name && <p className="text-[12.5px] text-slate-400 truncate">{call.number}</p>}
              <CopyNumber number={call.number} />
            </span>
            <Context company={call.company} role={call.role} />
          </div>
          <span className={`w-9 h-9 rounded-full grid place-items-center shrink-0 ${connected ? "bg-emerald-500" : "bg-amber-500 animate-pulse"}`}>
            <PhoneCall size={16} />
          </span>
        </div>

        <p className="mt-3 text-[13px] tabular-nums text-slate-300">{connected ? clock : "—"}</p>
        {phone.held && <p className="text-[11.5px] text-amber-300 mt-1">On hold</p>}

        <div className="mt-3.5 flex items-center gap-2">
          <button
            onClick={() => void phone.toggleMute()}
            disabled={!connected}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-semibold transition-colors disabled:opacity-40 ${
              phone.muted ? "bg-white text-slate-900" : "bg-slate-800 hover:bg-slate-700 text-white"
            }`}
          >
            {phone.muted ? <MicOff size={13} /> : <Mic size={13} />} {phone.muted ? "Unmute" : "Mute"}
          </button>
          <button
            onClick={() => void phone.toggleHold()}
            disabled={!connected}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-semibold transition-colors disabled:opacity-40 ${
              phone.held ? "bg-white text-slate-900" : "bg-slate-800 hover:bg-slate-700 text-white"
            }`}
          >
            <Pause size={13} /> {phone.held ? "Resume" : "Hold"}
          </button>
        </div>

        <button
          onClick={() => void phone.hangUp()}
          className="mt-2 w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-[13px] font-bold transition-colors"
        >
          <PhoneOff size={15} /> End call
        </button>

        {connected && (
          <button
            onClick={() => phone.restoreAudio()}
            className="mt-1.5 w-full py-1.5 text-[11.5px] font-semibold text-slate-400 hover:text-white transition-colors"
          >
            Can&apos;t hear them? Reconnect audio
          </button>
        )}
      </div>
    </div>
  );
}
