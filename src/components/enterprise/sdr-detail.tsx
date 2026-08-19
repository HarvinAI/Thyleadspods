"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Loader2, CalendarDays, Building2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

// One SDR's book. Replaces the client Meeting Details view for enterprise users: same
// place in the hierarchy, but scoped to the person who was clicked.

type Row = Record<string, unknown>;
type Payload = {
  ok: boolean;
  sdr: { name: string; email: string; region: string; monthlyTarget: number; weeklyTarget: number; entRole: string };
  meetings: Row[];
  accounts: Row[];
  counts: { meetings: number; accounts: number };
  error?: string;
};

const str = (v: unknown): string => (v == null ? "" : String(v));

export default function SdrDetail({ email, onBack }: { email: string; onBack: () => void }) {
  const { user } = useAuth();
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"meetings" | "accounts">("meetings");

  const load = useCallback(async () => {
    if (!user?.email || !email) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/enterprise/sdr/${encodeURIComponent(email)}?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) { setError(json.error || "Failed to load"); return; }
      setData(json); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Network error"); }
    finally { setLoading(false); }
  }, [user?.email, email]);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <div className="p-8 flex items-center gap-2 text-slate-400 text-sm"><Loader2 size={14} className="animate-spin" /> Loading…</div>;
  if (error) return (
    <div className="p-6 space-y-3">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-500 hover:text-slate-800"><ArrowLeft size={14} /> Back to team</button>
      <div className="p-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">{error}</div>
    </div>
  );
  if (!data) return null;

  const rows = tab === "meetings" ? data.meetings : data.accounts;
  // Columns are derived from the data so this keeps working as either record grows a
  // field, rather than silently dropping it.
  const preferred = tab === "meetings"
    ? ["companyName", "contactName", "contactTitle", "contactEmail", "meetingDate", "meetingStatus", "contractAmount", "geo", "remarks"]
    : ["companyName", "website", "industry", "employeeCount", "country", "status"];
  const present = preferred.filter((k) => rows.some((r) => str(r[k]).trim()));
  const cols = present.length ? present : Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).slice(0, 8);

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-500 hover:text-slate-800">
        <ArrowLeft size={14} /> Back to team
      </button>

      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-[19px] font-bold text-slate-900 leading-tight">{data.sdr.name}</h2>
            <p className="text-[12px] text-slate-500">{data.sdr.email}{data.sdr.region ? ` · ${data.sdr.region}` : ""}</p>
          </div>
          <div className="flex items-center gap-4">
            {[
              { label: "Monthly target", value: data.sdr.monthlyTarget || "—" },
              { label: "Weekly target", value: data.sdr.weeklyTarget || "—" },
              { label: "Meetings", value: data.counts.meetings },
              { label: "Accounts", value: data.counts.accounts },
            ].map((s) => (
              <div key={s.label} className="text-right">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{s.label}</p>
                <p className="text-[16px] font-bold text-slate-900 tabular-nums">{s.value}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
          {([
            { key: "meetings" as const, label: "Meeting details", icon: CalendarDays, count: data.counts.meetings },
            { key: "accounts" as const, label: "Accounts", icon: Building2, count: data.counts.accounts },
          ]).map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-semibold transition-colors ${
                tab === t.key ? "bg-[#C94C1E] text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              <t.icon size={13} /> {t.label}
              <span className={`text-[10.5px] tabular-nums ${tab === t.key ? "text-white/80" : "text-slate-400"}`}>{t.count}</span>
            </button>
          ))}
        </div>

        {rows.length === 0 ? (
          <p className="px-5 py-12 text-center text-[13px] text-slate-400">
            Nothing assigned to {data.sdr.name.split(" ")[0]} yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50/70">
                  {cols.map((c) => (
                    <th key={c} className="text-left px-4 py-2.5 whitespace-nowrap">
                      {c.replace(/([A-Z])/g, " $1").replace(/^./, (m) => m.toUpperCase()).trim()}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.slice(0, 200).map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50/60">
                    {cols.map((c) => (
                      <td key={c} className="px-4 py-2.5 text-slate-700 max-w-[260px] truncate" title={str(r[c])}>
                        {str(r[c]) || "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 200 && (
              <p className="px-5 py-2.5 text-[11px] text-slate-400 border-t border-slate-100">
                Showing the first 200 of {rows.length}.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
