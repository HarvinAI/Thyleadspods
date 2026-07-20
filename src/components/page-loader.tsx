"use client";

import { FileText } from "lucide-react";

// A branded, animated loading state used in place of plain "Loading …" text.
// Two floating email-card mocks with shimmering lines flank a rotating gradient
// ring, so the wait reads as "your emails are being prepared" rather than a stall.
export function PageLoader({
  label = "Loading",
  sublabel,
  size = "md",
  className = "",
}: {
  label?: string;
  sublabel?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const pad = size === "sm" ? "py-10" : "py-20";
  return (
    <div className={`flex flex-col items-center justify-center ${pad} select-none ${className}`} role="status" aria-live="polite">
      <div className="relative flex items-center justify-center h-16 w-40">
        <MiniCard className="crm-loader-card absolute left-1 top-2 opacity-70" />
        <MiniCard className="crm-loader-card-alt absolute right-1 top-1 opacity-70" />
        <div className="crm-loader-ring relative w-14 h-14 rounded-full bg-white shadow-sm border border-slate-100 flex items-center justify-center z-10">
          <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#6800FF] to-[#8b3bff] flex items-center justify-center text-white shadow-inner">
            <FileText size={16} />
          </span>
        </div>
      </div>
      <p className="mt-5 text-[13px] font-semibold text-slate-600">
        <span className="crm-loader-ellipsis">{label}</span>
      </p>
      {sublabel ? (
        <p className="mt-1 text-[11.5px] text-slate-400">{sublabel}</p>
      ) : (
        <div className="mt-2 flex items-center gap-1">
          <span className="crm-loader-dot w-1.5 h-1.5 rounded-full bg-[#6800FF]" style={{ animationDelay: "0ms" }} />
          <span className="crm-loader-dot w-1.5 h-1.5 rounded-full bg-[#8b3bff]" style={{ animationDelay: "150ms" }} />
          <span className="crm-loader-dot w-1.5 h-1.5 rounded-full bg-[#f97316]" style={{ animationDelay: "300ms" }} />
        </div>
      )}
      <span className="sr-only">{label}</span>
    </div>
  );
}

function MiniCard({ className = "" }: { className?: string }) {
  return (
    <div className={`w-11 h-14 rounded-lg bg-white border border-slate-200 shadow-sm p-1.5 ${className}`}>
      <div className="crm-loader-line h-1 w-1/2 rounded mb-1.5" />
      <div className="space-y-1">
        <div className="crm-loader-line h-1 w-full rounded" />
        <div className="crm-loader-line h-1 w-5/6 rounded" />
        <div className="crm-loader-line h-1 w-4/6 rounded" />
      </div>
    </div>
  );
}
