"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Call, Device } from "@twilio/voice-sdk";

export type DeviceState = "loading" | "not-configured" | "no-access" | "connecting" | "ready" | "offline" | "mic-blocked";
export type CallPhase = "idle" | "connecting" | "ringing" | "in-call" | "incoming";

export type LiveCall = {
  phase: CallPhase;
  to: string;
  label: string;
  direction: "outbound" | "inbound";
  startedAt: number;
  answeredAt: number;
  muted: boolean;
};

const IDLE: LiveCall = { phase: "idle", to: "", label: "", direction: "outbound", startedAt: 0, answeredAt: 0, muted: false };

function micBlocked(e: unknown): boolean {
  const err = e as { code?: number; name?: string; message?: string };
  return err?.code === 31402 || err?.code === 31401 || err?.code === 31208 || err?.name === "NotAllowedError" || /permission|denied/i.test(err?.message || "");
}

function describe(e: unknown): string {
  const err = e as { code?: number; message?: string; description?: string; explanation?: string };
  if (micBlocked(e)) return "Microphone access is blocked. Allow the microphone for this site in your browser and try again.";
  if (err?.code === 20101 || err?.code === 20104) return "Your calling session expired. Reconnecting…";
  if (err?.code === 31005 || err?.code === 31009) return "Lost the connection to Twilio. Check your network and try again.";
  return err?.explanation || err?.description || err?.message || "Something went wrong with the call.";
}

async function fetchToken(actor: string): Promise<{ token?: string; identity?: string; configured?: boolean; error?: string; status: number }> {
  const r = await fetch(`/api/twilio/token?actor=${encodeURIComponent(actor)}`, { cache: "no-store" }).catch(() => null);
  if (!r) return { error: "Network error — check your connection.", status: 0 };
  const j = await r.json().catch(() => ({}));
  return { ...j, status: r.status };
}

export function useTwilioDevice(actor: string, callerId: string) {
  const [state, setState] = useState<DeviceState>("loading");
  const [identity, setIdentity] = useState("");
  const [error, setError] = useState("");
  const [live, setLive] = useState<LiveCall>(IDLE);
  const [lastEnded, setLastEnded] = useState(0);
  const deviceRef = useRef<Device | null>(null);
  const callRef = useRef<Call | null>(null);
  const incomingRef = useRef<Call | null>(null);
  const callerRef = useRef(callerId);
  useEffect(() => { callerRef.current = callerId; }, [callerId]);

  const endCall = useCallback(() => {
    callRef.current = null;
    incomingRef.current = null;
    setLive(IDLE);
    setLastEnded(Date.now());
  }, []);

  const wire = useCallback((call: Call, direction: "outbound" | "inbound", to: string, label: string) => {
    callRef.current = call;
    call.on("ringing", () => setLive((l) => (l.phase === "connecting" ? { ...l, phase: "ringing" } : l)));
    call.on("accept", () => setLive((l) => ({ ...l, phase: "in-call", answeredAt: Date.now() })));
    call.on("disconnect", endCall);
    call.on("cancel", endCall);
    call.on("reject", endCall);
    call.on("error", (e: unknown) => { setError(describe(e)); if (micBlocked(e)) setState("mic-blocked"); endCall(); });
    call.on("mute", (m: boolean) => setLive((l) => ({ ...l, muted: m })));
    setLive({ phase: direction === "inbound" ? "in-call" : "connecting", to, label, direction, startedAt: Date.now(), answeredAt: direction === "inbound" ? Date.now() : 0, muted: false });
  }, [endCall]);

  useEffect(() => {
    if (!actor) return;
    let off = false;
    let device: Device | null = null;
    (async () => {
      setState("connecting");
      const t = await fetchToken(actor);
      if (off) return;
      if (t.status === 403) { setState("no-access"); setError(t.error || ""); return; }
      if (!t.configured || !t.token) { setState(t.configured === false ? "not-configured" : "offline"); setError(t.error || ""); return; }
      setIdentity(t.identity || "");
      const sdk = await import("@twilio/voice-sdk");
      if (off) return;
      device = new sdk.Device(t.token, {
        codecPreferences: [sdk.Call.Codec.Opus, sdk.Call.Codec.PCMU],
        enableImprovedSignalingErrorPrecision: true,
        closeProtection: true,
      });
      deviceRef.current = device;
      device.on("registered", () => { setState("ready"); setError(""); });
      device.on("unregistered", () => setState((s) => (s === "mic-blocked" ? s : "offline")));
      device.on("error", (e: unknown) => { setError(describe(e)); if (micBlocked(e)) setState("mic-blocked"); });
      device.on("tokenWillExpire", async () => {
        const fresh = await fetchToken(actor);
        if (fresh.token) device?.updateToken(fresh.token);
      });
      device.on("incoming", (call: Call) => {
        if (callRef.current) { call.reject(); return; }
        incomingRef.current = call;
        const from = String(call.parameters?.From || "Unknown caller").replace(/^client:/, "");
        setLive({ phase: "incoming", to: from, label: from, direction: "inbound", startedAt: Date.now(), answeredAt: 0, muted: false });
        call.on("cancel", endCall);
        call.on("disconnect", endCall);
      });
      await device.register().catch((e: unknown) => { setError(describe(e)); setState(micBlocked(e) ? "mic-blocked" : "offline"); });
    })();
    return () => {
      off = true;
      device?.destroy();
      deviceRef.current = null;
    };
  }, [actor, endCall]);

  const dial = useCallback(async (to: string, label?: string): Promise<{ ok: boolean; error?: string }> => {
    const device = deviceRef.current;
    if (!device || state !== "ready") return { ok: false, error: "Calling isn't connected yet." };
    if (callRef.current) return { ok: false, error: "Finish the current call first." };
    setError("");
    try {
      const call = await device.connect({ params: { To: to, CallerId: callerRef.current, Actor: actor } });
      wire(call, "outbound", to, label || to);
      return { ok: true };
    } catch (e) {
      const msg = describe(e);
      setError(msg);
      if (micBlocked(e)) setState("mic-blocked");
      return { ok: false, error: msg };
    }
  }, [actor, state, wire]);

  const accept = useCallback(() => {
    const call = incomingRef.current;
    if (!call) return;
    incomingRef.current = null;
    wire(call, "inbound", live.to, live.label);
    call.accept();
  }, [live.label, live.to, wire]);

  const reject = useCallback(() => {
    incomingRef.current?.reject();
    endCall();
  }, [endCall]);

  const hangup = useCallback(() => {
    if (callRef.current) callRef.current.disconnect();
    else endCall();
  }, [endCall]);

  const toggleMute = useCallback(() => {
    const call = callRef.current;
    if (!call) return;
    call.mute(!call.isMuted());
  }, []);

  const sendDigits = useCallback((d: string) => {
    callRef.current?.sendDigits(d);
  }, []);

  return { state, identity, error, setError, live, dial, accept, reject, hangup, toggleMute, sendDigits, lastEnded };
}
