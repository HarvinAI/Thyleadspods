"use client";

// A skeleton "list/table" placeholder — a header block plus shimmering rows. Used
// as the default loading state so pages assemble content in place of a spinner.
export function SkeletonList({ rows = 7, className = "" }: { rows?: number; className?: string }) {
  return (
    <div className={className} role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="skln w-10 h-10 rounded-2xl" />
          <div className="space-y-2">
            <div className="skln h-3.5 w-44 rounded" />
            <div className="skln h-2.5 w-28 rounded" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="skln h-8 w-24 rounded-lg" />
          <div className="skln h-8 w-8 rounded-lg" />
        </div>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-100">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="px-4 sm:px-5 py-3.5 flex items-center gap-3">
            <div className="skln w-8 h-8 rounded-full shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="skln h-3 rounded" style={{ width: `${42 + ((i * 13) % 44)}%` }} />
              <div className="skln h-2.5 w-1/3 rounded" />
            </div>
            <div className="skln h-6 w-16 rounded-md shrink-0 hidden sm:block" />
            <div className="skln h-6 w-12 rounded-md shrink-0" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading</span>
    </div>
  );
}

// Backwards-compatible: PageLoader now renders a skeleton (no circular spinner).
// `variant` picks the shape — "list" (default, for tables/lists) or "cards" (grids).
export function PageLoader({
  label,
  sublabel,
  size = "md",
  className = "",
  variant = "list",
}: {
  label?: string;
  sublabel?: string;
  size?: "sm" | "md";
  className?: string;
  variant?: "list" | "cards";
}) {
  return (
    <div className={`w-full ${className}`} role="status" aria-live="polite">
      {variant === "cards"
        ? <SkeletonCards count={size === "sm" ? 4 : 8} />
        : <SkeletonList rows={size === "sm" ? 4 : 7} />}
      <span className="sr-only">{label || sublabel || "Loading"}</span>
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
