"use client";

import { createContext, useContext } from "react";
import { useAuth } from "@/lib/auth-context";
import { useEffect, useState } from "react";
import { useSoftphone, INTERRUPTED_KEY } from "@/lib/use-softphone";
import { SoftphonePanel } from "@/components/dialer/softphone-panel";
import { CallWrapUp } from "@/components/dialer/call-wrap-up";

/**
 * The softphone, hoisted above the page tree.
 *
 * It used to live inside the Dialer page, which meant leaving that page unmounted the
 * hook, ran its cleanup, and logged the softphone out — dropping whatever call was in
 * progress. A call is not a property of the screen you happened to start it on; you
 * should be able to look something up in the Inbox while still talking.
 *
 * So it is mounted once at the app shell and shared. The audio elements go with it,
 * because a media element that unmounts takes the sound with it, and the call panel is
 * rendered here too so it follows you across the product.
 */

type SoftphoneApi = ReturnType<typeof useSoftphone>;

const SoftphoneContext = createContext<SoftphoneApi | null>(null);

export function SoftphoneProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  // Calling belongs to the agency side. A client viewing their own portal has no seat on
  // it, so they should not be asking for a token on every load. Passing an empty email
  // keeps the hook inert.
  const eligible = !!user && user.role !== "client" && user.accountType !== "enterprise";
  const phone = useSoftphone(eligible ? user.email : "");

  return (
    <SoftphoneContext.Provider value={phone}>
      {children}
      {/* Hidden, but mounted for the whole session: the SDK writes the far end into
          `remote`, and `local` is its own microphone monitor. */}
      <audio ref={phone.remoteRef} id="sip-remote-audio" autoPlay className="hidden" />
      <audio ref={phone.localRef} id="sip-local-audio" muted className="hidden" />
      {/* Follows the user across the product — a live call should not disappear because
          they went to look something up. */}
      {phone.busy && phone.call && <SoftphonePanel phone={phone} />}
      {!phone.busy && <InterruptedCall phone={phone} />}
      {/* Asked wherever the call happened to end, not only on the Dialer page. */}
      <CallWrapUp />
    </SoftphoneContext.Provider>
  );
}

/**
 * The shared softphone.
 *
 * Returns null outside the provider rather than throwing, so a component can be rendered
 * in isolation — a test, a page that does not care about calling — without needing one.
 */
export function useSharedSoftphone(): SoftphoneApi | null {
  return useContext(SoftphoneContext);
}


/**
 * What happened to the call the reload ended.
 *
 * A refresh mid-conversation drops the call — unavoidably, since the media session lives
 * in the page that was just discarded. Saying nothing would leave the user wondering
 * whether the other person hung up. This names them and offers the one useful action.
 *
 * Only for a couple of minutes: past that it is history, not an interruption.
 */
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
    } catch { /* nothing to recover */ }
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
