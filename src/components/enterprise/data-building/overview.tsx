"use client";

import { useState } from "react";
import { Archive, BadgeCheck, Building2, FileUp, Layers, ShieldBan, Target, UserCheck, UserMinus, Users, XCircle, ListPlus } from "lucide-react";
import { CREDIT_RATES, creditsLabel } from "@/lib/enterprise/pricing";
import { GlideTabs } from "@/components/ui/motion";
import BuildWizard from "@/components/enterprise/data-building/build-wizard";
import { GhostBtn, Modal } from "@/components/enterprise/sdr/accounts/ui";
import type { Base, Summary } from "@/components/enterprise/data-building/shared";
import { useRuns } from "@/components/enterprise/data-building/builds-list";
import { useCompanyContext } from "@/components/enterprise/data-building/company-profile";
import GetStarted, { getStartedSteps } from "@/components/enterprise/onboarding/get-started";
import type { Ctx } from "@/components/enterprise/data-building/data-building";

export type Activity = { kind: string; title: string; detail: string; actor: string; at: string | null };

export type OverviewResp = Base & {
  summary: Summary;
  activity: Activity[];
  metrics: {
    active: number; available: number; newRecommendations: number; stakeholders: number; perAccount: number;
    contactable: number; contactablePct: number; changes: number; changeLimit: number;
  };
  attention: { recommendations: number; review: number; noStakeholders: number; slots: number };
};

export const ACTIVITY_ICON: Record<string, { icon: React.ComponentType<{ size?: number }>; cls: string }> = {
  icp: { icon: Target, cls: "border border-slate-200 text-slate-500" },
  generate: { icon: ListPlus, cls: "border border-slate-200 text-slate-500" },
  tal_add: { icon: UserCheck, cls: "border border-slate-200 text-slate-500" },
  tal_remove: { icon: UserMinus, cls: "border border-slate-200 text-slate-500" },
  archive: { icon: Archive, cls: "border border-slate-200 text-slate-500" },
  reject: { icon: XCircle, cls: "border border-slate-200 text-slate-500" },
  upload: { icon: FileUp, cls: "border border-slate-200 text-slate-500" },
  dnc: { icon: ShieldBan, cls: "border border-slate-200 text-slate-500" },
  enrich: { icon: BadgeCheck, cls: "border border-slate-200 text-slate-500" },
  assign: { icon: Users, cls: "border border-slate-200 text-slate-500" },
};


export function CapacityModal({ used, limit, onClose }: { used: number; limit: number; onClose: () => void }) {
  return (
    <Modal title="Add Target List capacity" subtitle={`You're using ${used.toLocaleString()} of ${limit.toLocaleString()} Target List slots.`} onClose={onClose}
      footer={<GhostBtn onClick={onClose}>Close</GhostBtn>}>
      <div className="space-y-3 text-[13.5px] text-slate-600">
        <p>Your plan includes {limit.toLocaleString()} actively maintained companies and {(1000).toLocaleString()} Target List changes a month.</p>
        <p>To raise either limit, email <b className="text-slate-900 select-all">support@harvin.ai</b> with your company name and the capacity you need.</p>
        <p className="text-[12.5px] text-slate-500">Need space now? Archive or replace low-fit companies in the Target List tab to free up slots.</p>
      </div>
    </Modal>
  );
}

type Choice = "scratch" | "lookalike" | "upload";

const CHOICES: Array<{ key: Choice; icon: React.ComponentType<{ size?: number }>; title: string; note: string }> = [
  { key: "scratch", icon: Layers, title: "Create from scratch", note: "Pick industries, company size and location. Finding companies is free." },
  { key: "lookalike", icon: Building2, title: "Look-alike", note: `Start from a company you know. ${creditsLabel(CREDIT_RATES.lookalikePerCompany)} per company found; the preview is free.` },
  { key: "upload", icon: FileUp, title: "Upload a list", note: "Bring your own companies or people. Harvin fills the gaps and finds decision makers." },
];

function BuildStart({ ctx }: { ctx: Ctx }) {
  const [choice, setChoice] = useState<Choice>("scratch");
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3" data-tour="tour-create-list">
        <GlideTabs label="How to build the list" size="lg" value={choice} onChange={setChoice}
          options={CHOICES.map((c) => ({ key: c.key, label: c.title, icon: c.icon, title: c.note }))} />
        <div ref={setSlot} className="ml-auto" />
      </div>
      <BuildWizard key={choice} ctx={ctx} embedded pickerSlot={slot} journey={choice === "upload" ? "enrich" : "generate"} startLookalike={choice === "lookalike"}
        onExit={() => setChoice("scratch")} onStarted={(id) => ctx.go("overview", { build: id })} />
    </section>
  );
}

export default function Overview({ ctx, error, onStart }: { ctx: Ctx; data: OverviewResp | null; loading: boolean; error: string; onStart: (j?: "enrich" | "generate", extra?: Record<string, string>) => void }) {
  const allRuns = useRuns(ctx.actor, ctx.version, 50);
  const company = useCompanyContext(ctx.actor, ctx.version);
  const steps = getStartedSteps({
    head: !!company.data?.head, filled: company.filled, runs: allRuns || [],
    go: {
      profile: () => (company.filled ? ctx.go("company") : ctx.go("overview", { mode: "company", welcome: "1" })),
      create: () => onStart("generate"),
      lists: () => ctx.go("builds", { view: "saved" }),
      enrich: () => onStart("enrich"),
    },
  });

  return (
    <div className="space-y-6">
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] text-rose-700">{error}</p>}

      <GetStarted email={ctx.actor} steps={steps} ready={company.ready && !!allRuns} />

      <BuildStart ctx={ctx} />

    </div>
  );
}
