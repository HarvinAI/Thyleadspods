"use client";

import { chargedCsv, useCreditExport } from "@/components/enterprise/data-building/export-gate";
import SelectBox from "@/components/enterprise/select-box";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, Download, Eye, Filter, Info, Loader2, Pencil, Search, Trash2, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { SelectPill, cx } from "@/components/enterprise/head/kit";
import EditWatchlistModal from "./edit-watchlist-modal";
import EnrichPeopleModal, { type PeopleRequest } from "./enrich-people-modal";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { TableLoading } from "@/components/enterprise/table-loading";
import {
  Checkbox, FitPill, Kebab, Logo, Pager, Popover, SortHead, WlTitle, csvText, fmtDate, readError, readSession, selKey, useToast, writeSession,
} from "./ui";

type Row = {
  ref: string; projectId: string; domain: string; company: string; industry: string; country: string;
  employees: string; employeesNum: number; leads: number; fit: number; status: "In Progress" | "Not Started"; addedAt: string | null;
  fields?: Record<string, string | number>;
};
type Meta = { id: string; name: string; description: string; starred: boolean; count: number; mine: boolean; listType?: "accounts" | "people" };

const accountHref = (r: Row, id: string) => `/accounts/${encodeURIComponent(r.domain)}?${r.projectId ? `p=${encodeURIComponent(r.projectId)}` : `db=1&name=${encodeURIComponent(r.company)}`}&from=${encodeURIComponent(`/watchlists/${id}`)}`;

const ALL_C = "All countries";
const ALL_I = "All industries";

export default function WatchlistAccounts({ id }: { id: string }) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [demo, setDemo] = useState(false);
  const [facets, setFacets] = useState<{ countries: string[]; industries: string[] }>({ countries: [], industries: [] });
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState("");
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  const [country, setCountry] = useState(ALL_C);
  const [industry, setIndustry] = useState(ALL_I);
  const [minFit, setMinFit] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState("fit");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(readSession<string[]>(selKey(id), [])));
  const [editingDesc, setEditingDesc] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [finding, setFinding] = useState(false);
  const [toastNode, toast] = useToast();
  const creditExport = useCreditExport(actor, toast);

  useEffect(() => { const t = window.setTimeout(() => { setQDebounced(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);

  const query = useCallback((extra: string) => {
    const p = new URLSearchParams({ actor, q: qDebounced, sort, dir });
    if (country !== ALL_C) p.set("country", country);
    if (industry !== ALL_I) p.set("industry", industry);
    if (minFit) p.set("minFit", String(minFit));
    return `/api/sdr/watchlists/${encodeURIComponent(id)}?${p.toString()}${extra}`;
  }, [actor, id, qDebounced, sort, dir, country, industry, minFit]);

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const r = await fetch(query(`&page=${page}&limit=${limit}`), { cache: "no-store" });
      if (r.status === 404 || r.status === 403) { setNotFound(await readError(r, "Watchlist not found")); return; }
      if (!r.ok) throw new Error(await readError(r, "Couldn't load this watchlist. Try again."));
      const j = await r.json();
      if (j.watchlist?.listType === "people") { router.replace(`/watchlists/${encodeURIComponent(id)}?type=people`); return; }
      setMeta(j.watchlist);
      setRows(j.rows || []);
      setTotal(Number(j.total) || 0);
      setDemo(!!j.demo);
      setFacets(j.facets || { countries: [], industries: [] });
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't load this watchlist. Try again.");
    } finally {
      setLoading(false);
    }
  }, [actor, query, page, limit, toast, router, id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { writeSession(selKey(id), Array.from(selected)); }, [id, selected]);

  async function patch(body: Record<string, unknown>, okText: string): Promise<boolean> {
    const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
    if (!r.ok) { toast(false, await readError(r, "Couldn't save your changes. Try again.")); return false; }
    if (okText) toast(true, okText);
    return true;
  }

  async function toggleStar() {
    if (!meta) return;
    const next = !meta.starred;
    setMeta({ ...meta, starred: next });
    if (!(await patch({ starred: next }, ""))) setMeta((m) => (m ? { ...m, starred: !next } : m));
  }

  async function saveDesc() {
    if (editingDesc === null || !meta) return;
    const next = editingDesc.trim();
    if (await patch({ description: next }, "Description saved.")) { setMeta({ ...meta, description: next }); setEditingDesc(null); }
  }

  async function removeRow(row: Row) {
    if (await patch({ remove: [row.ref] }, `Removed ${row.company} from the watchlist.`)) {
      setSelected((s) => { const n = new Set(s); n.delete(row.ref); return n; });
      if (rows.length === 1 && page > 1) setPage(page - 1); else void load();
    }
  }

  async function fetchAll(): Promise<Row[]> {
    const r = await fetch(query("&all=1"), { cache: "no-store" });
    if (!r.ok) throw new Error(await readError(r, "Couldn't load accounts. Try again."));
    const j = await r.json();
    return j.rows || [];
  }

  async function selectAllMatching() {
    try {
      const all = await fetchAll();
      setSelected(new Set(all.map((r) => r.ref)));
      toast(true, `Selected ${all.length} account${all.length === 1 ? "" : "s"}`);
    } catch (e) { toast(false, e instanceof Error ? e.message : "Couldn't select accounts. Try again."); }
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const r0 = await fetch(query("&all=1"), { cache: "no-store" });
      if (!r0.ok) throw new Error(await readError(r0, "Couldn't load accounts. Try again."));
      const j = await r0.json();
      const columns: Array<{ key: string; label: string }> = j.columns || [];
      let all: Row[] = j.rows || [];
      if (selected.size > 0) all = all.filter((r) => selected.has(r.ref));
      if (all.length === 0) { toast(false, "There are no accounts to export."); return; }
      const head = ["Account", "Domain", "Industry", "Country", "Employees", "Total leads", "Fit score", "Date added", ...columns.map((c) => c.label)];
      const csv = (list: Row[]) => csvText(head, list.map((r) => [r.company, r.domain, r.industry, r.country, r.employees, r.leads, r.fit, fmtDate(r.addedAt), ...columns.map((c) => r.fields?.[c.key] ?? "")]));
      await creditExport.run((partial, confirmed) => chargedCsv(all, { actor, source: `Watchlist: ${meta?.name || ""}`, partial, confirmed, company: (r) => ({ domain: r.domain, name: r.company }), csv }), `${(meta?.name || "watchlist").replace(/[^\w-]+/g, "_")}-accounts.csv`);
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't export. Try again.");
    } finally {
      setExporting(false);
    }
  }

  async function findPeople(req: PeopleRequest) {
    setFinding(true);
    try {
      let all = await fetchAll();
      if (selected.size > 0) all = all.filter((r) => selected.has(r.ref));
      if (all.length === 0) throw new Error("This watchlist has no accounts to search.");
      const r = await fetch("/api/data-building/builds", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor, action: "findPeople", name: meta?.name || "", lead: req, items: all.map((x) => ({ domain: x.domain, name: x.company })) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't start the people search. Try again.");
      setPeopleOpen(false);
      router.push(`/data-building/lists?list=${encodeURIComponent(j.id)}`);
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't start the people search. Try again.");
    } finally {
      setFinding(false);
    }
  }

  function sortBy(key: string) {
    if (sort === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSort(key); setDir(["name", "domain", "industry", "country"].includes(key) ? "asc" : "desc"); }
    setPage(1);
  }

  const pageRefs = rows.map((r) => r.ref);
  function toggleOne(ref: string) {
    setSelected((s) => { const n = new Set(s); if (n.has(ref)) n.delete(ref); else n.add(ref); return n; });
  }

  function continueToIcp() {
    writeSession(selKey(id), Array.from(selected));
    router.push(`/watchlists/${encodeURIComponent(id)}?step=icp`);
  }

  if (notFound) {
    return (
      <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex justify-end mb-3 empty:hidden"><HeadCorner /></div>
        <Link href="/watchlists" className="inline-flex items-center gap-2 text-[14px] text-slate-600 hover:text-slate-900 mb-6"><ArrowLeft size={16} />Back to watchlists</Link>
        <div className="bg-white rounded-2xl border border-slate-200 py-16 text-center">
          <p className="text-[15px] font-semibold text-slate-800">{notFound}</p>
          <p className="text-[13px] text-slate-500 mt-1">It may have been deleted, or it isn’t shared with you.</p>
        </div>
      </div>
    );
  }

  const filterCount = minFit ? 1 : 0;
  const th = "px-3 py-3.5 text-left text-[12.5px] font-semibold text-slate-500 whitespace-nowrap";
  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex justify-end mb-3 empty:hidden"><HeadCorner /></div>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 mb-6">
        <div className="min-w-0 flex-1">
          <Link href="/watchlists" className="inline-flex items-center gap-2 text-[14px] text-slate-600 hover:text-slate-900 mb-3"><ArrowLeft size={16} />Back to watchlists</Link>
          {meta ? (
            <>
              <WlTitle name={meta.name} count={meta.count} starred={meta.starred} onStar={() => void toggleStar()} />
              {editingDesc !== null ? (
                <form onSubmit={(e) => { e.preventDefault(); void saveDesc(); }} className="flex flex-wrap items-center gap-2 mt-2 max-w-2xl">
                  <input autoFocus value={editingDesc} onChange={(e) => setEditingDesc(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setEditingDesc(null); }} maxLength={400}
                    placeholder="Describe this watchlist" className="flex-1 min-w-[240px] h-9 px-3 rounded-lg border border-[#8B2E3A] text-[14px] focus:outline-none" />
                  <button type="submit" className="h-9 px-3 rounded-lg bg-[#8B2E3A] text-white text-[12.5px] font-semibold">Save</button>
                  <button type="button" onClick={() => setEditingDesc(null)} className="h-9 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-600">Cancel</button>
                </form>
              ) : (
                <p className="flex items-center gap-2 mt-1.5 text-[15px] text-slate-500 min-w-0">
                  <span className="min-w-0 break-words">{meta.description || "Add a description"}</span>
                  <button type="button" aria-label="Edit description" onClick={() => setEditingDesc(meta.description)} className="w-7 h-7 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 shrink-0"><Pencil size={14} /></button>
                </p>
              )}
            </>
          ) : <div className="h-16 grid items-center"><Loader2 size={18} className="animate-spin text-slate-400" /></div>}
        </div>
        <div className="flex items-start gap-3 flex-wrap">
          <button type="button" onClick={() => (demo ? toast(false, "This is a sample watchlist. Create your own with New watchlist to edit it.") : setEditOpen(true))}
            className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[14px] font-semibold text-slate-700 hover:bg-slate-50">
            <Pencil size={15} />Edit watchlist
          </button>
          {DATA_BUILDING_ONLY ? (
            <button type="button" disabled={!meta || meta.count === 0} onClick={() => (demo ? toast(false, "This is a sample watchlist. Create your own with New watchlist to find people.") : setPeopleOpen(true))}
              className="inline-flex items-center gap-2 h-11 pl-5 pr-4 rounded-xl bg-[#8B2E3A] text-white text-[15px] font-semibold hover:bg-[#70232E] shadow-sm disabled:opacity-50">
              <Users size={17} />Enrich people{selected.size > 0 ? ` (${selected.size})` : ""}<ChevronRight size={18} />
            </button>
          ) : (
          <div className="flex flex-col items-end">
            <button type="button" disabled={!meta || meta.count === 0} onClick={continueToIcp}
              className="inline-flex items-center gap-1.5 h-11 pl-5 pr-4 rounded-xl bg-[#8B2E3A] text-white text-[15px] font-semibold hover:bg-[#70232E] shadow-sm disabled:opacity-50">
              Continue to Target Profile Setup<ChevronRight size={18} />
            </button>
            <span className="text-[12px] text-slate-600 mt-1.5">{selected.size > 0 ? `${selected.size} selected for Target Profile setup` : "select accounts for Target Profile setup"}</span>
          </div>
          )}
        </div>
      </div>

      {demo && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[13px] text-amber-800">This is a sample watchlist. Create your own with New watchlist to work with your real accounts.</div>}

      <div className="flex flex-wrap items-center gap-3 mb-3">
        <label className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[240px]">
          <Search size={16} className="text-slate-400 shrink-0" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by account, domain or industry" className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none" />
        </label>
        <div className="relative">
          <button type="button" onClick={() => setFiltersOpen((o) => !o)} className={cx("inline-flex items-center gap-2 h-11 px-4 rounded-xl border bg-white text-[13.5px] font-semibold", filterCount ? "border-[#8B2E3A] text-[#8B2E3A]" : "border-slate-200 text-slate-700 hover:bg-slate-50")}>
            <Filter size={15} />Filters{filterCount ? ` (${filterCount})` : ""}
          </button>
          <Popover open={filtersOpen} onClose={() => setFiltersOpen(false)} className="right-0 w-72 p-4">
            <p className="text-[12px] font-semibold text-slate-500 uppercase tracking-wide mb-2">Minimum fit score</p>
            <div className="flex flex-wrap gap-2 mb-4">
              {[0, 60, 70, 80, 90].map((v) => (
                <button key={v} type="button" onClick={() => { setMinFit(v); setPage(1); }} className={cx("h-8 px-3 rounded-lg border text-[12.5px] font-medium", minFit === v ? "border-[var(--select-border)] bg-[var(--select-soft)] text-[var(--select)]" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>{v ? `${v}+` : "Any"}</button>
              ))}
            </div>
            <button type="button" onClick={() => { setMinFit(0); setCountry(ALL_C); setIndustry(ALL_I); setPage(1); }} className="text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">Reset all filters</button>
          </Popover>
        </div>
        <SelectPill options={[ALL_C, ...facets.countries]} value={country} onChange={(v) => { setCountry(v); setPage(1); }} width={180} />
        <SelectPill options={[ALL_I, ...facets.industries]} value={industry} onChange={(v) => { setIndustry(v); setPage(1); }} width={180} />
        <button type="button" disabled={exporting} onClick={() => void exportCsv()} className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
          {exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}Export
        </button>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px] min-w-[1080px]">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="pl-5 pr-2 py-3.5 w-10"><SelectBox noun="accounts" rows={rows} total={total} load={() => fetchAll()} isPicked={(r) => selected.has(r.ref)} count={selected.size}
                    onPick={(list, replace) => setSelected((m) => { const n = new Set(replace ? [] : m); for (const r of list) n.add(r.ref); return n; })} onClear={() => setSelected(new Set())} /></th>
                <th className={th}><SortHead label="Account" active={sort === "name"} dir={dir} onClick={() => sortBy("name")} /></th>
                <th className={th}><SortHead label="Domain" active={sort === "domain"} dir={dir} onClick={() => sortBy("domain")} /></th>
                <th className={th}><SortHead label="Industry" active={sort === "industry"} dir={dir} onClick={() => sortBy("industry")} /></th>
                <th className={th}><SortHead label="Country" active={sort === "country"} dir={dir} onClick={() => sortBy("country")} /></th>
                <th className={th}><SortHead label="Employees" active={sort === "employees"} dir={dir} onClick={() => sortBy("employees")} /></th>
                <th className={th}><SortHead label="Total leads" active={sort === "leads"} dir={dir} onClick={() => sortBy("leads")} /></th>
                <th className={th}>
                  <span className="inline-flex items-center gap-1.5">
                    <SortHead label={<span className="inline-flex items-center gap-1">Fit score<span title="How closely the account matches your Target Profile, from 0 to 100"><Info size={13} className="text-slate-400" /></span></span>} active={sort === "fit"} dir={dir} onClick={() => sortBy("fit")} />
                  </span>
                </th>
                <th className={th}><SortHead label="Date added" active={sort === "added"} dir={dir} onClick={() => sortBy("added")} /></th>
                <th className="pr-4 py-3.5 w-12 text-right">
                  <Kebab items={[
                    { label: `Select all ${total} matching`, onClick: () => void selectAllMatching() },
                    { label: "Clear selection", onClick: () => setSelected(new Set()) },
                    { label: selected.size ? `Export ${selected.size} selected` : "Export all", icon: Download, onClick: () => void exportCsv() },
                  ]} />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr><td colSpan={10} className="p-0"><TableLoading rows={7} label="Loading accounts" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={10} className="py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-800">{meta?.count ? "No accounts match these filters" : "This watchlist has no accounts yet"}</p>
                  <p className="text-[13px] text-slate-500 mt-1">{meta?.count ? "Try clearing the search or filters." : "Use Edit watchlist to add accounts."}</p>
                </td></tr>
              ) : rows.map((r) => {
                const on = selected.has(r.ref);
                return (
                  <tr key={r.ref} className={cx("hover:bg-slate-50/70", on && "bg-[#FAEFF1]/50")}>
                    <td className="pl-5 pr-2 py-3"><Checkbox checked={on} onChange={() => toggleOne(r.ref)} label={`Select ${r.company}`} /></td>
                    <td className="px-3 py-3">
                      <Link href={accountHref(r, id)} className="inline-flex items-center gap-3 min-w-0 max-w-[260px] group">
                        <Logo domain={r.domain} name={r.company} size={32} rounded="rounded-lg" />
                        <span className="font-semibold text-slate-900 truncate group-hover:text-[#8B2E3A]">{r.company}</span>
                        {!r.projectId && <span title="Saved from the Harvin AI extension" className="shrink-0 h-5 px-1.5 rounded-md bg-violet-50 text-violet-600 text-[10.5px] font-semibold leading-5">Extension</span>}
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{r.domain}</td>
                    <td className="px-3 py-3 text-slate-600 max-w-[180px] truncate">{r.industry || "—"}</td>
                    <td className="px-3 py-3 text-slate-600 max-w-[170px] truncate">{r.country || "—"}</td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{r.employeesNum ? r.employeesNum.toLocaleString("en-US") : r.employees || "—"}</td>
                    <td className="px-3 py-3 text-slate-600 tabular-nums">{r.leads}</td>
                    <td className="px-3 py-3"><FitPill value={r.fit} /></td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{fmtDate(r.addedAt)}</td>
                    <td className="pr-4 py-3 text-right">
                      <Kebab items={[
                        { label: "View account", icon: Eye, href: accountHref(r, id) },
                        { label: "Remove from watchlist", icon: Trash2, danger: true, confirm: `Remove ${r.company} from this watchlist?`, onClick: () => void removeRow(r) },
                      ]} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100">
          <Pager page={page} total={total} limit={limit} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} noun="accounts"
            summaryLeft={selected.size > 0 ? <button type="button" onClick={() => setSelected(new Set())} className="font-semibold text-slate-700 hover:text-[#8B2E3A]">{selected.size} selected · Clear</button> : undefined} />
        </div>
      </section>

      {editOpen && meta && (
        <EditWatchlistModal actor={actor} id={id} name={meta.name} onClose={() => setEditOpen(false)}
          onSaved={(count) => { setEditOpen(false); setMeta({ ...meta, count }); toast(true, "Watchlist updated."); void load(); }} />
      )}
      {peopleOpen && meta && (
        <EnrichPeopleModal actor={actor} count={selected.size || meta.count} selectedOnly={selected.size > 0} busy={finding}
          onClose={() => setPeopleOpen(false)} onSubmit={(req) => void findPeople(req)} />
      )}
      {toastNode}
      {creditExport.modal}
    </div>
  );
}
