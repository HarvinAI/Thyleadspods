"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Download, Loader2, Mail, Pencil, Phone, Search, Trash2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, SelectPill } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Kebab, LinkedInGlyph, Pager, SortHead, WlTitle, downloadCsv, fmtDate, readError, useToast } from "./ui";
import { TableLoading } from "@/components/enterprise/table-loading";

type Person = {
  ref: string; name: string; headline: string; title: string; company: string; companyDomain: string; location: string;
  linkedin: string; email: string; phone: string; photo: string; addedAt: string | null;
};
type Meta = { id: string; name: string; description: string; starred: boolean; count: number };

const ALL = "All companies";

export default function WatchlistPeople({ id }: { id: string }) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const [meta, setMeta] = useState<Meta | null>(null);
  const [rows, setRows] = useState<Person[]>([]);
  const [total, setTotal] = useState(0);
  const [companies, setCompanies] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState("");
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  const [company, setCompany] = useState(ALL);
  const [sort, setSort] = useState("added");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [editingDesc, setEditingDesc] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [toastNode, toast] = useToast();

  useEffect(() => { const t = window.setTimeout(() => { setQDebounced(q); setPage(1); }, 250); return () => window.clearTimeout(t); }, [q]);

  const query = useCallback((extra: string) => {
    const p = new URLSearchParams({ actor, q: qDebounced, sort, dir });
    if (company !== ALL) p.set("company", company);
    return `/api/sdr/watchlists/${encodeURIComponent(id)}?${p.toString()}${extra}`;
  }, [actor, id, qDebounced, sort, dir, company]);

  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const r = await fetch(query(`&page=${page}&limit=${limit}`), { cache: "no-store" });
      if (r.status === 404 || r.status === 403) { setNotFound(await readError(r, "Watchlist not found")); return; }
      if (!r.ok) throw new Error(await readError(r, "Couldn't load this watchlist. Try again."));
      const j = await r.json();
      setMeta(j.watchlist);
      setRows(j.rows || []);
      setTotal(Number(j.total) || 0);
      setCompanies(j.facets?.companies || []);
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't load this watchlist. Try again.");
    } finally {
      setLoading(false);
    }
  }, [actor, query, page, limit, toast]);

  useEffect(() => { void load(); }, [load]);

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

  async function removeRow(p: Person) {
    if (await patch({ remove: [p.ref] }, `Removed ${p.name} from the watchlist.`)) {
      if (rows.length === 1 && page > 1) setPage(page - 1); else void load();
    }
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const r = await fetch(query("&all=1"), { cache: "no-store" });
      if (!r.ok) throw new Error(await readError(r, "Couldn't load people. Try again."));
      const all: Person[] = (await r.json()).rows || [];
      downloadCsv(`${(meta?.name || "watchlist").replace(/[^\w-]+/g, "_")}-people.csv`,
        ["Name", "Title", "Headline", "Company", "Company domain", "Location", "Email", "Phone", "LinkedIn", "Date added"],
        all.map((p) => [p.name, p.title, p.headline, p.company, p.companyDomain, p.location, p.email, p.phone, p.linkedin, fmtDate(p.addedAt)]));
      toast(true, `Exported ${all.length} ${all.length === 1 ? "person" : "people"}`);
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't export. Try again.");
    } finally {
      setExporting(false);
    }
  }

  function sortBy(key: string) {
    if (sort === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSort(key); setDir(key === "added" ? "desc" : "asc"); }
    setPage(1);
  }

  const back = <Link href="/watchlists?type=people" className="inline-flex items-center gap-2 text-[14px] text-slate-600 hover:text-slate-900 mb-3"><ArrowLeft size={16} />Back to watchlists</Link>;

  if (notFound) {
    return (
      <div className="px-8 pt-2 pb-10 max-w-[1680px]">
        <div className="flex justify-end mb-3 empty:hidden"><HeadCorner /></div>
        {back}
        <div className="bg-white rounded-2xl border border-slate-200 py-16 text-center mt-3">
          <p className="text-[15px] font-semibold text-slate-800">{notFound}</p>
          <p className="text-[13px] text-slate-500 mt-1">It may have been deleted, or it isn’t shared with you.</p>
        </div>
      </div>
    );
  }

  const th = "px-3 py-3.5 text-left text-[12.5px] font-semibold text-slate-500 whitespace-nowrap";
  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="flex justify-end mb-3 empty:hidden"><HeadCorner /></div>
      <div className="mb-6 min-w-0">
        {back}
        {meta ? (
          <>
            <WlTitle name={meta.name} count={meta.count} starred={meta.starred} onStar={() => void toggleStar()} noun={["person", "people"]} />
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

      <div className="flex flex-wrap items-center gap-3 mb-3">
        <label className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 bg-white flex-1 min-w-[240px]">
          <Search size={16} className="text-slate-400 shrink-0" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, title, company or location" className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none" />
        </label>
        <SelectPill options={[ALL, ...companies]} value={company} onChange={(v) => { setCompany(v); setPage(1); }} width={200} />
        <button type="button" disabled={exporting || total === 0} onClick={() => void exportCsv()} className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
          {exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}Export
        </button>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px] min-w-[1000px]">
            <thead>
              <tr className="border-b border-slate-200">
                <th className={`${th} pl-5`}><SortHead label="Person" active={sort === "name"} dir={dir} onClick={() => sortBy("name")} /></th>
                <th className={th}><SortHead label="Title" active={sort === "title"} dir={dir} onClick={() => sortBy("title")} /></th>
                <th className={th}><SortHead label="Company" active={sort === "company"} dir={dir} onClick={() => sortBy("company")} /></th>
                <th className={th}><SortHead label="Location" active={sort === "location"} dir={dir} onClick={() => sortBy("location")} /></th>
                <th className={th}>Contact</th>
                <th className={th}><SortHead label="Date added" active={sort === "added"} dir={dir} onClick={() => sortBy("added")} /></th>
                <th className="pr-4 py-3.5 w-12" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr><td colSpan={7} className="p-0"><TableLoading rows={7} label="Loading people" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="py-14 text-center">
                  <p className="text-[14px] font-semibold text-slate-800">{meta?.count ? "No one matches this search" : "No one in this watchlist yet"}</p>
                  <p className="text-[13px] text-slate-500 mt-1">{meta?.count ? "Try clearing the search or company filter." : "Open a LinkedIn profile with the Harvin AI extension and choose Add to watchlist."}</p>
                </td></tr>
              ) : rows.map((p) => (
                <tr key={p.ref} className="hover:bg-slate-50/70">
                  <td className="pl-5 pr-3 py-3">
                    <div className="flex items-center gap-3 min-w-0 max-w-[280px]">
                      <Avatar name={p.name} size={34} />
                      <div className="min-w-0">
                        <a href={p.linkedin} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-slate-900 hover:text-[#8B2E3A] max-w-full">
                          <span className="truncate">{p.name}</span><span className="text-[#0A66C2] shrink-0"><LinkedInGlyph size={13} /></span>
                        </a>
                        {p.headline && <p className="text-[12px] text-slate-500 truncate">{p.headline}</p>}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-slate-700 max-w-[220px] truncate">{p.title || "—"}</td>
                  <td className="px-3 py-3 text-slate-700 max-w-[200px] truncate">{p.company || "—"}</td>
                  <td className="px-3 py-3 text-slate-600 max-w-[180px] truncate">{p.location || "—"}</td>
                  <td className="px-3 py-3 text-slate-600">
                    {p.email || p.phone ? (
                      <div className="grid gap-0.5 text-[12.5px]">
                        {p.email && <a href={`mailto:${p.email}`} className="inline-flex items-center gap-1.5 hover:text-[#8B2E3A]"><Mail size={13} className="text-slate-400" />{p.email}</a>}
                        {p.phone && <a href={`tel:${p.phone}`} className="inline-flex items-center gap-1.5 hover:text-[#8B2E3A]"><Phone size={13} className="text-slate-400" />{p.phone}</a>}
                      </div>
                    ) : <span className="text-slate-400">Not revealed</span>}
                  </td>
                  <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{fmtDate(p.addedAt)}</td>
                  <td className="pr-4 py-3 text-right">
                    <Kebab items={[
                      { label: "Remove from watchlist", icon: Trash2, danger: true, confirm: `Remove ${p.name} from this watchlist?`, onClick: () => void removeRow(p) },
                    ]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100">
          <Pager page={page} total={total} limit={limit} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} noun="people" />
        </div>
      </section>
      {toastNode}
    </div>
  );
}
