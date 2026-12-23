"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { cx } from "@/components/enterprise/head/kit";
import IcpForm, { type IcpDraft, type LookalikePick } from "@/components/enterprise/data-building/icp-form";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { Drawer } from "@/components/enterprise/data-building/explore/drawer";
import PeopleTab from "@/components/enterprise/data-building/explore/people-tab";
import { peopleQuery } from "@/components/enterprise/data-building/db-leads";
import { useDb } from "@/components/enterprise/data-building/shared";
import ListPicker from "@/components/enterprise/data-building/explore/list-picker";
import { ALL_LISTS, profileOfRun, useRuns } from "@/components/enterprise/data-building/builds-list";
import CompanySearch from "@/components/enterprise/data-building/explore/company-search";
import CompanyPanel from "@/components/enterprise/data-building/explore/company-panel";
import IndustryResults, { type Counts } from "@/components/enterprise/data-building/explore/industry-results";
import { searchCompanies, type Row, type Scope } from "@/components/enterprise/data-building/explore/api";

const compactN = (v: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);

type SwitchOption<T extends string> = { key: T; label: string; count: string };

function Switch<T extends string>({ label, value, onChange, options, loading }: { label: string; value: T; onChange: (v: T) => void; options: Array<SwitchOption<T>>; loading: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx("w-full grid gap-1 p-1 rounded-xl border border-slate-200 bg-white", options.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
      {options.map((o) => {
        const on = value === o.key;
        return (
          <button key={o.key} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.key)}
            className={cx("flex flex-col items-center gap-1 py-1.5 rounded-lg transition-colors", on ? "bg-[var(--select-soft,#FAEFF1)] text-slate-900" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800")}>
            <span className="text-[12.5px] font-medium">{o.label}</span>
            <span className={cx("min-w-[42px] px-1.5 h-[18px] grid place-items-center rounded bg-slate-100 font-mono text-[11px] tabular-nums transition-opacity", loading && "animate-pulse opacity-50", on ? "text-slate-900" : "text-slate-600")}>{o.count}</span>
          </button>
        );
      })}
    </div>
  );
}

const shortCount = (v: number | undefined) => (v == null ? "–" : compactN(v));

export default function Explore({ ctx, icp, onIcp, errors, openDomain = "", onBuildLookalike, lookalikeLocked, profileId: forProfile, profiles, listsOnly = false, finding }: {
  ctx: Ctx; icp: IcpDraft; onIcp: (v: IcpDraft) => void; errors: Record<string, string>;
  openDomain?: string; onBuildLookalike: (pick: LookalikePick) => void; lookalikeLocked: boolean;
  profileId: string; profiles: Array<{ id: string; name: string; own: boolean }>; listsOnly?: boolean; finding: boolean;
}) {
  const params = useSearchParams();
  const [sideOpen, setSideOpen] = useState(true);
  const [company, setCompany] = useState<{ domain: string; name: string } | null>(openDomain ? { domain: openDomain, name: "" } : null);
  const [scope, setScope] = useState<Scope>(listsOnly || params.get("saved") === "1" ? "saved" : "all");
  const pathname = usePathname() || "";
  const [view, setView] = useState<"companies" | "people">(listsOnly && (params.get("view") === "people" || pathname.endsWith("/people")) ? "people" : "companies");
  const [askedLists, setLists] = useState(() => (params.get("list") || "").split(",").filter(Boolean));
  const runs = useRuns(ctx.actor, ctx.version, ALL_LISTS);
  const listIds = listsOnly && runs ? askedLists.filter((id) => runs.some((r) => r.id === id)) : askedLists;
  const listId = listIds.join(",");
  const picked = scope === "saved" ? (runs || []).filter((r) => listIds.includes(r.id)) : [];
  const resultsVersion = `${ctx.version}:${picked.map((r) => `${r.status}.${r.counts?.resultAccounts || 0}`).join(":")}`;
  const listsTitle = picked.length === 1 ? picked[0].name || "Untitled list" : picked.length > 1 ? `${picked.length} lists` : "All lists";
  const people = useDb<{ total: number }>(listsOnly ? ctx.actor : "", peopleQuery(listId ? { lists: listId } : {}), ctx.version);
  const owners = Array.from(new Set(picked.map((r) => profileOfRun(r, profiles.map((p) => p.id)))));
  const profileId = listsOnly ? (owners.length === 1 ? owners[0] : "own") : forProfile;
  const profile = profiles.find((p) => p.id === profileId);
  const profileName = profile && !profile.own ? profile.name : "your company";
  const inPeople = listsOnly && view === "people";
  const [counts, setCounts] = useState<Counts | null>(null);
  const [counting, setCounting] = useState(true);
  const [drawer, setDrawer] = useState<{ domain: string; name: string; scored: boolean } | null>(null);
  const openCompany = (r: { domain: string; name: string }, scored = false) => { if (r.domain) setDrawer({ domain: r.domain, name: r.name, scored }); };
  const close = useCallback(() => setDrawer(null), [setDrawer]);
  const [kept, setKept] = useState<string[]>([]);
  const changeScope = (s: Scope) => {
    if (s === "saved" && scope !== "saved") { setKept(icp.industries); if (icp.industries.length) onIcp({ ...icp, industries: [] }); }
    if (s !== "saved" && scope === "saved" && kept.length) onIcp({ ...icp, industries: kept });
    setScope(s);
    setCompany(null);
  };
  const openList = (id: string) => { if (listsOnly) setLists([id]); ctx.go("builds", { list: id }); };
  const pickCompany = (c: { domain: string; name: string }) => { setCompany(c); if (icp.industries.length) { setCounts(null); onIcp({ ...icp, industries: [] }); } };
  const changeIcp = (v: IcpDraft) => { onIcp(v); if (company && v.industries.length) setCompany(null); };
  const keepCounts = useCallback((c: Counts | null, loading: boolean) => { setCounting(loading); if (c || !loading) setCounts(c); }, [setCounting, setCounts]);

  const filtered = icp.sizeMin != null || icp.sizeMax != null || icp.criteria.length > 0 || [icp.locations, icp.excludeLocations, icp.staffLocations, icp.excludeStaffLocations].some((l) => l.length > 0);

  const missing = (!!company && !counts) || inPeople;
  const countKey = missing ? JSON.stringify({ icp, profileId, listId: scope === "saved" ? listId : "", myLists: listsOnly }) : "";
  useEffect(() => {
    if (!countKey) return;
    let live = true;
    const t = window.setTimeout(() => {
      void searchCompanies(ctx.actor, { ...(JSON.parse(countKey) as { icp: unknown; profileId: string; listId: string; myLists: boolean }), offset: 0, per: 1, scope: "all" })
        .then((p) => { if (live && p.counts) setCounts(p.counts); });
    }, 300);
    return () => { live = false; window.clearTimeout(t); };
  }, [ctx.actor, countKey]);

  const picker = <ListPicker ctx={ctx} runs={runs} values={listIds} onChange={(ids) => { setLists(ids); setCompany(null); }} />;
  const viewSwitch = (
    <Switch label="What to show from these lists" value={view} onChange={(v) => { setView(v); setDrawer(null); }} loading={!runs}
      options={[{ key: "companies", label: "Companies", count: shortCount(counts?.saved) }, { key: "people", label: "People", count: shortCount(people.loading ? undefined : people.data?.total) }]} />
  );
  if (inPeople) return (
    <div className="@container -mx-4 -mb-4 border-t border-slate-200">
      <PeopleTab ctx={ctx} title={listsTitle} lists={listId} side={<div className="space-y-3">{viewSwitch}{picker}</div>} />
    </div>
  );

  return (
    <div className="@container -mx-4 -mb-4 border-t border-slate-200">
      <IcpForm variant="targeting" value={icp} onChange={changeIcp} errors={errors} actor={ctx.actor} hideModeSwitch
        hideSide={!sideOpen} hideIndustries={scope === "saved"} stickySide
        sideHead={(
          <div className="space-y-3">
            {listsOnly ? viewSwitch : (
              <Switch label="Which companies to show" value={scope} onChange={changeScope} loading={counting && !company} options={[
                { key: "all", label: "Total", count: counts?.records ? `${compactN(counts.records)} records` : shortCount(counts?.all) },
                { key: "new", label: "Net New", count: shortCount(counts?.new) }, { key: "saved", label: "Saved", count: shortCount(counts?.saved) },
              ]} />
            )}
            {scope === "saved" && picker}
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
          <IndustryResults actor={ctx.actor} icp={icp} scope={scope} listId={scope === "saved" ? listId : ""} myLists={listsOnly} title={listsOnly ? listsTitle : ""} profileId={profileId} profileName={profileName} compact={sideOpen}
            onCounts={keepCounts} onOpen={openCompany} selected={drawer?.domain} onReset={onReset}
            version={resultsVersion} onOpenList={openList} onListChanged={() => ctx.refresh(true)} filtersHidden={!sideOpen} onToggleFilters={() => setSideOpen((o) => !o)} />
        )} />

      {drawer && (
        <Drawer onClose={close}>
          <CompanyPanel key={drawer.domain} scored={drawer.scored} actor={ctx.actor} domain={drawer.domain} fallbackName={drawer.name} layout="drawer" icp={icp} profileId={profileId} onClose={close}
            onOpenCompany={(r) => openCompany(r, drawer.scored)} onBuildLookalike={onBuildLookalike} building={finding} locked={lookalikeLocked} filtered={filtered} />
        </Drawer>
      )}
    </div>
  );
}
