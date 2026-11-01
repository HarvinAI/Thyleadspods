"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { useToast } from "@/components/enterprise/sdr/accounts/ui";
import { prefetchDb, useDb } from "@/components/enterprise/data-building/shared";
import Overview, { type OverviewResp } from "@/components/enterprise/data-building/overview";
import Candidates from "@/components/enterprise/data-building/candidates";
import ActiveTal from "@/components/enterprise/data-building/active-tal";
import TalLeads from "@/components/enterprise/data-building/tal-leads";
import Exclusions from "@/components/enterprise/data-building/exclusions";
import ActivityTab from "@/components/enterprise/data-building/activity";
import BuildWizard from "@/components/enterprise/data-building/build-wizard";
import BuildView from "@/components/enterprise/data-building/build-view";
import BuildsList from "@/components/enterprise/data-building/builds-list";
import JourneyPicker from "@/components/enterprise/data-building/journeys";
import ProfileEditor from "@/components/enterprise/data-building/profile-editor";
import CompanyProfile from "@/components/enterprise/data-building/company-profile";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

export type Tab = "overview" | "builds" | "exclusions" | "activity" | "company" | "candidates" | "tal" | "leads";

const BUILDING_TABS: Array<{ key: Tab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "candidates", label: "Discover" },
  { key: "builds", label: "Lists" },
  { key: "exclusions", label: "Exclusions" },
  { key: "activity", label: "Activity" },
  { key: "company", label: "Company Profile" },
];

const TAL_TABS: Array<{ key: Tab; label: string }> = [
  { key: "tal", label: "Companies" },
  { key: "leads", label: "People" },
];

const TAL_KEYS: Tab[] = ["tal", "leads"];
const pathFor = (t: Tab) => (TAL_KEYS.includes(t) ? "/active-tal" : "/data-building");

const TITLE: Record<"building" | "tal", { title: string; sub: string }> = {
  building: { title: "Data Building", sub: "Configure Target Profiles, upload data, enrich companies and people, and review recommendations." },
  tal: { title: "Target List", sub: "The companies your SDR team is actively targeting, and the people at each." },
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
};

export default function DataBuilding({ section = "building" }: { section?: "building" | "tal" }) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const pathname = usePathname() || "/data-building";
  const params = useSearchParams();
  const tabs = section === "tal" ? TAL_TABS : BUILDING_TABS;
  const raw = params.get("tab") || "";
  const tab = (tabs.some((t) => t.key === raw) ? raw : tabs[0].key) as Tab;
  const mode = params.get("mode") || "";
  const buildId = params.get("build") || "";
  const editId = params.get("edit") || "";
  const [version, setVersion] = useState(0);
  const [toast, say] = useToast();
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const ov = useDb<OverviewResp>(actor, { view: "overview" }, version);

  useEffect(() => {
    if (!actor) return;
    const first = section === "tal" ? [TAB_QUERIES.tal, TAB_QUERIES.leads] : [TAB_QUERIES.candidates, TAB_QUERIES.dbleads];
    const rest = section === "tal" ? [TAB_QUERIES.candidates, TAB_QUERIES.dbleads] : [TAB_QUERIES.tal, TAB_QUERIES.leads];
    const t1 = window.setTimeout(() => first.forEach((q) => prefetchDb(actor, q)), 150);
    const t2 = window.setTimeout(() => rest.forEach((q) => prefetchDb(actor, q)), 2500);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, [actor, section]);

  const refresh = useCallback((fresh?: boolean) => { if (fresh) ov.markFresh(); setVersion((v) => v + 1); }, [ov]);
  const push = useCallback((sp: URLSearchParams, path = "/data-building") => { const qs = sp.toString(); router.push(`${path}${qs ? `?${qs}` : ""}`); }, [router]);
  const go = useCallback((t: Tab, extra?: Record<string, string>) => {
    const sp = new URLSearchParams();
    if (t !== "overview" && t !== "tal") sp.set("tab", t);
    for (const [k, v] of Object.entries(extra || {})) if (v) sp.set(k, v);
    push(sp, pathFor(t));
  }, [push]);
  const start = useCallback((journey?: "enrich" | "generate") => push(new URLSearchParams({ mode: journey || "start" })), [push]);

  const ctx: Ctx = {
    actor, version, refresh, say, go,
    openAccount: (a) => {
      const here = `${pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      router.push(`/accounts/${encodeURIComponent(a.domain)}?p=${encodeURIComponent(a.projectId)}&from=${encodeURIComponent(here)}`);
    },
    openUpload: () => start("enrich"),
    createProfile: () => start(),
    editProfile: (id) => push(new URLSearchParams({ tab: "builds", edit: id })),
    headerSlot,
  };

  const s = ov.data?.summary;
  const focused = section === "building" && (mode === "start" || mode === "enrich" || mode === "generate" || mode === "company" || !!buildId || !!editId);

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px] @container">
      {section === "building" && mode === "start" && <JourneyPicker onPick={start} onBack={() => go("overview")} full />}
      {section === "building" && mode === "company" && <CompanyProfile ctx={ctx} onDone={() => go("overview")} onBack={() => go("overview")} />}
      {section === "building" && (mode === "enrich" || mode === "generate") && <BuildWizard ctx={ctx} journey={mode} onExit={() => go("overview")} onStarted={(id) => push(new URLSearchParams({ build: id }))} />}
      {section === "building" && buildId && !mode && <BuildView ctx={ctx} id={buildId} onBack={() => go("builds")} />}
      {section === "building" && editId && !mode && !buildId && <ProfileEditor ctx={ctx} id={editId} onExit={() => go("builds")} />}

      {!focused && (
        <>
          <div className="flex flex-wrap @min-[900px]:flex-nowrap items-center justify-between gap-x-6 gap-y-3 mb-4">
            <div className="min-w-0 flex-1">
              <h1 className="text-[28px] leading-tight font-semibold text-slate-900">{TITLE[section].title}</h1>
              <p className="text-[14.5px] text-slate-500 mt-1">{TITLE[section].sub}</p>
            </div>
            <div className="flex flex-wrap @min-[900px]:flex-nowrap items-center justify-end gap-3 shrink-0">
              <div ref={setHeaderSlot} className="flex flex-wrap items-center gap-2.5 empty:hidden" />
              <HeadCorner />
            </div>
          </div>

          <nav className="flex items-end gap-1 border-b border-slate-200 mb-5 overflow-x-auto overflow-y-hidden" aria-label={`${TITLE[section].title} sections`}>
            {tabs.map((t) => (
              <button key={t.key} type="button" onClick={() => go(t.key)}
                className={cx("relative h-11 px-4 text-[14px] font-semibold whitespace-nowrap transition-colors", tab === t.key ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
                {t.label}
                {t.key === "tal" && s ? <span className="ml-1.5 text-[11.5px] font-bold text-slate-400 tabular-nums">{s.tal.toLocaleString()}</span> : null}
                {tab === t.key && <span className="absolute left-2 right-2 -bottom-px h-[2px] rounded-t bg-slate-900" />}
              </button>
            ))}
          </nav>

          {tab === "overview" && <Overview ctx={ctx} data={ov.data} loading={ov.loading && !ov.data} error={ov.error} onStart={start} />}
          {tab === "builds" && <BuildsList ctx={ctx} onStart={start} />}
          {tab === "exclusions" && <Exclusions ctx={ctx} />}
          {tab === "activity" && <ActivityTab ctx={ctx} />}
          {tab === "company" && <CompanyProfile ctx={ctx} embedded onDone={() => ctx.refresh()} onBack={() => go("overview")} />}
          {tab === "candidates" && <Candidates ctx={ctx} initialProfile={params.get("profile") || ""} />}
          {tab === "tal" && <ActiveTal ctx={ctx} />}
          {tab === "leads" && <TalLeads ctx={ctx} />}
        </>
      )}

      {toast}
    </div>
  );
}
