"use client";

import { useEffect, useState } from "react";
import { Coins, Mail, Phone } from "lucide-react";
import { Card } from "@/components/enterprise/head/kit";
import { CREDIT_RULES_TEXT } from "@/lib/enterprise/pricing";

type Wallet = { monthlyAllowance: number; allowanceLeft: number; topupLeft: number; balance: number; periodKey: string };
type Row = { _id: string; kind: "email" | "phone"; status: string; value: string; credits: number; source: string; actor: string; name: string; title: string; company: string; updatedAt: string };
type Used = { _id: { kind: string; actor: string }; credits: number; count: number };

const PREVIEW = 8;
const credits = (n: number) => `${n.toLocaleString()} credit${n === 1 ? "" : "s"}`;

function ago(iso: string): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const mins = Math.round((Date.now() - t) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function CreditsPanel({ actorEmail }: { actorEmail: string }) {
  const [data, setData] = useState<{ wallet: Wallet; recent: Row[]; used: Used[] } | null>(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    let off = false;
    fetch(`/api/enterprise/credits?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (!off && j?.wallet) setData(j); }).catch(() => undefined);
    return () => { off = true; };
  }, [actorEmail]);
  if (!data) return null;
  const w = data.wallet;
  const usedAllowance = Math.max(0, w.monthlyAllowance - w.allowanceLeft);
  const pct = w.monthlyAllowance ? Math.min(100, Math.round((usedAllowance / w.monthlyAllowance) * 100)) : 0;
  const byActor = new Map<string, { email: number; phone: number; credits: number }>();
  for (const u of data.used) {
    const e = byActor.get(u._id.actor) || { email: 0, phone: 0, credits: 0 };
    if (u._id.kind === "email") e.email += u.count; else e.phone += u.count;
    e.credits += u.credits;
    byActor.set(u._id.actor, e);
  }
  const month = new Date(`${w.periodKey}-01T00:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  return (
    <Card className="mb-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2"><Coins size={17} className="text-[#C94C1E]" /> Credits &amp; reveals</h3>
          <p className="text-[12.5px] leading-relaxed text-slate-500 mt-1 max-w-3xl">{CREDIT_RULES_TEXT.join(" ")}</p>
        </div>
        <div className="text-right">
          <p className="text-[26px] leading-none font-bold text-slate-900 tabular-nums">{w.balance.toLocaleString()}</p>
          <p className="text-[12px] text-slate-500 mt-1">credits left</p>
        </div>
      </div>
      {w.monthlyAllowance > 0 ? (
        <div className="mt-4">
          <div className="flex items-center justify-between text-[12.5px] text-slate-600">
            <span>{month} allowance</span>
            <span className="tabular-nums">{usedAllowance.toLocaleString()} of {w.monthlyAllowance.toLocaleString()} used{w.topupLeft ? ` · ${credits(w.topupLeft)} from top-ups` : ""}</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-[#C94C1E]" style={{ width: `${pct}%` }} /></div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2 text-[12.5px]">
          <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-slate-100 text-slate-600">{month}</span>
          <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-[#FEF3EE] font-semibold text-[#A93D18] tabular-nums">{credits(w.topupLeft)} from top-ups</span>
        </div>
      )}
      {byActor.size > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-[13px] min-w-[480px]">
            <thead><tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-200">
              <th className="py-2 pr-3">Member</th><th className="py-2 pr-3 text-right">Emails</th><th className="py-2 pr-3 text-right">Phones</th><th className="py-2 text-right">Credits used</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {Array.from(byActor.entries()).sort((a, b) => b[1].credits - a[1].credits).map(([actor, u]) => (
                <tr key={actor}><td className="py-2 pr-3 text-slate-700">{actor}</td><td className="py-2 pr-3 text-right tabular-nums">{u.email}</td><td className="py-2 pr-3 text-right tabular-nums">{u.phone}</td><td className="py-2 text-right tabular-nums font-semibold">{u.credits}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.recent.length > 0 && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between gap-3 mb-2">
            <p className="text-[13.5px] font-bold text-slate-900">Recent reveals <span className="ml-1 font-semibold text-slate-400 tabular-nums">{data.recent.length}</span></p>
            {data.recent.length > PREVIEW && (
              <button type="button" onClick={() => setShowAll((v) => !v)} className="text-[12.5px] font-semibold text-[#C94C1E] hover:underline underline-offset-2">
                {showAll ? "Show less" : `Show all ${data.recent.length}`}
              </button>
            )}
          </div>
          <ul className="divide-y divide-slate-100">
            {data.recent.slice(0, showAll ? 100 : PREVIEW).map((r) => (
              <li key={r._id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 py-2.5">
                <span className={`inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11.5px] font-semibold ${r.kind === "email" ? "bg-sky-50 text-sky-700" : "bg-violet-50 text-violet-700"}`}>
                  {r.kind === "email" ? <Mail size={12} /> : <Phone size={12} />}{r.kind === "email" ? "Email" : "Phone"}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] text-slate-800"><span className="font-semibold">{r.name || "Contact"}</span>{r.company ? <span className="text-slate-500"> · {r.company}</span> : null}</p>
                  <p className="truncate text-[11.5px] text-slate-400">{[r.title, r.actor ? `by ${r.actor}` : "", ago(r.updatedAt)].filter(Boolean).join(" · ")}</p>
                </div>
                {r.status === "pending"
                  ? <span className="inline-flex items-center h-6 px-2 rounded-full bg-amber-50 text-[11.5px] font-semibold text-amber-700">Finding…</span>
                  : <span className="inline-flex items-center h-6 px-2 rounded-full bg-slate-100 text-[11.5px] font-semibold text-slate-700 tabular-nums">{credits(r.credits)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
