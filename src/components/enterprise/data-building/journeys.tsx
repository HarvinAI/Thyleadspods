"use client";

import { ArrowLeft, ArrowRight, Building2, FileSpreadsheet, Search } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

const JOURNEYS = [
  {
    key: "enrich" as const,
    icon: FileSpreadsheet,
    title: "Enrich existing data",
    body: "You have a companies sheet, a people sheet, or both. Fill missing fields, find decision-makers and score every company.",
    steps: ["Upload", "Lead titles", "Review and start"],
    cta: "Enrich my data",
  },
  {
    key: "generate" as const,
    icon: Search,
    title: "Generate from scratch",
    body: "No list yet. Tell Harvin which companies and roles to target, and it finds matching companies and their decision-makers.",
    steps: ["Target companies and titles", "Review and start"],
    cta: "Generate accounts",
  },
];

export default function JourneyPicker({ onPick, onBack, full, onCompany }: { onPick: (j: "enrich" | "generate") => void; onBack?: () => void; full?: boolean; onCompany?: () => void }) {
  return (
    <section className={cx(full && "max-w-[1100px]")}>
      {full && (
        <>
          {onBack && <div className="flex items-center justify-between gap-4 mb-3"><button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={15} />Data Building</button><HeadCorner /></div>}
          <h1 className="text-[26px] leading-tight font-semibold text-slate-900">Build New List</h1>
          <p className="text-[14px] text-slate-500 mt-1 mb-6">Choose how you want to start.</p>
        </>
      )}
      {!full && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h3 className="text-[15px] font-semibold text-slate-900">Start a new build</h3>
          {onCompany && <button type="button" onClick={onCompany} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-600 hover:text-slate-900"><Building2 size={15} />Company profile</button>}
        </div>
      )}
      <div className="grid grid-cols-1 @min-[860px]:grid-cols-2 gap-4">
        {JOURNEYS.map((j) => {
          const Icon = j.icon;
          return (
            <div key={j.key} className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col">
              <div className="flex items-start gap-3.5">
                <span className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 grid place-items-center shrink-0"><Icon size={18} /></span>
                <div className="min-w-0">
                  <p className="text-[15.5px] font-semibold text-slate-900">{j.title}</p>
                  <p className="text-[13.5px] text-slate-600 mt-1 leading-relaxed">{j.body}</p>
                </div>
              </div>
              <ol className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-slate-500">
                {j.steps.map((s, i) => (
                  <li key={s} className="flex items-center gap-2">{i > 0 && <span className="text-slate-300">→</span>}<span><span className="font-semibold text-slate-700">{i + 1}.</span> {s}</span></li>
                ))}
              </ol>
              <div className="mt-5 pt-4 border-t border-slate-100">
                <button type="button" onClick={() => onPick(j.key)}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-slate-900 text-white text-[13.5px] font-semibold hover:bg-slate-800">
                  {j.cta}<ArrowRight size={15} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
