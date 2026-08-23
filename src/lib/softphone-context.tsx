"use client";

import { createContext, useContext } from "react";
import { useAuth } from "@/lib/auth-context";
import { useSoftphone } from "@/lib/use-softphone";
import { SoftphonePanel } from "@/components/dialer/softphone-panel";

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
  // Calling belongs to the agency side. A client viewing their own portal, or an
  // enterprise workspace, has no seat on it — neither should be asking for a token on
  // every load. Passing an empty email keeps the hook inert.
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
