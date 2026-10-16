"use client";

import { useCallback, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { useToast } from "@/components/enterprise/sdr/accounts/ui";
import { ImportModal } from "@/components/enterprise/sdr/accounts/sdr-accounts";
import { dbPost, UsageBar, useDb, type Base, type Summary } from "@/components/enterprise/data-building/shared";
import Overview, { type Activity } from "@/components/enterprise/data-building/overview";
import IcpWizard from "@/components/enterprise/data-building/icp-wizard";
import Profiles from "@/components/enterprise/data-building/profiles";
import Candidates from "@/components/enterprise/data-building/candidates";
import ActiveTal from "@/components/enterprise/data-building/active-tal";
import TalLeads from "@/components/enterprise/data-building/tal-leads";
import ActivityTab from "@/components/enterprise/data-building/activity";
import AccountDrawer from "@/components/enterprise/data-building/account-drawer";

export type Tab = "overview" | "profiles" | "candidates" | "tal" | "leads" | "activity";

const TABS: Array<{ key: Tab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "profiles", label: "ICP Profiles" },
  { key: "candidates", label: "Candidates" },
  { key: "tal", label: "Active TAL" },
  { key: "leads", label: "Leads" },
  { key: "activity", label: "Activity & Enrichment" },
];

const SUBTITLE: Record<Tab, string> = {
  overview: "Build, manage and refine your Target Account List (TAL)",
  profiles: "Your ideal customer profiles. Harvin scores every account in your database against them.",
  candidates: "Accounts matched by Harvin based on your ICP profiles. Review, filter and add relevant accounts.",
  tal: "These are the accounts you are actively targeting. You can add, remove or replace accounts.",
  leads: "Stakeholders at the accounts in your Active TAL.",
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
};

type OverviewResp = Base & { summary: Summary; activity: Activity[] };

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
  const [account, setAccount] = useState<{ projectId: string; domain: string } | null>(null);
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
    openAccount: setAccount,
    openUpload: () => setUpload(true),
    createProfile: () => router.push(`${pathname}?tab=profiles&mode=create`),
    editProfile: (id) => router.push(`${pathname}?tab=profiles&mode=edit&id=${encodeURIComponent(id)}`),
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
              <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">{tab === "overview" ? "Data Building" : TABS.find((t) => t.key === tab)?.label}</h1>
              <p className="text-[15px] text-slate-500 mt-1">{SUBTITLE[tab]}</p>
            </div>
            <div className="flex items-center gap-4 pt-2">
              <UsageBar used={s?.talCompany || 0} limit={s?.limit || 5000} />
            </div>
          </div>

          <nav className="flex items-end gap-1 border-b border-slate-200 mb-5 overflow-x-auto overflow-y-hidden" aria-label="Data Building sections">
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
          {tab === "activity" && <ActivityTab ctx={ctx} />}
        </>
      )}

      {account && <AccountDrawer ctx={ctx} target={account} profiles={base?.profileOptions || []} onClose={() => setAccount(null)} />}
      {upload && (
        <ImportModal actor={actor} projects={base?.projects || []} live label={base?.head ? "SDR workspace" : "Client"}
          onClose={() => setUpload(false)}
          onError={(m) => say(false, m)}
          onDone={async (msg) => {
            setUpload(false);
            say(true, `${msg} Scoring against your active ICP profiles…`);
            const r = await dbPost(actor, { action: "logUpload", detail: msg.replace(/^Imported accounts:\s*/, "") });
            refresh(true);
            if (r.ok && Number(r.json.profiles) > 0) say(true, "Upload scored against your ICP profiles. New matches are in Candidates.");
          }} />
      )}
      {toast}
    </div>
  );
}
