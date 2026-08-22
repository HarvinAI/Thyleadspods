"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The browser softphone.
 *
 * This is what makes a call audible in the page. The network-based path rings the
 * caller's handset and bridges over the phone network, so there is nothing for the
 * browser to play and no way to hang up from here. A softphone registers over SIP and
 * carries the media itself, which is where audio, a real hang-up, mute and hold all come
 * from — none of them exist without it.
 *
 * Loaded lazily and only in the browser: the SDK is built on SIP.js and touches
 * WebRTC and window at import time, so pulling it into a server render would break the
 * build. Every consumer therefore has to tolerate a moment where it is not ready yet.
 */

export type SoftphoneState =
  | "idle"            // no credential yet — the user has not connected calling
  | "connecting"      // registering with the platform
  | "ready"           // registered, can place a call
  | "calling"         // we asked; the far end has not rung yet
  | "ringing"         // their phone is ringing
  | "on-call"         // media flowing
  | "error";

export type SoftphoneCall = { number: string; name?: string; startedAt: number; answeredAt?: number };

type Listeners = {
  onConnectionStateChange: (type: string, newState: string, attemptReconnection?: boolean, error?: unknown) => void;
  onCallCreated: (type: string, details?: { candidate?: string }) => void;
  onCallRinging: (type: string, details?: { candidate?: string }) => void;
  onCallHangup: (type: string, details?: { candidate?: string }) => void;
};

type Session = {
  end: () => Promise<void> | void;
  mute: () => Promise<void> | void;
  unmute: () => Promise<void> | void;
  hold: () => Promise<void> | void;
  unhold: () => Promise<void> | void;
  sendDTMF: (s: string) => Promise<void> | void;
  /** The underlying SIP.js session — the only route to the peer connection. */
  getSession?: {
    sessionDescriptionHandler?: {
      peerConnection?: {
        getSenders: () => Array<{ track?: MediaStreamTrack | null; transport?: unknown }>;
        getReceivers: () => Array<{ track?: MediaStreamTrack | null; transport?: unknown }>;
      };
    };
  };
};

type SoftphoneApi = {
  login: (a: { type: string; token: string; email: string }) => Promise<unknown>;
  start: (l: Listeners, audio: { remote: HTMLAudioElement | null; local: HTMLAudioElement | null }, o?: Record<string, unknown>) => Promise<unknown>;
  makeCall: (number: string, virtualNumber?: string, options?: Record<string, unknown>) => Promise<unknown>;
  logout: () => Promise<unknown> | unknown;
  reset: (full?: boolean) => Promise<unknown>;
  getSession?: Session;
};

export function useSoftphone(actorEmail: string) {
  const [state, setState] = useState<SoftphoneState>("idle");
  const [error, setError] = useState("");
  const [connectedAs, setConnectedAs] = useState("");
  const [call, setCall] = useState<SoftphoneCall | null>(null);
  const [muted, setMuted] = useState(false);
  const [held, setHeld] = useState(false);

  const phoneRef = useRef<SoftphoneApi | null>(null);
  const remoteRef = useRef<HTMLAudioElement | null>(null);
  const localRef = useRef<HTMLAudioElement | null>(null);
  const callRef = useRef<SoftphoneCall | null>(null);
  callRef.current = call;

  /**
   * Register, if this user has authorised calling.
   *
   * Deliberately quiet when they have not: an unconnected softphone is a normal state
   * that the UI turns into a "connect" prompt, not an error to shout about.
   */
  const connect = useCallback(async () => {
    if (phoneRef.current || !actorEmail) return;
    setError("");
    try {
      const res = await fetch(`/api/dialer/oauth/token?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await res.json();
      if (!j?.connected || !j?.token) { setState("idle"); return; }

      setState("connecting");
      const mod = await import("@frejun/softphone-web-sdk");
      const Softphone = (mod as unknown as { Softphone: new () => SoftphoneApi }).Softphone;
      const phone = new Softphone() as SoftphoneApi;
      await phone.login({ type: "OAuth2.0", token: j.token, email: j.email });

      const listeners: Listeners = {
        onConnectionStateChange: (type, newState) => {
          if (type === "RegisterState") {
            if (newState === "Registered") setState((s) => (s === "connecting" ? "ready" : s));
            else if (newState === "Unregistered" || newState === "Terminated") setState("idle");
          }
        },
        onCallCreated: (_t, d) => {
          setCall({ number: d?.candidate || "", startedAt: Date.now() });
          setMuted(false);
          setHeld(false);
          setState("calling");
        },
        // The SDK calls this when the session connects — the honest moment to start a
        // talk-time clock, rather than the moment we asked for the call.
        onCallRinging: () => {
          setState("on-call");
          setCall((c) => (c && !c.answeredAt ? { ...c, answeredAt: Date.now() } : c));
        },
        onCallHangup: () => {
          setState("ready");
          setCall(null);
          setMuted(false);
          setHeld(false);
        },
      };

      // Ending the call when the tab goes away is the polite default: a softphone the
      // user cannot see is a call the far end is still on.
      await phone.start(listeners, { remote: remoteRef.current, local: localRef.current }, {
        endSessionOnNavigate: true,
        logoutOnNavigate: true,
      });

      phoneRef.current = phone;
      setConnectedAs(j.email || "");
      setState("ready");
    } catch (e) {
      setState("error");
      setError(e instanceof Error ? e.message : "Could not start the softphone");
    }
  }, [actorEmail]);

  useEffect(() => { void connect(); }, [connect]);

  useEffect(() => () => {
    // Leaving the page should not leave a registration behind.
    try { phoneRef.current?.logout(); } catch { /* nothing useful to do on teardown */ }
  }, []);

  const dial = useCallback(async (number: string, name?: string, virtualNumber?: string) => {
    if (!phoneRef.current) return { ok: false, error: "Calling is not connected in this browser." };
    try {
      setCall({ number, name, startedAt: Date.now() });
      setMuted(false);
      setHeld(false);
      setState("calling");
      await phoneRef.current.makeCall(number, virtualNumber);
      return { ok: true };
    } catch (e) {
      setState("ready");
      setCall(null);
      return { ok: false, error: e instanceof Error ? e.message : "Could not place the call" };
    }
  }, []);

  const hangUp = useCallback(async () => {
    try { await phoneRef.current?.getSession?.end(); } catch { /* already gone */ }
    setState((s) => (s === "idle" || s === "error" ? s : "ready"));
    setCall(null);
  }, []);

  /**
   * Mute and hold are driven straight at the peer connection, NOT through the SDK.
   *
   * The SDK's hold does a SIP re-INVITE and then, on accept, runs
   * `enableReceiverTracks(newHoldState)`. That argument is inverted: unhold passes false,
   * which disables the tracks carrying the other person's voice — so coming off hold left
   * the call permanently silent, and no amount of unmuting brought it back because the
   * broken half was the receiver, not the sender.
   *
   * Toggling the tracks here avoids the renegotiation altogether. The trade-off is that
   * this is a local hold: the far end hears silence rather than being formally placed on
   * hold by the carrier. Given the alternative is a call that cannot be recovered, silence
   * that reliably ends is the better one.
   */
  const peer = useCallback(() => {
    return phoneRef.current?.getSession?.getSession?.sessionDescriptionHandler?.peerConnection || null;
  }, []);

  /** Rebuild the remote stream and get it playing — the recovery path for lost audio. */
  const restoreAudio = useCallback(() => {
    const pc = peer();
    const el = remoteRef.current;
    if (!pc || !el) return;
    try {
      const stream = new MediaStream();
      for (const r of pc.getReceivers()) if (r.track) stream.addTrack(r.track);
      if (stream.getTracks().length === 0) return;
      el.srcObject = stream;
      void el.play().catch(() => undefined);
    } catch { /* nothing to restore */ }
  }, [peer]);

  const setTracks = useCallback((which: "senders" | "receivers", enabled: boolean) => {
    const pc = peer();
    if (!pc) return;
    const list = which === "senders" ? pc.getSenders() : pc.getReceivers();
    for (const t of list) if (t.track) t.track.enabled = enabled;
  }, [peer]);

  const toggleMute = useCallback(async () => {
    const next = !muted;
    // Only our own microphone — muting must never touch what we can hear.
    setTracks("senders", !next);
    setMuted(next);
  }, [muted, setTracks]);

  const toggleHold = useCallback(async () => {
    const next = !held;
    setTracks("senders", !next);
    setTracks("receivers", !next);
    // Coming off hold, re-attach and replay: a track re-enabled on an element that has
    // stalled stays silent until something asks it to play again.
    if (!next) {
      restoreAudio();
      // If we were muted before the hold, muting stays true and the mic stays off.
      if (muted) setTracks("senders", false);
    }
    setHeld(next);
  }, [held, muted, setTracks, restoreAudio]);

  const sendDigit = useCallback(async (d: string) => {
    try { await phoneRef.current?.getSession?.sendDTMF(d); } catch { /* not on a call */ }
  }, []);

  return {
    state, error, connectedAs, call, muted, held,
    available: state !== "idle" && state !== "error",
    busy: state === "calling" || state === "ringing" || state === "on-call",
    dial, hangUp, toggleMute, toggleHold, sendDigit, restoreAudio,
    remoteRef, localRef,
    retry: connect,
  };
}
