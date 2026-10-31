"use client";

import { withBase } from "@/lib/base-path";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CalendarDays, Mail, NotebookPen, Phone, Play, Search, Sparkles, LayoutList } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { fmtDate, fmtTime } from "@/components/enterprise/ae/ae-ui";
import { AiStatus, BetaBadge, Bullets, Linkedin, RegenButton, useAi } from "./parts";
import type { Ctx } from "./meeting-detail";
import type { Interaction, InteractionAi } from "./types";

const KINDS: Array<{ key: "all" | Interaction["kind"]; label: string; icon: React.ReactNode }> = [
  { key: "all", label: "Interactions", icon: <LayoutList size={18} /> },
  { key: "email", label: "Emails", icon: <Mail size={18} className="text-blue-600" /> },
  { key: "call", label: "Calls", icon: <Phone size={18} className="text-emerald-600" /> },
  { key: "linkedin", label: "LinkedIn", icon: <Linkedin size={18} className="text-sky-700" /> },
  { key: "note", label: "Notes", icon: <NotebookPen size={18} className="text-amber-600" /> },
  { key: "meeting", label: "Meetings", icon: <CalendarDays size={18} className="text-violet-600" /> },
];

const ICON_BG: Record<Interaction["kind"], string> = {
  email: "bg-blue-50 text-blue-600", call: "bg-emerald-50 text-emerald-600", linkedin: "bg-sky-50 text-sky-700",
  note: "bg-amber-50 text-amber-600", meeting: "bg-violet-50 text-violet-600",
};

function KindIcon({ kind }: { kind: Interaction["kind"] }) {
  const icon = kind === "email" ? <Mail size={18} /> : kind === "call" ? <Phone size={18} /> : kind === "linkedin" ? <Linkedin size={18} /> : kind === "note" ? <NotebookPen size={18} /> : <CalendarDays size={18} />;
  return <span className={cx("w-10 h-10 rounded-xl flex items-center justify-center shrink-0", ICON_BG[kind])}>{icon}</span>;
}

function daysAgo(n: number): number {
  return Date.now() - n * 86_400_000;
}

function mins(sec: number): string {
  if (!sec) return "";
  const m = Math.round(sec / 60);
  return m < 1 ? "<1 min" : `${m} min`;
}

function Detail({ ctx, item }: { ctx: Ctx; item: Interaction }) {
  const [view, setView] = useState<"recording" | "transcript">(item.recording ? "recording" : "transcript");
  const cached = ctx.d.ai.interactions?.[item.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120)];
  const hasText = !!(item.body || item.notes);
  const ai = useAi<InteractionAi>(ctx.d.meeting.key, "interaction", cached, {
    itemId: item.id, auto: hasText, enabled: ctx.d.aiLive,
    onResult: (r) => ctx.remember("interaction", r, item.id),
  });
  const s = ai.data;
  const sentimentTone = s?.sentiment === "Positive" ? "bg-emerald-50 text-emerald-700" : s?.sentiment === "Negative" ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700";
  return (
    <div className="space-y-5">
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
        <div className="flex items-start gap-3">
          <KindIcon kind={item.kind} />
          <div className="min-w-0">
            <p className="text-[16px] font-bold text-slate-900">{item.title}</p>
            <p className="text-[12.5px] text-slate-500">{[fmtDate(item.at), fmtTime(item.at), mins(item.durationSec)].filter(Boolean).join(" • ")}</p>
          </div>
        </div>
        {item.kind === "call" && (
          <div className="mt-4 flex items-center gap-6 border-b border-slate-200">
            {(["recording", "transcript"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)}
                className={cx("relative pb-2.5 text-[13.5px] font-semibold flex-1", view === v ? "text-[#C94C1E]" : "text-slate-500 hover:text-slate-800")}>
                {v === "recording" ? "Recording" : "Notes"}
                {view === v && <span className="absolute left-0 right-0 -bottom-px h-[2px] bg-[#C94C1E]" />}
              </button>
            ))}
          </div>
        )}
        <div className="mt-4">
          {item.kind === "call" && view === "recording" ? (
            item.recording
              ? <audio controls className="w-full" src={withBase(`/api/dialer/recording?u=${encodeURIComponent(item.recording)}`)} />
              : <p className="text-[13px] text-slate-400">No recording was saved for this call.</p>
          ) : (
            <div className="text-[13px] text-slate-700 whitespace-pre-wrap max-h-[260px] overflow-auto leading-relaxed">
              {item.subtitle && <p className="text-[12.5px] font-semibold text-slate-500 mb-2">{item.subtitle}</p>}
              {item.body || item.notes || <span className="text-slate-400">{item.kind === "call" ? "No notes or transcript were logged for this call." : "No text on this item."}</span>}
            </div>
          )}
          {item.link && (
            item.link.startsWith("/")
              ? <Link href={item.link} className="mt-3 inline-flex text-[12.5px] font-semibold text-blue-600 hover:underline">Open meeting</Link>
              : <a href={item.link} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex text-[12.5px] font-semibold text-blue-600 hover:underline">Open profile</a>
          )}
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-[16px] font-bold text-slate-900"><Sparkles size={17} className="text-violet-600" /> AI Summary</p>
          <div className="flex items-center gap-2">{s && <RegenButton ai={ai} />}<BetaBadge /></div>
        </div>
        <div className="mt-3">
          {!hasText ? (
            <p className="text-[13px] text-slate-400">There&apos;s no text to summarise on this item.</p>
          ) : s ? (
            <div className="space-y-4">
              {!!s.keyPoints?.length && (
                <div>
                  <p className="text-[13.5px] font-bold text-slate-900 mb-2">Key Discussion Points</p>
                  <Bullets items={s.keyPoints} color="bg-slate-700" />
                </div>
              )}
              {s.sentiment && (
                <div>
                  <p className="text-[13.5px] font-bold text-slate-900 flex items-center gap-2">Prospect Sentiment <span className={cx("px-2 py-0.5 rounded-md text-[11.5px] font-semibold", sentimentTone)}>{s.sentiment}</span></p>
                  {s.sentimentNote && <p className="mt-1.5 text-[13px] text-slate-600">{s.sentimentNote}</p>}
                </div>
              )}
              {!!s.nextSteps?.length && (
                <div>
                  <p className="text-[13.5px] font-bold text-slate-900 mb-2">Next Steps</p>
                  <Bullets items={s.nextSteps} color="bg-slate-700" />
                </div>
              )}
            </div>
          ) : ctx.d.aiLive ? <AiStatus ai={ai} label="Summarise" /> : <p className="text-[13px] text-slate-500">AI isn&apos;t configured on this workspace yet.</p>}
        </div>
      </section>
    </div>
  );
}

export default function InteractionsTab({ ctx }: { ctx: Ctx }) {
  const all = ctx.d.interactions;
  const [kind, setKind] = useState<"all" | Interaction["kind"]>("all");
  const [who, setWho] = useState<"all" | "sdr" | "you">("all");
  const [q, setQ] = useState("");
  const [range, setRange] = useState("all");
  const [selected, setSelected] = useState<string>("");

  const byWho = useMemo(() => {
    const since = range === "all" ? 0 : daysAgo(Number(range));
    const needle = q.trim().toLowerCase();
    return all.filter((i) => (who === "all" || i.who === who) && i.at >= since
      && (!needle || `${i.title} ${i.subtitle} ${i.body} ${i.byName}`.toLowerCase().includes(needle)));
  }, [all, who, q, range]);
  const shown = kind === "all" ? byWho : byWho.filter((i) => i.kind === kind);
  const groups = useMemo(() => {
    const out: Array<{ day: string; items: Interaction[] }> = [];
    for (const i of shown) {
      const day = fmtDate(i.at);
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(i);
      else out.push({ day, items: [i] });
    }
    return out;
  }, [shown]);
  const current = shown.find((i) => i.id === selected) || shown.find((i) => i.kind === "call" && i.recording) || shown[0] || null;
  const count = (k: string) => (k === "all" ? byWho.length : byWho.filter((i) => i.kind === k).length);

  return (
    <div className="grid grid-cols-1 @min-[1200px]:grid-cols-[250px_1fr_420px] gap-5 items-start">
      <nav className="bg-white rounded-2xl border border-slate-200/80 p-3 space-y-1">
        {KINDS.map((k) => (
          <button key={k.key} type="button" onClick={() => setKind(k.key)}
            className={cx("w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-[14px] text-left transition-colors",
              kind === k.key ? "bg-blue-50 text-slate-900 font-semibold" : "text-slate-700 hover:bg-slate-50")}>
            {k.key === "all" ? <span className="font-bold w-[18px]">All</span> : k.icon}
            <span className="flex-1">{k.label} ({count(k.key)})</span>
          </button>
        ))}
      </nav>

      <section className="bg-white rounded-2xl border border-slate-200/80 min-w-0">
        <div className="px-5 pt-4 pb-3 flex flex-wrap items-center gap-3 border-b border-slate-100">
          <h3 className="text-[16px] font-bold text-slate-900 mr-auto">Previous Interactions</h3>
          <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-white" title="Separate your SDR's conversations from your own">
            {(["all", "sdr", "you"] as const).map((w) => (
              <button key={w} type="button" onClick={() => setWho(w)}
                className={cx("px-3.5 py-1.5 rounded-lg text-[13px] font-semibold", who === w ? "bg-[#E56B2C] text-white" : "text-slate-600 hover:text-slate-900")}>
                {w === "all" ? "All" : w === "sdr" ? "SDR" : "You"}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 h-9 px-3 rounded-xl border border-slate-200 w-52">
            <Search size={14} className="text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search interactions..." className="flex-1 min-w-0 bg-transparent text-[13px] focus:outline-none" />
          </label>
          <select value={range} onChange={(e) => setRange(e.target.value)} className="h-9 px-3 rounded-xl border border-slate-200 bg-white text-[13px] text-slate-700 focus:outline-none">
            <option value="all">All Activity</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </div>
        <div className="px-5 py-4 max-h-[680px] overflow-y-auto">
          {!groups.length ? (
            <div className="py-12 text-center">
              <p className="text-[14px] font-semibold text-slate-700">{all.length ? "Nothing matches these filters" : "No previous interactions found"}</p>
              <p className="mt-1 text-[12.5px] text-slate-500">{all.length ? "Try another category or clear the search." : "Emails, calls, LinkedIn touches and notes with this prospect will show up here."}</p>
            </div>
          ) : groups.map((g) => (
            <div key={g.day} className="mb-5 last:mb-0">
              <p className="text-[14px] font-bold text-slate-800 mb-2">{g.day}</p>
              <ol className="relative border-l-2 border-slate-100 ml-1.5">
                {g.items.map((i) => (
                  <li key={i.id} className={cx("relative pl-5 py-3 -ml-px rounded-r-xl", current?.id === i.id && "bg-orange-50/40")}>
                    <span className="absolute -left-[6px] top-6 w-2.5 h-2.5 rounded-full bg-slate-500" />
                    <div className="flex items-start gap-3">
                      <span className="w-16 shrink-0 pt-2.5 text-[12.5px] text-slate-500">{fmtTime(i.at)}</span>
                      <KindIcon kind={i.kind} />
                      <button type="button" onClick={() => setSelected(i.id)} className="flex-1 min-w-0 text-left">
                        <p className="text-[14px] font-semibold text-slate-900 truncate">{i.title}</p>
                        {i.subtitle && <p className="text-[12.5px] text-slate-600 truncate">{i.subtitle}</p>}
                        {(i.body || i.notes) && <p className="text-[12.5px] text-slate-500 line-clamp-2">{(i.body || i.notes).slice(0, 220)}</p>}
                        <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{i.who === "you" ? "You" : "SDR"}</p>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        {i.kind === "call" && i.recording && (
                          <button type="button" onClick={() => setSelected(i.id)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">
                            <Play size={12} /> Play
                          </button>
                        )}
                        {i.kind === "call" ? (
                          <button type="button" onClick={() => setSelected(i.id)} disabled={!i.notes}
                            title={i.notes ? "Show call notes" : "No notes logged for this call"}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                            Notes
                          </button>
                        ) : i.link?.startsWith("/") ? (
                          <Link href={i.link} className="px-3 py-1.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">View</Link>
                        ) : (
                          <button type="button" onClick={() => setSelected(i.id)} className="px-3 py-1.5 rounded-lg border border-slate-200 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50">View</button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>

      <div className="min-w-0">
        {current ? <Detail key={current.id} ctx={ctx} item={current} /> : (
          <section className="bg-white rounded-2xl border border-slate-200/80 p-6 text-center text-[13px] text-slate-500">Select an interaction to see its details.</section>
        )}
      </div>
    </div>
  );
}
