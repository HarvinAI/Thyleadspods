"use client";

import { createContext, useContext } from "react";
import { useAuth } from "@/lib/auth-context";
import { useEffect, useState } from "react";
import { useSoftphone, INTERRUPTED_KEY } from "@/lib/use-softphone";
import { SoftphonePanel } from "@/components/dialer/softphone-panel";
import { CallWrapUp } from "@/components/dialer/call-wrap-up";


type SoftphoneApi = ReturnType<typeof useSoftphone>;

const SoftphoneContext = createContext<SoftphoneApi | null>(null);

export function SoftphoneProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const eligible = !!user && user.role !== "client" && user.accountType !== "enterprise";
  const phone = useSoftphone(eligible ? user.email : "");

  return (
    <SoftphoneContext.Provider value={phone}>
      {children}
      <audio ref={phone.remoteRef} id="sip-remote-audio" autoPlay className="hidden" />
      <audio ref={phone.localRef} id="sip-local-audio" muted className="hidden" />
      {phone.busy && phone.call && <SoftphonePanel phone={phone} />}
      {!phone.busy && <InterruptedCall phone={phone} />}
      <CallWrapUp />
    </SoftphoneContext.Provider>
  );
}

export function useSharedSoftphone(): SoftphoneApi | null {
  return useContext(SoftphoneContext);
}


function InterruptedCall({ phone }: { phone: SoftphoneApi }) {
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
    } catch {  }
  }, []);

  if (!lost) return null;

  return (
    <div className="fixed z-[80] bottom-5 right-5 w-[min(340px,92vw)] rounded-2xl bg-slate-900 text-white shadow-2xl border border-slate-800 px-4 py-3.5">
      <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">Call ended by the reload</p>
      <p className="text-[15px] font-bold truncate mt-0.5">{lost.name || lost.number}</p>
      {lost.name && <p className="text-[12px] text-slate-400 truncate">{lost.number}</p>}
      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={() => { void phone.dial(lost.number, lost.name); setLost(null); }}
          disabled={phone.state !== "ready"}
          className="flex-1 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-[12.5px] font-bold disabled:opacity-40 transition-colors"
        >
          Call back
        </button>
        <button
          onClick={() => setLost(null)}
          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-[12.5px] font-semibold transition-colors"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
