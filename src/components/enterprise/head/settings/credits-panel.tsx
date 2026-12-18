"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Coins, Loader2, Mail, Phone, Users } from "lucide-react";
import { Avatar, Card, cx } from "@/components/enterprise/head/kit";
import { announceBalance } from "@/components/enterprise/reveal-contact";
import { CREDIT_RULES_TEXT } from "@/lib/enterprise/pricing";

type Wallet = { monthlyAllowance: number; allowanceLeft: number; topupLeft: number; balance: number; teamBalance: number; periodKey: string };
type TeamRow = { email: string; name: string; role: string; head: boolean; allocated: number; used: number; left: number; spent: number };
type Team = { on: boolean; total: number; reserved: number; headPool: number; members: TeamRow[] };
type Row = { _id: string; kind: "email" | "phone"; status: string; value: string; credits: number; source: string; actor: string; name: string; title: string; company: string; updatedAt: string };
type Used = { _id: { kind: string; actor: string }; credits: number; count: number };

export default function CreditsPanel({ actorEmail }: { actorEmail: string }) {
  const [data, setData] = useState<{ wallet: Wallet; recent: Row[]; used: Used[]; team?: Team | null } | null>(null);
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
          <h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2"><Coins size={17} className="text-[#8B2E3A]" /> Credits &amp; reveals</h3>
          <ul className="mt-1.5 max-w-[760px] list-disc space-y-1 pl-4 text-[12.5px] leading-relaxed text-slate-500 marker:text-slate-300">{CREDIT_RULES_TEXT.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
        <div className="text-right">
          <p className="text-[26px] leading-none font-bold text-slate-900 tabular-nums">{w.teamBalance.toLocaleString()}</p>
          <p className="text-[12px] text-slate-500 mt-1">Team credits left</p>
        </div>
      </div>
      <div className="mt-4">
        <div className="flex items-center justify-between text-[12.5px] text-slate-600">
          <span>{month} allowance</span>
          <span className="tabular-nums">{usedAllowance.toLocaleString()} of {w.monthlyAllowance.toLocaleString()} used{w.topupLeft ? ` · ${w.topupLeft.toLocaleString()} top-up credits` : ""}</span>
        </div>
        <div className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-[#8B2E3A]" style={{ width: `${pct}%` }} /></div>
      </div>
      {data.team && <TeamCredits actorEmail={actorEmail} team={data.team} onSaved={(team, wallet) => setData((d) => (d ? { ...d, team, wallet } : d))} />}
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
                <span className="text-slate-500 tabular-nums shrink-0">{r.status === "pending" ? "Finding…" : `${r.credits} credit${r.credits === 1 ? "" : "s"}`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}

const ROLE_LABEL: Record<string, string> = { head: "Admin", sdr: "SDR", ae: "AE" };

function TeamCredits({ actorEmail, team, onSaved }: { actorEmail: string; team: Team; onSaved: (team: Team, wallet: Wallet) => void }) {
  const members = team.members.filter((m) => !m.head);
  const [on, setOn] = useState(team.on);
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(members.map((m) => [m.email, String(m.left)])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const num = (v: string | undefined) => Math.max(0, Math.floor(Number(v) || 0));
  const assigned = members.reduce((n, m) => n + num(draft[m.email]), 0);
  const yours = team.total - assigned;
  const dirty = on !== team.on || members.some((m) => num(draft[m.email]) !== m.left);
  const split = () => {
    if (!members.length) return;
    const each = Math.floor(team.total / (members.length + 1));
    setDraft(Object.fromEntries(members.map((m) => [m.email, String(each)])));
  };
  async function save() {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/enterprise/credits", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor: actorEmail, action: "allocate", on, allocations: members.map((m) => ({ email: m.email, credits: num(draft[m.email]) })) }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (!r?.ok || !j?.team) { setMsg({ ok: false, text: j?.error || "Couldn't save credits. Try again." }); return; }
    onSaved(j.team, j.wallet);
    if (typeof j.wallet?.balance === "number") announceBalance(j.wallet.balance);
    setDraft(Object.fromEntries((j.team as Team).members.filter((m) => !m.head).map((m) => [m.email, String(m.left)])));
    setMsg({ ok: true, text: "Credits saved." });
  }
  return (
    <div className="mt-5 rounded-xl border border-slate-200">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-100">
        <span className="w-8 h-8 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center shrink-0"><Users size={15} /></span>
        <div className="flex-1 min-w-[200px]">
          <p className="text-[14px] font-semibold text-slate-900">Team credits</p>
          <p className="text-[12px] text-slate-500">{on ? "Members can spend only the credits you assign them. Admins can use the full team balance." : "Everyone draws from the shared team balance."}</p>
        </div>
        <label className="inline-flex items-center gap-2 text-[13px] font-medium text-slate-700 cursor-pointer select-none">
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="peer sr-only" />
          <span className={cx("relative w-9 h-5 rounded-full transition-colors", on ? "bg-[var(--select-fill)]" : "bg-slate-300")}><span className={cx("absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all", on ? "left-[18px]" : "left-0.5")} /></span>
          Assign credits per member
        </label>
      </div>
      {on && (
        <>
          <div className="grid grid-cols-3 gap-3 px-4 py-3 border-b border-slate-100 text-[12.5px]">
            <div><p className="text-slate-500">Team total</p><p className="text-[18px] font-bold text-slate-900 tabular-nums">{team.total.toLocaleString()}</p></div>
            <div><p className="text-slate-500">Assigned to members</p><p className="text-[18px] font-bold text-slate-900 tabular-nums">{assigned.toLocaleString()}</p></div>
            <div><p className="text-slate-500">Unassigned</p><p className={cx("text-[18px] font-bold tabular-nums", yours < 0 ? "text-rose-600" : "text-[#8B2E3A]")}>{yours.toLocaleString()}</p></div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] min-w-[520px]">
              <thead><tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="py-2 px-4">Member</th><th className="py-2 pr-3">Role</th><th className="py-2 pr-3 text-right">Credits</th><th className="py-2 pr-4 text-right">Spent this month</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {team.members.map((m) => (
                  <tr key={m.email}>
                    <td className="py-2 px-4"><span className="flex items-center gap-2.5 min-w-0"><Avatar name={m.name} size={28} /><span className="min-w-0"><span className="block font-semibold text-slate-800 truncate">{m.name}</span><span className="block text-[11.5px] text-slate-400 truncate">{m.email}</span></span></span></td>
                    <td className="py-2 pr-3 text-slate-600">{ROLE_LABEL[m.role] || m.role}</td>
                    <td className="py-2 pr-3 text-right">
                      {m.head ? <span className="font-semibold tabular-nums text-slate-800">{Math.max(0, yours).toLocaleString()}</span> : (
                        <input type="number" min={0} inputMode="numeric" value={draft[m.email] ?? ""} aria-label={`Credits for ${m.name}`}
                          onChange={(e) => setDraft((d) => ({ ...d, [m.email]: e.target.value }))}
                          className="w-24 h-8 px-2 rounded-lg border border-slate-200 text-right tabular-nums focus:outline-none focus:border-[#8B2E3A]" />
                      )}
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums text-slate-600">{m.spent.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-t border-slate-100">
        {on && members.length > 0 && <button type="button" onClick={split} className="text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">Split evenly</button>}
        {msg && <span className={cx("text-[12.5px]", msg.ok ? "text-emerald-700" : "text-rose-600")}>{msg.text}</span>}
        <button type="button" onClick={() => void save()} disabled={!dirty || busy || (on && yours < 0)}
          className="ml-auto inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-[#8B2E3A] text-white text-[13px] font-semibold hover:bg-[#7A2833] disabled:opacity-50">
          {busy && <Loader2 size={14} className="animate-spin" />}Save changes
        </button>
      </div>
    </div>
  );
}
