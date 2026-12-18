"use client";

import { peekJson, rememberJson } from "@/lib/client-swr";
import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2, Copy, ExternalLink, Loader2, Pencil, Plus, Star, Trash2, Users } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import NewWatchlistModal from "./new-watchlist-modal";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Kebab, Pager, SortHead, fmtDate, readError, useToast } from "./ui";

type Row = { id: string; name: string; description: string; count: number; listType?: "accounts" | "people"; updatedAt: string | null; createdBy: string; createdByEmail: string; starred: boolean; mine: boolean };

const TILES = ["bg-[#FAEFF1] text-[#8B2E3A]"];

export function tileFor(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TILES[h % TILES.length];
}

export default function SdrWatchlists() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const params = useSearchParams();
  const [type, setType] = useState<"accounts" | "people">(params.get("type") === "people" ? "people" : "accounts");
  const [counts, setCounts] = useState<{ accounts: number; people: number } | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [demo, setDemo] = useState(false);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [sort, setSort] = useState("updated");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [toastNode, toast] = useToast();

  const load = useCallback(async () => {
    if (!actor) return;
    const url = `/api/sdr/watchlists?actor=${encodeURIComponent(actor)}&type=${type}&page=${page}&limit=${limit}&sort=${sort}&dir=${dir}`;
    type Res = { watchlists?: Row[]; total?: number; demo?: boolean; counts?: { accounts: number; people: number } };
    const apply = (j: Res) => { setRows(j.watchlists || []); setTotal(Number(j.total) || 0); setDemo(!!j.demo); if (j.counts) setCounts(j.counts); };
    const hit = peekJson<Res>(url);
    if (hit) { apply(hit); setLoading(false); } else setLoading(true);
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(await readError(r, "Couldn't load your watchlists. Try again."));
      const j = await r.json();
      rememberJson(url, j);
      apply(j);
    } catch (e) {
      toast(false, e instanceof Error ? e.message : "Couldn't load your watchlists. Try again.");
    } finally {
      setLoading(false);
    }
  }, [actor, type, page, limit, sort, dir, toast]);

  function switchType(next: "accounts" | "people") {
    if (next === type) return;
    setType(next);
    setPage(1);
    setRows([]);
    const url = new URL(window.location.href);
    if (next === "people") url.searchParams.set("type", "people"); else url.searchParams.delete("type");
    window.history.replaceState(window.history.state, "", url.toString());
  }

  useEffect(() => { void load(); }, [load]);

  function sortBy(key: string) {
    if (sort === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSort(key); setDir(key === "name" || key === "creator" ? "asc" : "desc"); }
    setPage(1);
  }

  async function rename(id: string, name: string) {
    const clean = name.trim();
    if (!clean) { toast(false, "Enter a name for the watchlist."); return; }
    const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, name: clean }) });
    if (!r.ok) { toast(false, await readError(r, "Couldn't rename the watchlist. Try again.")); return; }
    setRenaming(null);
    toast(true, "Watchlist renamed.");
    void load();
  }

  async function duplicate(row: Row) {
    const r = await fetch("/api/sdr/watchlists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, duplicateOf: row.id }) });
    if (!r.ok) { toast(false, await readError(r, "Couldn't duplicate the watchlist. Try again.")); return; }
    toast(true, `Duplicated “${row.name}”`);
    void load();
  }

  async function remove(row: Row) {
    const r = await fetch(`/api/sdr/watchlists/${encodeURIComponent(row.id)}?actor=${encodeURIComponent(actor)}`, { method: "DELETE" });
    if (!r.ok) { toast(false, await readError(r, "Couldn't delete the watchlist. Try again.")); return; }
    toast(true, `Deleted “${row.name}”`);
    if (rows.length === 1 && page > 1) setPage(page - 1); else void load();
  }

  const open = (id: string, kind: "accounts" | "people" = type) => router.push(`/watchlists/${encodeURIComponent(id)}${kind === "people" ? "?type=people" : ""}`);
  const people = type === "people";

  return (
    <div className="px-8 pt-6 pb-10 max-w-[1680px]">
      <div className="flex items-center justify-between gap-4 flex-wrap mb-5">
        <h1 className="text-[22px] leading-tight font-semibold tracking-tight text-slate-900">Watchlists</h1>
        <HeadCorner />
      </div>
      <div role="tablist" aria-label="Watchlist type" className="flex items-end gap-6 border-b border-slate-200 mb-5">
        {([["accounts", "Accounts"], ["people", "People"]] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={type === k} onClick={() => switchType(k)}
            className={cx("relative pb-2.5 text-[14px] font-medium transition-colors", type === k ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
            {label}{counts ? <span className="ml-1.5 text-slate-400 tabular-nums">{counts[k]}</span> : null}
            {type === k && <span className="absolute left-0 right-0 -bottom-px h-0.5 rounded-full bg-[var(--select)]" />}
          </button>
        ))}
      </div>
      {demo && !loading && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-[13px] text-amber-800">
          These are sample watchlists. Create your first watchlist from your own accounts and they’ll be replaced.
        </div>
      )}

      <section className="bg-white rounded-xl border border-slate-200">
        <div className="flex flex-wrap items-center gap-3 px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-[16px] text-slate-900">{people ? "People watchlists" : "Account watchlists"}</h2>
            <p className="mt-0.5 text-[13px] text-slate-500">{people ? "People you saved from LinkedIn with the Harvin AI extension." : "Group target accounts and find the decision makers worth reaching."}</p>
          </div>
          <button type="button" onClick={() => setCreating(true)} className="ml-auto inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-[#8B2E3A] text-white text-[13.5px] font-medium hover:bg-[#7A2833]">
            <Plus size={15} />New watchlist
          </button>
        </div>
        <div className="overflow-x-auto border-t border-slate-200">
          <table className="w-full text-[13.5px] min-w-[760px]">
            <thead>
              <tr className="text-left text-[11.5px] uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="pl-6 pr-3 h-10 font-medium w-[46%]"><SortHead label="Watchlist name" active={sort === "name"} dir={dir} onClick={() => sortBy("name")} className="uppercase" /></th>
                <th className="px-3 h-10 font-medium"><SortHead label={people ? "People" : "Accounts"} active={sort === "accounts"} dir={dir} onClick={() => sortBy("accounts")} className="uppercase" /></th>
                <th className="px-3 h-10 font-medium"><SortHead label="Last updated" active={sort === "updated"} dir={dir} onClick={() => sortBy("updated")} className="uppercase" /></th>
                <th className="px-3 h-10 font-medium"><SortHead label="Created by" active={sort === "creator"} dir={dir} onClick={() => sortBy("creator")} className="uppercase" /></th>
                <th className="pr-5 h-10 w-14" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr><td colSpan={5} className="py-16 text-center text-slate-400"><Loader2 size={20} className="inline animate-spin" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={5} className="py-16 text-center">
                  <p className="text-[14px] text-slate-800">{people ? "No people watchlists yet" : "No watchlists yet"}</p>
                  <p className="text-[13px] text-slate-500 mt-1">{people ? "Open a LinkedIn profile with the Harvin AI extension and choose Add to watchlist." : "Create a watchlist to start tracking a set of target accounts."}</p>
                </td></tr>
              ) : rows.map((w) => (
                <tr key={w.id} onClick={() => renaming?.id !== w.id && open(w.id, w.listType || type)} className="hover:bg-slate-50 cursor-pointer">
                  <td className="pl-6 pr-3 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-lg border border-slate-200 grid place-items-center shrink-0 text-slate-500">{(w.listType || type) === "people" ? <Users size={16} strokeWidth={1.8} /> : <Building2 size={16} strokeWidth={1.8} />}</span>
                      <div className="min-w-0">
                        {renaming?.id === w.id ? (
                          <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void rename(w.id, renaming.name); }} className="flex items-center gap-2">
                            <input autoFocus value={renaming.name} onChange={(e) => setRenaming({ id: w.id, name: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") setRenaming(null); }}
                              maxLength={120} className="h-9 w-64 max-w-full px-3 rounded-lg border border-[var(--select-border)] ring-2 ring-[var(--focus-ring)] text-[14px] focus:outline-none" />
                            <button type="submit" className="h-9 px-3 rounded-lg bg-[#8B2E3A] text-white text-[12.5px] font-semibold">Save</button>
                            <button type="button" onClick={() => setRenaming(null)} className="h-9 px-3 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-600">Cancel</button>
                          </form>
                        ) : (
                          <p className="text-[14px] text-slate-900 truncate flex items-center gap-1.5">
                            {w.name}{w.starred && <Star size={14} className="text-amber-400 fill-amber-400 shrink-0" />}
                          </p>
                        )}
                        {w.description && <p className="text-[12.5px] text-slate-500 truncate mt-0.5">{w.description}</p>}
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 text-slate-700 tabular-nums whitespace-nowrap">{w.count.toLocaleString("en-US")} {(w.listType || type) === "people" ? (w.count === 1 ? "person" : "people") : `account${w.count === 1 ? "" : "s"}`}</td>
                  <td className="px-3 py-3 text-slate-500 whitespace-nowrap">{fmtDate(w.updatedAt)}</td>
                  <td className="px-3 py-3">
                    <span className="inline-flex items-center gap-2.5 min-w-0"><Avatar name={w.createdBy} size={26} /><span className="text-slate-700 truncate">{w.createdBy}</span></span>
                  </td>
                  <td className="pr-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                    <Kebab items={[
                      { label: "Open", icon: ExternalLink, onClick: () => open(w.id, w.listType || type) },
                      { label: "Rename", icon: Pencil, onClick: () => (demo ? toast(false, "Sample watchlists can't be renamed. Create your own with New watchlist.") : setRenaming({ id: w.id, name: w.name })) },
                      { label: "Duplicate", icon: Copy, onClick: () => void duplicate(w) },
                      { label: "Delete", icon: Trash2, danger: true, confirm: `Delete “${w.name}”? This can't be undone.`, onClick: () => void remove(w) },
                    ]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-100">
          <Pager page={page} total={total} limit={limit} onPage={setPage} onLimit={(n) => { setLimit(n); setPage(1); }} noun={total === 1 ? "watchlist" : "watchlists"} />
        </div>
      </section>

      {creating && actor && (
        <NewWatchlistModal actor={actor} listType={type} onClose={() => setCreating(false)} onCreated={(id, name) => { setCreating(false); toast(true, `Created “${name}”`); open(id); }} />
      )}
      {toastNode}
    </div>
  );
}
