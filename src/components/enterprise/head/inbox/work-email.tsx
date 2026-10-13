"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  AlertOctagon, Archive, ArrowLeft, Bookmark, ChevronDown, ChevronLeft, ChevronRight, Clock, File, FileText, Filter,
  HardDrive, Image as ImageIcon, Inbox, Link2, Mail, MoreHorizontal, Paperclip, PenLine, Plus, Reply, Search, Send,
  Smile, Star, Tag, Trash2, Type, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import {
  WORK_EMAILS, WORK_FOLDERS, WORK_LABELS, WORK_TAG_STYLE, WORK_TOTAL,
  type WorkEmail as Mail_, type WorkFolder,
} from "@/lib/enterprise/head-demo-inbox";

const FOLDER_ICON: Record<WorkFolder, LucideIcon> = {
  inbox: Inbox, starred: Star, snoozed: Clock, sent: Send, drafts: File, important: Bookmark, spam: AlertOctagon, trash: Trash2,
};

type MailboxRow = { fromEmail: string; ownerEmail: string; verified: boolean };

function useOwnMailboxes(): { loaded: boolean; rows: MailboxRow[] } {
  const { user } = useAuth();
  const [state, setState] = useState<{ loaded: boolean; rows: MailboxRow[] }>({ loaded: false, rows: [] });
  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    fetch(`/api/enterprise/mailboxes?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { mailboxes: [] }))
      .then((j: { mailboxes?: MailboxRow[] }) => {
        if (cancelled) return;
        const mine = (j.mailboxes || []).filter((m) => (m.ownerEmail || "").toLowerCase() === user.email.toLowerCase());
        setState({ loaded: true, rows: mine });
      })
      .catch(() => { if (!cancelled) setState({ loaded: true, rows: [] }); });
    return () => { cancelled = true; };
  }, [user?.email]);
  return state;
}

function Composer({ email, mode, setMode }: { email: Mail_; mode: "reply" | "forward"; setMode: (m: "reply" | "forward") => void }) {
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const tools: LucideIcon[] = [Type, Paperclip, Link2, Smile, HardDrive, ImageIcon, MoreHorizontal];
  return (
    <div className="mx-6 mb-5 rounded-2xl border border-slate-200 bg-white">
      <div className="flex items-center gap-1 px-4 border-b border-slate-200">
        {(["reply", "forward"] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)}
            className={cx("relative px-5 py-3 text-[14px] font-semibold capitalize", mode === m ? "text-slate-900" : "text-slate-500 hover:text-slate-800")}>
            {m}
            {mode === m && <span className="absolute left-0 right-0 -top-px h-[2px] bg-[#C94C1E] rounded" />}
          </button>
        ))}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={mode === "reply" ? "Type your reply..." : `Forward "${email.subject}" — add a note...`}
        className="w-full min-h-[64px] px-4 py-3 text-[14px] text-slate-800 placeholder:text-slate-400 resize-none focus:outline-none"
      />
      {note && <p className="px-4 pb-2 text-[12px] text-amber-700">{note}</p>}
      <div className="flex items-center justify-between gap-3 px-4 pb-3">
        <div className="flex items-center gap-1">
          {tools.map((I, i) => (
            <button key={i} type="button" className="w-8 h-8 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><I size={17} /></button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-medium text-slate-700 hover:bg-slate-50">
            Insert template <ChevronDown size={14} />
          </button>
          <div className="inline-flex rounded-xl overflow-hidden">
            <button type="button" onClick={() => setNote("Work email is not connected yet — connect your mailbox in Mailboxes to send from here.")}
              className="h-10 px-6 bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[14px] font-semibold">Send</button>
            <button type="button" className="h-10 px-2.5 bg-[#C94C1E] hover:bg-[#A93D18] text-white border-l border-white/30"><ChevronDown size={15} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ComposeModal({ onClose }: { onClose: () => void }) {
  const [sentNote, setSentNote] = useState(false);
  return (
    <>
      <div className="fixed inset-0 z-[60] bg-black/30" onClick={onClose} />
      <div className="fixed z-[61] bottom-6 right-8 w-[560px] bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 bg-slate-900 text-white">
          <span className="text-[14px] font-semibold">New message</span>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-white/10"><X size={16} /></button>
        </div>
        <div className="divide-y divide-slate-100">
          <input placeholder="To" className="w-full px-4 py-2.5 text-[14px] focus:outline-none" />
          <input placeholder="Subject" className="w-full px-4 py-2.5 text-[14px] focus:outline-none" />
          <textarea placeholder="Write your message..." className="w-full h-48 px-4 py-3 text-[14px] resize-none focus:outline-none" />
        </div>
        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100">
          <span className="text-[12px] text-amber-700">{sentNote ? "Not sent — connect your work mailbox first." : ""}</span>
          <button type="button" onClick={() => setSentNote(true)} className="h-10 px-6 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[14px] font-semibold">Send</button>
        </div>
      </div>
    </>
  );
}

function NoWorkInbox({ loaded, connectedAs }: { loaded: boolean; connectedAs: string }) {
  return (
    <div className="flex-1 grid place-items-center p-10">
      <div className="max-w-md text-center">
        <span className="mx-auto w-14 h-14 rounded-2xl bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><Mail size={26} /></span>
        {!loaded ? (
          <p className="mt-4 text-[14px] text-slate-500">Checking your mailbox…</p>
        ) : connectedAs ? (
          <>
            <p className="mt-4 text-[16px] font-semibold text-slate-900">No work emails to show yet</p>
            <p className="mt-1 text-[13.5px] text-slate-500">Connected as <b className="text-slate-700">{connectedAs}</b>. Conversations with your SDR team are in the Master Inbox.</p>
          </>
        ) : (
          <>
            <p className="mt-4 text-[16px] font-semibold text-slate-900">Connect your work email</p>
            <p className="mt-1 text-[13.5px] text-slate-500">Add your company mailbox to read and reply to your work email here.</p>
            <Link href="/mailboxes" className="mt-4 inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold">
              <Plus size={15} /> Connect mailbox
            </Link>
          </>
        )}
      </div>
    </div>
  );
}

export default function WorkEmail() {
  const { user } = useAuth();
  const own = useOwnMailboxes();
  if (!isDemoCompanyUser(user)) {
    const primary = own.rows.find((r) => r.verified) || own.rows[0];
    return <NoWorkInbox loaded={own.loaded} connectedAs={primary?.fromEmail || ""} />;
  }
  return <SampleWorkEmail own={own} />;
}

function SampleWorkEmail({ own }: { own: { loaded: boolean; rows: MailboxRow[] } }) {
  const [emails, setEmails] = useState<Mail_[]>(WORK_EMAILS);
  const [folder, setFolder] = useState<WorkFolder>("inbox");
  const [label, setLabel] = useState("");
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<string>(WORK_EMAILS[0].id);
  const [mode, setMode] = useState<"reply" | "forward">("reply");
  const [compose, setCompose] = useState(false);
  const [newest, setNewest] = useState(true);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let list = emails.filter((e) => {
      if (folder === "starred") return e.starred;
      if (folder === "important") return e.unread || e.starred;
      return e.folder === folder;
    });
    if (label) list = list.filter((e) => e.tag === label);
    if (needle) list = list.filter((e) => `${e.fromName} ${e.fromEmail} ${e.subject} ${e.preview}`.toLowerCase().includes(needle));
    return newest ? list : [...list].reverse();
  }, [emails, folder, label, q, newest]);

  const selected = emails.find((e) => e.id === selectedId) || null;
  const idx = visible.findIndex((e) => e.id === selectedId);

  function toggleStar(id: string) {
    setEmails((prev) => prev.map((e) => (e.id === id ? { ...e, starred: !e.starred } : e)));
  }
  function open(id: string) {
    setSelectedId(id);
    setEmails((prev) => prev.map((e) => (e.id === id ? { ...e, unread: false } : e)));
  }

  const primary = own.rows.find((r) => r.verified) || own.rows[0];

  return (
    <div className="flex-1 flex min-h-0">
      <aside className="w-[250px] shrink-0 border-r border-slate-200 overflow-y-auto p-4">
        <button type="button" onClick={() => setCompose(true)}
          className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[14.5px] font-semibold shadow-sm">
          <PenLine size={16} /> Compose
        </button>
        <div className="mt-3 px-1 text-[11.5px] text-slate-500">
          {!own.loaded ? "Checking your mailbox…" : primary
            ? <span>Connected as <b className="text-slate-700">{primary.fromEmail}</b></span>
            : <Link href="/mailboxes" className="text-[#C94C1E] font-semibold hover:underline">Connect your work email →</Link>}
        </div>
        <nav className="mt-3 space-y-0.5">
          {WORK_FOLDERS.map((f) => {
            const Icon = FOLDER_ICON[f.key];
            const on = folder === f.key && !label;
            return (
              <button key={f.key} type="button" onClick={() => { setFolder(f.key); setLabel(""); }}
                className={cx("w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[14px]",
                  on ? "bg-[#FEF3EE] text-[#C94C1E] font-semibold" : "text-slate-600 hover:bg-slate-50")}>
                <span className="flex items-center gap-3"><Icon size={16} className={on ? "text-[#C94C1E]" : "text-slate-400"} />{f.label}</span>
                {f.count ? <span className={cx("text-[12.5px] tabular-nums", on ? "text-[#C94C1E]" : "text-slate-400")}>{f.count}</span> : null}
              </button>
            );
          })}
        </nav>
        <div className="mt-5 pt-4 border-t border-slate-100">
          <div className="flex items-center justify-between px-3 mb-1.5">
            <span className="text-[13px] font-semibold text-slate-700">Labels</span>
            <button type="button" title="Create label" className="text-slate-400 hover:text-slate-700"><Plus size={15} /></button>
          </div>
          {WORK_LABELS.map((l) => (
            <button key={l.name} type="button" onClick={() => setLabel(label === l.name ? "" : l.name)}
              className={cx("w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[14px]",
                label === l.name ? "bg-slate-100 text-slate-900 font-semibold" : "text-slate-600 hover:bg-slate-50")}>
              <span className="flex items-center gap-3"><span className="w-4 h-2.5 rounded-sm" style={{ background: l.color }} />{l.name}</span>
              <span className="text-[12.5px] text-slate-400 tabular-nums">{l.count}</span>
            </button>
          ))}
          <button type="button" className="mt-1 w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[14px] text-slate-600 hover:bg-slate-50">
            <Plus size={15} className="text-slate-400" /> Create new label
          </button>
        </div>
      </aside>

      <section className="w-[480px] shrink-0 border-r border-slate-200 flex flex-col min-h-0">
        <div className="p-4 pb-2 flex items-center gap-2">
          <label className="flex-1 flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200">
            <Search size={16} className="text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search in work email..."
              className="flex-1 min-w-0 text-[14px] bg-transparent focus:outline-none placeholder:text-slate-400" />
          </label>
          <button type="button" className="w-11 h-11 grid place-items-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-50"><Filter size={16} /></button>
        </div>
        <div className="px-4 pb-2 flex items-center justify-between">
          <span className="text-[13px] text-slate-500">1–{Math.min(50, visible.length)} of {folder === "inbox" && !label && !q ? WORK_TOTAL.toLocaleString() : visible.length} emails</span>
          <button type="button" onClick={() => setNewest((n) => !n)} className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
            {newest ? "Newest first" : "Oldest first"} <ChevronDown size={14} />
          </button>
        </div>
        <ul className="flex-1 overflow-y-auto px-2 pb-2 space-y-1">
          {visible.length === 0 && <li className="py-14 text-center text-[13px] text-slate-400">Nothing here.</li>}
          {visible.map((e) => {
            const on = e.id === selectedId;
            return (
              <li key={e.id}>
                <div role="button" tabIndex={0} onClick={() => open(e.id)} onKeyDown={(ev) => { if (ev.key === "Enter") open(e.id); }}
                  className={cx("flex gap-3 px-3 py-3.5 rounded-xl cursor-pointer", on ? "bg-[#FEF3EE]" : "hover:bg-slate-50")}>
                  <input type="checkbox" onClick={(ev) => ev.stopPropagation()} className="mt-3 accent-[#C94C1E]" />
                  <Avatar name={e.fromName} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <p className={cx("text-[14.5px] truncate", e.unread ? "font-bold text-slate-900" : "font-semibold text-slate-800")}>{e.fromName}</p>
                      <span className="ml-auto text-[12px] text-slate-500 shrink-0">{e.time}</span>
                    </div>
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-medium text-slate-800 truncate">{e.subject}</p>
                        <p className="text-[12.5px] text-slate-500 truncate">{e.preview}</p>
                      </div>
                      <button type="button" onClick={(ev) => { ev.stopPropagation(); toggleStar(e.id); }} className="mt-0.5 shrink-0">
                        <Star size={17} className={e.starred ? "fill-amber-400 text-amber-400" : "text-slate-400"} />
                      </button>
                    </div>
                    <span className={cx("inline-block mt-1.5 px-2 py-0.5 rounded-md border text-[11.5px] font-semibold", WORK_TAG_STYLE[e.tag])}>{e.tag}</span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="flex-1 min-w-0 flex flex-col min-h-0">
        {!selected ? (
          <div className="flex-1 grid place-items-center text-slate-400 text-[13px]"><Mail size={28} className="text-slate-300" /></div>
        ) : (
          <>
            <div className="flex items-center justify-between px-6 h-14 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-1">
                {[ArrowLeft, Archive, Trash2, Mail, Clock, Tag, MoreHorizontal].map((I, i) => (
                  <button key={i} type="button" className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><I size={18} /></button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button type="button" disabled={idx <= 0} onClick={() => idx > 0 && open(visible[idx - 1].id)} className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40"><ChevronLeft size={18} /></button>
                <button type="button" disabled={idx < 0 || idx >= visible.length - 1} onClick={() => idx >= 0 && idx < visible.length - 1 && open(visible[idx + 1].id)} className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40"><ChevronRight size={18} /></button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              <div className="px-6 pt-5">
                <div className="flex items-center gap-3 flex-wrap">
                  <h2 className="text-[22px] font-bold text-slate-900">{selected.subject}</h2>
                  <span className={cx("px-2 py-0.5 rounded-md border text-[12px] font-semibold", WORK_TAG_STYLE[selected.tag])}>{selected.tag}</span>
                </div>
                <div className="flex items-start gap-3 mt-5">
                  <Avatar name={selected.fromName} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[14.5px] text-slate-900"><b>{selected.fromName}</b> <span className="text-slate-500 text-[13.5px]">&lt;{selected.fromEmail}&gt;</span></p>
                    <p className="text-[13px] text-slate-500 inline-flex items-center gap-1">to me <ChevronDown size={13} /></p>
                  </div>
                  <span className="text-[13px] text-slate-500 shrink-0">{selected.date}</span>
                  <button type="button" onClick={() => toggleStar(selected.id)}><Star size={19} className={selected.starred ? "fill-amber-400 text-amber-400" : "text-slate-400"} /></button>
                  <button type="button" onClick={() => setMode("reply")} className="text-slate-500"><Reply size={19} /></button>
                  <button type="button" className="text-slate-500"><MoreHorizontal size={19} /></button>
                </div>
                <div className="mt-5 space-y-4 text-[15px] text-slate-800 leading-relaxed whitespace-pre-line">
                  {selected.body.map((p, i) => <p key={i}>{p}</p>)}
                </div>
                {selected.quoted && (
                  <div className="mt-6 pt-5 border-t border-slate-200">
                    <p className="text-[13.5px] text-slate-500">{selected.quoted.header}</p>
                    <div className="mt-3 pl-4 border-l-2 border-slate-200 space-y-3 text-[14px] text-slate-500 whitespace-pre-line">
                      {selected.quoted.lines.map((l, i) => <p key={i}>{l}</p>)}
                    </div>
                  </div>
                )}
              </div>
              <div className="h-6" />
              <Composer email={selected} mode={mode} setMode={setMode} />
              <p className="px-6 pb-4 -mt-2 text-[10.5px] font-semibold uppercase tracking-wider text-amber-600/80 inline-flex items-center gap-1.5">
                <FileText size={11} /> Demo mailbox — messages are sample data until a work mailbox sync exists
              </p>
            </div>
          </>
        )}
      </section>
      {compose && <ComposeModal onClose={() => setCompose(false)} />}
    </div>
  );
}
