"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Archive, Ban, CheckCircle2, CircleAlert, CircleX, ExternalLink, Globe, Mail, MoreHorizontal, Phone, Plus, ShieldBan, Shuffle, UserMinus, UserPlus, X } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { Logo } from "@/components/enterprise/head/accounts/data";
import { KebabMenu, LinkedInGlyph, fmtAgo } from "@/components/enterprise/sdr/accounts/ui";
import { ConfidencePill, ScorePill, StatusPill, useDb, type AccountRow, type Base, type ProfileOption } from "@/components/enterprise/data-building/shared";
import { MoveModal, addDnc, changeState } from "@/components/enterprise/data-building/candidates";
import type { Ctx } from "@/components/enterprise/data-building/data-building";
import { fmtCompact, type AccountFacts, type RuleOutcome } from "@/lib/enterprise/data-building-rules";

type Detail = AccountRow & {
  facts: AccountFacts;
  extra: { founded: string; linkedin: string; website: string; description: string; aiScore: number | null; aiReason: string; aiAt: string };
  outcomes: RuleOutcome[];
  similarEngaged: number;
  stakeholders: Array<{ id: string; name: string; title: string; email: string; linkedin: string; phone: string; status: string }>;
  stateNote: string;
};

const STATE_LABEL: Record<string, string> = { candidate: "Candidate", active: "In Active TAL", rejected: "Rejected", archived: "Archived" };

function linkOf(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

export default function AccountDrawer({ ctx, target, profiles, onClose }: { ctx: Ctx; target: { projectId: string; domain: string }; profiles: ProfileOption[]; onClose: () => void }) {
  const { data, loading, error } = useDb<Base & { account: Detail }>(ctx.actor, { view: "account", projectId: target.projectId, domain: target.domain }, ctx.version);
  const [tab, setTab] = useState<"overview" | "details" | "stakeholders">("overview");
  const [move, setMove] = useState(false);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const a = data?.account;
  const inTal = a?.state === "active";
  const act = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); await fn(); setBusy(""); };
  const passed = (a?.outcomes || []).filter((o) => o.result === "pass").length;
  const total = (a?.outcomes || []).length;
  const accountHref = `/accounts/${encodeURIComponent(target.domain)}?p=${encodeURIComponent(target.projectId)}`;

  const actionBtn = "w-full flex items-center gap-2.5 h-11 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[65] flex justify-end bg-slate-900/35" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="@container h-full w-full max-w-[1240px] bg-[#F8FAFC] shadow-2xl flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 pt-5">
          <div className="flex flex-wrap items-center gap-3">
            <Logo domain={target.domain} name={a?.name || target.domain} size={40} rounded="rounded-xl" />
            <h2 className="text-[24px] font-bold text-slate-900 truncate max-w-[50%]">{a?.name || target.domain}</h2>
            {a && <StatusPill s={a.status} />}
            {a?.state && <span className={cx("inline-flex items-center h-7 px-2.5 rounded-lg text-[12px] font-semibold", inTal ? "bg-[#FEF3EE] text-[#C94C1E]" : "bg-slate-100 text-slate-600")}>{STATE_LABEL[a.state]}</span>}
            <div className="ml-auto flex items-center gap-2">
              {a && !inTal && (
                <button type="button" disabled={!!busy} onClick={() => act("tal", () => changeState(ctx, [target], "active"))}
                  className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#C94C1E] text-white text-[14px] font-semibold hover:bg-[#A93D18] disabled:opacity-60"><Plus size={17} />Add to Active TAL</button>
              )}
              {a && (
                <KebabMenu width={220} trigger={<span className="grid place-items-center w-11 h-11 rounded-xl border border-slate-200 bg-white"><MoreHorizontal size={18} /></span>} items={[
                  { label: "Open full account", icon: ExternalLink, onClick: () => { window.location.href = accountHref; } },
                  { label: "Move to ICP", icon: Shuffle, onClick: () => setMove(true) },
                  { label: inTal ? "Remove from TAL" : "Reject", icon: inTal ? UserMinus : Ban, onClick: () => changeState(ctx, [target], inTal ? "candidate" : "rejected") },
                  { label: "Add to DNC", icon: ShieldBan, danger: true, onClick: async () => { if (await addDnc(ctx, [target])) onClose(); } },
                ]} />
              )}
              <button type="button" onClick={onClose} aria-label="Close" className="grid place-items-center w-11 h-11 rounded-xl text-slate-500 hover:bg-slate-100"><X size={20} /></button>
            </div>
          </div>
          <nav className="flex gap-1 mt-4">
            {([["overview", "Overview"], ["details", "Key Details"], ["stakeholders", `Stakeholders${a ? ` (${a.stakeholders.length})` : ""}`]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={cx("relative h-11 px-4 text-[14px] font-semibold", tab === k ? "text-[#C94C1E]" : "text-slate-500 hover:text-slate-800")}>
                {l}{tab === k && <span className="absolute left-2 right-2 bottom-0 h-[3px] rounded-t bg-[#C94C1E]" />}
              </button>
            ))}
            <Link href={accountHref} className="ml-auto self-center text-[13px] font-semibold text-indigo-600 hover:underline inline-flex items-center gap-1">Signals &amp; history<ExternalLink size={13} /></Link>
          </nav>
        </header>

        <div className="flex-1 overflow-y-auto p-6">
          {error && <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13.5px] text-rose-700">{error}</p>}
          {loading && !a && <div className="grid grid-cols-1 @min-[1000px]:grid-cols-4 gap-5">{[0, 1, 2, 3].map((i) => <div key={i} className="h-80 rounded-2xl bg-slate-100 animate-pulse" />)}</div>}

          {a && tab === "overview" && (
            <div className="grid grid-cols-1 @min-[760px]:grid-cols-2 @min-[1100px]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1.1fr)_260px] gap-5 items-start">
              <section className="bg-white rounded-2xl border border-slate-200/80 p-5 min-w-0">
                <h3 className="text-[16px] font-bold text-slate-900 mb-4">Company Information</h3>
                <div className="flex items-start gap-3">
                  <Logo domain={a.domain} name={a.name} size={52} rounded="rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[18px] font-bold text-slate-900 truncate">{a.name}</p>
                    <p className="text-[13px] text-slate-500 truncate">{a.domain}</p>
                  </div>
                  <div className="flex flex-col gap-1.5 text-[12.5px] shrink-0">
                    <a href={linkOf(a.extra.website || a.domain)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900"><Globe size={14} />Website</a>
                    {a.extra.linkedin && <a href={linkOf(a.extra.linkedin)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900"><LinkedInGlyph size={14} />LinkedIn</a>}
                  </div>
                </div>
                {a.extra.description && <p className="text-[13px] text-slate-600 mt-3 line-clamp-4">{a.extra.description}</p>}
                <h4 className="text-[13.5px] font-bold text-slate-800 mt-5 mb-2">Key Details</h4>
                <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
                  {([
                    ["Industry", a.industry],
                    ["Company Size", a.employees ? `${a.employees}` : ""],
                    ["Revenue", /^\d+$/.test(a.revenue) ? fmtCompact(Number(a.revenue), true) : a.revenue],
                    ["Headquarters", a.location || a.country],
                    ["Founded", a.extra.founded],
                    ["Business Model", a.facts.businessModel],
                  ] as Array<[string, string]>).map(([k, v]) => (
                    <div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd className={cx("truncate", v ? "text-slate-800" : "text-amber-600")}>{v || "Missing"}</dd></div>
                  ))}
                  <dt className="text-slate-500">ICP Score</dt>
                  <dd className="flex items-center gap-2"><ScorePill n={a.score} /><ConfidencePill c={a.confidence} /></dd>
                  <dt className="text-slate-500">Last Scored</dt><dd className="text-slate-800">{fmtAgo(a.updatedAt)}</dd>
                </dl>
              </section>

              <section className="bg-white rounded-2xl border border-slate-200/80 p-5 min-w-0">
                <h3 className="text-[16px] font-bold text-slate-900 mb-4">Why this account?</h3>
                {total === 0 ? <p className="text-[13px] text-slate-500">Not scored against an ICP profile yet. Use Move to ICP to score it.</p> : (
                  <ul className="space-y-3">
                    <li className="flex items-start gap-2.5 text-[13.5px]"><CheckCircle2 size={17} className="text-emerald-500 mt-0.5 shrink-0" /><span className="text-slate-700">Matches <b>{passed}/{total}</b> ICP criteria{a.profileName ? ` in ${a.profileName}` : ""}</span></li>
                    {a.similarEngaged > 0 && <li className="flex items-start gap-2.5 text-[13.5px]"><CheckCircle2 size={17} className="text-emerald-500 mt-0.5 shrink-0" /><span className="text-slate-700">Same industry as {a.similarEngaged} engaged account{a.similarEngaged === 1 ? "" : "s"}</span></li>}
                    {a.outcomes.map((o) => (
                      <li key={o.ruleId} className="flex items-start gap-2.5 text-[13.5px]">
                        {o.result === "pass" ? <CheckCircle2 size={17} className="text-emerald-500 mt-0.5 shrink-0" /> : o.result === "fail" ? <CircleX size={17} className="text-rose-500 mt-0.5 shrink-0" /> : <CircleAlert size={17} className="text-amber-500 mt-0.5 shrink-0" />}
                        <span className={o.result === "pass" ? "text-slate-700" : o.result === "fail" ? "text-rose-700" : "text-amber-700"}>{o.result === "missing" ? `${o.label}: missing data` : o.detail}</span>
                      </li>
                    ))}
                    {a.extra.aiReason && <li className="text-[12.5px] text-slate-500 bg-slate-50 rounded-xl px-3 py-2.5 mt-2"><b className="text-slate-700">AI score {a.extra.aiScore ?? ""}:</b> {a.extra.aiReason}</li>}
                  </ul>
                )}
              </section>

              <section className="bg-white rounded-2xl border border-slate-200/80 p-5 min-w-0">
                <h3 className="text-[16px] font-bold text-slate-900 mb-4">Stakeholders ({a.stakeholders.length})</h3>
                {a.stakeholders.length === 0 ? (
                  <div className="text-[13px] text-slate-500">
                    <p>No contacts for this account yet.</p>
                    <Link href={`/leads?q=${encodeURIComponent(a.domain)}`} className="inline-flex items-center gap-1.5 mt-3 font-semibold text-[#C94C1E] hover:underline"><UserPlus size={14} />Add leads</Link>
                  </div>
                ) : (
                  <ul className="space-y-3.5">
                    {a.stakeholders.slice(0, 5).map((p) => <Person key={p.id} p={p} />)}
                    {a.stakeholders.length > 5 && <button type="button" onClick={() => setTab("stakeholders")} className="text-[13px] font-semibold text-indigo-600 hover:underline">View all {a.stakeholders.length}</button>}
                  </ul>
                )}
              </section>

              <section className="bg-white rounded-2xl border border-slate-200/80 p-5 min-w-0 @min-[760px]:col-span-2 @min-[1100px]:col-span-1">
                <h3 className="text-[16px] font-bold text-slate-900 mb-4">Actions</h3>
                <div className="space-y-2.5">
                  {!inTal ? (
                    <button type="button" disabled={!!busy} onClick={() => act("tal", () => changeState(ctx, [target], "active"))}
                      className="w-full flex items-center gap-2.5 h-11 px-4 rounded-xl bg-[#C94C1E] text-white text-[13.5px] font-semibold hover:bg-[#A93D18] disabled:opacity-60"><Plus size={16} />Add to Active TAL</button>
                  ) : (
                    <button type="button" disabled={!!busy} onClick={() => act("rm", () => changeState(ctx, [target], "candidate"))} className={actionBtn}><UserMinus size={16} className="text-slate-500" />Remove from TAL</button>
                  )}
                  <Link href={`/leads?q=${encodeURIComponent(a.domain)}`} className={actionBtn}><UserPlus size={16} className="text-slate-500" />Add to Leads</Link>
                  {a.state !== "archived" && <button type="button" disabled={!!busy} onClick={() => act("ar", () => changeState(ctx, [target], "archived"))} className={actionBtn}><Archive size={16} className="text-slate-500" />Archive</button>}
                  {(a.state === "archived" || a.state === "rejected") && <button type="button" disabled={!!busy} onClick={() => act("re", () => changeState(ctx, [target], "candidate"))} className={actionBtn}><CheckCircle2 size={16} className="text-slate-500" />Restore to Candidates</button>}
                  <button type="button" onClick={() => setMove(true)} className={actionBtn}><Shuffle size={16} className="text-slate-500" />Move to ICP</button>
                  <button type="button" disabled={!!busy} onClick={() => act("dnc", async () => { if (await addDnc(ctx, [target])) onClose(); })} className={cx(actionBtn, "text-rose-600 border-rose-200 hover:bg-rose-50")}><ShieldBan size={16} />Add to DNC</button>
                  <Link href={accountHref} className={actionBtn}><ExternalLink size={16} className="text-slate-500" />View full account</Link>
                </div>
                {a.stateNote && <p className="text-[12px] text-slate-500 mt-3">Note: {a.stateNote}</p>}
              </section>
            </div>
          )}

          {a && tab === "details" && (
            <div className="grid grid-cols-1 @min-[900px]:grid-cols-2 gap-5">
              <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <h3 className="text-[16px] font-bold text-slate-900 mb-4">Firmographics</h3>
                <dl className="divide-y divide-slate-100 text-[13.5px]">
                  {([
                    ["Industry", a.industry],
                    ["Employees", a.employees ? `${a.employees}${a.facts.employees ? ` (~${fmtCompact(a.facts.employees)})` : ""}` : ""],
                    ["Revenue", a.revenue ? `${a.revenue}${a.facts.revenue ? ` (~${fmtCompact(a.facts.revenue, true)})` : ""}` : ""],
                    ["MAU", a.facts.mau ? fmtCompact(a.facts.mau) : ""],
                    ["Location", a.location],
                    ["Country", a.country],
                    ["Business Model", a.facts.businessModel],
                    ["Founded", a.extra.founded],
                    ["Technologies", a.tech.join(", ")],
                    ["Outreach stage", a.stage],
                    ["Owner", a.owner],
                  ] as Array<[string, string]>).map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[150px_minmax(0,1fr)] gap-3 py-2.5"><dt className="text-slate-500">{k}</dt><dd className={v ? "text-slate-800 break-words" : "text-amber-600"}>{v || "Missing"}</dd></div>
                  ))}
                </dl>
              </section>
              <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
                <h3 className="text-[16px] font-bold text-slate-900 mb-1">Score breakdown</h3>
                <p className="text-[13px] text-slate-500 mb-4">{a.profileName ? `Against ${a.profileName}` : "Not scored yet"}</p>
                <div className="flex items-center gap-3 mb-4"><ScorePill n={a.score} /><ConfidencePill c={a.confidence} /><StatusPill s={a.status} /></div>
                <ul className="divide-y divide-slate-100">
                  {a.outcomes.map((o) => (
                    <li key={o.ruleId} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]">
                      <span className="text-slate-700 min-w-0 truncate">{o.label}<span className="text-slate-400"> · {o.detail}</span></span>
                      <span className={cx("shrink-0 text-[12px] font-bold rounded-md px-2 py-0.5", o.result === "pass" ? "bg-emerald-50 text-emerald-700" : o.result === "fail" ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-700")}>
                        {o.result === "pass" ? "Match" : o.result === "fail" ? "No match" : "Missing"}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}

          {a && tab === "stakeholders" && (
            <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
              {a.stakeholders.length === 0 ? <p className="text-[13.5px] text-slate-500">No contacts for this account yet. Upload leads with this company&apos;s domain and they appear here.</p> : (
                <ul className="grid grid-cols-1 @min-[800px]:grid-cols-2 gap-4">
                  {a.stakeholders.map((p) => <Person key={p.id} p={p} wide />)}
                </ul>
              )}
            </section>
          )}
        </div>
      </aside>
      {move && <MoveModal ctx={ctx} profiles={profiles} rows={[target]} onClose={() => setMove(false)} onDone={() => { setMove(false); ctx.refresh(); }} />}
    </div>,
    document.body,
  );
}

function Person({ p, wide }: { p: Detail["stakeholders"][number]; wide?: boolean }) {
  return (
    <li className={cx("flex items-center gap-3 min-w-0", wide && "rounded-xl border border-slate-100 px-3 py-2.5")}>
      <Avatar name={p.name} size={40} />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold text-slate-900 truncate">{p.name}</p>
        <p className="text-[12.5px] text-slate-500 truncate">{p.title || p.email || "—"}</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {p.linkedin && <a href={linkOf(p.linkedin)} target="_blank" rel="noreferrer" title="LinkedIn" className="p-1.5 rounded-lg hover:bg-slate-100"><LinkedInGlyph size={16} /></a>}
        {p.email && <span title={p.email} className="p-1.5 rounded-lg text-slate-500"><Mail size={16} /></span>}
        {p.phone && <span title={p.phone} className="p-1.5 rounded-lg text-slate-500"><Phone size={16} /></span>}
        {wide && <span className="text-[11.5px] font-semibold text-slate-500 bg-slate-100 rounded-md px-2 py-0.5 ml-1">{p.status}</span>}
      </div>
    </li>
  );
}
