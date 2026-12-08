"use client";

import { useState } from "react";
import { CheckCircle2, CircleAlert, ExternalLink, Loader2, PhoneForwarded, ShieldCheck, XCircle } from "lucide-react";
import type { DeviceState } from "./use-twilio-device";

export type SetupData = {
  configured: boolean;
  admin: boolean;
  error?: string;
  account?: { name: string; type: string; status: string } | null;
  balance?: { amount: number; currency: string } | null;
  numbers?: Array<{ sid: string; phone: string; friendlyName: string; voiceUrl: string; capabilities: Record<string, boolean>; incomingReady: boolean }>;
  verifiedCallerIds?: Array<{ sid: string; phone: string; friendlyName: string }>;
  app?: { sid: string; name: string; voiceUrl: string; healthy: boolean } | null;
};

function Check({ ok, label, detail }: { ok: boolean | "warn"; label: string; detail: string }) {
  const Icon = ok === true ? CheckCircle2 : ok === "warn" ? CircleAlert : XCircle;
  const tone = ok === true ? "text-emerald-600" : ok === "warn" ? "text-amber-500" : "text-rose-500";
  return (
    <li className="flex items-start gap-3 py-2.5">
      <Icon size={18} className={`${tone} shrink-0 mt-0.5`} />
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-slate-800">{label}</span>
        <span className="block text-[12px] text-slate-500">{detail}</span>
      </span>
    </li>
  );
}

export default function TwilioSetup({ actor, data, deviceState, identity, onChanged }: {
  actor: string; data: SetupData | null; deviceState: DeviceState; identity: string; onChanged: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [code, setCode] = useState<{ phone: string; code: string } | null>(null);

  async function post(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    setError("");
    const r = await fetch("/api/twilio/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) { setError((j as { error?: string }).error || "Something went wrong"); return null; }
    return j as Record<string, unknown>;
  }

  async function verify() {
    setBusy("verify");
    const j = await post({ action: "verify", phone, friendlyName: name });
    setBusy("");
    if (j) setCode({ phone: String(j.phone || phone), code: String(j.validationCode || "") });
  }

  async function connect(sid: string) {
    setBusy(sid);
    const j = await post({ action: "connect-number", sid });
    setBusy("");
    if (j) onChanged();
  }

  if (!data) return <div className="py-16 flex justify-center"><Loader2 size={20} className="animate-spin text-slate-400" /></div>;
  if (!data.configured) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6">
        <p className="text-[15px] font-semibold text-slate-900">Twilio isn&apos;t configured</p>
        <p className="text-[13px] text-slate-500 mt-1">The server is missing its Twilio credentials, so browser calling is turned off.</p>
      </div>
    );
  }

  const numbers = data.numbers || [];
  const verified = data.verifiedCallerIds || [];
  const trial = data.account?.type === "Trial";

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_1fr] gap-5">
      <div className="space-y-5">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-[15px] font-semibold text-slate-900">Account</p>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <div className="rounded-xl bg-slate-50 px-3 py-2.5"><p className="text-[11px] text-slate-500">Name</p><p className="text-[13px] font-semibold text-slate-800 truncate">{data.account?.name || "—"}</p></div>
            <div className="rounded-xl bg-slate-50 px-3 py-2.5"><p className="text-[11px] text-slate-500">Type</p><p className="text-[13px] font-semibold text-slate-800">{data.account?.type || "—"}{data.account?.status ? ` · ${data.account.status}` : ""}</p></div>
            <div className="rounded-xl bg-slate-50 px-3 py-2.5"><p className="text-[11px] text-slate-500">Balance</p><p className="text-[13px] font-semibold text-slate-800">{data.balance ? `${data.balance.currency} ${data.balance.amount.toFixed(2)}` : "—"}</p></div>
          </div>
          {trial && (
            <p className="mt-3 text-[12px] text-violet-900 bg-violet-50 border border-violet-200 rounded-xl px-3 py-2.5">
              Trial accounts can only call phone numbers that are verified below, and the person you call first hears a short Twilio trial message. Browser-to-browser calls with teammates work without any number.
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-[15px] font-semibold text-slate-900">Readiness</p>
          <ul className="mt-1 divide-y divide-slate-100">
            <Check ok label="Server credentials" detail="Account, API key and secret are set on the server." />
            <Check ok={deviceState === "ready" ? true : deviceState === "mic-blocked" ? "warn" : false} label="Browser phone"
              detail={deviceState === "ready" ? `Registered as ${identity || "you"} — this tab can make and receive calls.` : deviceState === "mic-blocked" ? "Registered, but the microphone is blocked in this browser." : "Not registered yet — check the error on the Dialer tab."} />
            <Check ok={!!data.app?.healthy} label="Call routing (TwiML App)" detail={data.app ? `${data.app.name} → ${data.app.voiceUrl}` : "The TwiML App couldn't be read."} />
            <Check ok={numbers.length > 0 ? true : "warn"} label="Twilio phone number" detail={numbers.length ? `${numbers.length} number${numbers.length === 1 ? "" : "s"} on the account.` : "None yet — needed to receive calls and as the usual caller ID."} />
            <Check ok={numbers.length > 0 || verified.length > 0 ? true : false} label="Caller ID for calling phones" detail={numbers.length || verified.length ? "You can call phones." : "Add a Twilio number or verify your own number below."} />
          </ul>
        </div>
      </div>

      <div className="space-y-5">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <p className="text-[15px] font-semibold text-slate-900">Twilio numbers</p>
            <a href="https://console.twilio.com/us1/develop/phone-numbers/manage/search" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#8B2E3A] hover:underline">Get a number in Twilio <ExternalLink size={12} /></a>
          </div>
          {numbers.length === 0 ? (
            <p className="mt-3 text-[12.5px] text-slate-500">No numbers on this account yet. Trial accounts can claim one free number in the Twilio console; it then appears here.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100">
              {numbers.map((n) => (
                <li key={n.sid} className="py-2.5 flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-slate-800 tabular-nums">{n.phone}</span>
                    <span className="block text-[11.5px] text-slate-500">{n.friendlyName}{n.capabilities.voice ? " · voice" : ""}{n.capabilities.sms ? " · sms" : ""}</span>
                  </span>
                  {n.incomingReady ? (
                    <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-600"><CheckCircle2 size={14} />Rings this portal</span>
                  ) : data.admin ? (
                    <button type="button" onClick={() => void connect(n.sid)} disabled={!!busy}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-50">
                      {busy === n.sid ? <Loader2 size={12} className="animate-spin" /> : <PhoneForwarded size={12} />}Use for incoming calls
                    </button>
                  ) : <span className="text-[11.5px] text-slate-400">Not routed here</span>}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-[15px] font-semibold text-slate-900">Verified caller IDs</p>
          <p className="text-[12px] text-slate-500 mt-0.5">On a trial account these are the only phones you can call, and they can be used as the caller ID.</p>
          {verified.length === 0 ? (
            <p className="mt-3 text-[12.5px] text-slate-400">None yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100">
              {verified.map((v) => (
                <li key={v.sid} className="py-2 flex items-center gap-2 text-[13px]"><ShieldCheck size={14} className="text-emerald-600" /><span className="tabular-nums font-medium text-slate-800">{v.phone}</span><span className="text-slate-400">{v.friendlyName !== v.phone ? v.friendlyName : ""}</span></li>
              ))}
            </ul>
          )}
          {data.admin ? (
            <div className="mt-4 rounded-xl border border-slate-200 p-3">
              <p className="text-[12.5px] font-semibold text-slate-700">Verify a number</p>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" className="h-9 flex-1 min-w-[160px] px-3 rounded-lg border border-slate-200 text-[13px]" />
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Label (optional)" className="h-9 w-40 px-3 rounded-lg border border-slate-200 text-[13px]" />
                <button type="button" onClick={() => void verify()} disabled={!phone.trim() || busy === "verify"}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[12.5px] font-semibold text-white bg-[#8B2E3A] hover:bg-[#70232E] disabled:opacity-50">
                  {busy === "verify" && <Loader2 size={12} className="animate-spin" />}Send verification call
                </button>
              </div>
              {code && (
                <div className="mt-3 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-3">
                  <p className="text-[12.5px] text-emerald-900">Twilio is calling <b>{code.phone}</b> now. Answer and type this code on the phone keypad:</p>
                  <p className="mt-1 text-[28px] font-bold tracking-[0.3em] text-emerald-700 tabular-nums">{code.code}</p>
                  <button type="button" onClick={() => { setCode(null); onChanged(); }} className="mt-1 text-[12px] font-semibold text-emerald-800 hover:underline">I&apos;ve entered it — refresh the list</button>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-3 text-[12px] text-slate-400">Only admins can add caller IDs.</p>
          )}
          {error && <p className="mt-3 text-[12px] text-rose-600">{error}</p>}
        </div>
      </div>
    </div>
  );
}
