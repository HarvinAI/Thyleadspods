"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useCachedFetch } from "@/lib/use-cached-fetch";
import { Search, X, Loader2, RefreshCw, AlertTriangle, Download, Users, Database, SlidersHorizontal, Check, ChevronDown } from "lucide-react";

type MasterLead = {
  email: string;
  firstName: string;
  lastName: string;
  companyName: string;
  jobTitle: string;
  phone: string;
  status: string;
  campaigns: string[];
  createdAt: string;
};

type AvailableCampaign = {
  id: number;
  name: string;
  selected: boolean;
};

type MasterLeadsResponse = {
  leads: MasterLead[];
  campaigns: number;
  total: number;
  configured: boolean;
  reason?: string;
  availableCampaigns?: AvailableCampaign[];
  syncing?: boolean;
  lastSyncedAt?: number;
};

function escapeCsv(val: string) {
  const s = val ?? "";
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function MasterLeads({ projectId, clientName, actorEmail }: { projectId: string; clientName: string; actorEmail: string }) {
  const key = actorEmail ? `/api/master-leads?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}` : null;
  const { data, loading, error, refresh } = useCachedFetch<MasterLeadsResponse>(key);
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const leads = useMemo(() => data?.leads ?? [], [data]);
  const available = useMemo(() => data?.availableCampaigns ?? [], [data]);
  const syncing = !!data?.syncing;

  useEffect(() => {
    if (!syncing) return;
    const t = setTimeout(() => { void refresh(); }, 5000);
    return () => clearTimeout(t);
  }, [syncing, data, refresh]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [savingSel, setSavingSel] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelected(new Set(available.filter((c) => c.selected).map((c) => c.id)));
  }, [available]);

  useEffect(() => {
    if (!pickerOpen) return;
    function onDown(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [pickerOpen]);

  const serverSelected = useMemo(() => new Set(available.filter((c) => c.selected).map((c) => c.id)), [available]);
  const selectionDirty = useMemo(() => {
    if (selected.size !== serverSelected.size) return true;
    for (const id of selected) if (!serverSelected.has(id)) return true;
    return false;
  }, [selected, serverSelected]);

  function toggleCampaign(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function saveSelection() {
    if (!actorEmail || selected.size === 0) return;
    setSavingSel(true);
    try {
      await fetch(`/api/master-leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, actor: actorEmail, campaignIds: Array.from(selected) }),
      });
      setPickerOpen(false);
      await refresh();
    } finally {
      setSavingSel(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return leads;
    return leads.filter((l) =>
      [l.firstName, l.lastName, l.email, l.companyName, l.jobTitle, ...l.campaigns]
        .some((v) => (v || "").toLowerCase().includes(q))
    );
  }, [leads, search]);

  async function handleRefresh() {
    if (!key) return;
    setRefreshing(true);
    try {
      await fetch(`${key}&refresh=1`, { cache: "no-store" });
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }

  function exportCsv() {
    const headers = ["First Name", "Last Name", "Email", "Company Name", "Title", "Phone", "Status", "Campaigns"];
    const rows = filtered.map((l) => [
      l.firstName, l.lastName, l.email, l.companyName, l.jobTitle, l.phone, l.status, l.campaigns.join("; "),
    ]);
    const csv = [headers, ...rows].map((r) => r.map((c) => escapeCsv(String(c ?? ""))).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${clientName.replace(/\s+/g, "_")}_master_leads.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
            <Database size={18} className="text-[#8B2E3A]" /> Master Lead
          </h2>
          <p className="text-[12.5px] text-slate-500 mt-0.5">
            All leads fed into {clientName}&apos;s campaigns — current and past.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data?.configured && available.length > 0 && (
            <div className="relative" ref={pickerRef}>
              <button
                onClick={() => setPickerOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
              >
                <SlidersHorizontal size={14} /> Campaigns
                <span className="text-[11px] tabular-nums font-semibold px-1.5 py-0.5 rounded bg-[#FAEFF1] text-[#8B2E3A]">{selected.size}/{available.length}</span>
                <ChevronDown size={14} className={`text-slate-400 transition-transform ${pickerOpen ? "rotate-180" : ""}`} />
              </button>
              {pickerOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-lg z-20 overflow-hidden">
                  <div className="px-3 py-2.5 border-b border-slate-100">
                    <p className="text-[12.5px] font-semibold text-slate-700">Pull leads from</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Choose which of this client&apos;s campaigns feed the Master Lead list.</p>
                  </div>
                  <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-100 text-[11.5px]">
                    <button
                      onClick={() => setSelected(new Set(available.map((c) => c.id)))}
                      className="font-medium text-[#8B2E3A] hover:underline"
                    >
                      Select all
                    </button>
                    <button
                      onClick={() => setSelected(new Set())}
                      className="font-medium text-slate-500 hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="max-h-64 overflow-auto py-1">
                    {available.map((c) => {
                      const on = selected.has(c.id);
                      return (
                        <button
                          key={c.id}
                          onClick={() => toggleCampaign(c.id)}
                          className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-50 transition-colors"
                        >
                          <span className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center ${on ? "bg-[var(--select-fill)] border-[var(--select-border)]" : "border-slate-300 bg-white"}`}>
                            {on && <Check size={12} className="text-white" />}
                          </span>
                          <span className="text-[12.5px] text-slate-700 truncate" title={c.name}>{c.name}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="px-3 py-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">{selected.size === 0 ? "Pick at least one" : `${selected.size} selected`}</span>
                    <button
                      onClick={saveSelection}
                      disabled={savingSel || selected.size === 0 || !selectionDirty}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg disabled:opacity-50 transition-colors"
                    >
                      {savingSel ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Apply
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <button
            onClick={handleRefresh}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors"
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /> Refresh
          </button>
          <button
            onClick={exportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] font-medium text-white bg-[#8B2E3A] hover:bg-[#70232E] rounded-lg disabled:opacity-50 transition-colors"
          >
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, company, campaign…"
            className="w-full pl-9 pr-9 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8B2E3A]/30"
          />
          {search && (
            <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
              <X size={15} />
            </button>
          )}
        </div>
        <div className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-500">
          <Users size={14} className="text-slate-400" />
          <span className="font-semibold text-slate-700 tabular-nums">{filtered.length.toLocaleString()}</span>
          {search && <span>of {leads.length.toLocaleString()}</span>}
          <span>leads</span>
          {typeof data?.campaigns === "number" && data.campaigns > 0 && (
            <span className="text-slate-400">· {data.campaigns} campaign{data.campaigns === 1 ? "" : "s"}</span>
          )}
          {syncing && leads.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[#8B2E3A]"><Loader2 size={12} className="animate-spin" /> updating…</span>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm overflow-hidden">
        {loading && !data ? (
          <div className="flex items-center justify-center py-20 text-slate-400">
            <Loader2 size={22} className="animate-spin" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <AlertTriangle size={24} className="text-amber-500 mb-2" />
            <p className="text-sm text-slate-700 font-medium">Couldn&apos;t load leads</p>
            <p className="text-[12.5px] text-slate-500 mt-1">{error}</p>
          </div>
        ) : !data?.configured ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <Database size={24} className="text-slate-300 mb-2" />
            <p className="text-sm text-slate-700 font-medium">No campaigns linked yet</p>
            <p className="text-[12.5px] text-slate-500 mt-1 max-w-sm">
              {data?.reason === "no-key"
                ? "Lead source isn't configured on the server."
                : "Link this client's campaigns in Campaign Details to populate the Master Lead list."}
            </p>
          </div>
        ) : syncing && leads.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <Loader2 size={24} className="text-[#8B2E3A] mb-2 animate-spin" />
            <p className="text-sm text-slate-700 font-medium">Building lead list…</p>
            <p className="text-[12.5px] text-slate-500 mt-1 max-w-sm">
              Pulling leads from all of {clientName}&apos;s campaigns. The first sync can take a minute — this page updates automatically.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
            <Users size={24} className="text-slate-300 mb-2" />
            <p className="text-sm text-slate-700 font-medium">{leads.length === 0 ? "No leads found" : "No matches"}</p>
            <p className="text-[12.5px] text-slate-500 mt-1">
              {leads.length === 0 ? "No leads have been added to this client's campaigns yet." : "Try a different search."}
            </p>
          </div>
        ) : (
          <div className="overflow-auto max-h-[72vh]">
            <table className="w-full text-[13px] [&_th]:border-r [&_td]:border-r [&_th]:border-slate-200 [&_td]:border-slate-200 [&_th:last-child]:border-r-0 [&_td:last-child]:border-r-0">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 text-left">First Name</th>
                  <th className="px-4 py-3 text-left">Last Name</th>
                  <th className="px-4 py-3 text-left">Email</th>
                  <th className="px-4 py-3 text-left">Company</th>
                  <th className="px-4 py-3 text-left">Title</th>
                  <th className="px-4 py-3 text-left">Campaign</th>
                  <th className="px-4 py-3 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((l) => (
                  <tr key={l.email} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-2.5 text-slate-800 whitespace-nowrap">{l.firstName || "—"}</td>
                    <td className="px-4 py-2.5 text-slate-800 whitespace-nowrap">{l.lastName || "—"}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <a href={`mailto:${l.email}`} className="text-[#8B2E3A] hover:text-[#3D151A]">{l.email}</a>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">{l.companyName || "—"}</td>
                    <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap max-w-[200px] truncate" title={l.jobTitle}>{l.jobTitle || "—"}</td>
                    <td className="px-4 py-2.5 text-slate-600">
                      <div className="flex flex-wrap gap-1 max-w-[260px]">
                        {l.campaigns.map((c) => (
                          <span key={c} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] truncate max-w-[180px]" title={c}>{c}</span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {l.status ? (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 capitalize">{l.status.toLowerCase().replace(/_/g, " ")}</span>
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
