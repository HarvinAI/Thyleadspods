"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useSoftphoneBridge } from "@/lib/softphone-bridge";
import { INTERRUPTED_KEY } from "@/lib/use-softphone";
import { SoftphonePanel } from "@/components/dialer/softphone-panel";

/**
 * The app's connection to the phone.
 *
 * The phone itself is a separate window — see softphone-bridge for why. What is provided
 * here is a remote control with the same shape the page always used, so every call button,
 * the keypad and the in-call panel work unchanged while owning nothing.
 *
 * Nothing is registered here. Two SIP registrations for one person means the network picks
 * which one rings, and that is not a decision to leave to chance.
 */

type PhoneApi = ReturnType<typeof useSoftphoneBridge>;

const SoftphoneContext = createContext<PhoneApi | null>(null);

export function SoftphoneProvider({ children }: { children: React.ReactNode }) {
  const phone = useSoftphoneBridge();

  return (
    <SoftphoneContext.Provider value={phone}>
      {children}
      {/* Mirrors the call window, so the app shows who you are talking to wherever you
          navigate. The controls act by message; the audio stays in the other window. */}
      {phone.busy && phone.call && <SoftphonePanel phone={phone} />}
      {!phone.busy && <InterruptedCall phone={phone} />}
    </SoftphoneContext.Provider>
  );
}

/**
 * The shared phone.
 *
 * Returns null outside the provider rather than throwing, so a component can be rendered
 * in isolation without needing one.
 */
export function useSharedSoftphone(): PhoneApi | null {
  return useContext(SoftphoneContext);
}

/**
 * A call the app lost track of.
 *
 * Far rarer now that the phone lives elsewhere — a dashboard refresh no longer ends a
 * call. This remains for the case that still can: the call window itself being closed
 * mid-conversation.
 */
function InterruptedCall({ phone }: { phone: PhoneApi }) {
  const [lost, setLost] = useState<{ number: string; name?: string } | null>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(INTERRUPTED_KEY);
      if (!raw) return;
      sessionStorage.removeItem(INTERRUPTED_KEY);
      const saved = JSON.parse(raw) as { number?: string; name?: string; at?: number };
      if (saved?.number && Date.now() - (saved.at || 0) < 120_000) {
        setLost({ number: saved.number, name: saved.name });
      }
    } catch { /* nothing to recover */ }
  }, []);

  if (!lost) return null;

  return (
    <div className="fixed z-[80] bottom-5 right-5 w-[min(340px,92vw)] rounded-2xl bg-slate-900 text-white shadow-2xl border border-slate-800 px-4 py-3.5">
      <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">Call ended</p>
      <p className="text-[15px] font-bold truncate mt-0.5">{lost.name || lost.number}</p>
      {lost.name && <p className="text-[12px] text-slate-400 truncate">{lost.number}</p>}
      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={() => { void phone.dial(lost.number, lost.name); setLost(null); }}
          disabled={!phone.online || phone.state !== "ready"}
          className="flex-1 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-[12.5px] font-bold disabled:opacity-40 transition-colors"
        >
          Call back
        </button>
        <button onClick={() => setLost(null)} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-[12.5px] font-semibold transition-colors">
          Dismiss
        </button>
      </div>
    </div>
  );
}
