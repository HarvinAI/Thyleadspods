"use client";

import { useState } from "react";
import { Btn } from "@/components/enterprise/data-building/shared";
import { crmPost } from "@/components/enterprise/crm/api";

export function Unlock({ actor, onDone }: { actor: string; onDone: () => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const ask = async () => {
    setBusy(true); setError("");
    const r = await crmPost(actor, { action: "sendCode" });
    setBusy(false);
    if (r.ok) { setSent(true); setCode(""); } else setError(r.error);
  };
  const check = async () => {
    setBusy(true); setError("");
    const r = await crmPost(actor, { action: "verify", code });
    setBusy(false);
    if (r.ok) onDone(); else setError(r.error);
  };

  return (
    <div className="space-y-3">
      <p className="text-[13.5px] text-slate-700">Your CRM holds customer data, so Harvin checks it&apos;s you first. We email a 6-digit code to {actor}. You do this once every 30 days on this browser.</p>
      {sent && (
        <div>
          <label htmlFor="crm-code" className="block text-[13px] font-medium text-slate-900 mb-1.5">Code from the email</label>
          <input id="crm-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            onKeyDown={(e) => { if (e.key === "Enter" && code.length === 6 && !busy) void check(); }}
            className="h-10 w-[180px] rounded-lg border border-slate-200 bg-white px-3 text-[15px] tracking-[0.3em] text-slate-900 outline-none focus:border-slate-400" />
        </div>
      )}
      {error && <p role="alert" className="text-[13px] text-red-700">{error}</p>}
      <div className="flex gap-2 flex-wrap">
        {sent ? <><Btn variant="primary" onClick={() => void check()} disabled={code.length !== 6} busy={busy}>Confirm</Btn><Btn onClick={() => void ask()} disabled={busy}>Send a new code</Btn></>
          : <Btn variant="primary" onClick={() => void ask()} busy={busy}>Email me a code</Btn>}
      </div>
    </div>
  );
}
