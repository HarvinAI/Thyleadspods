"use client";

import { Download } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";

type Col = { label: string; need: "required" | "recommended" | "optional"; sample: string[] };

const COMPANY_COLS: Col[] = [
  { label: "Domain", need: "required", sample: ["acme.com", "globex.io", "initech.co", "umbrella.in", "hooli.com"] },
  { label: "Company Name", need: "recommended", sample: ["Acme", "Globex", "Initech", "Umbrella", "Hooli"] },
  { label: "Industry", need: "optional", sample: ["Retail", "Software", "Fintech", "Healthcare", ""] },
  { label: "Country", need: "optional", sample: ["India", "United States", "Singapore", "India", "United Kingdom"] },
];

const PEOPLE_COLS: Col[] = [
  { label: "Full Name", need: "required", sample: ["Priya Shah", "Rahul Mehta", "Ana Costa", "Wei Chen", "Sara Khan"] },
  { label: "Company Domain", need: "required", sample: ["acme.com", "globex.io", "initech.co", "umbrella.in", "hooli.com"] },
  { label: "Job Title", need: "recommended", sample: ["Head of Sales", "CTO", "VP Marketing", "Founder", "Head of Growth"] },
  { label: "Email", need: "optional", sample: ["priya@acme.com", "", "ana@initech.co", "", "sara@hooli.com"] },
  { label: "LinkedIn URL", need: "optional", sample: ["linkedin.com/in/priya", "linkedin.com/in/rahul", "", "linkedin.com/in/weichen", ""] },
];

const NEED: Record<Col["need"], { label: string; cls: string }> = {
  required: { label: "Required", cls: "bg-[#FAEFF1] text-[#8B2E3A]" },
  recommended: { label: "Recommended", cls: "bg-slate-100 text-slate-600" },
  optional: { label: "Optional", cls: "bg-slate-50 text-slate-400" },
};

function downloadSample(kind: "accounts" | "leads") {
  const cols = kind === "accounts" ? COMPANY_COLS : PEOPLE_COLS;
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = [cols.map((c) => c.label), ...[0, 1, 2, 3, 4].map((i) => cols.map((c) => c.sample[i] || ""))];
  const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv" });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = kind === "accounts" ? "harvin-companies-sample.csv" : "harvin-people-sample.csv";
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export default function UploadColumns({ kind }: { kind: "accounts" | "leads" }) {
  const cols = kind === "accounts" ? COMPANY_COLS : PEOPLE_COLS;
  return (
    <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-3.5">
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold text-slate-900">Columns Harvin needs</h3>
          <p className="mt-0.5 text-[12.5px] text-slate-500">
            {kind === "accounts"
              ? "A domain for each company. Everything else is optional; Harvin fills what's missing."
              : "A name (or work email) and the company domain (or work email) for each person. Name can also be First and Last Name columns."}
          </p>
        </div>
        <button type="button" onClick={() => downloadSample(kind)}
          className="shrink-0 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[12.5px] font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2E3A]/40">
          <Download size={13} />Sample CSV
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-y border-slate-200">
              {cols.map((c) => (
                <th key={c.label} className="px-5 py-2.5 text-left align-top">
                  <span className="block text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap">{c.label}</span>
                  <span className={cx("inline-flex mt-1.5 h-5 px-1.5 rounded text-[11px] font-medium items-center", NEED[c.need].cls)}>{NEED[c.need].label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[0, 1, 2].map((i) => (
              <tr key={i}>
                {cols.map((c) => (
                  <td key={c.label} className="px-5 py-3 whitespace-nowrap">
                    {c.sample[i] ? <span className={c.need === "optional" ? "text-slate-500" : "text-slate-800"}>{c.sample[i]}</span> : <span className="text-slate-300">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-5 py-3 border-t border-slate-100 text-[12px] text-slate-500">Column names don&apos;t need to match. You map them after you upload.</p>
    </section>
  );
}
