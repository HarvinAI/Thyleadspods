"use client";

import { useEffect, useState } from "react";
import { Inbox, RefreshCw, Trash2, X } from "lucide-react";
import { Pagination, SearchBox, Table, Td, cx } from "@/components/enterprise/head/kit";
import { PageLoader } from "@/components/page-loader";
import { useInbound, usePost } from "@/components/enterprise/inbound/api";
import { Btn, Confirm, Empty, ErrorBox, Label, LeadForm, Note, Select, StatusBadge, TextArea, Toggle, ago, stamp } from "@/components/enterprise/inbound/ui";
import { EvaluationView, RoutingView } from "@/components/enterprise/inbound/results";
import type { Evaluation } from "@/lib/enterprise/inbound/qualify";
import type { RouteResult, Sdr } from "@/lib/enterprise/inbound/route";
import type { InCtx } from "@/components/enterprise/inbound/inbound";

type Row = { id: string; name: string; email: string; company: string; title: string; region: string; source: string; sourceId: string; status: string; score: number; test: boolean; profileName: string; assignedTo: string; assignedName: string; inQueue: boolean; error: string; createdAt: string; assignedAt: string | null };
type ListResp = { total: number; page: number; pages: number; items: Row[]; counts: Record<string, number>; sources: Array<{ id: string; name: string }>; sdrs: Sdr[] };
type Step = { at: string; stage: string; status: "ok" | "warn" | "error" | "info"; detail: string; actor?: string };
type Detail = Row & { lead: Record<string, string>; raw: { fields?: Record<string, string>; form?: string; page?: string; custom?: Record<string, string>; consent?: boolean | null }; evaluation: Evaluation | null; routing: RouteResult | null; timeline: Step[] };

const FILTERS = [
  { key: "", label: "All" }, { key: "qualified", label: "Qualified" }, { key: "assigned", label: "Assigned" }, { key: "review", label: "Needs review" },
  { key: "queue", label: "Manager queue" }, { key: "disqualified", label: "Not qualified" }, { key: "error", label: "Errors" },
];

export default function Enquiries({ ctx, initial }: { ctx: InCtx; initial: { status: string; source: string; open: string } }) {
  const [status, setStatus] = useState(initial.status);
  const [source, setSource] = useState(initial.source);
  const [q, setQ] = useState("");
  const [qq, setQq] = useState("");
  const [test, setTest] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(initial.open);
  const [clearing, setClearing] = useState(false);
  const post = usePost(ctx.actor);
  useEffect(() => { const t = window.setTimeout(() => setQq(q), 300); return () => window.clearTimeout(t); }, [q]);
  const { data, error, loading } = useInbound<ListResp>(ctx.actor, { view: "enquiries", status, source, q: qq, test: test ? "1" : "", page }, ctx.version);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((f) => {
            const n = f.key === "" ? undefined : f.key === "assigned" ? undefined : data?.counts?.[f.key];
            return (
              <button key={f.key} type="button" onClick={() => { setStatus(f.key); setPage(1); }}
                className={cx("h-8 px-3 rounded-lg text-[12.5px] font-semibold border transition-colors", status === f.key ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-300")}>
                {f.label}{n ? <span className={cx("ml-1.5 tabular-nums", status === f.key ? "text-white/70" : "text-slate-400")}>{n}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select className="w-52" value={source} onChange={(v) => { setSource(v); setPage(1); }} placeholder="All sources" options={(data?.sources || []).map((s) => ({ value: s.id, label: s.name }))} ariaLabel="Source" />
          <SearchBox className="w-64" placeholder="Search name, email or company" value={q} onChange={(v) => { setQ(v); setPage(1); }} />
          <label className="flex items-center gap-2 text-[12.5px] font-medium text-slate-600 px-2"><Toggle on={test} onChange={(v) => { setTest(v); setPage(1); }} label="Show test submissions" />Test submissions</label>
        </div>
      </div>

      {test && (
        <Note tone="blue">
          <div className="flex flex-wrap items-center justify-between gap-3"><span>These were sent with <b>Send test submission</b> on a lead source. They were qualified and routed as a simulation, so they were never assigned or counted.</span>
            {!!data?.total && <Btn size="sm" variant="danger" icon={Trash2} onClick={() => setClearing(true)}>Clear test submissions</Btn>}</div>
        </Note>
      )}

      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        {loading && !data ? <div className="p-5"><PageLoader /></div> : !data?.items.length ? (
          <Empty icon={Inbox} title={status || source || qq ? "No enquiries match these filters" : test ? "No test submissions" : "No enquiries yet"}
            body={status || source || qq ? "Try a different filter or search." : "Enquiries appear here when a connected form submits one. Connect a website form to get started."}
            action={!status && !source && !qq && !test ? <Btn variant="primary" onClick={() => ctx.go("connect")}>Connect a lead source</Btn> : undefined} />
        ) : (
          <>
            <Table head={["Lead", "Company", "Source", "Status", "Score", "Assigned to", "Received"]}>
              {data.items.map((r) => (
                <tr key={r.id} onClick={() => setOpen(r.id)} className={cx("cursor-pointer hover:bg-slate-50", open === r.id && "bg-[#FEF3EE]/60")}>
                  <Td><span className="block font-semibold text-slate-800">{r.name || "—"}</span><span className="block text-[12px] text-slate-500">{r.email}</span></Td>
                  <Td><span className="block">{r.company || "—"}</span><span className="block text-[12px] text-slate-500">{[r.title, r.region].filter(Boolean).join(" · ")}</span></Td>
                  <Td>{r.source}</Td>
                  <Td><StatusBadge status={r.status} />{r.test && <span className="ml-1.5 text-[10.5px] font-bold uppercase text-sky-600">Test</span>}</Td>
                  <Td className="tabular-nums">{r.status === "error" || r.status === "received" ? "—" : r.score}</Td>
                  <Td>{r.assignedName || (r.inQueue ? <span className="text-amber-700 font-medium">Manager queue</span> : <span className="text-slate-400">—</span>)}</Td>
                  <Td className="text-slate-500">{ago(r.createdAt)}</Td>
                </tr>
              ))}
            </Table>
            <div className="px-4 pb-3"><Pagination page={data.page} pages={data.pages} onChange={setPage} summary={`${data.total.toLocaleString()} enquir${data.total === 1 ? "y" : "ies"}`} /></div>
          </>
        )}
      </div>

      {open && <Drawer ctx={ctx} id={open} onClose={() => setOpen("")} />}
      <Confirm open={clearing} title="Clear test submissions?" body="This removes all test submissions. Real enquiries aren't affected." confirm="Clear" tone="danger"
        onClose={() => setClearing(false)} onConfirm={async () => { const r = await post("clearTests"); setClearing(false); ctx.say(!r.error, r.error || "Test submissions cleared"); ctx.refresh(); }} />
    </div>
  );
}

const DOT = { ok: "bg-emerald-500", warn: "bg-amber-500", error: "bg-rose-500", info: "bg-slate-300" } as const;

function Drawer({ ctx, id, onClose }: { ctx: InCtx; id: string; onClose: () => void }) {
  const [v, setV] = useState(0);
  const { data, error } = useInbound<{ enquiry: Detail; sdrs: Sdr[] }>(ctx.actor, { view: "enquiry", id }, ctx.version + v);
  const post = usePost(ctx.actor);
  const [sdr, setSdr] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [fix, setFix] = useState<Record<string, string> | null>(null);
  const e = data?.enquiry;

  const act = async (action: string, body: Record<string, unknown>, ok: string) => {
    setBusy(action);
    const r = await post<{ ok?: boolean; status?: string; error?: string }>(action, { id, ...body });
    setBusy("");
    if (r.error || r.ok === false) { ctx.say(false, r.error || "Something went wrong. Try again."); return; }
    ctx.say(true, ok);
    setFix(null); setNote("");
    setV((x) => x + 1);
    ctx.refresh();
  };

  return (
    <div className="fixed inset-0 z-[70] flex justify-end" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onClose} />
      <aside className="relative w-full max-w-[640px] h-full bg-white shadow-2xl flex flex-col">
        <header className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-100">
          <div className="min-w-0">
            <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400">Enquiry {e?.test ? "· Test" : ""}</p>
            <h2 className="text-[18px] font-bold text-slate-900 truncate">{e ? e.name || e.email || "Unnamed lead" : "Loading…"}</h2>
            {e && <div className="mt-1 flex flex-wrap items-center gap-2"><StatusBadge status={e.status} />{e.assignedName && <span className="text-[12.5px] text-slate-600">Assigned to <b>{e.assignedName}</b></span>}{e.inQueue && <span className="text-[12.5px] text-amber-700 font-semibold">In the manager queue</span>}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {error && <ErrorBox>{error}</ErrorBox>}
          {!e && !error && <PageLoader size="sm" />}
          {e && (
            <>
              {!e.test && !e.assignedTo && (
                <div className="rounded-xl border border-[#F3E3D3] bg-[#FBF6EF] p-4 space-y-3">
                  <p className="text-[13px] font-bold text-slate-900">{e.status === "error" ? "This enquiry couldn't be processed" : e.status === "review" ? "This enquiry needs your review" : e.inQueue ? "Waiting in the manager queue" : e.status === "disqualified" ? "Not qualified" : "Not assigned yet"}</p>
                  {e.error && <p className="text-[12.5px] text-rose-700">{e.error}</p>}
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex-1 min-w-[200px]"><Label>Assign to an SDR</Label>
                      <Select value={sdr} onChange={setSdr} placeholder="Choose an SDR" options={(data?.sdrs || []).map((s) => ({ value: s.email, label: `${s.name}${s.paused ? " (paused)" : ""}${s.region ? ` · ${s.region}` : ""}` }))} /></label>
                    <Btn variant="primary" disabled={!sdr} busy={busy === "assignEnquiry"} onClick={() => act("assignEnquiry", { sdr }, "Assigned. The SDR has been notified and the lead added to their list.")}>Assign</Btn>
                  </div>
                  {(e.status === "review" || e.inQueue || e.status === "disqualified") && (
                    <div className="space-y-2">
                      <TextArea rows={2} value={note} onChange={setNote} placeholder="Optional note for the activity log" />
                      <div className="flex flex-wrap gap-2">
                        {e.status !== "qualified" && <Btn variant="dark" busy={busy === "reviewEnquiry"} onClick={() => act("reviewEnquiry", { decision: "qualify", note }, "Qualified and routed")}>Qualify and route</Btn>}
                        {e.status !== "disqualified" && <Btn variant="danger" busy={busy === "reviewEnquiry"} onClick={() => act("reviewEnquiry", { decision: "disqualify", note }, "Marked as not qualified")}>Not qualified</Btn>}
                      </div>
                    </div>
                  )}
                  {e.status === "error" && (
                    <div className="space-y-2">
                      {fix ? (
                        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3">
                          <p className="text-[12.5px] text-slate-600">Correct the lead details, then reprocess the enquiry.</p>
                          <LeadForm value={fix} onChange={setFix} fields={["name", "email", "company", "domain", "title", "employees", "country", "state", "region"]} />
                          <div className="flex gap-2"><Btn variant="primary" icon={RefreshCw} busy={busy === "retryEnquiry"} onClick={() => act("retryEnquiry", { lead: fix }, "Enquiry reprocessed")}>Save and retry</Btn><Btn onClick={() => setFix(null)}>Cancel</Btn></div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <Btn variant="primary" icon={RefreshCw} busy={busy === "retryEnquiry"} onClick={() => act("retryEnquiry", {}, "Enquiry reprocessed")}>Retry</Btn>
                          <Btn onClick={() => setFix({ ...e.lead })}>Edit and retry</Btn>
                          <Btn variant="danger" busy={busy === "resolveEnquiry"} onClick={() => act("resolveEnquiry", { note }, "Enquiry closed")}>Close without assigning</Btn>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              <section>
                <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Lead</p>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-[13px]">
                  {Object.entries(e.lead).filter(([, v]) => v).map(([k, v]) => (
                    <div key={k} className="min-w-0"><dt className="text-[11.5px] text-slate-400 capitalize">{k}</dt><dd className="text-slate-800 break-words">{v}</dd></div>
                  ))}
                  {Object.entries(e.raw?.custom || {}).map(([k, v]) => (
                    <div key={`c:${k}`} className="min-w-0"><dt className="text-[11.5px] text-slate-400">{k} <span className="text-[10px] uppercase">custom</span></dt><dd className="text-slate-800 break-words">{v}</dd></div>
                  ))}
                </dl>
              </section>

              {e.evaluation && <section><p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Qualification · {e.profileName}</p><EvaluationView ev={e.evaluation} /></section>}
              {e.routing && <section><p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Routing</p><RoutingView r={e.routing} simulated={e.test} /></section>}

              <section>
                <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Timeline</p>
                <ol className="relative border-l-2 border-slate-100 ml-2 space-y-3">
                  {e.timeline.map((t, i) => (
                    <li key={i} className="pl-5 relative">
                      <span className={cx("absolute -left-[7px] top-1 w-3 h-3 rounded-full border-2 border-white", DOT[t.status] || DOT.info)} />
                      <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="text-[13px] font-semibold text-slate-800">{t.stage}</p><span className="text-[11.5px] text-slate-400">{stamp(t.at)}</span></div>
                      <p className="text-[12.5px] text-slate-500">{t.detail}{t.actor ? ` · ${t.actor}` : ""}</p>
                    </li>
                  ))}
                </ol>
              </section>

              <section>
                <p className="text-[11.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">Original submission{e.raw?.form ? ` · form ${e.raw.form}` : ""}</p>
                {e.raw?.page && <p className="text-[12px] text-slate-500 mb-2 break-all">Page: {e.raw.page}</p>}
                {e.raw?.consent != null && <p className="text-[12px] text-slate-500 mb-2">Marketing consent: <b>{e.raw.consent ? "Given" : "Not given"}</b></p>}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-[12.5px]"><tbody className="divide-y divide-slate-100">
                    {Object.entries(e.raw?.fields || {}).map(([k, v]) => <tr key={k}><td className="px-3 py-2 text-slate-500 font-mono w-2/5 align-top break-all">{k}</td><td className="px-3 py-2 text-slate-800 break-words">{v}</td></tr>)}
                  </tbody></table>
                </div>
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

