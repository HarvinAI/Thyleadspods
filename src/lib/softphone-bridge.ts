"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SoftphoneState, SoftphoneCall } from "@/lib/use-softphone";

/**
 * The main app's end of the phone.
 *
 * A call cannot survive its own page being discarded, so the phone is moved out of the
 * page: a small always-open window owns the SDK, the SIP registration and the audio, and
 * the app talks to it. Refreshing the app now reloads a remote control, not the phone.
 *
 * BroadcastChannel rather than postMessage on a window handle: the handle is lost the
 * moment the opener reloads, which is precisely the case this exists to survive. A channel
 * is addressed by name, so a freshly-loaded tab rejoins the conversation by opening it.
 *
 * Exactly one window owns the softphone. The app never registers its own — two
 * registrations for one user means the network picks one to ring, and which one would be
 * anybody's guess.
 */

export const PHONE_CHANNEL = "harvin.softphone";
export const PHONE_WINDOW = "harvin-phone";
export const PHONE_PATH = "/dialer/phone";

/** Everything the app needs to render the phone without owning it. */
export type PhoneSnapshot = {
  state: SoftphoneState;
  call: SoftphoneCall | null;
  muted: boolean;
  held: boolean;
  connectedAs: string;
  error: string;
};

export type PhoneMessage =
  | { kind: "state"; snapshot: PhoneSnapshot }
  | { kind: "hello" }                       // app asking whether a phone is out there
  | { kind: "closing" }                     // the window is going away
  | { kind: "dial"; number: string; name?: string }
  | { kind: "answer" }
  | { kind: "decline" }
  | { kind: "hangup" }
  | { kind: "mute" }
  | { kind: "hold" }
  | { kind: "restore-audio" };

const OFFLINE: PhoneSnapshot = { state: "idle", call: null, muted: false, held: false, connectedAs: "", error: "" };

/** A phone that has not spoken for this long is treated as gone. */
const STALE_MS = 12_000;

export function useSoftphoneBridge() {
  const [snapshot, setSnapshot] = useState<PhoneSnapshot>(OFFLINE);
  const [online, setOnline] = useState(false);
  const chanRef = useRef<BroadcastChannel | null>(null);
  const lastSeen = useRef(0);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const chan = new BroadcastChannel(PHONE_CHANNEL);
    chanRef.current = chan;

    chan.onmessage = (e: MessageEvent<PhoneMessage>) => {
      const msg = e.data;
      if (msg?.kind === "state") {
        lastSeen.current = Date.now();
        setOnline(true);
        setSnapshot(msg.snapshot);
      } else if (msg?.kind === "closing") {
        setOnline(false);
        setSnapshot(OFFLINE);
      }
    };

    // Ask on load: a phone opened before this tab reloaded is still out there, and should
    // be adopted rather than treated as absent.
    chan.postMessage({ kind: "hello" } as PhoneMessage);

    // The window can be closed without warning, so silence is the signal.
    const tick = window.setInterval(() => {
      if (lastSeen.current && Date.now() - lastSeen.current > STALE_MS) {
        setOnline(false);
        setSnapshot(OFFLINE);
      }
    }, 4000);

    return () => { window.clearInterval(tick); chan.close(); chanRef.current = null; };
  }, []);

  const send = useCallback((msg: PhoneMessage) => { chanRef.current?.postMessage(msg); }, []);

  /**
   * Open the call window.
   *
   * Must be called straight from a click — a popup opened any other way is blocked, and a
   * blocked popup is indistinguishable from one the user closed.
   */
  const openWindow = useCallback(() => {
    const w = window.open(PHONE_PATH, PHONE_WINDOW, "width=380,height=560,menubar=no,toolbar=no,location=no,status=no");
    if (w) { w.focus(); return true; }
    return false;
  }, []);

  return {
    ...snapshot,
    online,
    available: online && snapshot.state !== "idle" && snapshot.state !== "error",
    busy: online && ["calling", "ringing", "incoming", "on-call"].includes(snapshot.state),
    openWindow,
    dial: useCallback(async (number: string, name?: string) => {
      if (!online) return { ok: false, error: "Open the call window first." };
      send({ kind: "dial", number, name });
      return { ok: true };
    }, [online, send]),
    answer: useCallback(async () => { send({ kind: "answer" }); return { ok: true }; }, [send]),
    decline: useCallback(async () => { send({ kind: "decline" }); return true; }, [send]),
    hangUp: useCallback(async () => { send({ kind: "hangup" }); }, [send]),
    toggleMute: useCallback(async () => { send({ kind: "mute" }); }, [send]),
    toggleHold: useCallback(async () => { send({ kind: "hold" }); }, [send]),
    restoreAudio: useCallback(() => { send({ kind: "restore-audio" }); }, [send]),
  };
}
