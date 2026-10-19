"use client";

import { useCallback, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Sparkles } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { useToast } from "@/components/enterprise/sdr/accounts/ui";
import { Btn, UsageBar, useDb } from "@/components/enterprise/data-building/shared";
import Overview, { CapacityModal, type OverviewResp } from "@/components/enterprise/data-building/overview";
import Profiles from "@/components/enterprise/data-building/profiles";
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

export type Tab = "overview" | "builds" | "profiles" | "exclusions" | "activity" | "candidates" | "tal" | "leads";

const BUILDER_SUBS: Array<{ key: Tab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "builds", label: "Builds" },
  { key: "profiles", label: "ICP Profiles" },
  { key: "exclusions", label: "Exclusions" },
  { key: "activity", label: "Activity" },
];

const PRIMARY: Array<{ key: "builder" | "candidates" | "tal" | "leads"; label: string }> = [
  { key: "builder", label: "Data Builder" },
  { key: "candidates", label: "New Recommendations" },
  { key: "tal", label: "Active TAL" },
  { key: "leads", label: "Stakeholders" },
];

const TITLE: Record<string, { title: string; sub: string }> = {
  builder: { title: "Data Builder", sub: "Configure ICPs, upload data, enrich accounts and leads, and review generated results." },
  candidates: { title: "New Recommendations", sub: "Accounts that were generated or enriched but aren't in your Active TAL yet." },
  tal: { title: "Active TAL", sub: "Accounts Harvin is actively maintaining and your SDR team is currently targeting." },
  leads: { title: "Stakeholders", sub: "The people at your Active TAL accounts." },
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

const isBuilder = (t: string) => BUILDER_SUBS.some((s) => s.key === t);

export default function DataBuilding() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const pathname = usePathname() || "/data-building";
  const params = useSearchParams();
  const raw = params.get("tab") || "overview";
  const tab = ([...BUILDER_SUBS.map((s) => s.key), "candidates", "tal", "leads"] as string[]).includes(raw) ? (raw as Tab) : "overview";
  const primary = isBuilder(tab) ? "builder" : (tab as "candidates" | "tal" | "leads");
  const mode = params.get("mode") || "";
  const buildId = params.get("build") || "";
  const editId = params.get("edit") || "";
  const [version, setVersion] = useState(0);
  const [toast, say] = useToast();
  const [capacity, setCapacity] = useState(false);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const ov = useDb<OverviewResp>(actor, { view: "overview" }, version);

  const refresh = useCallback((fresh?: boolean) => { if (fresh) ov.markFresh(); setVersion((v) => v + 1); }, [ov]);
  const push = useCallback((sp: URLSearchParams) => { const qs = sp.toString(); router.push(`${pathname}${qs ? `?${qs}` : ""}`); }, [router, pathname]);
  const go = useCallback((t: Tab, extra?: Record<string, string>) => {
    const sp = new URLSearchParams();
    if (t !== "overview") sp.set("tab", t);
    for (const [k, v] of Object.entries(extra || {})) if (v) sp.set(k, v);
    push(sp);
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
    editProfile: (id) => push(new URLSearchParams({ tab: "profiles", edit: id })),
    headerSlot,
  };

  const s = ov.data?.summary;
  const focused = mode === "start" || mode === "enrich" || mode === "generate" || !!buildId || !!editId;

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px] @container">
      {mode === "start" && <JourneyPicker onPick={start} onBack={() => go("overview")} full />}
      {(mode === "enrich" || mode === "generate") && <BuildWizard ctx={ctx} journey={mode} onExit={() => go("overview")} onStarted={(id) => push(new URLSearchParams({ build: id }))} />}
      {buildId && !mode && <BuildView ctx={ctx} id={buildId} onBack={() => go("builds")} />}
      {editId && !mode && !buildId && <ProfileEditor ctx={ctx} id={editId} onExit={() => go("profiles")} />}

      {!focused && (
        <>
          <div className="flex flex-wrap @min-[900px]:flex-nowrap items-center justify-between gap-x-6 gap-y-3 mb-4">
            <div className="min-w-0 flex-1">
              <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">{TITLE[primary].title}</h1>
              <p className="text-[15px] text-slate-500 mt-1">{TITLE[primary].sub}</p>
            </div>
            <div className="flex flex-wrap @min-[900px]:flex-nowrap items-center justify-end gap-3 shrink-0">
              <UsageBar used={s?.talCompany || 0} limit={s?.limit || 5000} compact />
              {primary === "builder" && <Btn onClick={() => setCapacity(true)} icon={<Sparkles size={16} />} className="h-11 border-[#F3C3AE] text-[#C94C1E] hover:bg-[#FEF3EE]">Add TAL Capacity</Btn>}
              <div ref={setHeaderSlot} className="flex flex-wrap items-center gap-2.5 empty:hidden" />
            </div>
          </div>

          <nav className="flex items-end gap-1 border-b border-slate-200 mb-4 overflow-x-auto overflow-y-hidden" aria-label="TAL Builder sections">
            {PRIMARY.map((t) => (
              <button key={t.key} type="button" onClick={() => go(t.key === "builder" ? "overview" : t.key)}
                className={cx("relative h-12 px-5 text-[15px] font-semibold whitespace-nowrap transition-colors", primary === t.key ? "text-[#C94C1E]" : "text-slate-500 hover:text-slate-800")}>
                {t.label}
                {t.key === "tal" && s ? <span className="ml-1.5 text-[11.5px] font-bold text-slate-400 tabular-nums">{s.tal.toLocaleString()}</span> : null}
                {t.key === "candidates" && ov.data?.metrics ? <span className="ml-1.5 text-[11.5px] font-bold text-slate-400 tabular-nums">{ov.data.metrics.newRecommendations.toLocaleString()}</span> : null}
                {primary === t.key && <span className="absolute left-2 right-2 -bottom-px h-[3px] rounded-t bg-[#C94C1E]" />}
              </button>
            ))}
          </nav>

          {primary === "builder" && (
            <div className="flex flex-wrap gap-1.5 mb-5" role="tablist" aria-label="Data Builder sections">
              {BUILDER_SUBS.map((t) => (
                <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => go(t.key)}
                  className={cx("h-9 px-4 rounded-full text-[13.5px] font-semibold transition-colors", tab === t.key ? "bg-slate-900 text-white" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50")}>
                  {t.label}
                </button>
              ))}
            </div>
          )}

          {tab === "overview" && <Overview ctx={ctx} data={ov.data} loading={ov.loading && !ov.data} error={ov.error} onStart={start} />}
          {tab === "builds" && <BuildsList ctx={ctx} onStart={start} />}
          {tab === "profiles" && <Profiles ctx={ctx} />}
          {tab === "exclusions" && <Exclusions ctx={ctx} />}
          {tab === "activity" && <ActivityTab ctx={ctx} />}
          {tab === "candidates" && <Candidates ctx={ctx} initialProfile={params.get("profile") || ""} />}
          {tab === "tal" && <ActiveTal ctx={ctx} />}
          {tab === "leads" && <TalLeads ctx={ctx} />}
        </>
      )}

      {capacity && <CapacityModal used={s?.talCompany || 0} limit={s?.limit || 5000} onClose={() => setCapacity(false)} />}
      {toast}
    </div>
  );
}
