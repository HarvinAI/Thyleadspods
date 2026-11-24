"use client";

import { useCallback, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { cx } from "@/components/enterprise/head/kit";
import { useToast } from "@/components/enterprise/sdr/accounts/ui";
import Overview from "@/components/enterprise/inbound/overview";
import Enquiries from "@/components/enterprise/inbound/enquiries";
import Qualification from "@/components/enterprise/inbound/qualification";
import ProfileEditor from "@/components/enterprise/inbound/profile-editor";
import ProfileDetail from "@/components/enterprise/inbound/profile-detail";
import Routing from "@/components/enterprise/inbound/routing";
import RuleEditor from "@/components/enterprise/inbound/rule-editor";
import RoutingTest from "@/components/enterprise/inbound/routing-test";
import Connect from "@/components/enterprise/inbound/connect";
import SourceDetail from "@/components/enterprise/inbound/source-detail";
import Activity from "@/components/enterprise/inbound/activity";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

export type InTab = "overview" | "enquiries" | "qualification" | "routing" | "connect" | "activity";

const TABS: Array<{ key: InTab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "enquiries", label: "Enquiries" },
  { key: "qualification", label: "Qualification rules" },
  { key: "routing", label: "Routing rules" },
  { key: "connect", label: "Lead sources" },
  { key: "activity", label: "Activity" },
];

export type InCtx = {
  actor: string;
  version: number;
  refresh: () => void;
  say: (ok: boolean, text: string) => void;
  go: (tab: InTab, extra?: Record<string, string>) => void;
};

export default function Inbound() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const pathname = usePathname() || "/inbound";
  const params = useSearchParams();
  const raw = params.get("tab") || "";
  const tab = (TABS.some((t) => t.key === raw) ? raw : "overview") as InTab;
  const [version, setVersion] = useState(0);
  const [toast, say] = useToast();

  const go = useCallback((t: InTab, extra?: Record<string, string>) => {
    const sp = new URLSearchParams();
    if (t !== "overview") sp.set("tab", t);
    for (const [k, v] of Object.entries(extra || {})) if (v) sp.set(k, v);
    const qs = sp.toString();
    router.push(`${pathname}${qs ? `?${qs}` : ""}`);
  }, [router, pathname]);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const ctx: InCtx = { actor, version, refresh, say, go };

  const profile = params.get("profile") || "";
  const rule = params.get("rule") || "";
  const source = params.get("source") || "";
  const edit = params.get("edit") === "1";
  const test = params.get("test") === "1";

  let focused: ReactNode = null;
  if (tab === "qualification" && profile && (profile === "new" || edit)) focused = <ProfileEditor key={profile} ctx={ctx} id={profile === "new" ? "" : profile} />;
  else if (tab === "qualification" && profile) focused = <ProfileDetail key={profile} ctx={ctx} id={profile} />;
  else if (tab === "routing" && test) focused = <RoutingTest ctx={ctx} />;
  else if (tab === "routing" && rule) focused = <RuleEditor key={rule} ctx={ctx} id={rule === "new" ? "" : rule} />;
  else if (tab === "connect" && source) focused = <SourceDetail key={source} ctx={ctx} id={source} />;

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      {focused || (
        <>
          <div className="mb-4 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-[28px] leading-tight font-semibold text-slate-900">Inbound</h1>
              <p className="text-[14.5px] text-slate-500 mt-1">Capture website enquiries, qualify them automatically and route each good lead to the right SDR.</p>
            </div>
            <HeadCorner />
          </div>
          <nav className="flex items-end gap-1 border-b border-slate-200 mb-5 overflow-x-auto overflow-y-hidden" aria-label="Inbound sections">
            {TABS.map((t) => (
              <button key={t.key} type="button" onClick={() => go(t.key)}
                className={cx("relative h-11 px-4 text-[14px] font-semibold whitespace-nowrap transition-colors", tab === t.key ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
                {t.label}
                {tab === t.key && <span className="absolute left-2 right-2 -bottom-px h-[2px] rounded-t bg-slate-900" />}
              </button>
            ))}
          </nav>
          {tab === "overview" && <Overview ctx={ctx} />}
          {tab === "enquiries" && <Enquiries ctx={ctx} initial={{ status: params.get("status") || "", source: params.get("src") || "", open: params.get("enquiry") || "" }} />}
          {tab === "qualification" && <Qualification ctx={ctx} />}
          {tab === "routing" && <Routing ctx={ctx} />}
          {tab === "connect" && <Connect ctx={ctx} start={params.get("new") || ""} />}
          {tab === "activity" && <Activity ctx={ctx} />}
        </>
      )}
      {toast}
    </div>
  );
}
