"use client";

import { useMemo, useState } from "react";
import { X, ChevronRight, Search, ListX, Filter, Tag, Building2, Gauge, Hash, Check, Ban, Download } from "lucide-react";

// The rejected rows (kept out for missing a mandatory column) live inside this modal
// rather than as their own toolbar button: they are a VIEW of the data, and the user
// needs every field plus an export to know what to fill in before re-uploading.
export type RejectedRow = { values: Record<string, string>; missing: string[] };

export type RejectedPane = {
  label: string;
  emptyHint: string;
  columns: Array<{ key: string; label: string }>;
  rows: RejectedRow[];
  // Receives exactly the rows to write out — the ticked ones, or every row when the
  // user has not ticked any.
  onExport: (rows: RejectedRow[]) => void;
};

const REJECTED_KEY = "__rejected__";

export type AccountFilterGroup = {
  key: string;
  label: string;
  kind: "score" | "select" | "range";
  icon?: "score" | "tag" | "text" | "number";
  values?: string[];
  options?: Array<{ value: string; label: string }>;
  onToggle?: (v: string) => void;
  onClear?: () => void;
  min?: string;
  max?: string;
  onRange?: (p: { min?: string; max?: string }) => void;
};

export function isAccountGroupApplied(g: AccountFilterGroup): boolean {
  if (g.kind === "range") return !!((g.min && g.min.trim()) || (g.max && g.max.trim()));
  return (g.values?.length || 0) > 0;
}

function selectedChips(g: AccountFilterGroup): Array<{ value: string; label: string }> {
  if (g.kind === "range") {
    if (!isAccountGroupApplied(g)) return [];
    return [{ value: "__range", label: `${g.min || "0"}–${g.max || "∞"}` }];
  }
  const opts = g.options || [];
  return (g.values || []).map((v) => ({ value: v, label: opts.find((o) => o.value === v)?.label || v }));
}

function GroupIcon({ icon }: { icon?: AccountFilterGroup["icon"] }) {
  const cls = "text-slate-400";
  if (icon === "score") return <Gauge size={15} className={cls} />;
  if (icon === "tag") return <Tag size={15} className={cls} />;
  if (icon === "number") return <Hash size={15} className={cls} />;
  return <Building2 size={15} className={cls} />;
}

export default function AccountsFiltersModal({ viewLabel, groups, resultCount, onClearAll, onClose, rejected, initialKey }: {
  viewLabel: string;
  groups: AccountFilterGroup[];
  resultCount: number;
  onClearAll: () => void;
  onClose: () => void;
  rejected?: RejectedPane;
  initialKey?: string;
}) {
  const [activeKey, setActiveKey] = useState<string>(initialKey || groups[0]?.key || "");
  const [optSearch, setOptSearch] = useState("");
  const [rejectedSearch, setRejectedSearch] = useState("");
  const [rejectedSelected, setRejectedSelected] = useState<Set<number>>(new Set());
  const showRejected = !!rejected && activeKey === REJECTED_KEY;
  const active = showRejected ? undefined : (groups.find((g) => g.key === activeKey) || groups[0]);
  const appliedCount = useMemo(() => groups.filter(isAccountGroupApplied).length, [groups]);

  // Keep the row's original index alongside it so selection survives searching.
  const rejectedRows = useMemo(() => {
    if (!rejected) return [];
    const all = rejected.rows.map((r, i) => ({ r, i }));
    const q = rejectedSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter(({ r }) => Object.values(r.values).join(" ").toLowerCase().includes(q));
  }, [rejected, rejectedSearch]);

  const visibleSelectedCount = rejectedRows.filter(({ i }) => rejectedSelected.has(i)).length;
  const allVisibleSelected = rejectedRows.length > 0 && visibleSelectedCount === rejectedRows.length;
  const toggleRejectedRow = (i: number) =>
    setRejectedSelected((prev) => { const n = new Set(prev); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const toggleAllRejected = () =>
    setRejectedSelected((prev) => {
      const n = new Set(prev);
      if (allVisibleSelected) for (const { i } of rejectedRows) n.delete(i);
      else for (const { i } of rejectedRows) n.add(i);
      return n;
    });

  const filteredOptions = useMemo(() => {
    if (!active || active.kind === "range") return [];
    const q = optSearch.trim().toLowerCase();
    const opts = active.options || [];
    return q ? opts.filter((o) => o.label.toLowerCase().includes(q)) : opts;
  }, [active, optSearch]);

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-sm" onClick={onClose} />
      {/* The rejected pane is a wide data table — give it the full viewport width. */}
      <div className={`fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[94vw] ${showRejected ? "max-w-[1600px]" : "max-w-5xl"} bg-white rounded-2xl shadow-2xl border border-slate-200 h-[86vh] max-h-[860px] flex flex-col overflow-hidden`}>
        <header className="px-7 pt-6 pb-5 border-b border-slate-100 flex items-start justify-between bg-gradient-to-b from-slate-50/80 to-white">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-violet-100 text-[#6800FF]"><Filter size={18} /></span>
            <div>
              <h2 className="text-[19px] font-bold text-slate-900 leading-tight">Filters</h2>
              <p className="text-[12.5px] text-slate-500 mt-0.5">{viewLabel} · select one or more values in each filter — results update live.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={18} /></button>
        </header>

        <div className="flex-1 grid grid-cols-[300px_1fr] min-h-0">
          <div className="border-r border-slate-100 flex flex-col min-h-0">
            <div className="px-4 py-3 flex items-center justify-between">
              <span className="text-[13px] font-bold text-slate-900">Filters</span>
              <button onClick={onClearAll} disabled={appliedCount === 0} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6800FF] disabled:text-slate-300 hover:underline">
                <span className="bg-violet-100 text-[#6800FF] px-1.5 py-0.5 rounded-full">{appliedCount} applied</span>
                {appliedCount > 0 && <X size={11} />}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1.5">
              {rejected && (
                <button
                  onClick={() => { setActiveKey(REJECTED_KEY); setRejectedSearch(""); }}
                  className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${showRejected ? "border-rose-500 bg-rose-50/50" : "border-slate-200 hover:bg-slate-50"}`}
                >
                  <div className="flex items-center gap-2">
                    <Ban size={15} className="text-rose-500" />
                    <span className="text-[13px] font-semibold text-slate-800 truncate flex-1">{rejected.label}</span>
                    <span className="text-[10px] font-bold text-white bg-rose-600 px-1.5 py-0.5 rounded-full">{rejected.rows.length.toLocaleString()}</span>
                    <ChevronRight size={14} className="text-slate-300" />
                  </div>
                </button>
              )}
              {groups.map((g) => {
                const isActive = !showRejected && g.key === activeKey;
                const chips = selectedChips(g);
                return (
                  <button
                    key={g.key}
                    onClick={() => { setActiveKey(g.key); setOptSearch(""); }}
                    className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${isActive ? "border-[#6800FF] bg-violet-50/40" : "border-slate-200 hover:bg-slate-50"}`}
                  >
                    <div className="flex items-center gap-2">
                      <GroupIcon icon={g.icon} />
                      <span className="text-[13px] font-semibold text-slate-800 truncate flex-1">{g.label}</span>
                      {chips.length > 0 && <span className="text-[10px] font-bold text-[#6800FF] bg-violet-100 px-1.5 py-0.5 rounded-full">{chips.length}</span>}
                      <ChevronRight size={14} className="text-slate-300" />
                    </div>
                    {chips.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {chips.map((c) => (
                          <span key={c.value} className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded-md max-w-[180px]">
                            <span className="truncate">{c.label}</span>
                            <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); if (g.kind === "range") g.onRange?.({ min: "", max: "" }); else g.onToggle?.(c.value); }} className="text-slate-400 hover:text-rose-600 shrink-0"><X size={10} /></span>
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* min-w-0: without it this 1fr grid child sizes to the table's intrinsic
              width and the extra columns are clipped by the modal instead of scrolling. */}
          <div className="flex flex-col min-h-0 min-w-0">
            {showRejected && rejected ? (
              <>
                <div className="px-6 pt-4 pb-2 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-bold text-slate-900">{rejected.label}</h3>
                    <p className="text-[12px] text-slate-500 mt-0.5">{rejected.emptyHint}</p>
                  </div>
                  <div className="shrink-0 flex items-center gap-2">
                    {rejectedSelected.size > 0 && (
                      <button onClick={() => setRejectedSelected(new Set())} className="text-[11.5px] font-semibold text-slate-500 hover:text-slate-800">
                        Clear {rejectedSelected.size}
                      </button>
                    )}
                    <button
                      onClick={() => rejected.onExport(rejectedSelected.size > 0 ? rejected.rows.filter((_, i) => rejectedSelected.has(i)) : rejectedRows.map(({ r }) => r))}
                      disabled={rejected.rows.length === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg"
                      title={rejectedSelected.size > 0 ? `Export the ${rejectedSelected.size} selected rows as CSV` : "Export these rejected rows (all fields) as CSV"}
                    >
                      <Download size={13} /> {rejectedSelected.size > 0 ? `Export ${rejectedSelected.size}` : "Export CSV"}
                    </button>
                  </div>
                </div>
                {rejected.rows.length > 0 && (
                  <div className="px-6 pb-2">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
                      <input value={rejectedSearch} onChange={(e) => setRejectedSearch(e.target.value)} placeholder="Search rejected rows…" className="w-full pl-8 pr-3 py-2 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
                    </div>
                  </div>
                )}
                <div className="flex-1 overflow-auto px-6 pb-4">
                  {rejected.rows.length === 0 ? (
                    <p className="text-[12.5px] text-slate-400 py-6">Nothing rejected — every row had all the mandatory columns filled in.</p>
                  ) : rejectedRows.length === 0 ? (
                    <p className="text-[12.5px] text-slate-400 py-6">No rejected rows match your search.</p>
                  ) : (
                    <table className="text-[12px] border-separate border-spacing-0 min-w-full w-max">
                      <thead className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur text-slate-500 text-[10px] font-bold uppercase tracking-wider">
                        <tr>
                          <th className="sticky left-0 z-20 bg-slate-50/95 backdrop-blur w-10 px-3 py-2 text-center border-b border-slate-200">
                            <input
                              type="checkbox"
                              checked={allVisibleSelected}
                              ref={(el) => { if (el) el.indeterminate = visibleSelectedCount > 0 && !allVisibleSelected; }}
                              onChange={toggleAllRejected}
                              className="w-3.5 h-3.5 cursor-pointer accent-[#6800FF]"
                            />
                          </th>
                          <th className="px-3 py-2 text-left border-b border-slate-200 whitespace-nowrap">Missing</th>
                          {rejected.columns.map((c) => (
                            <th key={c.key} className="px-3 py-2 text-left border-b border-slate-200 whitespace-nowrap">{c.label}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rejectedRows.map(({ r, i }) => {
                          const on = rejectedSelected.has(i);
                          return (
                            <tr key={i} className={on ? "bg-violet-50/40" : "hover:bg-slate-50/70"}>
                              <td className={`sticky left-0 z-10 px-3 py-2 text-center border-b border-slate-100 align-top ${on ? "bg-violet-50" : "bg-white"}`}>
                                <input type="checkbox" checked={on} onChange={() => toggleRejectedRow(i)} className="w-3.5 h-3.5 cursor-pointer accent-[#6800FF]" />
                              </td>
                              <td className="px-3 py-2 border-b border-slate-100 align-top">
                                <div className="flex flex-wrap gap-1">
                                  {r.missing.length === 0 ? <span className="text-slate-300">—</span> : r.missing.map((m) => (
                                    <span key={m} className="inline-block text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 whitespace-nowrap">{m}</span>
                                  ))}
                                </div>
                              </td>
                              {rejected.columns.map((c) => {
                                const v = String(r.values[c.key] ?? "").trim();
                                const isMissing = r.missing.includes(c.label);
                                return (
                                  <td key={c.key} className={`px-3 py-2 border-b border-slate-100 align-top min-w-[140px] max-w-[320px] ${isMissing ? "bg-rose-50/60" : ""}`}>
                                    {v ? <span className="text-slate-700 break-words">{v}</span> : <span className="text-rose-400 italic">empty</span>}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </>
            ) : active ? (
              <>
                <div className="px-6 pt-4 pb-2 flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[15px] font-bold text-slate-900">{active.label}</h3>
                    <p className="text-[12px] text-slate-500 mt-0.5">
                      {active.kind === "range" ? "Set a minimum and maximum value." : "Tick one or more values to include."}
                    </p>
                  </div>
                  {active.kind !== "range" && isAccountGroupApplied(active) && (
                    <button onClick={() => active.onClear?.()} className="text-[11.5px] font-semibold text-[#6800FF] hover:underline shrink-0 mt-1">Clear</button>
                  )}
                </div>
                <div className="flex-1 overflow-y-auto px-6 pb-4">
                  {active.kind === "range" ? (
                    <div className="flex items-center gap-2 max-w-sm">
                      <input type="number" inputMode="numeric" value={active.min || ""} onChange={(e) => active.onRange?.({ min: e.target.value })} placeholder="Min" className="w-full px-3 py-2.5 text-[13px] bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10" />
                      <span className="text-slate-400">to</span>
                      <input type="number" inputMode="numeric" value={active.max || ""} onChange={(e) => active.onRange?.({ max: e.target.value })} placeholder="Max" className="w-full px-3 py-2.5 text-[13px] bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10" />
                    </div>
                  ) : (
                    <div>
                      {(active.options || []).length > 8 && (
                        <div className="relative mb-3">
                          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
                          <input value={optSearch} onChange={(e) => setOptSearch(e.target.value)} placeholder={`Search ${active.label.toLowerCase()}…`} className="w-full pl-8 pr-3 py-2 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {filteredOptions.map((o) => {
                          const on = (active.values || []).includes(o.value);
                          return (
                            <button key={o.value} onClick={() => active.onToggle?.(o.value)} className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-[13px] font-medium transition-colors ${on ? "border-[#6800FF] bg-violet-50/50 text-[#6800FF]" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
                              <Checkbox on={on} /> <span className="truncate">{o.label}</span>
                            </button>
                          );
                        })}
                      </div>
                      {filteredOptions.length === 0 && (
                        <p className="text-[12px] text-slate-400 px-1 py-2">No options{optSearch ? " match your search" : " available"}.</p>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-[13px] text-slate-400"><Filter size={16} className="mr-2" /> No filters available for this view.</div>
            )}
          </div>
        </div>

        <footer className="px-6 py-3.5 border-t border-slate-100 flex items-center justify-between gap-3">
          <span className="text-[13px] text-slate-600">Results: <span className="font-bold text-slate-900">{resultCount.toLocaleString()}</span></span>
          <div className="flex items-center gap-2">
            <button onClick={onClearAll} disabled={appliedCount === 0} className="inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] font-semibold text-slate-600 disabled:text-slate-300 hover:bg-slate-100 rounded-lg"><ListX size={13} /> Clear all</button>
            <button onClick={onClose} className="px-4 py-2 text-[12.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Cancel</button>
            <button onClick={onClose} className="px-5 py-2 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg">Apply filters</button>
          </div>
        </footer>
      </div>
    </>
  );
}

function Checkbox({ on }: { on: boolean }) {
  return (
    <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${on ? "bg-[#6800FF] border-[#6800FF]" : "border-slate-300 bg-white"}`}>
      {on && <Check size={11} className="text-white" strokeWidth={3} />}
    </span>
  );
}
