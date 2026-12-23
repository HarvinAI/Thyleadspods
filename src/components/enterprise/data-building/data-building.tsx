"use client";

import { GlideTabs } from "@/components/ui/motion";
import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { useToast } from "@/components/enterprise/sdr/accounts/ui";
import { prefetchDb, useDb } from "@/components/enterprise/data-building/shared";
import Overview, { type OverviewResp } from "@/components/enterprise/data-building/overview";
import Candidates from "@/components/enterprise/data-building/candidates";
import PeopleTab from "@/components/enterprise/data-building/explore/people-tab";
import ActiveTal from "@/components/enterprise/data-building/active-tal";
import TalLeads from "@/components/enterprise/data-building/tal-leads";
import Exclusions from "@/components/enterprise/data-building/exclusions";
import ActivityTab from "@/components/enterprise/data-building/activity";
import BuildWizard from "@/components/enterprise/data-building/build-wizard";
import BuildView from "@/components/enterprise/data-building/build-view";
import { prefetchRuns } from "@/components/enterprise/data-building/builds-list";
import JourneyPicker from "@/components/enterprise/data-building/journeys";
import ProfileEditor from "@/components/enterprise/data-building/profile-editor";
import CompanyProfile, { useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import { markWelcomeSeen, welcomeSeen } from "@/components/enterprise/onboarding/get-started";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { DATA_BUILDING_ONLY } from "@/lib/enterprise/modules";
import { DB_SECTIONS, dbHref, dbPath, dbTabOfPath, legacyDbHref } from "@/lib/enterprise/db-nav";
import { softPush } from "@/lib/enterprise/soft-nav";
import { withBase } from "@/lib/base-path";

export type Tab = "overview" | "people" | "builds" | "exclusions" | "activity" | "company" | "candidates" | "tal" | "leads";

type TabDef = { key: Tab; label: string };

const BUILDING_TABS: TabDef[] = [
  { key: "overview", label: "Build" },
  { key: "people", label: "People" },
  { key: "candidates", label: "Discover" },
  { key: "builds", label: "List" },
  { key: "exclusions", label: "Exclusions" },
  { key: "activity", label: "Activity" },
  { key: "company", label: "Company Profile" },
];

const TAL_TABS: TabDef[] = [
  { key: "tal", label: "Companies" },
  { key: "leads", label: "People" },
];

const TAL_KEYS: Tab[] = ["tal", "leads"];
const pathFor = (t: Tab) => (TAL_KEYS.includes(t) ? "/active-tal" : dbPath(t));

const TITLE: Record<"building" | "tal", { title: string; sub: string }> = {
  building: { title: "Data Building", sub: "Configure Target Profiles, upload data, enrich companies and people, and review recommendations." },
  tal: { title: "Target List", sub: "The companies your team is actively targeting." },
};

const TAB_QUERIES = {
  candidates: { view: "candidates", sort: "-score", page: 1, per: 25 },
  dbleads: { view: "dbleads", segment: "all", page: 1, per: 25 },
  tal: { view: "tal", sort: "-score", page: 1, per: 10 },
  leads: { view: "leads", page: 1, per: 25 },
};

export type Ctx = {
  actor: string;
  version: number;
  refresh: (fresh?: boolean) => void;
  say: (ok: boolean, text: string) => void;
  go: (tab: Tab, extra?: Record<string, string>) => void;
  openAccount: (a: { projectId: string; domain: string }) => void;
  openUpload: () => void;
  createProfile: () => void;
  editProfile: (id: string) => void;
  headerSlot: HTMLElement | null;
  headerLeft: HTMLElement | null;
};

export default function DataBuilding({ section = "building" }: { section?: "building" | "tal" }) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const pathname = usePathname() || "/data-building";
  const params = useSearchParams();
  const tabs = section === "tal" ? TAL_TABS : BUILDING_TABS;
  const listsHome = section === "building" && dbTabOfPath(pathname) === "builds" && !params.get("build") && !params.get("edit") && !params.get("mode");
  const raw = section === "tal" ? params.get("tab") || "" : listsHome ? "overview" : dbTabOfPath(pathname);
  const legacy = section === "building" && !raw;
  const tab = (tabs.some((t) => t.key === raw) ? raw : tabs[0].key) as Tab;
  const mode = params.get("mode") || "";
  const buildId = params.get("build") || "";
  const editId = params.get("edit") || "";
  const welcome = mode === "company" && params.get("welcome") === "1";
  const company = useCompanyContext(actor);
  const [version, setVersion] = useState(0);
  const [toast, say] = useToast();
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const [headerLeft, setHeaderLeft] = useState<HTMLElement | null>(null);
  const ov = useDb<OverviewResp>(actor, { view: "overview" }, version);

  useEffect(() => { if (legacy) window.history.replaceState(null, "", withBase(legacyDbHref(new URLSearchParams(params.toString())))); }, [legacy, params]);

  useEffect(() => { if (listsHome) window.history.replaceState(null, "", withBase(dbHref("overview", { saved: "1" }))); }, [listsHome]);

  useEffect(() => { prefetchRuns(actor); }, [actor]);

  const firstVisit = section === "building" && !legacy && tab === "overview" && !mode && !buildId && !editId && company.ready && !!company.data?.head && !company.filled;
  useEffect(() => {
    if (!firstVisit || !actor || welcomeSeen(actor)) return;
    markWelcomeSeen(actor);
    window.history.replaceState(null, "", withBase(`${dbPath("overview")}?mode=company&welcome=1`));
  }, [firstVisit, actor]);

  useEffect(() => {
    if (!actor) return;
    const order = section === "tal" ? [TAB_QUERIES.tal, TAB_QUERIES.leads, TAB_QUERIES.candidates, TAB_QUERIES.dbleads] : [TAB_QUERIES.candidates, TAB_QUERIES.dbleads, TAB_QUERIES.tal, TAB_QUERIES.leads];
    let stopped = false;
    const t = window.setTimeout(async () => {
      for (const q of order) {
        if (stopped) return;
        await prefetchDb(actor, q).catch(() => undefined);
      }
    }, 800);
    return () => { stopped = true; window.clearTimeout(t); };
  }, [actor, section]);

  const refresh = useCallback((fresh?: boolean) => { if (fresh) ov.markFresh(); setVersion((v) => v + 1); }, [ov]);
  const push = useCallback((sp: URLSearchParams, path = dbPath("overview")) => { const qs = sp.toString(); const href = `${path}${qs ? `?${qs}` : ""}`; if (!softPush(href)) router.push(href); }, [router]);
  const go = useCallback((t: Tab, extra?: Record<string, string>) => {
    const sp = new URLSearchParams();
    if (TAL_KEYS.includes(t) && t !== "tal") sp.set("tab", t);
    for (const [k, v] of Object.entries(extra || {})) if (v) sp.set(k, v);
    push(sp, pathFor(t));
  }, [push]);
  const start = useCallback((journey?: "enrich" | "generate", extra?: Record<string, string>) => push(new URLSearchParams({ mode: journey || "start", ...(extra || {}) })), [push]);

  const ctx: Ctx = {
    actor, version, refresh, say, go,
    openAccount: (a) => {
      const here = `${pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      router.push(`/accounts/${encodeURIComponent(a.domain)}?p=${encodeURIComponent(a.projectId)}&from=${encodeURIComponent(here)}`);
    },
    openUpload: () => start("enrich"),
    createProfile: () => start(),
    editProfile: (id) => push(new URLSearchParams({ edit: id }), dbPath("builds")),
    headerSlot, headerLeft,
  };

  const s = ov.data?.summary;
  const sec = DATA_BUILDING_ONLY && section === "building" ? DB_SECTIONS.find((x) => x.tab === tab) : undefined;
  const heading = sec ? { title: sec.label, sub: sec.sub } : TITLE[section];
  const focused = section === "building" && (mode === "start" || mode === "enrich" || mode === "generate" || mode === "company" || !!buildId || !!editId);

  const wide = !!sec && tab === "overview" && !focused && params.get("how") !== "upload";

  return (
    <div className={cx("pt-2 @container", wide ? "px-4" : "px-8 max-w-[1680px]", sec && tab === "overview" && !focused ? "pb-4" : "pb-10")}>
      {section === "building" && mode === "start" && <JourneyPicker onPick={start} onBack={() => go("overview")} full />}
      {section === "building" && mode === "company" && <CompanyProfile ctx={ctx} first={welcome} onDone={() => go("overview")} onBack={() => go("overview")} onSkip={welcome ? () => go("overview") : undefined} />}
      {section === "building" && (mode === "enrich" || mode === "generate") && <BuildWizard ctx={ctx} journey={mode} fromRun={params.get("from") || ""} uploadKind={params.get("kind") === "leads" ? "leads" : "accounts"} onExit={() => go("overview")} onStarted={(id) => push(new URLSearchParams({ build: id }), dbPath("overview"))} />}
      {section === "building" && buildId && !mode && <BuildView ctx={ctx} id={buildId} onBack={() => go("overview", { saved: "1", list: buildId })} onSaved={() => go("overview", { saved: "1" })} />}
      {section === "building" && editId && !mode && !buildId && <ProfileEditor ctx={ctx} id={editId} onExit={() => go("overview", { saved: "1" })} />}

      {!focused && (
        <>
          <header className={cx("flex flex-wrap @min-[900px]:flex-nowrap justify-between gap-x-6 gap-y-3", wide ? "items-center mb-2" : sec && tab === "overview" ? "pt-2 items-center mb-4" : "pt-2 items-start mb-5")}>
            <div className="min-w-0 flex-1">
              {sec && tab === "overview" ? <div ref={setHeaderLeft} className="flex min-h-[44px] items-center" /> : (
                <>
                  <h1 className="text-[26px] leading-tight font-semibold tracking-tight text-slate-900">{heading.title}</h1>
                  <p className="text-[14px] text-slate-500 mt-1">{heading.sub}</p>
                </>
              )}
            </div>
            <div className="flex flex-wrap @min-[900px]:flex-nowrap items-center justify-end gap-3 shrink-0">
              <div ref={setHeaderSlot} className="flex flex-wrap items-center gap-2.5 empty:hidden" />
              <HeadCorner />
            </div>
          </header>

          {section === "tal" ? (
            <GlideTabs label="Target List" size="sm" className="mb-4" value={tab} onChange={(k) => go(k)}
              options={tabs.map((t) => ({ key: t.key, label: <>{t.label}{t.key === "tal" && s ? <span className="text-[12px] text-slate-400 tabular-nums">{s.tal.toLocaleString()}</span> : null}</> }))} />
          ) : sec ? null : (
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-slate-200 mb-6">
            <nav className="flex items-end gap-0.5 overflow-x-auto overflow-y-hidden -mb-px" aria-label={`${TITLE[section].title} sections`}>
              {tabs.map((t) => {
                const on = tab === t.key;
                return (
                  <button key={t.key} type="button" onClick={() => go(t.key)} aria-current={on ? "page" : undefined}
                    className={cx("relative inline-flex items-center gap-2 h-11 px-3 text-[14px] font-medium whitespace-nowrap border-b-2 transition-colors",
                      on ? "text-slate-900 border-slate-900" : "text-slate-500 border-transparent hover:text-slate-800 hover:border-slate-300")}>
                    {t.label}
                    {t.key === "tal" && s ? <span className="inline-flex items-center h-5 px-1.5 rounded-md bg-slate-100 text-[11px] font-semibold text-slate-500 tabular-nums">{s.tal.toLocaleString()}</span> : null}
                  </button>
                );
              })}
            </nav>
          </div>
          )}

          {tab === "overview" && <Overview ctx={ctx} data={ov.data} loading={ov.loading && !ov.data} error={ov.error} onStart={start} />}
          {tab === "exclusions" && <Exclusions ctx={ctx} />}
          {tab === "activity" && <ActivityTab ctx={ctx} />}
          {tab === "company" && <CompanyProfile ctx={ctx} embedded onDone={() => ctx.refresh()} onBack={() => go("overview")} />}
          {tab === "people" && <PeopleTab ctx={ctx} />}
          {tab === "candidates" && <Candidates ctx={ctx} initialProfile={params.get("profile") || ""} />}
          {tab === "tal" && <ActiveTal ctx={ctx} />}
          {tab === "leads" && <TalLeads ctx={ctx} />}
        </>
      )}

      {toast}
    </div>
  );
}
