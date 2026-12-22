"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ListChecks } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import IcpForm, { type IcpDraft, type LookalikePick } from "@/components/enterprise/data-building/icp-form";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { useRuns } from "@/components/enterprise/data-building/builds-list";
import CompanySearch from "@/components/enterprise/data-building/explore/company-search";
import CompanyPanel from "@/components/enterprise/data-building/explore/company-panel";
import IndustryResults, { type Counts } from "@/components/enterprise/data-building/explore/industry-results";
import { searchCompanies, type Row, type Scope } from "@/components/enterprise/data-building/explore/api";

const compactN = (v: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);

export function Drawer({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-[55] bg-slate-900/20" onClick={onClose} aria-hidden />
      <aside className="fixed right-0 top-0 z-[60] h-full w-full max-w-[640px] bg-white border-l border-slate-200 shadow-2xl" role="dialog" aria-modal="true">{children}</aside>
    </>
  );
}

function ScopeSwitch({ value, onChange, counts, loading }: { value: Scope; onChange: (s: Scope) => void; counts: Counts | null; loading: boolean }) {
  const opts: Array<{ key: Scope; label: string; n: number | undefined }> = [
    { key: "all", label: "Total", n: counts?.all }, { key: "new", label: "Net New", n: counts?.new }, { key: "saved", label: "Saved", n: counts?.saved },
  ];
  return (
      <div role="radiogroup" aria-label="Which companies to show" className="w-full grid grid-cols-3 gap-1 p-1 rounded-xl border border-slate-200 bg-white">
        {opts.map((o) => {
          const on = value === o.key;
          return (
            <button key={o.key} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.key)}
              className={cx("flex flex-col items-center gap-1 py-1.5 rounded-lg transition-colors", on ? "bg-[var(--select-soft,#FAEFF1)] text-slate-900" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800")}>
              <span className="text-[12.5px] font-medium">{o.label}</span>
              <span className={cx("min-w-[42px] px-1.5 h-[18px] grid place-items-center rounded bg-slate-100 font-mono text-[11px] tabular-nums transition-opacity", loading && "animate-pulse opacity-50", on ? "text-slate-900" : "text-slate-600")}>{o.n == null ? "–" : compactN(o.n)}</span>
            </button>
          );
        })}
      </div>
  );
}

function ListPicker({ actor, version, value, onChange }: { actor: string; version: number; value: string; onChange: (id: string) => void }) {
  const runs = useRuns(actor, version, 50);
  const lists = (runs || []).filter((r) => r.journey === "generate" || (r.counts?.accounts || 0) > 0);
  return (
    <label className="block">
      <span className="flex items-center gap-2 text-[13px] font-medium text-slate-800 mb-2.5"><span className="grid place-items-center w-6 h-6 rounded-md bg-slate-100 text-slate-600"><ListChecks size={13} /></span>List</span>
      <span className="relative block">
        <select value={value} onChange={(e) => onChange(e.target.value)} className="appearance-none w-full h-10 pl-3 pr-8 rounded-lg border border-slate-200 bg-white text-[13px] text-slate-800 focus:outline-none focus:border-slate-400">
          <option value="">All lists</option>
          {lists.map((r) => <option key={r.id} value={r.id}>{r.name || "Untitled list"}</option>)}
        </select>
        <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
      </span>
    </label>
  );
}

export default function Explore({ ctx, icp, onIcp, errors, openDomain = "", onBuildLookalike, lookalikeLocked, profileId, onFind, finding }: {
  ctx: Ctx; icp: IcpDraft; onIcp: (v: IcpDraft) => void; errors: Record<string, string>;
  openDomain?: string; onBuildLookalike: (pick: LookalikePick) => void; lookalikeLocked: boolean;
  profileId: string; onFind: (count: number) => void; finding: boolean;
}) {
  const [sideOpen, setSideOpen] = useState(true);
  const [company, setCompany] = useState<{ domain: string; name: string } | null>(openDomain ? { domain: openDomain, name: "" } : null);
  const [scope, setScope] = useState<Scope>("all");
  const [listId, setListId] = useState("");
  const [counts, setCounts] = useState<Counts | null>(null);
  const [counting, setCounting] = useState(true);
  const [drawer, setDrawer] = useState<{ domain: string; name: string } | null>(null);
  const openCompany = (r: { domain: string; name: string }) => { if (r.domain) setDrawer({ domain: r.domain, name: r.name }); };
  const close = useCallback(() => setDrawer(null), []);
  const [kept, setKept] = useState<string[]>([]);
  const changeScope = (s: Scope) => {
    if (s === "saved" && scope !== "saved") { setKept(icp.industries); if (icp.industries.length) onIcp({ ...icp, industries: [] }); }
    if (s !== "saved" && scope === "saved" && kept.length) onIcp({ ...icp, industries: kept });
    setScope(s);
    setCompany(null);
  };
  const pickCompany = (c: { domain: string; name: string }) => { setCompany(c); if (icp.industries.length) { setCounts(null); onIcp({ ...icp, industries: [] }); } };
  const changeIcp = (v: IcpDraft) => { onIcp(v); if (company && v.industries.length) setCompany(null); };
  const keepCounts = useCallback((c: Counts | null, loading: boolean) => { setCounting(loading); if (c || !loading) setCounts(c); }, []);

  const filtered = icp.sizeMin != null || icp.sizeMax != null || icp.criteria.length > 0 || [icp.locations, icp.excludeLocations, icp.staffLocations, icp.excludeStaffLocations].some((l) => l.length > 0);

  const missing = !!company && !counts;
  const countKey = missing ? JSON.stringify({ icp, profileId, listId: scope === "saved" ? listId : "" }) : "";
  useEffect(() => {
    if (!countKey) return;
    let live = true;
    const t = window.setTimeout(() => {
      void searchCompanies(ctx.actor, { ...(JSON.parse(countKey) as { icp: unknown; profileId: string; listId: string }), offset: 0, per: 1, scope: "all" })
        .then((p) => { if (live && p.counts) setCounts(p.counts); });
    }, 300);
    return () => { live = false; window.clearTimeout(t); };
  }, [ctx.actor, countKey]);

  return (
    <div className="@container">
      <IcpForm variant="targeting" value={icp} onChange={changeIcp} errors={errors} actor={ctx.actor} hideModeSwitch
        hideSide={!sideOpen} hideIndustries={scope === "saved"} stickySide
        sideHead={(
          <div className="space-y-3">
            <ScopeSwitch value={scope} onChange={changeScope} counts={counts} loading={counting && !company} />
            {scope === "saved" && <ListPicker actor={ctx.actor} version={ctx.version} value={listId} onChange={(id) => { setListId(id); setCompany(null); }} />}
          </div>
        )}
        sideTop={scope === "saved" ? undefined : (
          <div className="space-y-4">
            <CompanySearch actor={ctx.actor} value={company} onPick={pickCompany} onClear={() => setCompany(null)} />
          </div>
        )}
        main={company ? (
          <CompanyPanel actor={ctx.actor} domain={company.domain} fallbackName={company.name} layout="page" filtersHidden={!sideOpen} onToggleFilters={() => setSideOpen((o) => !o)} icp={icp} profileId={profileId} onClose={() => setCompany(null)}
            onOpenCompany={(r: Row) => openCompany(r)} onBuildLookalike={onBuildLookalike} building={finding} locked={lookalikeLocked} filtered={filtered} />
        ) : undefined}
        results={(onReset) => (
          <IndustryResults actor={ctx.actor} icp={icp} scope={scope} listId={scope === "saved" ? listId : ""} profileId={profileId} compact={sideOpen}
            onCounts={keepCounts} onOpen={(r) => openCompany(r)} selected={drawer?.domain} onReset={onReset}
            onFind={onFind} finding={finding} filtersHidden={!sideOpen} onToggleFilters={() => setSideOpen((o) => !o)} />
        )} />

      {drawer && (
        <Drawer onClose={close}>
          <CompanyPanel key={drawer.domain} actor={ctx.actor} domain={drawer.domain} fallbackName={drawer.name} layout="drawer" icp={icp} profileId={profileId} onClose={close}
            onOpenCompany={(r) => openCompany(r)} onBuildLookalike={onBuildLookalike} building={finding} locked={lookalikeLocked} filtered={filtered} />
        </Drawer>
      )}
    </div>
  );
}
