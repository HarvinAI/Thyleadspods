"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, Loader2, RefreshCw, Server, Play, XCircle, Clock, ArrowRightLeft, ShieldAlert } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

type Provider = { id: string; ok: boolean; latencyMs: number; error?: string };
type Drift = { harvinId: string; name?: string; clientName?: string; projectId: string; provider: string; externalId: string; desired: string; actual: string; lastKnown?: string; sync: string; error: string; lastVerifiedAt: string | null };
type DeadJob = { id: string; operation: string; provider: string; harvinId: string; name?: string; clientName?: string; attempts: number; error: string; at: string | null };
type Audit = { harvinId: string; name?: string; clientName?: string; deleted?: boolean; externalId?: string; actorEmail?: string; action: string; provider?: string; requestedState?: string; observedState?: string; outcome: string; attempt?: number; error?: string; at: string };
type Data = {
  providers: Provider[];
  queue: { queued: number; running: number; verifying: number; dead: number; succeeded24h: number; failed24h: number };
  campaigns: { bound: number; outOfSync: number; mirrored: number };
  drift: Drift[];
  deadJobs: DeadJob[];
  audit: Audit[];
  generatedAt: string;
};

type MigrationPreview = {
  ok: boolean; campaignName: string; from: string | null; to: string;
  canProceed: boolean; blockers: string[]; unsupported: string[];
  mailboxes: { ready: string[]; missing: string[] };
  totals: { leads: number; suppressed: number; terminalSkipped: number };
  sequenceSteps: number;
  cohorts: Array<{ label: string; fromStep: number; leads: number; remainingSteps: number; firstSendInDays: number }>;
};
type Candidate = {
  id: string; projectId: string; clientName: string; name: string; status: string;
  smartleadCampaignId: number | null;
  sequenceSteps: number; mailboxes: string[]; mailboxesMissing: string[];
  leads: number; leadsTerminal: number;
  ready: boolean; blockers: string[]; alreadyOn?: string;
};
type Candidates = {
  to: string; toLabel: string; total: number; ready: number; blocked: number;
  alreadyMoved: number; senderListError: string; sendersToConnect: string[]; rows: Candidate[];
};

type MigrationRun = {
  ok: boolean; created: Array<{ externalId: string; cohort: string; leads: number }>;
  steps: Array<{ step: string; ok: boolean; detail?: string; ms: number }>;
  oldPaused: boolean; error?: string;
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

  // --- provider migration -----------------------------------------------------------
  const [migId, setMigId] = useState("");
  const [migTo, setMigTo] = useState("instantly");
  const [preview, setPreview] = useState<MigrationPreview | null>(null);
  const [migResult, setMigResult] = useState<MigrationRun | null>(null);
  const [migError, setMigError] = useState("");

  async function previewMigration() {
    if (!migId.trim()) return;
    setBusy("preview"); setMigError(""); setMigResult(null); setPreview(null);
    try {
      const res = await fetch(`/api/execution/migrate?actor=${encodeURIComponent(user?.email || "")}&harvinId=${encodeURIComponent(migId.trim())}&to=${encodeURIComponent(migTo)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok && !json.blockers) { setMigError(json.error || "Preview failed"); return; }
      setPreview(json);
    } catch (e) { setMigError(e instanceof Error ? e.message : "Network error"); }
    finally { setBusy(""); }
  }

  async function runMigrationNow(acceptUnsupported: boolean) {
    setBusy("migrate"); setMigError("");
    try {
      const res = await fetch("/api/execution/migrate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user?.email || "", harvinId: migId.trim(), to: migTo, acceptUnsupported }),
      });
      const json = await res.json();
      setMigResult(json);
      if (!res.ok && json.error) setMigError(json.error);
      await load();
    } catch (e) { setMigError(e instanceof Error ? e.message : "Network error"); }
    finally { setBusy(""); }
  }

  // --- what is still on the old platform ------------------------------------------
  const [cand, setCand] = useState<Candidates | null>(null);
  const [candErr, setCandErr] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [readyOnly, setReadyOnly] = useState(true);
  const [showSenders, setShowSenders] = useState(false);
  const [bulk, setBulk] = useState<{ done: number; total: number; log: Array<{ name: string; ok: boolean; note: string }> } | null>(null);

  const loadCandidates = useCallback(async () => {
    if (!user?.email) return;
    setCandErr("");
    try {
      const res = await fetch(`/api/execution/migrate/candidates?actor=${encodeURIComponent(user.email)}&to=${encodeURIComponent(migTo)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setCandErr(json.error || "Failed to load campaigns"); return; }
      setCand(json);
    } catch (e) { setCandErr(e instanceof Error ? e.message : "Network error"); }
  }, [user?.email, migTo]);

  useEffect(() => { void loadCandidates(); }, [loadCandidates]);

  const visible = (cand?.rows || []).filter((r) => {
    if (readyOnly && !r.ready) return false;
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return `${r.name} ${r.clientName} ${r.id} ${r.smartleadCampaignId ?? ""}`.toLowerCase().includes(needle);
  });

  /**
   * One campaign at a time, on purpose.
   *
   * Each migration creates campaigns, uploads leads and pushes a sequence on the target;
   * firing 200 of those at once would hit the provider's rate limit and leave the estate
   * half-moved with no record of where it stopped. Sequential is slower and always says
   * exactly how far it got.
   */
  async function migrateSelected() {
    const queue = visible.filter((r) => sel.includes(r.id) && r.ready);
    if (queue.length === 0) return;
    setBusy("bulk"); setMigError("");
    setBulk({ done: 0, total: queue.length, log: [] });
    for (const row of queue) {
      let note = "", ok = false;
      try {
        const res = await fetch("/api/execution/migrate", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: user?.email || "", harvinId: row.id, to: migTo, acceptUnsupported: true }),
        });
        const json = await res.json();
        ok = !!json.ok;
        note = ok ? `${(json.created || []).length} campaign(s) built` : (json.error || (json.blockers || []).join("; ") || "did not complete");
      } catch (e) {
        note = e instanceof Error ? e.message : "network error";
      }
      setBulk((p) => p ? { ...p, done: p.done + 1, log: [...p.log, { name: row.name || row.id, ok, note }] } : p);
    }
    setSel([]);
    await Promise.all([load(), loadCandidates()]);
    setBusy("");
  }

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
            <p className="text-[12px] text-slate-500">Thyleads owns the intent — providers only execute it. Refreshed {new Date(data.generatedAt).toLocaleTimeString()}</p>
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

      {/* What is still on the old platform */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2 flex-wrap">
          <Server size={14} className="text-[#C94C1E]" />
          <span className="text-[13.5px] font-bold text-slate-900">Campaigns still on Smartlead</span>
          {cand && (
            <span className="text-[11.5px] text-slate-400 ml-1">
              {cand.total} total · <span className="text-[#3F7D62] font-semibold">{cand.ready} ready to move</span> · {cand.blocked} blocked
              {cand.alreadyMoved > 0 ? ` · ${cand.alreadyMoved} already on ${cand.toLabel}` : ""}
            </span>
          )}
          <button onClick={() => void loadCandidates()} className="ml-auto text-[11.5px] font-semibold text-slate-500 hover:text-[#C94C1E] inline-flex items-center gap-1">
            <RefreshCw size={11} /> Refresh
          </button>
        </div>

        {candErr && <p className="mx-5 my-4 px-3 py-2 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{candErr}</p>}

        {cand && cand.sendersToConnect.length > 0 && (
          <div className="mx-5 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-[12px] font-bold text-amber-900 flex items-center gap-1.5">
                <ShieldAlert size={13} /> Connect {cand.sendersToConnect.length} sender{cand.sendersToConnect.length === 1 ? "" : "s"} on {cand.toLabel} first
              </p>
              <button onClick={() => setShowSenders((v) => !v)} className="text-[11.5px] font-semibold text-amber-900 hover:underline">
                {showSenders ? "Hide" : "Show all"}
              </button>
              <button onClick={() => void navigator.clipboard?.writeText(cand.sendersToConnect.join("\n"))}
                className="text-[11.5px] font-semibold text-amber-900 hover:underline">Copy list</button>
            </div>
            {/* Collapsed by default: three hundred addresses in one block pushed the
                campaign list itself off the screen. */}
            <p className="text-[11.5px] text-amber-800 mt-1 break-words">
              {showSenders ? cand.sendersToConnect.join(", ") : `${cand.sendersToConnect.slice(0, 6).join(", ")}${cand.sendersToConnect.length > 6 ? ` … and ${cand.sendersToConnect.length - 6} more` : ""}`}
            </p>
            <p className="text-[11px] text-amber-700/80 mt-1">A mailbox&apos;s authorisation belongs to the provider holding it, so it cannot be transferred. Every campaign sending from these stays blocked until they are connected.</p>
          </div>
        )}

        <div className="px-5 py-3 flex items-center gap-2 flex-wrap">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search campaign, client or id…"
            className="w-[300px] px-3 py-2 border border-slate-200 rounded-lg text-[12.5px] focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]" />
          <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-600">
            <input type="checkbox" checked={readyOnly} onChange={(e) => { setReadyOnly(e.target.checked); setSel([]); }} />
            Ready only
          </label>
          <button
            onClick={() => setSel(sel.length === visible.filter((r) => r.ready).length ? [] : visible.filter((r) => r.ready).map((r) => r.id))}
            className="text-[12px] font-semibold text-[#C94C1E] hover:underline">
            {sel.length > 0 ? "Clear selection" : "Select all ready"}
          </button>
          <button onClick={() => void migrateSelected()} disabled={!!busy || sel.length === 0}
            className="ml-auto inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-40">
            {busy === "bulk" ? <Loader2 size={13} className="animate-spin" /> : <ArrowRightLeft size={13} />}
            Move {sel.length || ""} to {migTo}
          </button>
        </div>

        {bulk && (
          <div className="mx-5 mb-4 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5">
            <p className="text-[12px] font-bold text-slate-900">Moving {bulk.done} of {bulk.total}</p>
            <ul className="mt-1.5 space-y-0.5 max-h-[160px] overflow-y-auto">
              {bulk.log.map((l, i) => (
                <li key={i} className="text-[11.5px] flex items-center gap-2">
                  {l.ok ? <CheckCircle2 size={11} className="text-[#3F7D62] shrink-0" /> : <XCircle size={11} className="text-[#9E4B42] shrink-0" />}
                  <span className="text-slate-700 truncate max-w-[280px]">{l.name}</span>
                  <span className="text-slate-400 truncate">{l.note}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="max-h-[420px] overflow-y-auto border-t border-slate-100">
          {!cand ? (
            <p className="px-5 py-10 text-center text-[13px] text-slate-400">Loading campaigns…</p>
          ) : visible.length === 0 ? (
            <p className="px-5 py-10 text-center text-[13px] text-slate-400">
              {readyOnly ? "No campaign is ready to move yet — untick \"Ready only\" to see what is blocking them." : "Nothing matches."}
            </p>
          ) : (
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0 bg-slate-50/95 backdrop-blur">
                <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <th className="w-8 px-3 py-2" />
                  <th className="text-left px-2 py-2">Campaign</th>
                  <th className="text-left px-3 py-2">Client</th>
                  <th className="text-right px-3 py-2">Leads</th>
                  <th className="text-right px-3 py-2">Steps</th>
                  <th className="text-left px-3 py-2">Ready</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((r) => (
                  <tr key={r.id} className={`hover:bg-slate-50/60 ${sel.includes(r.id) ? "bg-[#C94C1E]/5" : ""}`}>
                    <td className="px-3 py-2">
                      <input type="checkbox" disabled={!r.ready} checked={sel.includes(r.id)}
                        onChange={(e) => setSel((p) => e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id))} />
                    </td>
                    <td className="px-2 py-2 min-w-0">
                      <button type="button" onClick={() => { setMigId(r.id); setPreview(null); setMigResult(null); }}
                        className="block text-left max-w-[340px] truncate font-semibold text-slate-900 hover:text-[#C94C1E]" title={`${r.name} · ${r.id}`}>
                        {r.name || r.id}
                      </button>
                      <span className="block font-mono text-[10px] text-slate-400 truncate max-w-[340px]">
                        smartlead {r.smartleadCampaignId} · {r.id}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600 truncate max-w-[140px]">{r.clientName}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-900">{r.leads.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-600">{r.sequenceSteps}</td>
                    <td className="px-3 py-2">
                      {r.alreadyOn ? (
                        <span className="text-[10.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">moved</span>
                      ) : r.ready ? (
                        <span className="text-[10.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#3F7D62]/10 text-[#3F7D62]">ready</span>
                      ) : (
                        <span className="text-[11px] text-[#9E4B42] block max-w-[320px] truncate" title={r.blockers.join(" · ")}>{r.blockers[0]}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Provider migration */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
          <ArrowRightLeft size={14} className="text-[#C94C1E]" />
          <span className="text-[13.5px] font-bold text-slate-900">Move a campaign to another provider</span>
          <span className="text-[11.5px] text-slate-400 ml-1">rebuilt from the spec Thyleads holds — leads resume at the step they had reached</span>
        </div>

        <div className="px-5 py-4 flex items-end gap-2 flex-wrap">
          <label className="flex flex-col gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Campaign id</span>
            <input value={migId} onChange={(e) => setMigId(e.target.value)} placeholder="cmp_…"
              className="w-[320px] px-3 py-2 border border-slate-200 rounded-lg text-[12.5px] font-mono focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 focus:border-[#C94C1E]" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Move to</span>
            <select value={migTo} onChange={(e) => setMigTo(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-lg text-[12.5px] bg-white focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20">
              {data.providers.map((p) => <option key={p.id} value={p.id}>{p.id}</option>)}
            </select>
          </label>
          <button onClick={() => void previewMigration()} disabled={!!busy || !migId.trim()}
            className="px-4 py-2 text-[12.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">
            {busy === "preview" ? <Loader2 size={13} className="animate-spin inline" /> : "Preview"}
          </button>
        </div>

        {migError && <p className="mx-5 mb-4 px-3 py-2 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{migError}</p>}

        {preview && (
          <div className="px-5 pb-5 space-y-3">
            <div className="flex items-center gap-2 text-[13px]">
              <span className="font-bold text-slate-900">{preview.campaignName || migId}</span>
              <span className="text-slate-400">{preview.from || "unbound"}</span>
              <ArrowRightLeft size={12} className="text-slate-300" />
              <span className="font-semibold text-[#C94C1E]">{preview.to}</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                ["Leads to move", preview.totals.leads],
                ["Sequence steps", preview.sequenceSteps],
                ["Suppressed (skipped)", preview.totals.suppressed],
                ["Replied/bounced (kept out)", preview.totals.terminalSkipped],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
                  <p className="text-[15px] font-bold text-slate-900 tabular-nums">{value}</p>
                </div>
              ))}
            </div>

            {preview.cohorts.length > 0 && (
              <div className="rounded-lg border border-slate-200 overflow-hidden">
                <div className="px-3 py-1.5 bg-slate-50/70 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  How leads resume — nobody restarts at step 1
                </div>
                <table className="w-full text-[12px]">
                  <tbody className="divide-y divide-slate-100">
                    {preview.cohorts.map((c) => (
                      <tr key={c.fromStep}>
                        <td className="px-3 py-2 text-slate-700">{c.label}</td>
                        <td className="px-3 py-2 tabular-nums text-slate-900 font-semibold">{c.leads} leads</td>
                        <td className="px-3 py-2 text-slate-500">{c.remainingSteps} step{c.remainingSteps === 1 ? "" : "s"} left</td>
                        <td className="px-3 py-2 text-slate-500">next send in {c.firstSendInDays}d</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {preview.mailboxes.missing.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
                <p className="text-[12px] font-bold text-amber-900 flex items-center gap-1.5"><ShieldAlert size={13} /> Reconnect these senders on {preview.to} first</p>
                <p className="text-[11.5px] text-amber-800 mt-1">{preview.mailboxes.missing.join(", ")}</p>
                <p className="text-[11px] text-amber-700/80 mt-1">A mailbox&apos;s authorisation belongs to the provider that holds it — it cannot be transferred, so this step is manual.</p>
              </div>
            )}

            {preview.unsupported.length > 0 && (
              <div className="rounded-lg border border-[#D9A441]/40 bg-[#D9A441]/10 px-3 py-2.5">
                <p className="text-[12px] font-bold text-[#8a6410]">{preview.to} cannot carry over:</p>
                <ul className="text-[11.5px] text-[#8a6410] mt-1 list-disc pl-4 space-y-0.5">
                  {preview.unsupported.map((u, i) => <li key={i}>{u}</li>)}
                </ul>
              </div>
            )}

            {preview.blockers.length > 0 ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5">
                <p className="text-[12px] font-bold text-rose-900">Cannot migrate yet:</p>
                <ul className="text-[11.5px] text-rose-800 mt-1 list-disc pl-4 space-y-0.5">
                  {preview.blockers.map((b, i) => <li key={i}>{b}</li>)}
                </ul>
              </div>
            ) : (
              <button onClick={() => void runMigrationNow(preview.unsupported.length > 0)} disabled={!!busy}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-[12.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-50">
                {busy === "migrate" ? <Loader2 size={13} className="animate-spin" /> : <ArrowRightLeft size={13} />}
                Migrate to {preview.to}
                {preview.unsupported.length > 0 ? " anyway" : ""}
              </button>
            )}
          </div>
        )}

        {migResult && (
          <div className="px-5 pb-5">
            <div className={`rounded-lg border px-3 py-2.5 ${migResult.ok ? "border-[#3F7D62]/30 bg-[#3F7D62]/8" : "border-rose-200 bg-rose-50"}`}>
              <p className={`text-[12.5px] font-bold ${migResult.ok ? "text-[#3F7D62]" : "text-rose-900"}`}>
                {migResult.ok ? `Migrated — ${migResult.created.length} campaign(s) built` : "Migration did not complete"}
              </p>
              {migResult.oldPaused && <p className="text-[11.5px] text-slate-600 mt-0.5">The previous provider&apos;s campaign was paused, not deleted, so replies to mail already sent keep arriving.</p>}
              <ul className="mt-2 space-y-0.5">
                {migResult.steps.map((s, i) => (
                  <li key={i} className="text-[11.5px] flex items-center gap-2">
                    {s.ok ? <CheckCircle2 size={11} className="text-[#3F7D62] shrink-0" /> : <XCircle size={11} className="text-[#9E4B42] shrink-0" />}
                    <span className="text-slate-700">{s.step}</span>
                    <span className="text-slate-400 tabular-nums">{s.ms}ms</span>
                    {s.detail && <span className="text-slate-400 truncate">{s.detail.slice(0, 80)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>

      {/* Desired vs actual */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
          <span className="text-[13.5px] font-bold text-slate-900">Sync issues</span>
          <span className="text-[11.5px] text-slate-400">Thyleads intent vs provider reality</span>
        </div>
        {data.drift.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13px] text-[#3F7D62]">
            Every bound campaign matches its desired state.
            {data.campaigns.mirrored > 0 && (
              <span className="block mt-1 text-[11.5px] text-slate-400">
                {data.campaigns.mirrored} of {data.campaigns.bound} are mirrored from their provider — Thyleads reads them, it has not been asked to drive them.
              </span>
            )}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50/70">
                  <th className="text-left px-5 py-2">Campaign</th><th className="text-left px-3 py-2">Provider</th>
                  <th className="text-left px-3 py-2">Thyleads wants</th><th className="text-left px-3 py-2">Provider says</th>
                  <th className="text-left px-3 py-2">Sync</th><th className="text-left px-3 py-2">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.drift.map((d) => (
                  <tr key={`${d.harvinId}-${d.provider}`} className="hover:bg-slate-50/60">
                    <td className="px-5 py-2.5">
                      <div className="font-semibold text-slate-900 truncate max-w-[280px]" title={d.name || d.harvinId}>{d.name || "Unnamed campaign"}</div>
                      <div className="font-mono text-[10.5px] text-slate-400 truncate max-w-[280px]">{d.clientName ? `${d.clientName} · ` : ""}{d.harvinId}</div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">{d.provider}<span className="text-slate-300"> · {d.externalId}</span></td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">{d.desired}</td>
                    <td className={`px-3 py-2.5 font-semibold ${d.desired === d.actual ? "text-[#3F7D62]" : d.actual === "unknown" ? "text-slate-400" : "text-[#9E4B42]"}`}>
                      {d.actual === "unknown" && d.lastKnown ? `${d.lastKnown} (last synced)` : d.actual}
                    </td>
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
                <span className="w-[230px] shrink-0 min-w-0" title={`${a.name || a.harvinId}${a.externalId ? ` · ${a.provider} ${a.externalId}` : ""}`}>
                  <span className="block text-[11.5px] text-slate-700 truncate">
                    {a.name || (a.deleted ? "Deleted campaign" : a.harvinId)}
                  </span>
                  {/* The id stays visible: it is what you paste into an API call, a
                      provider dashboard or a support thread — the name is only how you
                      recognise the row. */}
                  <span className="block font-mono text-[10px] text-slate-400 truncate">
                    {a.harvinId}{a.externalId ? ` · ${a.externalId}` : ""}
                  </span>
                </span>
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
                <span className="w-[230px] shrink-0 min-w-0" title={j.name ? `${j.name} · ${j.harvinId}` : j.harvinId}>
                  <span className="block text-[11.5px] text-slate-700 truncate">{j.name || j.harvinId}</span>
                  <span className="block font-mono text-[10px] text-slate-400 truncate">{j.harvinId}</span>
                </span>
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
