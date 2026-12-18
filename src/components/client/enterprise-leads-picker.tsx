"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Search, X } from "lucide-react";
import { PickerOverlay, type LeadInput } from "@/components/client/campaign-wizard-ui";

type Row = {
  id: string; projectId: string; name: string; email: string; title: string; accountName: string; accountDomain: string;
  industry: string; country: string; location: string; linkedin: string; phone: string; status: string; inCampaign: boolean;
};
type Opt = { value: string; label?: string; count: number };
type Resp = {
  items: Row[]; filteredTotal: number; page: number; pages: number;
  options: { account: Opt[]; industry: Opt[]; status: Opt[] };
  error?: string;
};

const PER = 25;
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((e || "").trim());

function toLead(r: Row): LeadInput {
  const parts = (r.name || "").trim().split(/\s+/);
  const first = parts.shift() || "";
  return {
    email: r.email.trim().toLowerCase(),
    first_name: first,
    last_name: parts.join(" "),
    company_name: r.accountName || "",
    job_title: r.title || "",
    phone_number: r.phone || undefined,
    website: r.accountDomain || undefined,
    linkedin_url: r.linkedin || undefined,
  };
}

export function EnterpriseLeadsPicker({ projectId, actorEmail, selectedKeys, pending, onPending, onCancel, onAdd }: {
  projectId: string; actorEmail: string; selectedKeys: string[]; pending: LeadInput[];
  onPending: (rows: LeadInput[]) => void; onCancel: () => void; onAdd: () => void;
}) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [account, setAccount] = useState("");
  const [industry, setIndustry] = useState("");
  const [status, setStatus] = useState("");
  const [onlyEmail, setOnlyEmail] = useState(true);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [bulk, setBulk] = useState(false);

  const params = useCallback((extra: Record<string, string>) => {
    const p = new URLSearchParams({ actor: actorEmail, project: projectId, owner: "all", tab: "all", ...extra });
    if (query) p.set("q", query);
    if (account) p.set("account", account);
    if (industry) p.set("industry", industry);
    if (status) p.set("status", status);
    if (onlyEmail) p.set("hasEmail", "1");
    return p;
  }, [actorEmail, projectId, query, account, industry, status, onlyEmail]);

  useEffect(() => {
    let off = false;
    setLoading(true);
    fetch(`/api/sdr/leads?${params({ page: String(page), per: String(PER) })}`, { cache: "no-store" })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as Resp;
        if (off) return;
        if (!r.ok) { setError(j.error || "Couldn't load your leads"); setData(null); return; }
        setError(""); setData(j);
      })
      .catch(() => { if (!off) setError("Network error — check your connection"); })
      .finally(() => { if (!off) setLoading(false); });
    return () => { off = true; };
  }, [params, page]);

  const already = useMemo(() => new Set(selectedKeys.map((k) => k.toLowerCase())), [selectedKeys]);
  const picked = useMemo(() => new Set(pending.map((l) => l.email.toLowerCase())), [pending]);
  const rows = data?.items || [];
  const selectable = rows.filter((r) => validEmail(r.email));
  const pageAllOn = selectable.length > 0 && selectable.every((r) => picked.has(r.email.trim().toLowerCase()));

  function toggle(r: Row) {
    const e = r.email.trim().toLowerCase();
    if (picked.has(e)) onPending(pending.filter((l) => l.email.toLowerCase() !== e));
    else onPending([...pending, toLead(r)]);
  }

  function togglePage() {
    if (pageAllOn) {
      const drop = new Set(selectable.map((r) => r.email.trim().toLowerCase()));
      onPending(pending.filter((l) => !drop.has(l.email.toLowerCase())));
    } else {
      const add = selectable.filter((r) => !picked.has(r.email.trim().toLowerCase())).map(toLead);
      onPending([...pending, ...add]);
    }
  }

  async function selectAllMatching() {
    setBulk(true);
    try {
      const r = await fetch(`/api/sdr/leads?${params({ all: "1", hasEmail: "1" })}`, { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as Resp;
      if (!r.ok) { setError(j.error || "Couldn't select all matching leads"); return; }
      const seen = new Set(picked);
      const add: LeadInput[] = [];
      for (const row of j.items || []) {
        const e = row.email.trim().toLowerCase();
        if (!validEmail(e) || seen.has(e)) continue;
        seen.add(e);
        add.push(toLead(row));
      }
      onPending([...pending, ...add]);
    } finally {
      setBulk(false);
    }
  }

  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };
  const total = data?.filteredTotal || 0;
  const selCls = "h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-[12.5px] text-slate-700 focus:outline-none focus:border-[#8B2E3A] max-w-[180px]";

  return (
    <PickerOverlay
      title="Select leads from your Accounts & Leads"
      subtitle="Leads already in this workspace's database. Only leads with a valid email can receive an email campaign."
      count={pending.length}
      onCancel={onCancel}
      onAdd={onAdd}
    >
      <div className="h-full flex flex-col">
        <div className="px-6 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2">
          <form onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); setPage(1); }} className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, title, account…"
              className="w-72 h-9 pl-8 pr-8 rounded-lg border border-slate-200 text-[12.5px] focus:outline-none focus:border-[#8B2E3A]" />
            {query && <button type="button" onClick={() => { setQ(""); setQuery(""); setPage(1); }} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700" aria-label="Clear search"><X size={13} /></button>}
          </form>
          <select value={account} onChange={(e) => reset(setAccount)(e.target.value)} className={selCls}>
            <option value="">All accounts</option>
            {(data?.options.account || []).map((o) => <option key={o.value} value={o.value}>{o.label || o.value} ({o.count})</option>)}
          </select>
          <select value={industry} onChange={(e) => reset(setIndustry)(e.target.value)} className={selCls}>
            <option value="">All industries</option>
            {(data?.options.industry || []).filter((o) => o.value).map((o) => <option key={o.value} value={o.value.toLowerCase()}>{o.value} ({o.count})</option>)}
          </select>
          <select value={status} onChange={(e) => reset(setStatus)(e.target.value)} className={selCls}>
            <option value="">Any status</option>
            {(data?.options.status || []).map((o) => <option key={o.value} value={o.value}>{o.value} ({o.count})</option>)}
          </select>
          <label className="inline-flex items-center gap-2 h-9 px-2.5 rounded-lg border border-slate-200 text-[12.5px] text-slate-700 cursor-pointer select-none">
            <input type="checkbox" checked={onlyEmail} onChange={(e) => reset(setOnlyEmail)(e.target.checked)} className="accent-[var(--select)]" />
            Has email
          </label>
          <span className="ml-auto text-[12px] text-slate-500 tabular-nums">{loading ? "Loading…" : `${total.toLocaleString()} matching`}</span>
        </div>

        <div className="px-6 py-2 border-b border-slate-100 flex flex-wrap items-center gap-3 bg-slate-50/60 text-[12.5px]">
          <span className="text-slate-700"><b className="tabular-nums">{pending.length.toLocaleString()}</b> selected · all with a valid email</span>
          {total > 0 && (
            <button type="button" onClick={() => void selectAllMatching()} disabled={bulk}
              className="inline-flex items-center gap-1.5 font-semibold text-[#8B2E3A] hover:underline disabled:opacity-50">
              {bulk && <Loader2 size={12} className="animate-spin" />} Select all {total.toLocaleString()} matching
            </button>
          )}
          {pending.length > 0 && <button type="button" onClick={() => onPending([])} className="font-semibold text-slate-500 hover:text-rose-600">Clear selection</button>}
          {!onlyEmail && <span className="text-slate-400">Leads without an email are shown but can&apos;t be selected.</span>}
        </div>

        <div className="flex-1 min-h-0 overflow-auto">
          {error ? (
            <p className="m-6 p-3 rounded-lg bg-rose-50 text-rose-700 text-[13px]">{error}</p>
          ) : !loading && rows.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-[14px] font-semibold text-slate-700">No leads match</p>
              <p className="text-[12.5px] text-slate-500 mt-1">{query || account || industry || status ? "Try clearing a filter." : "Import leads on the Leads page, then come back to add them to this campaign."}</p>
            </div>
          ) : (
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0 bg-white text-[10.5px] font-bold uppercase tracking-wider text-slate-500 z-10 border-b border-slate-100"><tr>
                <th className="w-10 px-4 py-2.5"><input type="checkbox" checked={pageAllOn} onChange={togglePage} disabled={!selectable.length} className="accent-[var(--select)]" title="Select this page" /></th>
                <th className="text-left px-3 py-2.5">Name</th>
                <th className="text-left px-3 py-2.5">Title</th>
                <th className="text-left px-3 py-2.5">Account</th>
                <th className="text-left px-3 py-2.5">Email</th>
                <th className="text-left px-3 py-2.5">Industry</th>
                <th className="text-left px-3 py-2.5">Status</th>
              </tr></thead>
              <tbody>
                {loading && !rows.length ? Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i}><td colSpan={7} className="px-4 py-2"><div className="skln h-6 rounded" /></td></tr>
                )) : rows.map((r) => {
                  const e = r.email.trim().toLowerCase();
                  const ok = validEmail(e);
                  const on = picked.has(e);
                  const inCampaign = already.has(e);
                  return (
                    <tr key={r.id} onClick={() => ok && toggle(r)} className={`border-t border-slate-50 ${ok ? "cursor-pointer hover:bg-slate-50" : "opacity-55"} ${on ? "bg-[var(--select-soft)]" : ""}`}>
                      <td className="px-4 py-2" onClick={(ev) => ev.stopPropagation()}>
                        <input type="checkbox" checked={on} disabled={!ok} onChange={() => toggle(r)} className="accent-[var(--select)]" />
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-800">
                        {r.name || "—"}
                        {inCampaign && <span className="ml-2 text-[9.5px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">selected</span>}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{r.title || "—"}</td>
                      <td className="px-3 py-2 text-slate-600">{r.accountName || r.accountDomain || "—"}</td>
                      <td className="px-3 py-2">{ok ? <span className="text-[#8B2E3A]">{r.email}</span> : <span className="text-slate-400">No email</span>}</td>
                      <td className="px-3 py-2 text-slate-500">{r.industry || "—"}</td>
                      <td className="px-3 py-2 text-slate-500">{r.status || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {data && data.pages > 1 && (
          <div className="px-6 py-2.5 border-t border-slate-100 flex items-center justify-between text-[12.5px] text-slate-600">
            <span>Page {data.page} of {data.pages}</span>
            <div className="flex items-center gap-1.5">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="w-8 h-8 grid place-items-center rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Previous page"><ChevronLeft size={14} /></button>
              <button type="button" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)} className="w-8 h-8 grid place-items-center rounded-lg border border-slate-200 disabled:opacity-40" aria-label="Next page"><ChevronRight size={14} /></button>
            </div>
          </div>
        )}
      </div>
    </PickerOverlay>
  );
}
