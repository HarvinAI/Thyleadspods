"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toE164 } from "@/lib/dialer-number";
import { announceCallEnded } from "@/components/dialer/call-wrap-up";

export type SoftphoneState =
  | "idle"
  | "connecting"
  | "ready"
  | "calling"
  | "ringing"
  | "incoming"
  | "on-call"
  | "error";

export const INTERRUPTED_KEY = "dialer.interruptedCall";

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
    return { ok: true };
  }
}

async function releaseCall(actorEmail: string, from: string): Promise<void> {
  try {
    await fetch(`/api/dialer/call-claim?actor=${encodeURIComponent(actorEmail)}&from=${encodeURIComponent(from)}`, { method: "DELETE" });
  } catch {  }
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
  direction: "in" | "out";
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

function makeRinger() {
  let ctx: AudioContext | null = null;
  let timer: number | null = null;

  const RING_LEVEL = 0.55;
  const CYCLE_MS = 3000;

  const burst = (at: number, dur: number, out: AudioNode) => {
    if (!ctx) return;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(RING_LEVEL, at + 0.02);
    env.gain.setValueAtTime(RING_LEVEL, at + dur - 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    env.connect(out);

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
      } catch {  }
    },
    stop() {
      if (timer) { window.clearInterval(timer); timer = null; }
      try { void ctx?.close(); } catch {  }
      ctx = null;
    },
  };
}

export function useSoftphone(actorEmail: string) {
  const [state, setState] = useState<SoftphoneState>("idle");
  const [error, setError] = useState("");
  const [connectedAs, setConnectedAs] = useState("");
  const [sharedSeat, setSharedSeat] = useState("");
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [call, setCall] = useState<SoftphoneCall | null>(null);
  const [muted, setMuted] = useState(false);
  const [held, setHeld] = useState(false);

  const phoneRef = useRef<SoftphoneApi | null>(null);
  const ringerRef = useRef<ReturnType<typeof makeRinger> | null>(null);
  const restoreAudioRef = useRef<(() => void) | null>(null);
  const remoteRef = useRef<HTMLAudioElement | null>(null);
  const localRef = useRef<HTMLAudioElement | null>(null);
  const sharedSeatRef = useRef<string>("");
  const defaultVnRef = useRef<string>("");
  const callRef = useRef<SoftphoneCall | null>(null);
  callRef.current = call;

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

  useEffect(() => {
    if (state !== "calling") return;
    const t = window.setTimeout(() => {
      if (callRef.current && !callRef.current.answeredAt) {
        try { void phoneRef.current?.getSession?.end(); } catch {  }
        setError("The call didn't connect. Your calling line didn't respond, so it was cancelled. Try again.");
        setState("ready");
        setCall(null);
        try { sessionStorage.removeItem(INTERRUPTED_KEY); } catch {  }
        window.setTimeout(() => setError(""), 8000);
      }
    }, 45_000);
    return () => window.clearTimeout(t);
  }, [state]);

  useEffect(() => {
    const live = state === "on-call" || state === "calling" || state === "ringing";
    try {
      if (live && call) {
        sessionStorage.setItem(INTERRUPTED_KEY, JSON.stringify({ ...call, at: Date.now() }));
      } else if (state === "ready") {
        sessionStorage.removeItem(INTERRUPTED_KEY);
      }
    } catch {  }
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
        setNeedsReconnect(!!j?.needsReconnect);
        setState("idle");
        return;
      }
      setNeedsReconnect(false);
      sharedSeatRef.current = String(j.shared || "");
      defaultVnRef.current = String(j.virtualNumber || "");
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
        onCallCreated: (type, d) => {
          setError("");
          const incoming = String(type).toLowerCase().startsWith("in");
          const number = d?.candidate || "";
          setCall({ number, startedAt: Date.now(), direction: incoming ? "in" : "out" });
          setMuted(false);
          setHeld(false);
          setState(incoming ? "incoming" : "calling");
          if (incoming) startRinging();
          void lookupNumber(actorEmail, number).then((who) => {
            if (!who) return;
            setCall((c) => (c && c.number === number ? { ...c, name: who.name, company: who.company, role: who.role } : c));
          });
        },
        onCallRinging: () => {
          stopRinging();
          setState("on-call");
          setCall((c) => (c && !c.answeredAt ? { ...c, answeredAt: Date.now() } : c));
        },
        onCallHangup: () => {
          stopRinging();
          const finished = callRef.current;
          const ended = finished?.number || "";
          if (ended) void releaseCall(actorEmail, ended);
          if (ended) announceCallEnded({ number: ended, name: finished?.name });
          setState("ready");
          setCall(null);
          setMuted(false);
          setHeld(false);
        },
      };

      await phone.start(listeners, { remote: remoteRef.current, local: localRef.current }, {
        endSessionOnNavigate: false,
        logoutOnNavigate: false,
      });

      phoneRef.current = phone;
      setConnectedAs(j.email || "");
      setState("ready");
    } catch (e) {
      setState("error");
      const seat = sharedSeatRef.current;
      setError(seat
        ? `Browser calling on ${seat} is in use by someone else right now — only one person can hold a shared line's audio at a time.`
        : e instanceof Error ? e.message : "Could not start the softphone");
    }
  }, [actorEmail, startRinging, stopRinging]);

  useEffect(() => { void connect(); }, [connect]);

  useEffect(() => () => {
    try { ringerRef.current?.stop(); } catch {  }
  }, []);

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
      window.setTimeout(() => setError(""), 6000);
    }, 2000);
    return () => { stopped = true; clearInterval(t); };
  }, [state, call?.number, actorEmail, stopRinging]);

  const answer = useCallback(async () => {
    const session = phoneRef.current?.getSession;
    if (!session) return { ok: false, error: "That call is no longer available." };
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
      window.setTimeout(() => restoreAudioRef.current?.(), 400);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Could not answer" };
    }
  }, [stopRinging, actorEmail]);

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
      } catch {  }
    }
    try { await wrapper?.end(); return true; } catch { return false; }
  }, []);

  const decline = useCallback(async () => {
    stopRinging();
    const ok = await endCall();
    if (ok) window.setTimeout(() => {
      setState((cur) => (cur === "incoming" ? "ready" : cur));
      setCall((c) => (c && c.direction === "in" ? null : c));
    }, 1200);
    else setError("That call could not be declined — answer and hang up, or use your phone.");
    return ok;
  }, [stopRinging, endCall]);

  const dial = useCallback(async (number: string, name?: string, virtualNumber?: string) => {
    if (!phoneRef.current) return { ok: false, error: "Calling is not connected in this browser." };
    const e164 = toE164(number);
    void fetch("/api/dialer/attribute", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ number: e164, actor: actorEmail }),
    }).catch(() => undefined);
    try {
      setCall({ number: e164, name, startedAt: Date.now(), direction: "out" });
      if (!name) {
        void lookupNumber(actorEmail, e164).then((who) => {
          if (!who) return;
          setCall((c) => (c && c.number === e164 && !c.name ? { ...c, name: who.name, company: who.company, role: who.role } : c));
        });
      }
      setMuted(false);
      setHeld(false);
      setState("calling");
      const placed = await phoneRef.current.makeCall(e164, virtualNumber || defaultVnRef.current || undefined);
      if (placed === false) throw new Error("The call could not be started. Check your calling line and try again.");
      return { ok: true };
    } catch (e) {
      setState("ready");
      setCall(null);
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

  const peer = useCallback(() => {
    return phoneRef.current?.getSession?.getSession?.sessionDescriptionHandler?.peerConnection || null;
  }, []);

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
    } catch {  }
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
    setTracks("senders", !next);
    setMuted(next);
  }, [muted, setTracks]);

  const toggleHold = useCallback(async () => {
    const next = !held;
    setTracks("senders", !next);
    setTracks("receivers", !next);
    if (!next) {
      restoreAudio();
      if (muted) setTracks("senders", false);
    }
    setHeld(next);
  }, [held, muted, setTracks, restoreAudio]);

  const sendDigit = useCallback(async (d: string) => {
    try { await phoneRef.current?.getSession?.sendDTMF(d); } catch {  }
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
