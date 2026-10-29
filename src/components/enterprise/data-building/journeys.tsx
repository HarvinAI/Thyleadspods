"use client";

import { ArrowLeft, ArrowRight, Building2, FileSpreadsheet, Search } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

const JOURNEYS = [
  {
    key: "enrich" as const,
    icon: FileSpreadsheet,
    title: "Enrich existing data",
    body: "Upload an existing company or people list. Harvin fills missing information, scores the companies and helps you find the right people.",
    steps: ["Upload", "Job titles", "Review and start"],
    cta: "Enrich my data",
  },
  {
    key: "generate" as const,
    icon: Search,
    title: "Create a new list",
    body: "Tell Harvin who you want to target. Harvin finds matching companies, helps you review the right ones and finds the people you should contact.",
    steps: ["Target companies", "Pick accounts", "Lead details"],
    cta: "Create a list",
  },
];

export default function JourneyPicker({ onPick, onBack, full, onCompany }: { onPick: (j: "enrich" | "generate") => void; onBack?: () => void; full?: boolean; onCompany?: () => void }) {
  return (
    <section className={cx(full && "max-w-[1100px]")}>
      {full && (
        <>
          {onBack && <div className="flex items-center justify-between gap-4 mb-3"><button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={15} />Data Building</button><HeadCorner /></div>}
          <h1 className="text-[26px] leading-tight font-semibold text-slate-900">Create a new list</h1>
          <p className="text-[14px] text-slate-500 mt-1 mb-6">Choose how you want to start.</p>
        </>
      )}
      {!full && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h3 className="text-[15px] font-semibold text-slate-900">Create a new list</h3>
          {onCompany && <button type="button" onClick={onCompany} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-600 hover:text-slate-900"><Building2 size={15} />Customer profile</button>}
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
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-[#F0C9B5] bg-[#FBEEE7] text-[#C94C1E] text-[13.5px] font-semibold hover:bg-[#F8E2D6] transition-colors">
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
