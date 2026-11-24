"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { Badge, type Tone } from "@/components/enterprise/head/kit";

export function useAeActor(): string {
  const { user } = useAuth();
  return (user?.email || "").toLowerCase();
}

export function useAeData<T>(path: string | null): { data: T | null; error: string; loading: boolean; reload: () => void; setData: (fn: (d: T | null) => T | null) => void } {
  const actor = useAeActor();
  const [data, setState] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!actor || !path) return;
    let off = false;
    const sep = path.includes("?") ? "&" : "?";
    fetch(`${path}${sep}actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (off) return;
        if (!r.ok) { setError(j.error || "Couldn't load this page. Try again."); setLoading(false); return; }
        setState(j as T); setError(""); setLoading(false);
      })
      .catch(() => { if (!off) { setError("Network error. Check your connection and try again."); setLoading(false); } });
    return () => { off = true; };
  }, [actor, path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const setData = useCallback((fn: (d: T | null) => T | null) => setState((d) => fn(d)), []);
  return { data, error, loading, reload, setData };
}

export async function aeSend<T = Record<string, unknown>>(path: string, method: "POST" | "PATCH" | "DELETE", actor: string, body: Record<string, unknown>): Promise<{ ok: boolean; data: T; error: string }> {
  try {
    const r = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, data: j as T, error: r.ok ? "" : (j as { error?: string }).error || "Something went wrong. Try again." };
  } catch {
    return { ok: false, data: {} as T, error: "Network error. Check your connection and try again." };
  }
}

export const STAGE_TONE: Record<string, Tone> = {
  discovery: "blue", qualification: "amber", evaluation: "sky", solutioning: "red",
  proposal: "purple", negotiation: "green", closed_won: "teal", closed_lost: "slate",
};

export const STAGE_TEXT: Record<string, string> = {
  discovery: "Discovery", qualification: "Qualification", evaluation: "Evaluation", solutioning: "Solutioning",
  proposal: "Proposal", negotiation: "Negotiation", closed_won: "Closed won", closed_lost: "Closed lost",
};

export function StageBadge({ stage }: { stage: string }) {
  if (!stage) return <span className="text-slate-400">—</span>;
  return <Badge tone={STAGE_TONE[stage] || "slate"}>{STAGE_TEXT[stage] || stage}</Badge>;
}

export const OUTCOME_TEXT: Record<string, string> = {
  qualified: "Qualified", not_qualified: "Not qualified", follow_up: "Follow-up", disqualified: "Disqualified", no_show: "No-show",
};
export const OUTCOME_TONE: Record<string, Tone> = {
  qualified: "green", not_qualified: "red", follow_up: "amber", disqualified: "red", no_show: "slate",
};

export function OutcomeBadge({ outcome }: { outcome: string }) {
  if (!outcome) return <Badge tone="slate">Awaiting outcome</Badge>;
  return <Badge tone={OUTCOME_TONE[outcome] || "slate"}>{OUTCOME_TEXT[outcome] || outcome}</Badge>;
}

export function inr(n: number): string {
  if (!n) return "₹0";
  if (n >= 1e7) return `₹${(n / 1e7).toFixed(n % 1e7 === 0 ? 0 : 1)}Cr`;
  if (n >= 1e5) return `₹${(n / 1e5).toFixed(n % 1e5 === 0 ? 0 : 1)}L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

export function inrFull(n: number): string {
  return `₹${(n || 0).toLocaleString("en-IN")}`;
}

export function fmtDate(ms: number, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }): string {
  return ms ? new Date(ms).toLocaleDateString("en-US", opts) : "—";
}

export function fmtTime(ms: number): string {
  return ms ? new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "";
}

export function fmtRange(start: number, durationMin: number): string {
  if (!start) return "";
  return `${fmtTime(start)} – ${fmtTime(start + durationMin * 60_000)}`;
}

export function ago(ms: number): string {
  if (!ms) return "—";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  return fmtDate(ms);
}

export function until(ms: number): string {
  const s = Math.round((ms - Date.now()) / 1000);
  if (s <= 0) return "now";
  const m = Math.round(s / 60);
  if (m < 60) return `in ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `in ${h} hour${h === 1 ? "" : "s"}`;
  const d = Math.round(h / 24);
  return `in ${d} day${d === 1 ? "" : "s"}`;
}

export function CompanyLogo({ name, domain, size = 36 }: { name: string; domain?: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const letter = (name || domain || "?").trim().charAt(0).toUpperCase();
  const palette = ["#6D5BD0", "#2563EB", "#0F9F6E", "#D9480F", "#C2255C", "#0B7285", "#5F3DC4", "#E8590C"];
  const color = palette[(letter.charCodeAt(0) || 0) % palette.length];
  if (domain && !broken) {
    return (
      <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`} alt="" width={size} height={size}
        onError={() => setBroken(true)} className="rounded-lg bg-white border border-slate-200 object-contain p-1 shrink-0" style={{ width: size, height: size }} />
    );
  }
  return (
    <span className="rounded-lg flex items-center justify-center font-bold shrink-0" style={{ width: size, height: size, background: `${color}1A`, color, fontSize: size * 0.45 }}>
      {letter}
    </span>
  );
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="py-14 px-6 text-center">
      <p className="text-[14.5px] font-semibold text-slate-800">{title}</p>
      {text && <p className="mt-1 text-[13px] text-slate-500 max-w-md mx-auto">{text}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
