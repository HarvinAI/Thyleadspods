"use client";

import { useMemo, useState } from "react";
import { X, ChevronRight, Search, ListX, Filter, Tag, Building2, Gauge, Hash } from "lucide-react";

export type AccountFilterGroup = {
  key: string;
  label: string;
  kind: "score" | "select" | "range";
  icon?: "score" | "tag" | "text" | "number";
  value?: string;
  options?: Array<{ value: string; label: string }>;
  onChange?: (v: string) => void;
  min?: string;
  max?: string;
  onRange?: (p: { min?: string; max?: string }) => void;
};

export function isAccountGroupApplied(g: AccountFilterGroup): boolean {
  if (g.kind === "range") return !!((g.min && g.min.trim()) || (g.max && g.max.trim()));
  return !!(g.value && g.value !== "all" && g.value !== "");
}

function chipLabel(g: AccountFilterGroup): string | null {
  if (g.kind === "range") {
    if (!isAccountGroupApplied(g)) return null;
    return `${g.min || "0"}–${g.max || "∞"}`;
  }
  if (!isAccountGroupApplied(g)) return null;
  const opt = (g.options || []).find((o) => o.value === g.value);
  return opt?.label || g.value || null;
}

function clearGroup(g: AccountFilterGroup) {
  if (g.kind === "range") g.onRange?.({ min: "", max: "" });
  else g.onChange?.(g.kind === "score" ? "all" : "");
}

function GroupIcon({ icon }: { icon?: AccountFilterGroup["icon"] }) {
  const cls = "text-slate-400";
  if (icon === "score") return <Gauge size={15} className={cls} />;
  if (icon === "tag") return <Tag size={15} className={cls} />;
  if (icon === "number") return <Hash size={15} className={cls} />;
  return <Building2 size={15} className={cls} />;
}

export default function AccountsFiltersModal({ viewLabel, groups, resultCount, onClearAll, onClose }: {
  viewLabel: string;
  groups: AccountFilterGroup[];
  resultCount: number;
  onClearAll: () => void;
  onClose: () => void;
}) {
  const [activeKey, setActiveKey] = useState<string>(groups[0]?.key || "");
  const [optSearch, setOptSearch] = useState("");
  const active = groups.find((g) => g.key === activeKey) || groups[0];
  const appliedCount = useMemo(() => groups.filter(isAccountGroupApplied).length, [groups]);

  const filteredOptions = useMemo(() => {
    if (!active || active.kind === "range") return [];
    const q = optSearch.trim().toLowerCase();
    const opts = active.options || [];
    return q ? opts.filter((o) => o.label.toLowerCase().includes(q)) : opts;
  }, [active, optSearch]);

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[70] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-[88vh] flex flex-col overflow-hidden">
        <header className="px-6 pt-5 pb-4 border-b border-slate-100 flex items-start justify-between">
          <div>
            <h2 className="text-[18px] font-bold text-slate-900">Filters for: {viewLabel}</h2>
            <p className="text-[12.5px] text-slate-500 mt-0.5">See results in your view based on the filters you select here.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={18} /></button>
        </header>

        <div className="flex-1 grid grid-cols-[260px_1fr] min-h-0">
          <div className="border-r border-slate-100 flex flex-col min-h-0">
            <div className="px-4 py-3 flex items-center justify-between">
              <span className="text-[13px] font-bold text-slate-900">Filters</span>
              <button onClick={onClearAll} disabled={appliedCount === 0} className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6800FF] disabled:text-slate-300 hover:underline">
                <span className="bg-violet-100 text-[#6800FF] px-1.5 py-0.5 rounded-full">{appliedCount} applied</span>
                {appliedCount > 0 && <X size={11} />}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1.5">
              {groups.map((g) => {
                const isActive = g.key === activeKey;
                const chip = chipLabel(g);
                return (
                  <button
                    key={g.key}
                    onClick={() => { setActiveKey(g.key); setOptSearch(""); }}
                    className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${isActive ? "border-[#6800FF] bg-violet-50/40" : "border-slate-200 hover:bg-slate-50"}`}
                  >
                    <div className="flex items-center gap-2">
                      <GroupIcon icon={g.icon} />
                      <span className="text-[13px] font-semibold text-slate-800 truncate flex-1">{g.label}</span>
                      <ChevronRight size={14} className="text-slate-300" />
                    </div>
                    {chip && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                          {chip}
                          <span role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); clearGroup(g); }} className="text-slate-400 hover:text-rose-600"><X size={10} /></span>
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col min-h-0">
            {active ? (
              <>
                <div className="px-6 pt-4 pb-2">
                  <h3 className="text-[15px] font-bold text-slate-900">{active.label}</h3>
                  <p className="text-[12px] text-slate-500 mt-0.5">
                    {active.kind === "range" ? "Set a minimum and maximum value." : active.kind === "score" ? "Pick a score band to filter by." : "Choose a value to filter by."}
                  </p>
                </div>
                <div className="flex-1 overflow-y-auto px-6 pb-4">
                  {active.kind === "range" ? (
                    <div className="flex items-center gap-2 max-w-sm">
                      <input type="number" inputMode="numeric" value={active.min || ""} onChange={(e) => active.onRange?.({ min: e.target.value })} placeholder="Min" className="w-full px-3 py-2.5 text-[13px] bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10" />
                      <span className="text-slate-400">to</span>
                      <input type="number" inputMode="numeric" value={active.max || ""} onChange={(e) => active.onRange?.({ max: e.target.value })} placeholder="Max" className="w-full px-3 py-2.5 text-[13px] bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10" />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {(active.options || []).length > 8 && (
                        <div className="relative mb-2">
                          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
                          <input value={optSearch} onChange={(e) => setOptSearch(e.target.value)} placeholder={`Search ${active.label.toLowerCase()}…`} className="w-full pl-8 pr-3 py-2 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF]" />
                        </div>
                      )}
                      <button onClick={() => active.onChange?.(active.kind === "score" ? "all" : "")} className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-[13px] font-medium transition-colors ${!isAccountGroupApplied(active) ? "border-[#6800FF] bg-violet-50/50 text-[#6800FF]" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
                        <Radio on={!isAccountGroupApplied(active)} /> All {active.label.toLowerCase()}
                      </button>
                      {filteredOptions.map((o) => {
                        const on = active.value === o.value;
                        return (
                          <button key={o.value} onClick={() => active.onChange?.(o.value)} className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-[13px] font-medium transition-colors ${on ? "border-[#6800FF] bg-violet-50/50 text-[#6800FF]" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
                            <Radio on={on} /> <span className="truncate">{o.label}</span>
                          </button>
                        );
                      })}
                      {filteredOptions.length === 0 && active.kind === "select" && (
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

function Radio({ on }: { on: boolean }) {
  return (
    <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${on ? "border-[#6800FF]" : "border-slate-300"}`}>
      {on && <span className="w-2 h-2 rounded-full bg-[#6800FF]" />}
    </span>
  );
}
