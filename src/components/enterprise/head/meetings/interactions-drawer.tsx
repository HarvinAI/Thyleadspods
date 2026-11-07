"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Loader2, Mail, MessageSquare, Phone, StickyNote, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { demoInteractions, statusOf, type HeadMeeting, type Interaction } from "@/lib/enterprise/head-demo-meetings";

const KIND: Record<Interaction["kind"], { icon: LucideIcon; label: string; tone: string }> = {
  email: { icon: Mail, label: "Email", tone: "bg-blue-50 text-blue-600" },
  linkedin: { icon: MessageSquare, label: "LinkedIn", tone: "bg-sky-50 text-sky-600" },
  call: { icon: Phone, label: "Call", tone: "bg-emerald-50 text-emerald-600" },
  meeting: { icon: CalendarDays, label: "Meeting", tone: "bg-violet-50 text-violet-600" },
  note: { icon: StickyNote, label: "Note", tone: "bg-amber-50 text-amber-600" },
};

function when(ms: number): string {
  if (!ms) return "";
  return new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

async function realInteractions(m: HeadMeeting, actor: string, all: HeadMeeting[]): Promise<Interaction[]> {
  const out: Interaction[] = [];
  for (const other of all) {
    if (other.email && other.email === m.email) {
      out.push({ kind: "meeting", at: other.at, title: `Meeting · ${statusOf(other)}${other.ae ? ` · ${other.ae}` : ""}`, body: other.notes || "", by: other.sdr });
    }
  }
  for (const n of m.noteLog) out.push({ kind: "note", at: n.at, title: "Note", body: n.text, by: n.by });
  if (m.email) {
    try {
      const res = await fetch(`/api/inbox?actor=${encodeURIComponent(actor)}&q=${encodeURIComponent(m.email)}&limit=20&sweep=0`, { cache: "no-store" });
      if (res.ok) {
        const j = await res.json();
        for (const t of (Array.isArray(j.threads) ? j.threads : []) as Array<Record<string, unknown>>) {
          const isLi = String(t.provider || t.channel || "").toLowerCase().includes("linkedin");
          out.push({
            kind: isLi ? "linkedin" : "email",
            at: t.lastReplyAt ? new Date(String(t.lastReplyAt)).getTime() : 0,
            title: String(t.lastReplySubject || t.campaignName || "Email thread"),
            body: String(t.lastReplyPreview || ""),
            by: String(t.leadName || t.leadEmail || ""),
          });
        }
      }
    } catch {}
  }
  return out;
}

export default function InteractionsDrawer({ meeting, actor, all, onClose }: {
  meeting: HeadMeeting; actor: string; all: HeadMeeting[]; onClose: () => void;
}) {
  const [items, setItems] = useState<Interaction[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const list = meeting.real ? await realInteractions(meeting, actor, all) : demoInteractions(meeting);
      if (!cancelled) setItems(list.sort((a, b) => b.at - a.at));
    })();
    return () => { cancelled = true; };
  }, [meeting, actor, all]);

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-slate-900/30" onClick={onClose} />
      <aside className="fixed right-0 top-0 bottom-0 z-[71] w-full max-w-[460px] bg-white shadow-2xl border-l border-slate-200 flex flex-col">
        <header className="px-5 pt-5 pb-4 border-b border-slate-200 flex items-start gap-3">
          <Avatar name={meeting.prospect} size={36} />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-slate-900 truncate">{meeting.prospect}</p>
            <p className="text-[12.5px] text-slate-500 truncate">{[meeting.title, meeting.company].filter(Boolean).join(" · ")}</p>
            {meeting.email && <p className="text-[12px] text-slate-400 truncate">{meeting.email}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-md text-slate-400 hover:bg-slate-100" aria-label="Close"><X size={16} /></button>
        </header>
        <div className="h-11 px-5 border-b border-slate-200 flex items-baseline gap-2 pt-3 text-[12.5px]">
          <span className="font-semibold text-slate-900 text-[13px]">Previous interactions</span>
          {items && <span className="text-slate-500 tabular-nums">{items.length}</span>}
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {!items ? (
            <p className="flex items-center gap-2 text-[13px] text-slate-400"><Loader2 size={14} className="animate-spin" /> Loading history…</p>
          ) : items.length === 0 ? (
            <p className="text-[13px] text-slate-500">No earlier emails, calls or meetings with this prospect yet.</p>
          ) : (
            <ol className="relative border-l border-slate-200 ml-4 space-y-5">
              {items.map((it, i) => {
                const k = KIND[it.kind];
                const Icon = k.icon;
                return (
                  <li key={i} className="ml-6">
                    <span className={cx("absolute -left-4 w-8 h-8 rounded-full grid place-items-center ring-4 ring-[var(--color-white)]", k.tone)}><Icon size={14} /></span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13px] font-medium text-slate-900">{it.title}</span>
                    </div>
                    <p className="text-[12px] text-slate-500 mt-0.5">{k.label}{it.by ? ` · ${it.by}` : ""}{it.at ? ` · ${when(it.at)}` : ""}</p>
                    {it.body && <p className="text-[12.5px] text-slate-600 mt-1.5 leading-relaxed">{it.body}</p>}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </aside>
    </>
  );
}
