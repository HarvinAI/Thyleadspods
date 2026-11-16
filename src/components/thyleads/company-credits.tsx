"use client";

import { useState } from "react";
import { Coins, Loader2 } from "lucide-react";
import { PLAN_TIERS } from "@/lib/enterprise/pricing";

export type CompanyWallet = { companyId: string; monthlyAllowance: number; allowanceLeft: number; topupLeft: number; balance: number; tier?: string; rolloverLeft?: number };

export default function CompanyCredits({ actor, wallet, onSaved }: { actor: string; wallet: CompanyWallet | undefined; onSaved: (w: CompanyWallet) => void }) {
  const [allowance, setAllowance] = useState(String(wallet?.monthlyAllowance ?? 500));
  const [add, setAdd] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  if (!wallet) return null;

  async function save(body: Record<string, unknown>, which: string) {
    if (!wallet) return;
    setBusy(which); setErr("");
    const r = await fetch("/api/admin/credits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, companyId: wallet.companyId, ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy("");
    if (!r?.ok) { setErr(j.error || "Could not save"); return; }
    onSaved({ ...j.wallet, companyId: wallet.companyId, tier: j.tier || wallet.tier });
    if (which === "add") setAdd("");
  }

  return (
    <div className="mt-3 rounded-lg border border-slate-200 px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] font-semibold text-slate-700 flex items-center gap-1.5"><Coins size={13} className="text-[#C94C1E]" /> Reveal credits</p>
        <p className="text-[13px] font-bold text-slate-900 tabular-nums">{wallet.balance.toLocaleString()} left</p>
      </div>
      <label className="mt-2 flex items-center justify-between gap-2 text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Plan
        <span className="flex items-center gap-1.5">
          {busy === "tier" && <Loader2 size={12} className="animate-spin text-slate-400" />}
          <select value={wallet.tier || "enterprise"} disabled={!!busy} onChange={(e) => void save({ tier: e.target.value }, "tier")}
            className="h-8 px-2 rounded-md border border-slate-200 bg-white text-[12.5px] font-normal text-slate-800 normal-case tracking-normal focus:outline-none focus:border-[#C94C1E]">
            {PLAN_TIERS.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
          </select>
        </span>
      </label>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Monthly allowance
          <span className="mt-1 flex gap-1">
            <input value={allowance} onChange={(e) => setAllowance(e.target.value.replace(/\D/g, ""))} inputMode="numeric"
              className="w-full h-8 px-2 rounded-md border border-slate-200 text-[12.5px] font-normal text-slate-800 normal-case tracking-normal focus:outline-none focus:border-[#C94C1E]" />
            <button type="button" disabled={!!busy || allowance === String(wallet.monthlyAllowance)} onClick={() => void save({ monthlyAllowance: Number(allowance) }, "allow")}
              className="h-8 px-2.5 rounded-md bg-slate-900 text-white text-[11.5px] font-semibold disabled:opacity-40 normal-case tracking-normal">{busy === "allow" ? <Loader2 size={12} className="animate-spin" /> : "Save"}</button>
          </span>
        </label>
        <label className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">Add credits
          <span className="mt-1 flex gap-1">
            <input value={add} onChange={(e) => setAdd(e.target.value.replace(/[^\d-]/g, ""))} inputMode="numeric" placeholder="e.g. 1000"
              className="w-full h-8 px-2 rounded-md border border-slate-200 text-[12.5px] font-normal text-slate-800 normal-case tracking-normal focus:outline-none focus:border-[#C94C1E]" />
            <button type="button" disabled={!!busy || !Number(add)} onClick={() => void save({ add: Number(add) }, "add")}
              className="h-8 px-2.5 rounded-md bg-[#C94C1E] text-white text-[11.5px] font-semibold disabled:opacity-40 normal-case tracking-normal">{busy === "add" ? <Loader2 size={12} className="animate-spin" /> : "Add"}</button>
          </span>
        </label>
      </div>
      <p className="mt-1.5 text-[11px] text-slate-400 tabular-nums">{wallet.allowanceLeft.toLocaleString()} of {wallet.monthlyAllowance.toLocaleString()} monthly left{wallet.rolloverLeft ? ` · ${wallet.rolloverLeft.toLocaleString()} rolled over` : ""} · {wallet.topupLeft.toLocaleString()} purchased</p>
      {err && <p className="mt-1 text-[11.5px] text-rose-600">{err}</p>}
    </div>
  );
}
