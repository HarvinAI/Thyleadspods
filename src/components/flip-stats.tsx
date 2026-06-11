"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshCw, CalendarClock } from "lucide-react";

type AddedItem = { primary: string; secondary: string; addedAt: string | null };

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return (
    d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) +
    " · " +
    d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
  );
}

export default function FlipStats({ kind, projectId, actor, children }: {
  kind: "accounts" | "leads";
  projectId: string;
  actor: string;
  children: ReactNode;
}) {
  const [flipped, setFlipped] = useState(false);
  const [data, setData] = useState<{ count: number; items: AddedItem[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const frontRef = useRef<HTMLDivElement>(null);
  const [frontH, setFrontH] = useState(0);

  useEffect(() => {
    const el = frontRef.current;
    if (!el) return;
    const update = () => setFrontH(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children]);

  useEffect(() => {
    if (!flipped || data || loading || !projectId) return;
    setLoading(true);
    fetch(`/api/${kind}/added?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actor)}`)
      .then((r) => r.json())
      .then((d) => setData({ count: d.count || 0, items: Array.isArray(d.items) ? d.items : [] }))
      .catch(() => setData({ count: 0, items: [] }))
      .finally(() => setLoading(false));
  }, [flipped, data, loading, kind, projectId, actor]);

  const label = kind === "accounts" ? "Accounts" : "Leads";
  const backH = Math.max(frontH, 300);

  return (
    <div className="mb-4">
      <div className="flex items-center justify-between mb-2 px-0.5">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          {flipped ? `${label} added${data ? ` · ${data.count.toLocaleString()} total` : ""}` : "Overview"}
        </p>
        <button
          onClick={() => setFlipped((f) => !f)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-slate-600 bg-white border border-slate-200 hover:border-[#6800FF] hover:text-[#6800FF] rounded-lg transition-colors"
          title={flipped ? "Back to stats" : "Show added log with dates"}
        >
          <RefreshCw size={11} /> {flipped ? "Stats" : "Added log"}
        </button>
      </div>

      <div className="relative w-full" style={{ perspective: 1800 }}>
        <div
          className="relative w-full transition-[transform,height] duration-500 ease-out"
          style={{
            transformStyle: "preserve-3d",
            transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)",
            height: flipped ? backH : frontH || undefined,
          }}
        >
          <div
            ref={frontRef}
            className="w-full"
            style={{
              backfaceVisibility: "hidden",
              position: flipped ? "absolute" : "relative",
              inset: flipped ? 0 : undefined,
            }}
          >
            {children}
          </div>

          <div
            className="absolute inset-0 rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col"
            style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
          >
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <p className="text-[12.5px] font-bold text-slate-800 inline-flex items-center gap-1.5">
                <CalendarClock size={14} className="text-[#6800FF]" /> {label} added
              </p>
              <span className="text-[12px] font-semibold text-slate-500">
                {loading ? "…" : `${(data?.count || 0).toLocaleString()} total`}
              </span>
            </div>
            <div className="overflow-y-auto flex-1">
              {loading && <p className="px-4 py-8 text-center text-[12px] text-slate-400">Loading…</p>}
              {!loading && data && data.items.length === 0 && (
                <p className="px-4 py-8 text-center text-[12px] text-slate-400">No {label.toLowerCase()} added yet.</p>
              )}
              {!loading &&
                data &&
                data.items.map((it, i) => (
                  <div
                    key={i}
                    className="px-4 py-2 flex items-center justify-between gap-3 border-b border-slate-50 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="shrink-0 w-6 text-[10.5px] font-bold text-slate-300 tabular-nums text-right">{i + 1}</span>
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-semibold text-slate-800 truncate">{it.primary || "—"}</p>
                        {it.secondary && <p className="text-[11px] text-slate-400 truncate">{it.secondary}</p>}
                      </div>
                    </div>
                    <span className="text-[11.5px] text-slate-500 whitespace-nowrap tabular-nums shrink-0">{fmtDate(it.addedAt)}</span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
