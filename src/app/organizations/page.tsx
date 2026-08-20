"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Building2, Loader2, Search, Users, Check, AlertTriangle, RefreshCcw, History } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import OrgTrackingDrawer from "@/components/org-tracking-drawer";

type OrgRow = {
  /** Which kind of account this is — both hold a plan, so both belong on this page. */
  kind: "client" | "enterprise";
  orgId: string;
  projectId: string;
  name: string;
  domain: string;
  logoUrl: string;
  adminEmail: string;
  plan: string;
  seats: number;
  used: number;
  available: number;
  archived: boolean;
  createdAt: string | null;
};

const PLAN_OPTIONS = ["custom", "demo", "starter", "growth", "scale", "enterprise"];

export default function OrganizationsPage() {
  const { user, hydrated } = useAuth();
  const allowed = user?.role === "superadmin" || user?.role === "admin";

  const [rows, setRows] = useState<OrgRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { seats: number; plan: string }>>({});
  const [savingId, setSavingId] = useState("");
  const [toast, setToast] = useState<{ msg: string; kind: "ok" | "err" } | null>(null);
  const [detailOrg, setDetailOrg] = useState<{ orgId: string; name: string } | null>(null);

  const showToast = (msg: string, kind: "ok" | "err" = "ok") => {
    setToast({ msg, kind });
    window.setTimeout(() => setToast(null), 3000);
  };

  const load = useCallback(async () => {
    if (!user?.email) return;
    setLoading(true);
    setErr("");
    try {
      const r = await fetch(`/api/org/list?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Failed to load organizations");
      const orgs: OrgRow[] = Array.isArray(j.organizations) ? j.organizations : [];
      setRows(orgs);
      setDrafts(Object.fromEntries(orgs.map((o) => [o.orgId, { seats: o.seats, plan: o.plan }])));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [user?.email]);

  useEffect(() => { if (hydrated && allowed) load(); }, [hydrated, allowed, load]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((o) => `${o.name} ${o.adminEmail} ${o.plan} ${o.domain}`.toLowerCase().includes(s));
  }, [rows, q]);

  const totals = useMemo(() => ({
    orgs: rows.length,
    clients: rows.filter((o) => o.kind === "client").length,
    enterprises: rows.filter((o) => o.kind === "enterprise").length,
    seats: rows.reduce((s, o) => s + (o.seats || 0), 0),
    used: rows.reduce((s, o) => s + (o.used || 0), 0),
  }), [rows]);

  async function save(o: OrgRow) {
    const d = drafts[o.orgId];
    if (!d) return;
    setSavingId(o.orgId);
    try {
      const r = await fetch("/api/org/seats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: user?.email, orgId: o.orgId, kind: o.kind, seats: d.seats, plan: d.plan }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Save failed");
      setRows((prev) => prev.map((x) => x.orgId === o.orgId ? { ...x, seats: j.seats, plan: j.plan, used: j.used, available: j.available } : x));
      showToast(`Saved ${o.name || o.adminEmail}`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "Save failed", "err");
    } finally {
      setSavingId("");
    }
  }

  if (!hydrated) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!allowed) {
    return (
      <div className="p-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-md mx-auto">
          <AlertTriangle size={22} className="text-amber-500 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-800">Admins only</p>
          <p className="text-xs text-slate-500 mt-1">Organization &amp; seat management is restricted to Super Admins and Admins.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-4 max-w-6xl">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center"><Building2 size={18} /></span>
          <div>
            <h1 className="text-[20px] font-bold text-slate-900">Organizations</h1>
            <p className="text-[12px] text-slate-500">Every account on the platform and the plan it is on. Seats belong to a company, not to a person.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search organizations…" className="w-64 pl-8 pr-2 py-2 text-[13px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E]" />
          </div>
          <button onClick={load} disabled={loading} className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">{loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCcw size={13} />} Refresh</button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Accounts", value: totals.orgs, icon: Building2, sub: `${totals.clients} client · ${totals.enterprises} enterprise` },
          { label: "Seats purchased", value: totals.seats, icon: Users, sub: "" },
          { label: "Seats used", value: totals.used, icon: Check, sub: "" },
        ].map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="bg-white rounded-xl border border-slate-200/80 p-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{c.label}</p>
                <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{c.value.toLocaleString()}</p>
                {c.sub && <p className="text-[11px] text-slate-400 mt-0.5">{c.sub}</p>}
              </div>
              <span className="w-8 h-8 rounded-lg bg-slate-50 text-slate-400 flex items-center justify-center"><Icon size={15} /></span>
            </div>
          );
        })}
      </div>

      {err && <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700">{err}</div>}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[10px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/70 border-b border-slate-100">
              <th className="px-4 py-3">Account</th>
              <th className="px-3 py-3">Type</th>
              <th className="px-3 py-3">Admin</th>
              <th className="px-3 py-3">Plan</th>
              <th className="px-3 py-3 text-center">Seats</th>
              <th className="px-3 py-3 text-center">Used</th>
              <th className="px-3 py-3 text-center">Available</th>
              <th className="px-3 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-4"><div className="space-y-2.5"><div className="skln h-3 w-full rounded" /><div className="skln h-3 w-11/12 rounded" /><div className="skln h-3 w-4/5 rounded" /></div></td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={8} className="px-4 py-16 text-center text-slate-400">{rows.length === 0 ? "No accounts yet. A client account appears once its portal login exists; an enterprise account appears when a company signs up." : "No accounts match your search."}</td></tr>
            ) : filtered.map((o) => {
              const d = drafts[o.orgId] || { seats: o.seats, plan: o.plan };
              const dirty = d.seats !== o.seats || d.plan !== o.plan;
              const overCommitted = d.seats < o.used;
              return (
                <tr key={o.orgId} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/50">
                  <td className="px-4 py-3">
                    <button onClick={() => setDetailOrg({ orgId: o.orgId, name: o.name })} className="flex items-center gap-2.5 min-w-0 text-left group/o" title="View tracking details">
                      <span className={`w-8 h-8 rounded-lg flex items-center justify-center text-[12px] font-bold shrink-0 ${o.kind === "enterprise" ? "bg-violet-100 text-violet-700" : "bg-[#0a66c2]/10 text-[#0a66c2]"}`}>{(o.name || o.adminEmail || "?").charAt(0).toUpperCase()}</span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-slate-900 truncate group-hover/o:text-[#C94C1E]">{o.name || "—"}{o.archived && <span className="ml-1.5 text-[9px] font-bold uppercase tracking-wider text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded">archived</span>}</p>
                        <p className="text-[11px] text-slate-400 truncate">{o.domain || o.projectId}</p>
                      </div>
                    </button>
                  </td>
                  <td className="px-3 py-3">
                    <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded ${o.kind === "enterprise" ? "bg-violet-50 text-violet-700 border border-violet-200" : "bg-sky-50 text-sky-700 border border-sky-200"}`}>
                      {o.kind === "enterprise" ? "Enterprise" : "Client"}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-slate-600 truncate max-w-[220px]">{o.adminEmail || "—"}</td>
                  <td className="px-3 py-3">
                    <select value={d.plan} onChange={(e) => setDrafts((p) => ({ ...p, [o.orgId]: { ...d, plan: e.target.value } }))} className="px-2 py-1.5 text-[12.5px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] capitalize">
                      {(PLAN_OPTIONS.includes(d.plan) ? PLAN_OPTIONS : [d.plan, ...PLAN_OPTIONS]).map((p) => <option key={p} value={p} className="capitalize">{p}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <input type="number" min={0} max={1000} value={d.seats} onChange={(e) => setDrafts((p) => ({ ...p, [o.orgId]: { ...d, seats: Math.max(0, Number(e.target.value) || 0) } }))} className={`w-20 px-2 py-1.5 text-[13px] text-center bg-slate-50 border rounded-lg focus:outline-none tabular-nums ${overCommitted ? "border-amber-400 text-amber-700" : "border-slate-200 focus:border-[#C94C1E]"}`} />
                    {overCommitted && <p className="text-[10px] text-amber-600 mt-0.5">below {o.used} used</p>}
                  </td>
                  <td className="px-3 py-3 text-center tabular-nums text-slate-700">{o.used}</td>
                  <td className="px-3 py-3 text-center tabular-nums font-semibold text-slate-900">{Math.max(0, d.seats - o.used)}</td>
                  <td className="px-3 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {o.kind === "client" ? (
                        <button onClick={() => setDetailOrg({ orgId: o.orgId, name: o.name })} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"><History size={12} /> Details</button>
                      ) : (
                        <a href={`/companies?company=${encodeURIComponent(o.orgId)}`} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"><Users size={12} /> Members</a>
                      )}
                      <button onClick={() => save(o)} disabled={!dirty || savingId === o.orgId} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-40">
                        {savingId === o.orgId ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {toast && (
        <div className={`fixed bottom-6 right-6 z-[100] px-4 py-2.5 rounded-xl shadow-lg text-[13px] font-semibold ${toast.kind === "ok" ? "bg-slate-900 text-white" : "bg-red-600 text-white"}`}>{toast.msg}</div>
      )}

      {detailOrg && user?.email && (
        <OrgTrackingDrawer actorEmail={user.email} orgId={detailOrg.orgId} orgName={detailOrg.name} onClose={() => setDetailOrg(null)} />
      )}
    </div>
  );
}
