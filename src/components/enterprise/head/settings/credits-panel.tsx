"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Coins, Mail, Phone } from "lucide-react";
import { Card } from "@/components/enterprise/head/kit";
import { CREDIT_RULES_TEXT } from "@/lib/enterprise/pricing";

type Wallet = { monthlyAllowance: number; allowanceLeft: number; topupLeft: number; balance: number; periodKey: string };
type Row = { _id: string; kind: "email" | "phone"; status: string; value: string; credits: number; source: string; actor: string; name: string; title: string; company: string; updatedAt: string };
type Used = { _id: { kind: string; actor: string }; credits: number; count: number };

export default function CreditsPanel({ actorEmail }: { actorEmail: string }) {
  const [data, setData] = useState<{ wallet: Wallet; recent: Row[]; used: Used[] } | null>(null);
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
          <p className="text-[12.5px] text-slate-500 mt-0.5">{CREDIT_RULES_TEXT.join(" ")}</p>
        </div>
        <div className="text-right">
          <p className="text-[26px] leading-none font-bold text-slate-900 tabular-nums">{w.balance.toLocaleString()}</p>
          <p className="text-[12px] text-slate-500 mt-1">credits left</p>
        </div>
      </div>
      <div className="mt-4">
        <div className="flex items-center justify-between text-[12.5px] text-slate-600">
          <span>{month} allowance</span>
          <span className="tabular-nums">{usedAllowance.toLocaleString()} of {w.monthlyAllowance.toLocaleString()} used{w.topupLeft ? ` · ${w.topupLeft.toLocaleString()} top-up credits` : ""}</span>
        </div>
        <div className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-[#C94C1E]" style={{ width: `${pct}%` }} /></div>
      </div>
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
        <details className="group mt-4">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-[13px] font-semibold text-slate-700 [&::-webkit-details-marker]:hidden">
            <ChevronRight size={15} className="text-slate-400 transition-transform group-open:rotate-90" />Recent reveals ({data.recent.length})
          </summary>
          <ul className="mt-2 divide-y divide-slate-100 text-[13px]">
            {data.recent.slice(0, 50).map((r) => (
              <li key={r._id} className="py-2 flex items-center gap-3">
                {r.kind === "email" ? <Mail size={14} className="text-slate-400 shrink-0" /> : <Phone size={14} className="text-slate-400 shrink-0" />}
                <span className="min-w-0 flex-1 truncate"><b className="font-semibold text-slate-800">{r.name || "Contact"}</b>{r.company ? ` · ${r.company}` : ""} <span className="text-slate-400">by {r.actor}</span></span>
                <span className="text-slate-500 tabular-nums shrink-0">{r.status === "pending" ? "finding…" : `${r.credits} credit${r.credits === 1 ? "" : "s"}`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}
