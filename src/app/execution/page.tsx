"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Loader2, RefreshCw, Server, Play, XCircle, Clock } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

type Provider = { id: string; ok: boolean; latencyMs: number; error?: string };
type Drift = { harvinId: string; projectId: string; provider: string; externalId: string; desired: string; actual: string; sync: string; error: string; lastVerifiedAt: string | null };
type DeadJob = { id: string; operation: string; provider: string; harvinId: string; attempts: number; error: string; at: string | null };
type Audit = { harvinId: string; actorEmail?: string; action: string; provider?: string; requestedState?: string; observedState?: string; outcome: string; attempt?: number; error?: string; at: string };
type Data = {
  providers: Provider[];
  queue: { queued: number; running: number; verifying: number; dead: number; succeeded24h: number; failed24h: number };
  campaigns: { bound: number; outOfSync: number };
  drift: Drift[];
  deadJobs: DeadJob[];
  audit: Audit[];
  generatedAt: string;
};

const OUTCOME_TONE: Record<string, string> = {
  requested: "text-slate-500", sent: "text-sky-700", verified: "text-[#3F7D62]",
  retried: "text-[#D9A441]", failed: "text-[#9E4B42]", dead: "text-[#9E4B42] font-bold",
};

export default function ExecutionControlCenter() {
  const { user } = useAuth();
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!user?.email) return;
    setError("");
    try {
      const res = await fetch(`/api/execution/control-center?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load"); return; }
      setData(json);
    } catch (e) { setError(e instanceof Error ? e.message : "Network error"); }
    finally { setLoading(false); }
  }, [user?.email]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => { void load(); }, 15_000);
    return () => clearInterval(t);
  }, [load]);

  async function act(path: string, label: string) {
    setBusy(label);
    try {
      await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: user?.email || "" }) });
      await load();
    } finally { setBusy(""); }
  }

  if (loading) return <div className="p-8 flex items-center gap-2 text-slate-400 text-sm"><Loader2 size={14} className="animate-spin" /> Loading execution state…</div>;
  if (error) return <div className="m-6 p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>;
  if (!data) return null;

  const q = data.queue;
  return (
    <div className="p-6 space-y-5 max-w-[1400px]">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center"><Activity size={18} /></span>
          <div>
            <h1 className="text-[19px] font-extrabold text-slate-900 tracking-tight leading-tight">Execution Control Center</h1>
            <p className="text-[12px] text-slate-500">Harvin owns the intent — providers only execute it. Refreshed {new Date(data.generatedAt).toLocaleTimeString()}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => act("/api/execution/drain", "drain")} disabled={!!busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
            {busy === "drain" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Drain queue
          </button>
          <button onClick={() => act("/api/execution/reconcile", "reconcile")} disabled={!!busy}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-50">
            {busy === "reconcile" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Reconcile now
          </button>
        </div>
      </div>

      {/* Provider health */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {data.providers.map((p) => (
          <div key={p.id} className={`rounded-xl border p-4 ${p.ok ? "bg-white border-slate-200" : "bg-rose-50 border-rose-200"}`}>
            <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
              <Server size={12} /> {p.id}
            </div>
            <p className={`text-[15px] font-bold mt-1 flex items-center gap-1.5 ${p.ok ? "text-[#3F7D62]" : "text-[#9E4B42]"}`}>
              {p.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />} {p.ok ? "Operational" : "Unreachable"}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">{p.latencyMs}ms{p.error ? ` · ${p.error.slice(0, 40)}` : ""}</p>
          </div>
        ))}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400"><Clock size={12} /> Queue</div>
          <p className="text-[15px] font-bold text-slate-900 mt-1">{q.queued + q.running + q.verifying} in flight</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{q.queued} queued · {q.verifying} verifying · {q.running} running</p>
        </div>
        <div className={`rounded-xl border p-4 ${q.dead > 0 ? "bg-rose-50 border-rose-200" : "bg-white border-slate-200"}`}>
          <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400"><AlertTriangle size={12} /> Failed jobs</div>
          <p className={`text-[15px] font-bold mt-1 ${q.dead > 0 ? "text-[#9E4B42]" : "text-slate-900"}`}>{q.dead}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{q.succeeded24h} succeeded / {q.failed24h} dead in 24h</p>
        </div>
        <div className={`rounded-xl border p-4 ${data.campaigns.outOfSync > 0 ? "bg-amber-50 border-amber-200" : "bg-white border-slate-200"}`}>
          <div className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-400"><Activity size={12} /> Campaign sync</div>
          <p className={`text-[15px] font-bold mt-1 ${data.campaigns.outOfSync > 0 ? "text-[#D9A441]" : "text-slate-900"}`}>{data.campaigns.outOfSync} out of sync</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{data.campaigns.bound} bound to a provider</p>
        </div>
      </div>

      {/* Desired vs actual */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
          <span className="text-[13.5px] font-bold text-slate-900">Sync issues</span>
          <span className="text-[11.5px] text-slate-400">Harvin intent vs provider reality</span>
        </div>
        {data.drift.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13px] text-[#3F7D62]">Every bound campaign matches its desired state.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50/70">
                  <th className="text-left px-5 py-2">Campaign</th><th className="text-left px-3 py-2">Provider</th>
                  <th className="text-left px-3 py-2">Harvin wants</th><th className="text-left px-3 py-2">Provider says</th>
                  <th className="text-left px-3 py-2">Sync</th><th className="text-left px-3 py-2">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.drift.map((d) => (
                  <tr key={`${d.harvinId}-${d.provider}`} className="hover:bg-slate-50/60">
                    <td className="px-5 py-2.5 font-mono text-[11.5px] text-slate-700">{d.harvinId}</td>
                    <td className="px-3 py-2.5 text-slate-500">{d.provider}<span className="text-slate-300"> · {d.externalId}</span></td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">{d.desired}</td>
                    <td className={`px-3 py-2.5 font-semibold ${d.desired === d.actual ? "text-[#3F7D62]" : "text-[#9E4B42]"}`}>{d.actual}</td>
                    <td className="px-3 py-2.5">
                      <span className={`text-[10.5px] font-bold uppercase px-1.5 py-0.5 rounded ${d.sync === "synced" ? "bg-[#3F7D62]/10 text-[#3F7D62]" : d.sync === "drifted" ? "bg-[#9E4B42]/10 text-[#9E4B42]" : "bg-[#D9A441]/15 text-[#8a6410]"}`}>{d.sync}</span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-400 truncate max-w-[280px]" title={d.error}>{d.error || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Audit trail */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100">
          <span className="text-[13.5px] font-bold text-slate-900">Recent execution audit</span>
          <span className="text-[11.5px] text-slate-400 ml-2">who asked for what, and what the provider actually did</span>
        </div>
        {data.audit.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13px] text-slate-400">No execution activity recorded yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {data.audit.map((a, i) => (
              <li key={i} className="px-5 py-2.5 flex items-center gap-3 text-[12.5px]">
                <span className="text-[11px] text-slate-400 tabular-nums w-[130px] shrink-0">{new Date(a.at).toLocaleString()}</span>
                <span className={`font-bold uppercase text-[10.5px] w-[70px] shrink-0 ${OUTCOME_TONE[a.outcome] || "text-slate-500"}`}>{a.outcome}</span>
                <span className="font-semibold text-slate-800 w-[130px] shrink-0 truncate">{a.action}</span>
                <span className="font-mono text-[11px] text-slate-500 w-[150px] shrink-0 truncate">{a.harvinId}</span>
                <span className="text-slate-500 truncate">
                  {a.actorEmail || "system"}
                  {a.requestedState ? ` · wanted ${a.requestedState}` : ""}
                  {a.observedState ? ` · saw ${a.observedState}` : ""}
                  {a.attempt ? ` · attempt ${a.attempt}` : ""}
                  {a.error ? ` · ${a.error.slice(0, 60)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {data.deadJobs.length > 0 && (
        <div className="bg-white border border-rose-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-3 border-b border-rose-100 bg-rose-50/50">
            <span className="text-[13.5px] font-bold text-rose-900">Dead jobs — exhausted every retry</span>
          </div>
          <ul className="divide-y divide-slate-100">
            {data.deadJobs.map((j) => (
              <li key={j.id} className="px-5 py-2.5 flex items-center gap-3 text-[12.5px]">
                <span className="font-semibold text-slate-800 w-[140px] shrink-0">{j.operation}</span>
                <span className="font-mono text-[11px] text-slate-500 w-[160px] shrink-0 truncate">{j.harvinId}</span>
                <span className="text-slate-400 w-[70px] shrink-0">{j.attempts} tries</span>
                <span className="text-[#9E4B42] truncate">{j.error}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
