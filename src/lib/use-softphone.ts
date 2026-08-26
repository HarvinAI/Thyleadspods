"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toE164 } from "@/lib/dialer-number";
import { announceCallEnded } from "@/components/dialer/call-wrap-up";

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
  | "incoming"        // somebody is ringing US and nobody has answered yet
  | "on-call"         // media flowing
  | "error";

/** Where a call interrupted by a reload is left for the next page load to find. */
export const INTERRUPTED_KEY = "dialer.interruptedCall";

/**
 * Ask our own records who a number belongs to.
 *
 * Deliberately forgiving: a call that cannot be named is still a call, so every failure
 * here resolves to "unknown" rather than surfacing an error over a ringing phone.
 */
/**
 * Take a call on a shared line, or find out who already has it.
 *
 * Called before accepting rather than after: two people reaching for the same call is
 * exactly the moment the answer has to be decided somewhere single-threaded, and the
 * database's unique index is the only thing here that is.
 */
async function claimCall(actorEmail: string, from: string): Promise<{ ok: boolean; by?: string }> {
  try {
    const r = await fetch("/api/dialer/call-claim", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: actorEmail, from }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return { ok: true };
    return { ok: false, by: j?.by?.name || "Someone else" };
  } catch {
    // The claim is a courtesy between colleagues, not a security boundary. If it cannot
    // be reached, answering is still better than a phone nobody is allowed to pick up.
    return { ok: true };
  }
}

async function releaseCall(actorEmail: string, from: string): Promise<void> {
  try {
    await fetch(`/api/dialer/call-claim?actor=${encodeURIComponent(actorEmail)}&from=${encodeURIComponent(from)}`, { method: "DELETE" });
  } catch { /* the claim expires on its own */ }
}

async function claimHolder(actorEmail: string, from: string): Promise<{ claimed: boolean; mine: boolean; name: string }> {
  try {
    const r = await fetch(`/api/dialer/call-claim?actor=${encodeURIComponent(actorEmail)}&from=${encodeURIComponent(from)}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    return { claimed: !!j?.claimed, mine: !!j?.mine, name: j?.by?.name || "" };
  } catch { return { claimed: false, mine: false, name: "" }; }
}

async function lookupNumber(actorEmail: string, number: string): Promise<{ name: string; company: string; role: string } | null> {
  if (!number) return null;
  try {
    const r = await fetch(`/api/dialer/lookup?actor=${encodeURIComponent(actorEmail)}&number=${encodeURIComponent(number)}`, { cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json();
    const id = j?.identity;
    return id?.name ? { name: id.name, company: id.company || "", role: id.role || "" } : null;
  } catch { return null; }
}

export type SoftphoneCall = {
  number: string; name?: string; startedAt: number; answeredAt?: number;
  /** Which way the call is going — an incoming one has to be answered, not just watched. */
  direction: "in" | "out";
  /** Filled in from our own records once the number is recognised. */
  company?: string;
  role?: string;
};

type Listeners = {
  onConnectionStateChange: (type: string, newState: string, attemptReconnection?: boolean, error?: unknown) => void;
  onCallCreated: (type: string, details?: { candidate?: string }) => void;
  onCallRinging: (type: string, details?: { candidate?: string }) => void;
  onCallHangup: (type: string, details?: { candidate?: string }) => void;
};

type Session = {
  end: () => Promise<void> | void;
  accept: () => Promise<void> | void;
  mute: () => Promise<void> | void;
  unmute: () => Promise<void> | void;
  hold: () => Promise<void> | void;
  unhold: () => Promise<void> | void;
  sendDTMF: (s: string) => Promise<void> | void;
  /** The underlying SIP.js session — the route to both the peer connection and to
   *  ending a call for real, rather than through the wrapper's swallowed errors. */
  getSession?: {
    state?: string;
    reject?: () => Promise<unknown>;
    cancel?: () => Promise<unknown>;
    bye?: () => Promise<unknown>;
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

/**
 * The incoming-call ring.
 *
 * The first version was two sine beeps at a gain of 0.06 — technically a sound, and
 * inaudible across a room or under a headset playing anything else. A phone ringing has to
 * carry, so this is built to be heard:
 *
 *   · 400 Hz with a 25 Hz tremolo and a touch of second harmonic. That is the Indian
 *     ringing tone, and the modulation is what makes it read as a ring rather than a beep.
 *   · The double-ring cadence people already recognise — 0.4s on, 0.2s gap, 0.4s on, then
 *     two seconds of silence.
 *   · Through a compressor, so the level can sit high without the clipping that makes a
 *     loud tone sound broken rather than loud.
 */
function makeRinger() {
  let ctx: AudioContext | null = null;
  let timer: number | null = null;

  /** Loud on purpose. The compressor below keeps it from distorting. */
  const RING_LEVEL = 0.55;
  /** 0.4 on · 0.2 off · 0.4 on · 2.0 off — one cycle. */
  const CYCLE_MS = 3000;

  const burst = (at: number, dur: number, out: AudioNode) => {
    if (!ctx) return;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(RING_LEVEL, at + 0.02);
    env.gain.setValueAtTime(RING_LEVEL, at + dur - 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    env.connect(out);

    // Tremolo: the carrier's amplitude swung by a 25 Hz oscillator, which is what gives a
    // ring its warble instead of a flat tone.
    const trem = ctx.createGain();
    trem.gain.value = 0.55;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 25;
    const depth = ctx.createGain();
    depth.gain.value = 0.45;
    lfo.connect(depth).connect(trem.gain);
    trem.connect(env);
    lfo.start(at); lfo.stop(at + dur);

    for (const [freq, level] of [[400, 1], [800, 0.35]] as Array<[number, number]>) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const mix = ctx.createGain();
      mix.gain.value = level;
      osc.connect(mix).connect(trem);
      osc.start(at); osc.stop(at + dur);
    }
  };

  const ring = () => {
    if (!ctx) return;
    // A limiter rather than a volume knob: it lets the level sit high and simply refuses
    // to clip, which is the difference between loud and distorted.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 6;
    comp.ratio.value = 12;
    comp.attack.value = 0.003;
    comp.release.value = 0.1;
    comp.connect(ctx.destination);

    const now = ctx.currentTime + 0.01;
    burst(now, 0.4, comp);
    burst(now + 0.6, 0.4, comp);
  };

  return {
    start() {
      try {
        if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
        void ctx.resume?.();
        ring();
        timer = window.setInterval(ring, CYCLE_MS);
      } catch { /* a silent ring is acceptable; the panel is the real alert */ }
    },
    stop() {
      if (timer) { window.clearInterval(timer); timer = null; }
      try { void ctx?.close(); } catch { /* nothing to close */ }
      ctx = null;
    },
  };
}

export function useSoftphone(actorEmail: string) {
  const [state, setState] = useState<SoftphoneState>("idle");
  const [error, setError] = useState("");
  const [connectedAs, setConnectedAs] = useState("");
  // Whose seat this browser is borrowing, when it is borrowing one.
  const [sharedSeat, setSharedSeat] = useState("");
  // The authorisation exists but no longer works — reconnecting fixes it, retrying cannot.
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [call, setCall] = useState<SoftphoneCall | null>(null);
  const [muted, setMuted] = useState(false);
  const [held, setHeld] = useState(false);

  const phoneRef = useRef<SoftphoneApi | null>(null);
  const ringerRef = useRef<ReturnType<typeof makeRinger> | null>(null);
  // answer() is defined before restoreAudio, so it reaches it through a ref rather than
  // forcing the two to be declared in a particular order.
  const restoreAudioRef = useRef<(() => void) | null>(null);
  const remoteRef = useRef<HTMLAudioElement | null>(null);
  const localRef = useRef<HTMLAudioElement | null>(null);
  const sharedSeatRef = useRef<string>("");
  const callRef = useRef<SoftphoneCall | null>(null);
  callRef.current = call;

  /**
   * Register, if this user has authorised calling.
   *
   * Deliberately quiet when they have not: an unconnected softphone is a normal state
   * that the UI turns into a "connect" prompt, not an error to shout about.
   */
  /**
   * Stand between a live call and an accidental reload.
   *
   * A WebRTC call cannot survive a page refresh: the peer connection belongs to the page's
   * JavaScript context and dies with it, and the SDK tears the registration down on unload
   * regardless. No API hands a live media session to the next page load. So the call
   * cannot be preserved — but it can stop being lost by accident, which is what a stray
   * Cmd-R during a conversation actually is.
   *
   * The browser shows its own wording here; the string is only a hint. Only armed while a
   * call is up, so ordinary navigation is never interrupted.
   */
  useEffect(() => {
    const live = state === "on-call" || state === "calling" || state === "ringing" || state === "incoming";
    if (!live) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "You're on a call. Reloading will end it.";
      return e.returnValue;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  /**
   * Remember a call that was cut off by a reload, so the next load can offer to redial.
   *
   * Written continuously rather than on unload: `beforeunload` is not guaranteed to run,
   * and a crashed tab should still leave a trace of who you were talking to.
   */
  useEffect(() => {
    const live = state === "on-call" || state === "calling" || state === "ringing";
    try {
      if (live && call) {
        sessionStorage.setItem(INTERRUPTED_KEY, JSON.stringify({ ...call, at: Date.now() }));
      } else if (state === "ready") {
        // Ended on purpose — there is nothing to recover.
        sessionStorage.removeItem(INTERRUPTED_KEY);
      }
    } catch { /* private mode: recovery is a nicety, not a requirement */ }
  }, [state, call]);

  const startRinging = useCallback(() => {
    if (!ringerRef.current) ringerRef.current = makeRinger();
    ringerRef.current.start();
  }, []);
  const stopRinging = useCallback(() => {
    ringerRef.current?.stop();
    ringerRef.current = null;
  }, []);

  const connect = useCallback(async () => {
    if (phoneRef.current || !actorEmail) return;
    setError("");
    try {
      const res = await fetch(`/api/dialer/oauth/token?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await res.json();
      if (!j?.connected || !j?.token) {
        // Linked once, but the authorisation has stopped working. Kept distinct from
        // never-connected so the badge asks for a reconnect instead of an enable.
        setNeedsReconnect(!!j?.needsReconnect);
        setState("idle");
        return;
      }
      setNeedsReconnect(false);
      // Registering as a colleague's seat: only one browser can hold it, so a failure
      // here is very likely them, not a broken microphone.
      sharedSeatRef.current = String(j.shared || "");
      setSharedSeat(sharedSeatRef.current);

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
        // Fires for both directions. An incoming call is not "in progress" — it is a
        // question, and until now the answer was unreachable because nothing distinguished
        // the two and no control was offered.
        onCallCreated: (type, d) => {
          setError("");
          const incoming = String(type).toLowerCase().startsWith("in");
          const number = d?.candidate || "";
          setCall({ number, startedAt: Date.now(), direction: incoming ? "in" : "out" });
          setMuted(false);
          setHeld(false);
          setState(incoming ? "incoming" : "calling");
          if (incoming) startRinging();
          // Asked for after the panel is already up: a ringing phone should appear at
          // once and gain the name a moment later, not wait on a lookup to appear at all.
          void lookupNumber(actorEmail, number).then((who) => {
            if (!who) return;
            setCall((c) => (c && c.number === number ? { ...c, name: who.name, company: who.company, role: who.role } : c));
          });
        },
        // The SDK calls this when the session connects — the honest moment to start a
        // talk-time clock, rather than the moment we asked for the call.
        onCallRinging: () => {
          stopRinging();
          setState("on-call");
          setCall((c) => (c && !c.answeredAt ? { ...c, answeredAt: Date.now() } : c));
        },
        onCallHangup: () => {
          stopRinging();
          // Let the shared line go at once, so the next call — or the same caller ringing
          // back — is claimable rather than blocked by a claim nobody is using.
          const finished = callRef.current;
          const ended = finished?.number || "";
          if (ended) void releaseCall(actorEmail, ended);
          // Ask how it went while it is still fresh — see call-wrap-up.
          if (ended) announceCallEnded({ number: ended, name: finished?.name });
          setState("ready");
          setCall(null);
          setMuted(false);
          setHeld(false);
        },
      };

      // Both navigation hooks are OFF on purpose. The SDK treats any navigation as a
      // reason to hang up and log out, which in a single-page app means moving from the
      // Dialer to the Inbox killed a live call. A call is not a property of the screen it
      // was started on. A real page unload still tears everything down — the SDK does that
      // unconditionally — which covers the case these options exist for.
      await phone.start(listeners, { remote: remoteRef.current, local: localRef.current }, {
        endSessionOnNavigate: false,
        logoutOnNavigate: false,
      });

      phoneRef.current = phone;
      setConnectedAs(j.email || "");
      setState("ready");
    } catch (e) {
      setState("error");
      // A shared seat is single-occupancy, so this is far more often a colleague already
      // holding it than anything wrong with this browser. Saying "audio unavailable"
      // sends people to check their microphone for a problem that is not there.
      const seat = sharedSeatRef.current;
      setError(seat
        ? `Browser calling on ${seat} is in use by someone else right now — only one person can hold a shared line's audio at a time.`
        : e instanceof Error ? e.message : "Could not start the softphone");
    }
  }, [actorEmail, startRinging, stopRinging]);

  useEffect(() => { void connect(); }, [connect]);

  useEffect(() => () => {
    // A ringtone must never outlive its component. The softphone itself is deliberately
    // NOT logged out here: this hook is mounted once for the whole session, so the only
    // thing that unmounts it is the app going away, and the browser reclaims the
    // registration then anyway. Logging out on unmount is what used to drop a call the
    // moment somebody changed tabs.
    try { ringerRef.current?.stop(); } catch { /* nothing to stop */ }
  }, []);

  /** Answer a call that is ringing here. */
  /**
   * Stop ringing when a colleague takes the call.
   *
   * Without this the other phone keeps ringing until the caller gives up, and reaching
   * for it produces a refusal rather than a call — the shared line would feel broken even
   * though it is working exactly as intended.
   */
  useEffect(() => {
    if (state !== "incoming" || !call?.number) return;
    const from = call.number;
    let stopped = false;
    const t = setInterval(async () => {
      const held = await claimHolder(actorEmail, from);
      if (stopped || !held.claimed || held.mine) return;
      stopRinging();
      setError(`${held.name || "A colleague"} answered this call.`);
      setState("ready");
      setCall(null);
      // Clear the note after a moment: it explains a phone that stopped, and stops being
      // true once the next call arrives.
      window.setTimeout(() => setError(""), 6000);
    }, 2000);
    return () => { stopped = true; clearInterval(t); };
  }, [state, call?.number, actorEmail, stopRinging]);

  const answer = useCallback(async () => {
    const session = phoneRef.current?.getSession;
    if (!session) return { ok: false, error: "That call is no longer available." };
    // Claimed before accepting: on a shared line the other person may be reaching for the
    // same call, and whoever loses should be told so rather than left with a dead panel.
    const from = callRef.current?.number || "";
    if (from) {
      const claim = await claimCall(actorEmail, from);
      if (!claim.ok) {
        stopRinging();
        setError(`${claim.by} answered this call.`);
        setState("ready");
        setCall(null);
        return { ok: false, error: `${claim.by} answered this call.` };
      }
    }
    stopRinging();
    try {
      await session.accept();
      setState("on-call");
      setCall((c) => (c && !c.answeredAt ? { ...c, answeredAt: Date.now() } : c));
      // The SDK attaches media on its own state change, but re-attaching is harmless and
      // covers the case where the element was left holding a dead stream.
      window.setTimeout(() => restoreAudioRef.current?.(), 400);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Could not answer" };
    }
  }, [stopRinging, actorEmail]);

  /**
   * End a call, whatever stage it is at.
   *
   * The SDK's `end()` cannot be trusted to report failure: it catches its own errors and
   * returns false, so a decline that never reached the network looked identical to one
   * that worked — the panel closed and the phone kept ringing.
   *
   * It also branches on an internal state field that is only written by a state-CHANGE
   * listener. An incoming invitation is constructed already in its initial state, so no
   * change ever fires and that field is still undefined while the call is ringing — which
   * is exactly when decline is pressed.
   *
   * So the right SIP verb is chosen here from the session's own state and called directly:
   * reject an invitation nobody answered, cancel an outgoing one still ringing, bye an
   * established call. The wrapper is kept only as a last resort.
   */
  const endCall = useCallback(async (): Promise<boolean> => {
    const wrapper = phoneRef.current?.getSession;
    const sip = wrapper?.getSession;
    const state = String(sip?.state || "");
    const established = /establish/i.test(state);
    const incoming = callRef.current?.direction === "in";

    const attempts: Array<() => Promise<unknown> | undefined> = established
      ? [() => sip?.bye?.()]
      : incoming
        ? [() => sip?.reject?.(), () => sip?.bye?.()]
        : [() => sip?.cancel?.(), () => sip?.bye?.()];

    for (const attempt of attempts) {
      try {
        const r = attempt();
        if (r === undefined) continue;
        await r;
        return true;
      } catch { /* try the next verb rather than giving up */ }
    }
    // Last resort: the wrapper. It may still succeed where the raw calls did not.
    try { await wrapper?.end(); return true; } catch { return false; }
  }, []);

  /** Turn away a call that is ringing here. */
  const decline = useCallback(async () => {
    stopRinging();
    const ok = await endCall();
    // Only clear once it is actually gone. onCallHangup normally does this the moment the
    // session terminates; the timeout is for the case where it never fires, so the panel
    // cannot strand itself on screen.
    if (ok) window.setTimeout(() => {
      setState((cur) => (cur === "incoming" ? "ready" : cur));
      setCall((c) => (c && c.direction === "in" ? null : c));
    }, 1200);
    else setError("That call could not be declined — answer and hang up, or use your phone.");
    return ok;
  }, [stopRinging, endCall]);

  const dial = useCallback(async (number: string, name?: string, virtualNumber?: string) => {
    if (!phoneRef.current) return { ok: false, error: "Calling is not connected in this browser." };
    // The SDK rejects anything that is not already E.164, so normalise before it can.
    const e164 = toE164(number);
    // Recorded here rather than server-side because a softphone call never reaches our
    // API — the browser talks to the platform directly.
    void fetch("/api/dialer/attribute", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ number: e164, actor: actorEmail }),
    }).catch(() => undefined);
    try {
      setCall({ number: e164, name, startedAt: Date.now(), direction: "out" });
      // A number typed into the keypad arrives with no name attached; if we know whose it
      // is, say so rather than showing digits back to the person who just typed them.
      if (!name) {
        void lookupNumber(actorEmail, e164).then((who) => {
          if (!who) return;
          setCall((c) => (c && c.number === e164 && !c.name ? { ...c, name: who.name, company: who.company, role: who.role } : c));
        });
      }
      setMuted(false);
      setHeld(false);
      setState("calling");
      await phoneRef.current.makeCall(e164, virtualNumber);
      return { ok: true };
    } catch (e) {
      setState("ready");
      setCall(null);
      // The SDK's own message names the actual problem — a malformed number, a missing
      // outbound-calling permission, an expired token. Passing it through beats replacing
      // all of them with one unhelpful sentence.
      const msg = e instanceof Error && e.message ? e.message : String((e as { detail?: string })?.detail || "");
      return { ok: false, error: msg || "Could not place the call" };
    }
  }, [actorEmail]);

  const hangUp = useCallback(async () => {
    stopRinging();
    await endCall();
    setState((s) => (s === "idle" || s === "error" ? s : "ready"));
    setCall(null);
  }, [endCall, stopRinging]);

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

  restoreAudioRef.current = restoreAudio;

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
    state, error, connectedAs, sharedSeat, needsReconnect, call, muted, held,
    available: state !== "idle" && state !== "error",
    busy: state === "calling" || state === "ringing" || state === "incoming" || state === "on-call",
    dial, answer, decline, hangUp, toggleMute, toggleHold, sendDigit, restoreAudio,
    remoteRef, localRef,
    retry: connect,
  };
}
