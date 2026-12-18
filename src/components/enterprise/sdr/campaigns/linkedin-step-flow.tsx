"use client";

import { useState, type ReactNode } from "react";
import { Clock, Flag, MessageSquare, Play, Repeat, UserPlus } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import type { SdrLinkedInFlow } from "@/lib/enterprise/sdr-demo-campaigns";
import { fmt, pct } from "./campaign-ui";

type NodeId = "start" | "connection" | "endNotAccepted" | "message1" | "endReplied" | "message2" | "endFinal";

const PARENT: Record<NodeId, NodeId | null> = {
  start: null,
  connection: "start",
  endNotAccepted: "connection",
  message1: "connection",
  endReplied: "message1",
  message2: "message1",
  endFinal: "message2",
};

function pathTo(id: NodeId | null): Set<NodeId> {
  const out = new Set<NodeId>();
  for (let cur = id; cur; cur = PARENT[cur]) out.add(cur);
  return out;
}

type Ui = { path: Set<NodeId>; selected: NodeId | null; select: (id: NodeId) => void; hover: (id: NodeId | null) => void };

const SPINE = "w-[260px]";

function VLine({ on, h, arrow }: { on: boolean; h: number; arrow?: boolean }) {
  return (
    <div className="flex flex-col items-center shrink-0" aria-hidden>
      <div className={cx("w-0.5 transition-colors", on ? "bg-[var(--select-fill)]" : "bg-slate-300")} style={{ height: h }} />
      {arrow && <div className={cx("w-0 h-0 border-x-[5px] border-x-transparent border-t-[7px] transition-colors", on ? "border-t-[#8B2E3A]" : "border-t-slate-300")} />}
    </div>
  );
}

function HLine({ on, w, arrow }: { on: boolean; w: number; arrow?: boolean }) {
  return (
    <div className="flex items-center shrink-0" aria-hidden>
      <div className={cx("h-0.5 transition-colors", on ? "bg-[var(--select-fill)]" : "bg-slate-300")} style={{ width: w }} />
      {arrow && <div className={cx("w-0 h-0 border-y-[5px] border-y-transparent border-l-[7px] transition-colors", on ? "border-l-[#8B2E3A]" : "border-l-slate-300")} />}
    </div>
  );
}

function Wait({ label, on }: { label: string; on: boolean }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full border bg-white px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap transition-colors",
      on ? "border-[var(--select-border)] text-[var(--select)]" : "border-slate-200 text-slate-500")}>
      <Clock size={12} />{label}
    </span>
  );
}

function Branch({ label, count, tone }: { label: string; count?: number; tone: "yes" | "no" }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap",
      tone === "yes" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700")}>
      {label}
      {count !== undefined && <span className="font-semibold normal-case tracking-normal tabular-nums">· {fmt(count)}</span>}
    </span>
  );
}

function Mini({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: "yes" | "no" }) {
  return (
    <div className="min-w-0 rounded-lg bg-slate-50 border border-slate-100 px-2 py-1.5">
      <p className={cx("text-[14px] font-bold tabular-nums leading-tight", tone === "yes" ? "text-emerald-700" : tone === "no" ? "text-rose-700" : "text-slate-900")}>{fmt(value)}</p>
      <p className="text-[10.5px] text-slate-500 leading-tight mt-0.5 truncate">{label}{sub ? ` · ${sub}` : ""}</p>
    </div>
  );
}

function Node({ id, kind, ui, label, children }: { id: NodeId; kind: "start" | "end" | "action"; ui: Ui; label: string; children: ReactNode }) {
  const on = ui.path.has(id);
  const dim = ui.path.size > 0 && !on;
  const selected = ui.selected === id;
  return (
    <button type="button" aria-pressed={selected} aria-label={label}
      onClick={() => ui.select(id)}
      onMouseEnter={() => ui.hover(id)} onMouseLeave={() => ui.hover(null)}
      onFocus={() => ui.hover(id)} onBlur={() => ui.hover(null)}
      className={cx("text-left border transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8B2E3A]/50",
        kind === "action" ? "w-[260px] rounded-xl bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.05)]"
          : kind === "start" ? "w-[210px] rounded-full bg-[#8B2E3A] text-white px-3 py-2"
            : "w-[180px] rounded-full bg-slate-50 px-3 py-2",
        selected ? "ring-2 ring-[var(--select-border)] border-[var(--select-border)]"
          : on ? "border-[var(--select-border)]"
            : kind === "start" ? "border-[#8B2E3A] hover:bg-[#7A2833]" : "border-slate-200 hover:border-slate-300",
        dim && "opacity-40")}>
      {children}
    </button>
  );
}

function Terminal({ icon: Icon, title, sub, light }: { icon: LucideIcon; title: string; sub: string; light?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className={cx("w-7 h-7 rounded-full grid place-items-center shrink-0", light ? "bg-white/15" : "bg-white border border-slate-200 text-slate-500")}>
        <Icon size={13} {...(light ? { fill: "currentColor" } : {})} />
      </span>
      <span className="min-w-0">
        <span className={cx("block text-[13px] font-bold leading-tight", light ? "text-white" : "text-slate-800")}>{title}</span>
        <span className={cx("block text-[11.5px] leading-tight mt-0.5 truncate", light ? "text-white/80" : "text-slate-500")}>{sub}</span>
      </span>
    </span>
  );
}

function ActionHead({ icon: Icon, step, title }: { icon: LucideIcon; step: string; title: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-8 h-8 rounded-lg bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center shrink-0"><Icon size={16} /></span>
      <div className="min-w-0">
        <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">{step}</p>
        <p className="text-[14px] font-bold text-slate-900 leading-tight">{title}</p>
      </div>
    </div>
  );
}

function Spine({ children }: { children: ReactNode }) {
  return <div className={cx(SPINE, "flex flex-col items-center shrink-0")}>{children}</div>;
}

type Detail = { title: string; body: string; rows: Array<[string, string, string?]>; note?: string };

export default function LinkedInStepFlow({ flow }: { flow: SdrLinkedInFlow }) {
  const [selected, setSelected] = useState<NodeId | null>(null);
  const [hovered, setHovered] = useState<NodeId | null>(null);
  const focus = hovered ?? selected;
  const path = pathTo(focus);
  const ui: Ui = { path, selected, select: (id) => setSelected((cur) => (cur === id ? null : id)), hover: setHovered };
  const on = (id: NodeId) => path.has(id);

  const notAccepted = Math.max(0, flow.crSent - flow.crAccepted);
  const noReply = Math.max(0, flow.msgSent - flow.msgReplies);
  const messageRows: Detail["rows"] = [
    ["Messages sent", fmt(flow.msgSent)],
    ["Replied", fmt(flow.msgReplies), pct(flow.msgReplies, flow.msgSent)],
    ["No reply", fmt(noReply), pct(noReply, flow.msgSent)],
  ];
  const combinedNote = "Replies are counted across all messages, so the first message and the follow-up share these totals.";

  const DETAILS: Record<NodeId, Detail> = {
    start: {
      title: "Sequence start",
      body: "Every lead added to your LinkedIn campaigns enters here. The connection request goes out with no delay.",
      rows: [
        ["Leads in sequence", fmt(flow.leads)],
        ["Connection request sent", fmt(flow.crSent), `${pct(flow.crSent, flow.leads)} of leads`],
        ["Not contacted yet", fmt(Math.max(0, flow.leads - flow.crSent))],
      ],
    },
    connection: {
      title: "Connection request",
      body: "A lead who accepts gets the first message 9 hours later. A lead who doesn't accept waits 1 day and leaves the sequence.",
      rows: [
        ["Sent", fmt(flow.crSent)],
        ["Accepted", fmt(flow.crAccepted), pct(flow.crAccepted, flow.crSent)],
        ["Not accepted", fmt(notAccepted), pct(notAccepted, flow.crSent)],
      ],
      note: "Not accepted includes requests that are still pending.",
    },
    endNotAccepted: {
      title: "Sequence end: not accepted",
      body: "The connection request wasn't accepted. After 1 day the lead leaves the sequence.",
      rows: [["Leads", fmt(notAccepted), `${pct(notAccepted, flow.crSent)} of requests`]],
      note: "Includes requests that are still pending.",
    },
    message1: {
      title: "Message",
      body: "Sent 9 hours after the lead accepts. If they reply, they leave the sequence 1 day later. If not, a follow-up goes out after 2 days.",
      rows: messageRows,
      note: combinedNote,
    },
    endReplied: {
      title: "Sequence end: replied",
      body: "The lead replied to the message and leaves the sequence 1 day later.",
      rows: [["Replies, all messages", fmt(flow.msgReplies), pct(flow.msgReplies, flow.msgSent)]],
      note: combinedNote,
    },
    message2: {
      title: "Follow-up message",
      body: "Sent 2 days after the first message when there was no reply. The lead leaves the sequence 1 day later, replied or not.",
      rows: messageRows,
      note: combinedNote,
    },
    endFinal: {
      title: "Sequence end: complete",
      body: "The lead leaves the sequence 1 day after the follow-up, whether they replied or not.",
      rows: [],
    },
  };

  const detail: Detail = focus ? DETAILS[focus] : {
    title: "Sequence overview",
    body: "Hover over or click a step to trace its path and see its numbers. Click again to clear.",
    rows: [
      ["Leads in sequence", fmt(flow.leads)],
      ["Connection requests sent", fmt(flow.crSent)],
      ["Accepted", fmt(flow.crAccepted), pct(flow.crAccepted, flow.crSent)],
      ["Messages sent", fmt(flow.msgSent)],
      ["Replied", fmt(flow.msgReplies), pct(flow.msgReplies, flow.msgSent)],
    ],
  };

  return (
    <div className="grid grid-cols-1 @min-[1250px]:grid-cols-[minmax(0,1fr)_300px] gap-5">
      <div className="min-w-0">
        <p className="text-[12.5px] text-slate-500 mb-1">Your LinkedIn sequence across all campaigns, all time.</p>
        <div className="overflow-x-auto">
          <div className="min-w-max px-7 py-5">
            <Spine>
              <Node id="start" kind="start" ui={ui} label="Sequence start">
                <Terminal icon={Play} title="Sequence start" sub={`${fmt(flow.leads)} leads`} light />
              </Node>
              <VLine on={on("connection")} h={12} />
              <Wait label="No delay" on={on("connection")} />
              <VLine on={on("connection")} h={12} arrow />
            </Spine>

            <div className="flex items-center">
              <Spine>
                <Node id="connection" kind="action" ui={ui} label="Connection request">
                  <ActionHead icon={UserPlus} step="Step 1" title="Connection request" />
                  <div className="grid grid-cols-3 gap-1.5 mt-3">
                    <Mini label="Sent" value={flow.crSent} />
                    <Mini label="Accepted" value={flow.crAccepted} tone="yes" />
                    <Mini label="Not accepted" value={notAccepted} tone="no" />
                  </div>
                </Node>
              </Spine>
              <HLine on={on("endNotAccepted")} w={24} />
              <Branch label="Not accepted" count={notAccepted} tone="no" />
              <HLine on={on("endNotAccepted")} w={14} />
              <Wait label="Wait 1 day" on={on("endNotAccepted")} />
              <HLine on={on("endNotAccepted")} w={14} arrow />
              <Node id="endNotAccepted" kind="end" ui={ui} label="Sequence end, not accepted">
                <Terminal icon={Flag} title="Sequence end" sub="Not accepted" />
              </Node>
            </div>

            <Spine>
              <VLine on={on("message1")} h={12} />
              <Branch label="Accepted" count={flow.crAccepted} tone="yes" />
              <VLine on={on("message1")} h={8} />
              <Wait label="Wait 9 hours" on={on("message1")} />
              <VLine on={on("message1")} h={14} />
            </Spine>

            <div className={cx("relative -mx-[22px] w-max rounded-2xl border-2 border-dashed px-5 pb-5 transition-colors", on("message1") ? "border-[#8B2E3A]/35" : "border-slate-200")}>
              <span className="absolute -top-2.5 left-[290px] bg-white px-2 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                Messages · combined totals
              </span>
              <Spine><VLine on={on("message1")} h={12} arrow /></Spine>

              <div className="flex items-center">
                <Spine>
                  <Node id="message1" kind="action" ui={ui} label="Message">
                    <ActionHead icon={MessageSquare} step="Step 2" title="Message" />
                    <p className="text-[11.5px] text-slate-500 mt-2.5">Counted in the combined messages total.</p>
                  </Node>
                </Spine>
                <HLine on={on("endReplied")} w={24} />
                <Branch label="Replied" tone="yes" />
                <HLine on={on("endReplied")} w={14} />
                <Wait label="Wait 1 day" on={on("endReplied")} />
                <HLine on={on("endReplied")} w={14} arrow />
                <Node id="endReplied" kind="end" ui={ui} label="Sequence end, replied">
                  <Terminal icon={Flag} title="Sequence end" sub="Replied" />
                </Node>
              </div>

              <Spine>
                <VLine on={on("message2")} h={12} />
                <Branch label="Not replied" tone="no" />
                <VLine on={on("message2")} h={8} />
                <Wait label="Wait 2 days" on={on("message2")} />
                <VLine on={on("message2")} h={12} arrow />
              </Spine>

              <div className="flex items-center">
                <Spine>
                  <Node id="message2" kind="action" ui={ui} label="Follow-up message">
                    <ActionHead icon={Repeat} step="Step 3" title="Follow-up message" />
                    <p className="text-[11.5px] text-slate-500 mt-2.5">Counted in the combined messages total.</p>
                  </Node>
                </Spine>
                <div className="ml-6 w-[330px] rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 mb-2">All messages</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    <Mini label="Sent" value={flow.msgSent} />
                    <Mini label="Replied" value={flow.msgReplies} sub={pct(flow.msgReplies, flow.msgSent)} tone="yes" />
                    <Mini label="No reply" value={noReply} tone="no" />
                  </div>
                </div>
              </div>
            </div>

            <Spine>
              <VLine on={on("endFinal")} h={12} />
              <Wait label="Wait 1 day" on={on("endFinal")} />
              <VLine on={on("endFinal")} h={12} arrow />
              <Node id="endFinal" kind="end" ui={ui} label="Sequence end, complete">
                <Terminal icon={Flag} title="Sequence end" sub="Replied or not" />
              </Node>
            </Spine>
          </div>
        </div>
      </div>

      <aside className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 self-start @min-[1250px]:sticky @min-[1250px]:top-4" aria-live="polite">
        <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">{focus ? "Step details" : "Overview"}</p>
        <h4 className="text-[15px] font-bold text-slate-900 mt-0.5">{detail.title}</h4>
        <p className="text-[12.5px] text-slate-600 mt-1.5 leading-relaxed">{detail.body}</p>
        {detail.rows.length > 0 && (
          <dl className="mt-3 divide-y divide-slate-200/70 border-y border-slate-200/70">
            {detail.rows.map(([label, value, sub]) => (
              <div key={label} className="flex items-baseline justify-between gap-3 py-2">
                <dt className="text-[12.5px] text-slate-600">{label}</dt>
                <dd className="text-right">
                  <span className="text-[14px] font-bold tabular-nums text-slate-900">{value}</span>
                  {sub && <span className="block text-[11.5px] text-slate-500 tabular-nums">{sub}</span>}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {detail.note && <p className="mt-3 text-[11.5px] text-slate-500 leading-relaxed">{detail.note}</p>}
      </aside>
    </div>
  );
}
