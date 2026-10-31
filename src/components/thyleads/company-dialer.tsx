"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, PhoneCall, X } from "lucide-react";

type Num = { numberId: string; number: string; name: string; companyId: string; holders: string[] };
type Req = { id: string; country: string; note: string; by: string; byName: string; at: string | null; pending: boolean };
type View = { configured: boolean; limit: number; used: number; numbers: Num[]; requests: Req[]; error?: string };

function useAdminDialer(actor: string, companyId: string) {
  const [view, setView] = useState<View | null>(null);
  const [limit, setLimit] = useState("");
  const [err, setErr] = useState("");

  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!actor) return;
    let off = false;
    fetch(`/api/admin/company-dialer?actor=${encodeURIComponent(actor)}&companyId=${encodeURIComponent(companyId)}`, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => ({})) }))
      .then(({ ok, j }) => {
        if (off) return;
        if (!ok) { setErr(j.error || "Couldn't load calling setup"); return; }
        setView(j);
        setLimit(String(j.limit ?? 0));
        setErr(j.error || "");
      })
      .catch(() => { if (!off) setErr("Couldn't load calling setup"); });
    return () => { off = true; };
  }, [actor, companyId, tick]);
  return { view, limit, setLimit, err, setErr, load };
}

export default function CompanyDialerCard({ actor, companyId }: { actor: string; companyId: string }) {
  const { view, limit, setLimit, err, setErr, load } = useAdminDialer(actor, companyId);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState("");

  async function act(key: string, body: Record<string, unknown>) {
    setBusy(key); setErr("");
    const r = await fetch("/api/admin/company-dialer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, companyId, ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy("");
    if (!r?.ok) { setErr(j.error || "Could not save"); return; }
    if (body.action === "allocate") setPick("");
    load();
  }

  if (!view) return err ? <p className="mt-3 text-[11.5px] text-rose-600">{err}</p> : null;
  const ours = view.numbers.filter((n) => n.companyId === companyId);
  const free = view.numbers.filter((n) => !n.companyId);
  const pending = view.requests.filter((r) => r.pending);
  const limitDirty = String(view.limit) !== limit;

  return (
    <div className="mt-3 rounded-lg border border-slate-200 px-3 py-2.5">
      <p className="text-[12px] font-semibold text-slate-700 flex items-center gap-1.5"><PhoneCall size={13} className="text-[#C94C1E]" /> Calling</p>

      <div className="mt-2 flex items-center gap-2 text-[12px] text-slate-600">
        <span>Seats</span>
        <input type="number" min={0} value={limit} onChange={(e) => setLimit(e.target.value)} className="w-16 h-7 px-2 rounded-md border border-slate-200 text-[12px]" />
        <span className="text-slate-400">{view.used} used</span>
        {limitDirty && (
          <button type="button" disabled={!!busy} onClick={() => void act("limit", { action: "limit", limit: Number(limit) })}
            className="ml-auto h-7 px-2.5 rounded-md bg-slate-900 text-white text-[11.5px] font-semibold disabled:opacity-40 inline-flex items-center gap-1">
            {busy === "limit" && <Loader2 size={11} className="animate-spin" />}Save
          </button>
        )}
      </div>

      <p className="mt-2.5 text-[10.5px] font-bold uppercase tracking-wide text-slate-400">Numbers</p>
      {ours.length === 0 && <p className="text-[12px] text-slate-400">None yet</p>}
      <ul className="mt-1 space-y-1">
        {ours.map((n) => (
          <li key={n.numberId} className="flex items-center gap-2 text-[12px]">
            <span className="font-mono text-slate-800">{n.number}</span>
            <span className="text-slate-400 truncate">{n.holders.join(", ") || "unassigned"}</span>
            <button type="button" disabled={!!busy} onClick={() => void act(n.numberId, { action: "release", numberId: n.numberId })}
              title="Take this number back from the company" className="ml-auto p-1 rounded text-slate-400 hover:text-rose-600 disabled:opacity-40">
              {busy === n.numberId ? <Loader2 size={11} className="animate-spin" /> : <X size={12} />}
            </button>
          </li>
        ))}
      </ul>
      {view.configured && (
        <div className="mt-1.5 flex items-center gap-1.5">
          <select value={pick} onChange={(e) => setPick(e.target.value)} className="flex-1 min-w-0 h-7 px-1.5 rounded-md border border-slate-200 text-[11.5px] bg-white">
            <option value="">{free.length ? "Give a number to this company…" : "No unallocated numbers — buy one in the calling account"}</option>
            {free.map((n) => <option key={n.numberId} value={n.numberId}>{n.number}{n.name ? ` · ${n.name}` : ""}{n.holders.length ? ` (in use by ${n.holders.join(", ")})` : ""}</option>)}
          </select>
          <button type="button" disabled={!pick || !!busy} onClick={() => void act("allocate", { action: "allocate", numberId: pick })}
            className="h-7 px-2.5 rounded-md bg-slate-900 text-white text-[11.5px] font-semibold disabled:opacity-40 inline-flex items-center gap-1">
            {busy === "allocate" && <Loader2 size={11} className="animate-spin" />}Add
          </button>
        </div>
      )}

      {pending.length > 0 && (
        <>
          <p className="mt-2.5 text-[10.5px] font-bold uppercase tracking-wide text-slate-400">Number requests</p>
          <ul className="mt-1 space-y-1">
            {pending.map((r) => (
              <li key={r.id} className="flex items-start gap-2 text-[12px] text-slate-700">
                <span className="min-w-0 flex-1">{r.byName || r.by} · <b>{r.country}</b>{r.note ? ` · ${r.note}` : ""}</span>
                <button type="button" disabled={!!busy} onClick={() => void act(r.id, { action: "resolve", id: r.id })}
                  title="Mark as done once the number is added" className="inline-flex items-center gap-1 h-6 px-2 rounded-md border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40">
                  {busy === r.id ? <Loader2 size={10} className="animate-spin" /> : <Check size={11} />} Done
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {err && <p className="mt-1.5 text-[11.5px] text-rose-600">{err}</p>}
    </div>
  );
}
