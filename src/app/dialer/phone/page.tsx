"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useSoftphone } from "@/lib/use-softphone";
import { PHONE_CHANNEL, type PhoneMessage, type PhoneSnapshot } from "@/lib/softphone-bridge";
import { Phone, PhoneCall, PhoneOff, PhoneIncoming, Mic, MicOff, Pause, Headphones, Loader2, AlertTriangle } from "lucide-react";

/**
 * The call window.
 *
 * This is the phone. It holds the SIP registration, the peer connection and the audio,
 * and it is deliberately a separate window so that reloading the app does not discard the
 * call — a media session belongs to the page that created it, and the app's page is the
 * one people refresh.
 *
 * Small, and it says what it is doing, because it will sit in the corner of somebody's
 * screen all day. Every state change is broadcast so the app can mirror it without
 * owning anything.
 */
export default function PhoneWindow() {
  const { user, hydrated } = useAuth();
  const phone = useSoftphone(user?.email || "");
  const chanRef = useRef<BroadcastChannel | null>(null);
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    document.title = "Harvin Phone";
  }, []);

  // ── The channel: publish state, accept commands.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const chan = new BroadcastChannel(PHONE_CHANNEL);
    chanRef.current = chan;

    chan.onmessage = (e: MessageEvent<PhoneMessage>) => {
      const p = phoneRef.current;
      switch (e.data?.kind) {
        // A tab that just loaded wants to know whether a phone exists. Answering with
        // state is what lets it adopt a call already in progress.
        case "hello": publish(); break;
        case "dial": void p.dial(e.data.number, e.data.name); break;
        case "answer": void p.answer(); break;
        case "decline": void p.decline(); break;
        case "hangup": void p.hangUp(); break;
        case "mute": void p.toggleMute(); break;
        case "hold": void p.toggleHold(); break;
        case "restore-audio": p.restoreAudio(); break;
        default: break;
      }
    };

    // Silence is how the app decides the phone is gone, so a heartbeat is also the
    // liveness signal — not only a state update.
    const beat = window.setInterval(publish, 4000);
    const bye = () => chan.postMessage({ kind: "closing" } as PhoneMessage);
    window.addEventListener("pagehide", bye);

    return () => {
      window.clearInterval(beat);
      window.removeEventListener("pagehide", bye);
      bye();
      chan.close();
      chanRef.current = null;
    };
    // publish reads through phoneRef, so this binds once and never re-subscribes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function publish() {
    const p = phoneRef.current;
    const snapshot: PhoneSnapshot = {
      state: p.state, call: p.call, muted: p.muted, held: p.held,
      connectedAs: p.connectedAs, error: p.error,
    };
    chanRef.current?.postMessage({ kind: "state", snapshot } as PhoneMessage);
  }

  // Publish on every change as well as on the heartbeat, so the app reacts immediately.
  useEffect(() => { publish(); }, [phone.state, phone.call, phone.muted, phone.held, phone.connectedAs, phone.error]);

  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const call = phone.call;
  const connected = phone.state === "on-call";
  const talk = call?.answeredAt ? Math.max(0, Math.floor((Date.now() - call.answeredAt) / 1000)) : 0;
  const clock = `${String(Math.floor(talk / 60)).padStart(2, "0")}:${String(talk % 60).padStart(2, "0")}`;
  void seconds; // the interval exists to re-render the clock

  if (!hydrated) return <Frame><p className="text-slate-400 text-[13px]">Starting…</p></Frame>;
  if (!user) return <Frame><p className="text-slate-300 text-[13px]">Sign in to the dashboard first, then reopen this window.</p></Frame>;

  return (
    <Frame>
      <div className="w-full">
        <div className="flex items-center justify-between">
          <p className="text-[13px] font-bold text-white">Harvin Phone</p>
          <Status phone={phone} />
        </div>

        <p className="mt-1 text-[11px] text-slate-500">
          Keep this window open. Your calls live here, so refreshing the dashboard won&apos;t end them.
        </p>

        {phone.state === "idle" && (
          <a
            href={`/api/dialer/oauth/start?actor=${encodeURIComponent(user.email)}`}
            className="mt-5 w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-[13px] font-semibold text-white"
          >
            <Headphones size={14} /> Enable browser calling
          </a>
        )}

        {phone.state === "error" && (
          <div className="mt-5">
            <p className="text-[12px] text-rose-300 inline-flex items-start gap-1.5"><AlertTriangle size={13} className="mt-px shrink-0" /> {phone.error}</p>
            <button onClick={() => void phone.retry()} className="mt-3 w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-[13px] font-semibold text-white">Try again</button>
          </div>
        )}

        {!call && (phone.state === "ready" || phone.state === "connecting") && (
          <div className="mt-10 text-center">
            <span className="w-14 h-14 mx-auto rounded-full grid place-items-center bg-slate-800 text-slate-500"><Phone size={22} /></span>
            <p className="mt-3 text-[12.5px] text-slate-400">
              {phone.state === "connecting" ? "Connecting…" : "Ready for calls"}
            </p>
            {phone.connectedAs && <p className="mt-1 text-[11px] text-slate-600">{phone.connectedAs}</p>}
          </div>
        )}

        {call && (
          <div className="mt-6">
            <div className="flex items-center gap-3">
              <span className={`w-12 h-12 rounded-full grid place-items-center shrink-0 ${
                connected ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
              }`}>
                {phone.state === "incoming" ? <PhoneIncoming size={20} /> : <PhoneCall size={20} />}
              </span>
              <div className="min-w-0">
                <p className={`text-[10px] font-bold uppercase tracking-wider ${connected ? "text-emerald-400" : "text-amber-400"}`}>
                  {phone.state === "incoming" ? "Incoming call" : connected ? "On the call" : phone.state === "calling" ? "Calling…" : "Ringing…"}
                </p>
                <p className="text-[17px] font-bold text-white truncate">{call.name || call.number}</p>
                {call.name && <p className="text-[12px] text-slate-400 truncate">{call.number}</p>}
              </div>
            </div>

            <p className="mt-4 text-[22px] font-light tabular-nums text-slate-200">{connected ? clock : "—"}</p>
            {phone.held && <p className="text-[11.5px] text-amber-300">On hold</p>}

            {phone.state === "incoming" ? (
              <div className="mt-5 grid grid-cols-2 gap-2">
                <button onClick={() => void phone.decline()} className="py-3 rounded-xl bg-slate-800 hover:bg-rose-700 text-[13px] font-bold text-white inline-flex items-center justify-center gap-1.5">
                  <PhoneOff size={15} /> Decline
                </button>
                <button onClick={() => void phone.answer()} className="py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-[13px] font-bold text-white inline-flex items-center justify-center gap-1.5">
                  <Phone size={15} /> Answer
                </button>
              </div>
            ) : (
              <>
                <div className="mt-5 flex items-center gap-2">
                  <button onClick={() => void phone.toggleMute()} disabled={!connected}
                    className={`flex-1 py-2.5 rounded-xl text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 ${phone.muted ? "bg-white text-slate-900" : "bg-slate-800 hover:bg-slate-700 text-white"}`}>
                    {phone.muted ? <MicOff size={13} /> : <Mic size={13} />} {phone.muted ? "Unmute" : "Mute"}
                  </button>
                  <button onClick={() => void phone.toggleHold()} disabled={!connected}
                    className={`flex-1 py-2.5 rounded-xl text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 ${phone.held ? "bg-white text-slate-900" : "bg-slate-800 hover:bg-slate-700 text-white"}`}>
                    <Pause size={13} /> {phone.held ? "Resume" : "Hold"}
                  </button>
                </div>
                <button onClick={() => void phone.hangUp()} className="mt-2 w-full py-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-[13px] font-bold text-white inline-flex items-center justify-center gap-2">
                  <PhoneOff size={16} /> End call
                </button>
                {connected && (
                  <button onClick={() => phone.restoreAudio()} className="mt-1.5 w-full py-1.5 text-[11.5px] font-semibold text-slate-500 hover:text-white">
                    Can&apos;t hear them? Reconnect audio
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* The media itself. This is the reason the window exists. */}
      <audio ref={phone.remoteRef} id="sip-remote-audio" autoPlay className="hidden" />
      <audio ref={phone.localRef} id="sip-local-audio" muted className="hidden" />
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[999] bg-slate-900 text-white flex items-start justify-center p-5 overflow-auto">
      {children}
    </div>
  );
}

function Status({ phone }: { phone: ReturnType<typeof useSoftphone> }) {
  if (phone.state === "connecting") {
    return <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400"><Loader2 size={10} className="animate-spin" /> Connecting</span>;
  }
  if (phone.state === "idle") return <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Offline</span>;
  if (phone.state === "error") return <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400">Error</span>;
  return <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-400"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Ready</span>;
}
