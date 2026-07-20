"use client";

export function PageLoader({
  label,
  sublabel,
  size = "md",
  className = "",
}: {
  label?: string;
  sublabel?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const pad = size === "sm" ? "py-10" : "py-16";
  return (
    <div className={`flex flex-col items-center justify-center ${pad} ${className}`} role="status" aria-live="polite">
      <span className="w-7 h-7 rounded-full border-[2.5px] border-slate-200 border-t-[#6800FF] animate-spin" aria-hidden />
      {label && <p className="mt-3.5 text-[13px] font-semibold text-slate-600">{label}</p>}
      {sublabel && <p className="mt-1 text-[11.5px] text-slate-400">{sublabel}</p>}
      <span className="sr-only">{label || "Loading"}</span>
    </div>
  );
}

export function SkeletonCards({ count = 8, className = "" }: { count?: number; className?: string }) {
  return (
    <div className={`grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 ${className}`} role="status" aria-live="polite">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-2xl border border-slate-200 bg-white p-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50/40 h-40 p-3.5 overflow-hidden">
            <div className="flex gap-1.5 mb-3">
              <div className="skln h-3 w-16 rounded" />
              <div className="skln h-3 w-12 rounded" />
            </div>
            <div className="skln h-3 w-3/4 rounded" />
            <div className="mt-3.5 space-y-2">
              <div className="skln h-2 w-full rounded" />
              <div className="skln h-2 w-5/6 rounded" />
              <div className="skln h-2 w-4/6 rounded" />
            </div>
          </div>
          <div className="mt-3 space-y-2.5">
            <div className="skln h-3.5 w-2/3 rounded" />
            <div className="skln h-3 w-1/3 rounded" />
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between">
            <div className="skln h-3 w-24 rounded" />
            <div className="skln h-3 w-12 rounded" />
          </div>
        </div>
      ))}
      <span className="sr-only">Loading</span>
    </div>
  );
}
