"use client";

import { useState } from "react";
import { Lock, Mail } from "lucide-react";
import { Btn, Card, inputCls } from "@/components/subtrack/ui";
import { finishUnlock, startUnlock } from "@/components/payroll/api";

export default function Unlock({ email, ready, onUnlocked }: { email: string; ready: boolean; onUnlocked: () => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const send = async () => {
    setBusy(true); setErr("");
    try { await startUnlock(email); setSent(true); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send the code."); }
    setBusy(false);
  };
  const verify = async () => {
    setBusy(true); setErr("");
    try { await finishUnlock(email, code); onUnlocked(); } catch (e) { setErr(e instanceof Error ? e.message : "That code didn't work."); }
    setBusy(false);
  };

  return (
    <div className="mx-auto mt-16 max-w-md">
      <Card className="p-6">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-[#FAEFF1] text-[#8B2E3A]"><Lock size={20} /></div>
        <h2 className="text-lg font-semibold text-slate-900">Unlock Payroll</h2>
        {!ready ? (
          <p className="mt-2 text-sm text-slate-600">Payroll isn&apos;t set up on this server yet: its encryption key is missing.</p>
        ) : !sent ? (
          <>
            <p className="mt-2 text-sm text-slate-600">Salaries and bank details need a second check. We&apos;ll email a 6-digit code to <b>{email}</b>. Payroll then stays unlocked on this browser for 12 hours.</p>
            <div className="mt-5"><Btn onClick={send} disabled={busy || !email}><Mail size={14} /> Email me a code</Btn></div>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-600">Enter the code sent to <b>{email}</b>. It expires in 10 minutes.</p>
            <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); verify(); }}>
              <input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="123456" className={`${inputCls} tracking-[0.3em]`} />
              <Btn type="submit" disabled={busy || code.length !== 6}>Unlock</Btn>
            </form>
            <button type="button" onClick={send} disabled={busy} className="mt-3 text-xs font-medium text-slate-500 hover:text-slate-800">Send a new code</button>
          </>
        )}
        {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
      </Card>
    </div>
  );
}
