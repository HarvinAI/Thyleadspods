"use client";

import { ArrowLeft, ArrowRight, Database, FileSpreadsheet, Sparkles, Wand2 } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";

const JOURNEYS = [
  {
    key: "enrich" as const,
    icon: FileSpreadsheet,
    tone: "from-[#FFF7F3] to-white border-[#F6D3C4]",
    iconCls: "bg-[#FEF3EE] text-[#C94C1E]",
    eyebrow: "Flow A",
    title: "I already have data",
    body: "Upload your accounts sheet, leads sheet, or both. Harvin fills the gaps, finds the right decision-makers and scores every account.",
    steps: ["Define ICP and lead titles", "Upload sheet and map columns", "Review and generate"],
    cta: "Enrich Accounts & Leads",
  },
  {
    key: "generate" as const,
    icon: Wand2,
    tone: "from-[#F5F7FF] to-white border-indigo-100",
    iconCls: "bg-indigo-50 text-indigo-600",
    eyebrow: "Flow B",
    title: "Start from scratch",
    body: "No sheet? Tell Harvin about your company and who you sell to. It discovers matching accounts and their decision-makers for you.",
    steps: ["Understand your company", "Define target companies and lead titles", "Review and generate"],
    cta: "Generate Accounts & Leads",
  },
];

export default function JourneyPicker({ onPick, onBack, full }: { onPick: (j: "enrich" | "generate") => void; onBack?: () => void; full?: boolean }) {
  return (
    <section className={cx(full && "max-w-[1100px]")}>
      {full && (
        <>
          {onBack && <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800 mb-2"><ArrowLeft size={15} />Data Builder</button>}
          <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">How do you want to build your accounts?</h1>
          <p className="text-[15px] text-slate-500 mt-1 mb-6">Pick the path that matches what you have today. You can always run the other one later.</p>
        </>
      )}
      {!full && (
        <div className="flex items-center gap-2 mb-3">
          <Database size={18} className="text-[#C94C1E]" />
          <h3 className="text-[17px] font-bold text-slate-900">Start a new build</h3>
        </div>
      )}
      <div className="grid grid-cols-1 @min-[860px]:grid-cols-2 gap-5">
        {JOURNEYS.map((j) => {
          const Icon = j.icon;
          return (
            <button key={j.key} type="button" onClick={() => onPick(j.key)}
              className={cx("group text-left rounded-2xl border bg-gradient-to-br p-6 transition-all hover:shadow-md hover:-translate-y-0.5", j.tone)}>
              <div className="flex items-start gap-4">
                <span className={cx("w-12 h-12 rounded-xl grid place-items-center shrink-0", j.iconCls)}><Icon size={22} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400">{j.eyebrow}</p>
                  <p className="text-[19px] font-bold text-slate-900 mt-0.5">{j.title}</p>
                  <p className="text-[13.5px] text-slate-600 mt-1.5 leading-relaxed">{j.body}</p>
                </div>
              </div>
              <ol className="mt-5 space-y-2">
                {j.steps.map((s, i) => (
                  <li key={s} className="flex items-center gap-3 text-[13.5px] text-slate-700">
                    <span className="w-6 h-6 rounded-full bg-white border border-slate-200 grid place-items-center text-[12px] font-bold text-slate-600 shrink-0">{i + 1}</span>{s}
                  </li>
                ))}
              </ol>
              <span className={cx("mt-5 inline-flex items-center gap-2 h-11 px-5 rounded-xl text-[14px] font-semibold text-white", j.key === "enrich" ? "bg-[#C94C1E] group-hover:bg-[#A93D18]" : "bg-indigo-600 group-hover:bg-indigo-700")}>
                {j.key === "enrich" ? <FileSpreadsheet size={16} /> : <Sparkles size={16} />}{j.cta}<ArrowRight size={16} />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
