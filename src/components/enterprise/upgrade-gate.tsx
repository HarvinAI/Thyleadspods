"use client";

import { useEffect, useState } from "react";
import { Lock, Sparkles } from "lucide-react";
import { GhostBtn, Modal, PrimaryBtn } from "@/components/enterprise/sdr/accounts/ui";
import { FREE_PLAN } from "@/lib/enterprise/pricing";
import { withBase } from "@/lib/base-path";
import { UPGRADE_EVENT } from "@/lib/enterprise/upgrade-event";

export function UpgradeHost({ canBuy }: { canBuy: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setOpen((e as CustomEvent<string>).detail || "");
    window.addEventListener(UPGRADE_EVENT, on);
    return () => window.removeEventListener(UPGRADE_EVENT, on);
  }, []);
  if (open === null) return null;
  const close = () => setOpen(null);
  return (
    <Modal title="Upgrade your plan" onClose={close} width={500}
      footer={canBuy
        ? <><GhostBtn onClick={close}>Not now</GhostBtn><PrimaryBtn onClick={() => { window.location.href = withBase("/billing"); }}><Sparkles size={14} />See plans</PrimaryBtn></>
        : <PrimaryBtn onClick={close}>Got it</PrimaryBtn>}>
      <div className="space-y-4 text-[14px] leading-relaxed text-slate-700">
        <div className="flex items-start gap-3">
          <span className="grid place-items-center w-10 h-10 shrink-0 rounded-xl bg-[#FEF3EE] text-[#C94C1E]"><Lock size={18} /></span>
          <p>{open || `You're on the free plan, which shows the top ${FREE_PLAN.previewAccounts} companies of each search and their leads.`}</p>
        </div>
        <ul className="space-y-1.5 rounded-xl bg-slate-50 px-4 py-3 text-[13px] text-slate-600">
          <li>See every company and lead your searches find</li>
          <li>Research fields, Data Enrichment and CSV export</li>
          <li>Unlimited seats, with monthly credits that roll over</li>
        </ul>
        {!canBuy && <p className="text-[13px] text-slate-500">Ask an admin on your team to upgrade the plan.</p>}
      </div>
    </Modal>
  );
}
