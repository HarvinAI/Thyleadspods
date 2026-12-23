"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { cx } from "@/components/enterprise/head/kit";
import IcpForm, { type IcpDraft, type LookalikePick } from "@/components/enterprise/data-building/icp-form";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import ListPicker from "@/components/enterprise/data-building/explore/list-picker";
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
              <span className={cx("min-w-[42px] px-1.5 h-[18px] grid place-items-center rounded bg-slate-100 font-mono text-[11px] tabular-nums transition-opacity", loading && "animate-pulse opacity-50", on ? "text-slate-900" : "text-slate-600")}>{o.key === "all" && counts?.records ? `${compactN(counts.records)} records` : o.n == null ? "–" : compactN(o.n)}</span>
            </button>
          );
        })}
      </div>
  );
}

export default function Explore({ ctx, icp, onIcp, errors, openDomain = "", onBuildLookalike, lookalikeLocked, profileId, finding }: {
  ctx: Ctx; icp: IcpDraft; onIcp: (v: IcpDraft) => void; errors: Record<string, string>;
  openDomain?: string; onBuildLookalike: (pick: LookalikePick) => void; lookalikeLocked: boolean;
  profileId: string; finding: boolean;
}) {
  const params = useSearchParams();
  const [sideOpen, setSideOpen] = useState(true);
  const [company, setCompany] = useState<{ domain: string; name: string } | null>(openDomain ? { domain: openDomain, name: "" } : null);
  const [scope, setScope] = useState<Scope>(params.get("saved") === "1" ? "saved" : "all");
  const [listId, setListId] = useState(params.get("list") || "");
  const runs = useRuns(ctx.actor, ctx.version, 50);
  const list = scope === "saved" ? runs?.find((r) => r.id === listId) : undefined;
  const resultsVersion = `${ctx.version}:${list?.status || ""}:${list?.counts?.resultAccounts || 0}`;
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
  const openList = (id: string) => { setListId(id); changeScope("saved"); ctx.go("overview", { saved: "1", list: id }); };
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
    <div className="@container -mx-4 -mb-4 border-t border-slate-200">
      <IcpForm variant="targeting" value={icp} onChange={changeIcp} errors={errors} actor={ctx.actor} hideModeSwitch
        hideSide={!sideOpen} hideIndustries={scope === "saved"} stickySide
        sideHead={(
          <div className="space-y-3">
            <ScopeSwitch value={scope} onChange={changeScope} counts={counts} loading={counting && !company} />
            {scope === "saved" && <ListPicker ctx={ctx} runs={runs} value={listId} onChange={(id) => { setListId(id); setCompany(null); }} />}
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
            version={resultsVersion} onOpenList={openList} onListChanged={() => ctx.refresh(true)} filtersHidden={!sideOpen} onToggleFilters={() => setSideOpen((o) => !o)} />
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
