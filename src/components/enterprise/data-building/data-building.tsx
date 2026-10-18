"use client";

import { useCallback, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { useToast } from "@/components/enterprise/sdr/accounts/ui";
import { ImportModal } from "@/components/enterprise/sdr/accounts/sdr-accounts";
import { Sparkles } from "lucide-react";
import { Btn, dbPost, UsageBar, useDb } from "@/components/enterprise/data-building/shared";
import Overview, { CapacityModal, type OverviewResp } from "@/components/enterprise/data-building/overview";
import IcpWizard from "@/components/enterprise/data-building/icp-wizard";
import Profiles from "@/components/enterprise/data-building/profiles";
import Candidates from "@/components/enterprise/data-building/candidates";
import ActiveTal from "@/components/enterprise/data-building/active-tal";
import TalLeads from "@/components/enterprise/data-building/tal-leads";
import Exclusions from "@/components/enterprise/data-building/exclusions";
import ActivityTab from "@/components/enterprise/data-building/activity";

export type Tab = "overview" | "profiles" | "candidates" | "tal" | "leads" | "exclusions" | "activity";

const TABS: Array<{ key: Tab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "profiles", label: "ICP Profiles" },
  { key: "candidates", label: "Recommendations" },
  { key: "tal", label: "Active TAL" },
  { key: "leads", label: "Stakeholders" },
  { key: "exclusions", label: "Exclusions" },
  { key: "activity", label: "Activity" },
];

const SUBTITLE: Record<Tab, string> = {
  overview: "Build, manage and enrich your target account list",
  profiles: "Your ideal customer profiles. Harvin scores every account in your database against them.",
  candidates: "High fit accounts Harvin found in your database. Review them and add the best to your Active TAL.",
  tal: "Accounts Harvin is actively maintaining and your SDR team is currently targeting.",
  leads: "Stakeholders at the accounts in your Active TAL.",
  exclusions: "Accounts kept out of your TAL: rejected, archived, replaced, Do Not Contact and junk.",
  activity: "Everything that changed in your data, and where your Active TAL still needs enrichment.",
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

export default function DataBuilding() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const pathname = usePathname() || "/data-building";
  const params = useSearchParams();
  const tab = (TABS.some((t) => t.key === params.get("tab")) ? params.get("tab") : "overview") as Tab;
  const mode = params.get("mode") || "";
  const editId = params.get("id") || "";
  const [version, setVersion] = useState(0);
  const [toast, say] = useToast();
  const [upload, setUpload] = useState(false);
  const [capacity, setCapacity] = useState(false);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const ov = useDb<OverviewResp>(actor, { view: "overview" }, version);

  const refresh = useCallback((fresh?: boolean) => { if (fresh) ov.markFresh(); setVersion((v) => v + 1); }, [ov]);
  const go = useCallback((t: Tab, extra?: Record<string, string>) => {
    const sp = new URLSearchParams();
    if (t !== "overview") sp.set("tab", t);
    for (const [k, v] of Object.entries(extra || {})) if (v) sp.set(k, v);
    const qs = sp.toString();
    router.push(`${pathname}${qs ? `?${qs}` : ""}`);
  }, [router, pathname]);

  const ctx: Ctx = {
    actor, version, refresh, say, go,
    openAccount: (a) => {
      const here = `${pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      router.push(`/accounts/${encodeURIComponent(a.domain)}?p=${encodeURIComponent(a.projectId)}&from=${encodeURIComponent(here)}`);
    },
    openUpload: () => setUpload(true),
    createProfile: () => router.push(`${pathname}?tab=profiles&mode=create`),
    editProfile: (id) => router.push(`${pathname}?tab=profiles&mode=edit&id=${encodeURIComponent(id)}`),
    headerSlot,
  };

  const s = ov.data?.summary;
  const base = ov.data;
  const wizard = tab === "profiles" && (mode === "create" || mode === "edit");

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px] @container">
      {wizard ? (
        <IcpWizard ctx={ctx} editId={mode === "edit" ? editId : ""} onExit={() => go("profiles")} />
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 mb-4">
            <div className="min-w-0">
              <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">{tab === "overview" ? "TAL Builder" : TABS.find((t) => t.key === tab)?.label}</h1>
              <p className="text-[15px] text-slate-500 mt-1">{SUBTITLE[tab]}</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <UsageBar used={s?.talCompany || 0} limit={s?.limit || 5000} />
              {tab === "overview" && <Btn onClick={() => setCapacity(true)} icon={<Sparkles size={16} />} className="h-11 border-[#F3C3AE] text-[#C94C1E] hover:bg-[#FEF3EE]">Add TAL Capacity</Btn>}
              <div ref={setHeaderSlot} className="flex flex-wrap items-center gap-2.5 empty:hidden" />
            </div>
          </div>

          <nav className="flex items-end gap-1 border-b border-slate-200 mb-5 overflow-x-auto overflow-y-hidden" aria-label="TAL Builder sections">
            {TABS.map((t) => (
              <button key={t.key} type="button" onClick={() => go(t.key)}
                className={cx("relative h-11 px-4 text-[14px] font-semibold whitespace-nowrap transition-colors",
                  tab === t.key ? "text-[#C94C1E]" : "text-slate-500 hover:text-slate-800")}>
                {t.label}
                {t.key === "tal" && s ? <span className="ml-1.5 text-[11.5px] font-bold text-slate-400 tabular-nums">{s.tal.toLocaleString()}</span> : null}
                {tab === t.key && <span className="absolute left-2 right-2 -bottom-px h-[3px] rounded-t bg-[#C94C1E]" />}
              </button>
            ))}
          </nav>

          {tab === "overview" && <Overview ctx={ctx} data={ov.data} loading={ov.loading && !ov.data} error={ov.error} />}
          {tab === "profiles" && <Profiles ctx={ctx} />}
          {tab === "candidates" && <Candidates ctx={ctx} initialProfile={params.get("profile") || ""} />}
          {tab === "tal" && <ActiveTal ctx={ctx} />}
          {tab === "leads" && <TalLeads ctx={ctx} />}
          {tab === "exclusions" && <Exclusions ctx={ctx} />}
          {tab === "activity" && <ActivityTab ctx={ctx} />}
        </>
      )}

      {upload && (
        <ImportModal actor={actor} projects={base?.projects || []} live label={base?.head ? "SDR workspace" : "Client"}
          onClose={() => setUpload(false)}
          onError={(m) => say(false, m)}
          onDone={async (msg) => {
            setUpload(false);
            say(true, `${msg} Scoring against your active ICP profiles…`);
            const r = await dbPost(actor, { action: "logUpload", detail: msg.replace(/^Imported accounts:\s*/, "") });
            refresh(true);
            if (r.ok && Number(r.json.profiles) > 0) say(true, "Upload scored against your ICP profiles. New matches are in Accounts.");
          }} />
      )}
      {capacity && <CapacityModal used={s?.talCompany || 0} limit={s?.limit || 5000} onClose={() => setCapacity(false)} />}
      {toast}
    </div>
  );
}
