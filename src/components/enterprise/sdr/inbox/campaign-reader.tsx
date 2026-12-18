"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive, ArchiveRestore, Bell, Check, ChevronDown, ChevronUp, Clock, Copy, CornerUpRight, DatabaseZap, DollarSign, Flag, Info,
  ListChecks, Loader2, MailOpen, Megaphone, MoreVertical, Phone, PhoneCall, RefreshCw, Ban, Star, StickyNote, Tag, UserPlus,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { NoteModal } from "@/components/notes/note-modal";
import { normalizeInboxHtml } from "@/lib/sanitize-email-html";
import { Composer, type ComposerAttachment } from "./composer";
import { GhostBtn, Initials, MenuItem, Modal, Popover, PrimaryBtn, categoryTone, fmtFull, fmtShortStamp, prettyCategory, type ToastFn } from "./parts";
import { leadName, type SdrMessage, type SdrThread } from "./campaign-types";

type Act = (t: Pick<SdrThread, "leadId" | "campaignId">, body: Record<string, unknown>) => Promise<Record<string, unknown>>;
type Activity = "all" | "replies" | "sent";

const POSITIVE = /interest|meeting|qualified|book|info|positive|follow/i;
const DNC = /do.*not.*contact|\bdnc\b|unsubscrib/i;

function localStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
}

function inputStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function addDays(n: number, hour = 9): Date {
  const d = new Date(Date.now() + n * 86_400_000);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function nextMonday(): Date {
  const d = new Date();
  const add = ((8 - d.getDay()) % 7) || 7;
  return addDays(add);
}

function ToolBtn({ icon: Icon, label, onClick, active }: { icon: LucideIcon; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} title={label}
      className={cx("inline-flex items-center gap-1.5 h-8 px-2 rounded-lg text-[12.5px] font-medium whitespace-nowrap transition-colors",
        active ? "bg-slate-100 text-slate-900" : "text-slate-600 hover:bg-slate-100")}>
      <Icon size={15} /><span className="hidden @min-[1250px]:inline">{label}</span>
    </button>
  );
}

export default function CampaignReader({
  thread, messages, loading, me, members, categories, templates, labels, toast, act, patch, onRemoved, onRefresh, onMessages,
}: {
  thread: SdrThread;
  messages: SdrMessage[];
  loading: boolean;
  me: { name: string; email: string };
  members: Array<{ name: string; email: string; role: string }>;
  categories: Array<{ id: number; name: string }>;
  templates: Array<{ id: string; name: string; subject: string; body: string }>;
  labels: Array<{ name: string; color: string }>;
  toast: ToastFn;
  act: Act;
  patch: (key: string, fields: Partial<SdrThread>) => void;
  onRemoved: (key: string) => void;
  onRefresh: () => Promise<void>;
  onMessages: (m: SdrMessage[]) => void;
}) {
  const router = useRouter();
  const name = leadName(thread);
  const key = thread.threadKey;
  const [menu, setMenu] = useState<"" | "push" | "more" | "assign" | "cat" | "activity" | "label" | "sub">("");
  const [modal, setModal] = useState<"" | "deal" | "task" | "note">("");
  const [activity, setActivity] = useState<Activity>("all");
  const [tab, setTab] = useState("reply");
  const [showTo, setShowTo] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [catBusy, setCatBusy] = useState(false);
  const [noteText, setNoteText] = useState(thread.note || "");
  const [noteSaving, setNoteSaving] = useState(false);
  const [dealStage, setDealStage] = useState("");
  const [dealBusy, setDealBusy] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskWhen, setTaskWhen] = useState(inputStamp(addDays(1)));
  const [taskBusy, setTaskBusy] = useState(false);
  const [expandedOld, setExpandedOld] = useState(false);
  const close = () => setMenu("");

  const sorted = useMemo(() => [...messages].sort((a, b) => new Date(b.time || 0).getTime() - new Date(a.time || 0).getTime()), [messages]);
  const shown = useMemo(() => sorted.filter((m) => {
    const inbound = (m.type || "").toUpperCase() === "REPLY";
    if (activity === "replies") return inbound;
    if (activity === "sent") return !inbound;
    return true;
  }), [sorted, activity]);
  const primary = shown[0] || null;
  const older = shown.slice(1);
  const mailbox = sorted.find((m) => (m.type || "").toUpperCase() !== "REPLY" && !m.manualReply)?.fromEmail
    || sorted.find((m) => (m.type || "").toUpperCase() === "REPLY")?.toEmail || me.email;
  const lastInbound = sorted.find((m) => (m.type || "").toUpperCase() === "REPLY");
  const replyTo = lastInbound?.fromEmail || thread.leadEmail;
  const ccAll = useMemo(() => {
    const seen = new Map<string, string>();
    for (const m of sorted) for (const raw of `${m.fromEmail || ""},${m.toEmail || ""}`.split(/[,;]+/)) {
      const v = raw.trim();
      if (v && v.includes("@")) seen.set(v.toLowerCase(), v);
    }
    const skip = new Set([replyTo.toLowerCase(), (mailbox || "").toLowerCase(), me.email.toLowerCase()]);
    return Array.from(seen.entries()).filter(([k]) => !skip.has(k)).map(([, v]) => v).join(", ");
  }, [sorted, replyTo, mailbox, me.email]);

  const assigned = members.find((m) => m.email === thread.assignedTo);
  const posCats = categories.filter((c) => POSITIVE.test(c.name));
  const dncCat = categories.find((c) => DNC.test(c.name));
  const snippet = thread.lastReplyPreview;

  async function run(label: string, body: Record<string, unknown>, optimistic?: Partial<SdrThread>, rollback?: Partial<SdrThread>) {
    if (optimistic) patch(key, optimistic);
    try {
      const j = await act(thread, body);
      if (label) toast(label);
      return j;
    } catch (e) {
      if (rollback) patch(key, rollback);
      toast(e instanceof Error ? e.message : "Couldn't update the conversation. Try again.", "err");
      return null;
    }
  }

  async function setCategory(c: { id: number; name: string } | null) {
    close();
    setCatBusy(true);
    const prev = thread.category;
    const body = c ? { action: "set-category", categoryId: c.id, categoryName: c.name } : { action: "clear-category" };
    const j = await run("", body, { category: c?.name || "" }, { category: prev });
    setCatBusy(false);
    if (!j) return;
    if (j.pushError) toast(`Saved. The sending platform hasn't synced this change yet (${String(j.pushError)})`, "warn");
    else if (j.pipelineAction && j.pipelineAction !== "noop") toast(c ? `Marked as ${c.name} and added to your meetings pipeline` : "Category cleared");
    else toast(c ? `Marked as ${c.name}` : "Category cleared");
  }

  async function archive(next: boolean) {
    close();
    const j = await run(next ? "Conversation archived" : "Moved back to Inbox", { action: "toggle-archive", archived: next }, { archived: next }, { archived: !next });
    if (j) onRemoved(key);
  }

  async function snooze(until: Date, label: string) {
    close();
    const j = await run(`Snoozed until ${label}`, { action: "snooze", until: until.toISOString() }, { snoozedUntil: until.toISOString() });
    if (j) onRemoved(key);
  }

  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); toast(`${what} copied`); }
    catch { toast(`Couldn't copy the ${what.toLowerCase()}`, "err"); }
  }

  function callLead() {
    if (thread.leadPhone) {
      window.location.href = `tel:${thread.leadPhone.replace(/[^\d+]/g, "")}`;
      toast(`Calling ${name} on ${thread.leadPhone}`);
    } else {
      toast(`No phone number on file for ${name}. Find one in the Dialer.`, "warn");
    }
  }

  async function sendReply(html: string, atts: ComposerAttachment[], andArchive = false) {
    const body: Record<string, unknown> = {
      action: "reply", body: html, isHtml: true, to: replyTo,
      cc: tab === "replyall" ? ccAll : "",
      attachments: atts.map((a) => ({ name: a.name, type: a.type, dataBase64: a.dataBase64 })),
      replyToMessageId: lastInbound?.messageId || "",
    };
    const j = await act(thread, body);
    if (Array.isArray(j.messages)) onMessages(j.messages as SdrMessage[]);
    patch(key, { lastReplyAt: new Date().toISOString(), unread: false });
    toast(j.recordedOnly ? "Reply saved to this conversation" : `Reply sent to ${name}`);
    if (andArchive) {
      await act(thread, { action: "toggle-archive", archived: true }).catch(() => null);
      onRemoved(key);
    }
  }

  const firstLabel = thread.labels?.[0];
  const labelHex = (n: string) => labels.find((l) => l.name.toLowerCase() === n.toLowerCase())?.color || "#64748B";

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center gap-0.5 px-3 h-12 border-b border-slate-100 shrink-0">
        <ToolBtn icon={DollarSign} label="Deal" onClick={() => { setDealStage(posCats.find((c) => /meeting/i.test(c.name))?.name || posCats[0]?.name || ""); setModal("deal"); }} />
        <ToolBtn icon={ListChecks} label="Task" onClick={() => { setTaskTitle(`Follow up with ${name}`); setModal("task"); }} />
        <ToolBtn icon={StickyNote} label="Notes" active={!!thread.note} onClick={() => { setNoteText(thread.note || ""); setModal("note"); }} />
        <div className="relative">
          <ToolBtn icon={CornerUpRight} label="Push lead to" onClick={() => setMenu(menu === "push" ? "" : "push")} />
          <Popover open={menu === "push"} onClose={close} className="w-64">
            <MenuItem icon={DollarSign} label="Meetings pipeline" onClick={() => { close(); setDealStage(posCats.find((c) => /meeting/i.test(c.name))?.name || posCats[0]?.name || ""); setModal("deal"); }} />
            <MenuItem icon={Ban} label="Do not contact" danger onClick={() => { if (dncCat) void setCategory(dncCat); else { close(); toast("Your workspace has no Do not contact category yet", "warn"); } }} />
            <MenuItem icon={DatabaseZap} label="Leads database" onClick={() => { close(); router.push(`/leads?q=${encodeURIComponent(thread.leadEmail)}`); }} />
            <MenuItem icon={PhoneCall} label="Dialer" onClick={() => { close(); router.push(`/dialer?q=${encodeURIComponent(thread.leadPhone || thread.leadEmail)}`); }} />
          </Popover>
        </div>
        <button type="button" onClick={callLead} title={thread.leadPhone ? `Call ${thread.leadPhone}` : "No phone number on file"}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12.5px] font-semibold text-[#8B2E3A] bg-[#FAEFF1] hover:bg-[#F2D6DA] whitespace-nowrap">
          <Phone size={14} /><span className="hidden @min-[1100px]:inline">Call lead</span>
        </button>
        <div className="relative">
          <ToolBtn icon={MoreVertical} label="More" onClick={() => setMenu(menu === "more" ? "" : "more")} />
          <Popover open={menu === "more"} onClose={close} className="w-60">
            <MenuItem icon={MailOpen} label="Mark as unread" onClick={() => { close(); void run("Marked as unread", { action: "mark-unread" }, { unread: true }, { unread: false }); }} />
            <MenuItem icon={Star} label={thread.starred ? "Remove from Important" : "Mark as important"} onClick={() => { close(); void run(thread.starred ? "Removed from Important" : "Marked as important", { action: "toggle-star", starred: !thread.starred }, { starred: !thread.starred }, { starred: thread.starred }); }} />
            <MenuItem icon={Clock} label="Snooze until tomorrow" hint="9 AM" onClick={() => void snooze(addDays(1), "tomorrow 9 AM")} />
            <MenuItem icon={Clock} label="Snooze until next week" hint="Mon" onClick={() => void snooze(nextMonday(), "Monday 9 AM")} />
            <MenuItem icon={Bell} label="Set a reminder" onClick={() => { close(); setTaskTitle(`Follow up with ${name}`); setModal("task"); }} />
            <MenuItem icon={Copy} label="Copy email address" onClick={() => { close(); void copy(thread.leadEmail, "Email address"); }} />
            <MenuItem icon={thread.archived ? ArchiveRestore : Archive} label={thread.archived ? "Move to Inbox" : "Archive"} onClick={() => void archive(!thread.archived)} />
          </Popover>
        </div>
        <div className="flex-1" />
        <button type="button" title="Refresh conversation" disabled={refreshing}
          onClick={async () => { setRefreshing(true); try { await onRefresh(); } catch (e) { toast(e instanceof Error ? e.message : "Couldn't refresh the conversation. Try again.", "err"); } finally { setRefreshing(false); } }}
          className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-60">
          <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
        </button>
        <button type="button" title={thread.archived ? "Move to Inbox" : "Archive"} onClick={() => void archive(!thread.archived)}
          className="w-8 h-8 grid place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          {thread.archived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
        </button>
        <div className="relative">
          <button type="button" onClick={() => setMenu(menu === "assign" ? "" : "assign")}
            className={cx("inline-flex items-center gap-1.5 h-8 px-2 rounded-lg text-[12.5px] font-medium whitespace-nowrap", assigned ? "text-[#8B2E3A] bg-[#FAEFF1]" : "text-slate-600 hover:bg-slate-100")}>
            <UserPlus size={15} /><span className="hidden @min-[1100px]:inline max-w-[110px] truncate">{assigned ? assigned.name : "Assign to"}</span><ChevronDown size={12} />
          </button>
          <Popover open={menu === "assign"} onClose={close} align="right" className="w-60 max-h-72 overflow-y-auto">
            {thread.assignedTo && <MenuItem label="Unassign" danger onClick={() => { close(); void run("Unassigned", { action: "assign", assignee: "" }, { assignedTo: "" }, { assignedTo: thread.assignedTo }); }} />}
            {members.length === 0 && <p className="px-3 py-2 text-[12.5px] text-slate-500">No teammates found.</p>}
            {members.map((m) => (
              <MenuItem key={m.email} label={<span>{m.name}<span className="text-slate-400"> · {m.email === me.email ? "You" : m.role}</span></span>} active={thread.assignedTo === m.email}
                onClick={() => { close(); void run(`Assigned to ${m.email === me.email ? "you" : m.name}`, { action: "assign", assignee: m.email }, { assignedTo: m.email }, { assignedTo: thread.assignedTo }); }} />
            ))}
          </Popover>
        </div>
      </div>

      <div className="flex items-center gap-2 px-4 h-11 border-b border-slate-100 shrink-0 text-[12.5px]">
        <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium min-w-0 truncate" title={thread.campaignName}>
          <Megaphone size={13} className="text-slate-400 shrink-0" /><span className="truncate max-w-[220px]">{thread.campaignName || "Campaign"}</span>
        </span>
        <div className="relative shrink-0">
          <button type="button" onClick={() => setMenu(menu === "sub" ? "" : "sub")} className="inline-flex items-center gap-1 text-[#8B2E3A] font-semibold hover:underline">
            <Megaphone size={13} /><span className="hidden @min-[1100px]:inline">Push to subsequence</span>
          </button>
          <Popover open={menu === "sub"} onClose={close} className="w-72">
            <p className="px-3 pt-1 pb-1.5 text-[11.5px] text-slate-500">Move this lead to a follow-up track. Positive tracks also add a row to your meetings pipeline.</p>
            {(posCats.length ? posCats : categories).slice(0, 8).map((c) => (
              <MenuItem key={`${c.id}-${c.name}`} label={c.name} active={thread.category === c.name} onClick={() => void setCategory(c)} />
            ))}
          </Popover>
        </div>
        <span title="Subsequences re-engage a lead based on how they replied" className="text-slate-300 shrink-0 hidden @min-[1100px]:inline"><Info size={13} /></span>
        <div className="relative shrink-0">
          <button type="button" onClick={() => setMenu(menu === "activity" ? "" : "activity")} className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800">
            <Flag size={13} /> {activity === "all" ? "All activity" : activity === "replies" ? "Replies only" : "Sent only"} <ChevronDown size={12} />
          </button>
          <Popover open={menu === "activity"} onClose={close} className="w-48">
            <MenuItem label="All activity" active={activity === "all"} onClick={() => { setActivity("all"); close(); }} />
            <MenuItem label="Replies only" active={activity === "replies"} onClick={() => { setActivity("replies"); close(); }} />
            <MenuItem label="Sent only" active={activity === "sent"} onClick={() => { setActivity("sent"); close(); }} />
          </Popover>
        </div>
        <div className="flex-1" />
        <div className="relative shrink-0">
          <button type="button" onClick={() => setMenu(menu === "cat" ? "" : "cat")} disabled={catBusy}
            className="inline-flex items-center justify-between gap-2 h-8 min-w-[140px] px-3 rounded-lg border border-slate-200 bg-white text-[12.5px] text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            {catBusy && <Loader2 size={12} className="animate-spin" />}
            <span className="truncate">{thread.category ? prettyCategory(thread.category).toLowerCase() : "Mark lead as"}</span>
            <ChevronDown size={13} className="text-slate-400" />
          </button>
          <Popover open={menu === "cat"} onClose={close} align="right" className="w-60 max-h-72 overflow-y-auto">
            {thread.category && <MenuItem label="Clear category" danger onClick={() => void setCategory(null)} />}
            {categories.map((c) => <MenuItem key={`${c.id}-${c.name}`} label={c.name} active={thread.category.toLowerCase() === c.name.toLowerCase()} onClick={() => void setCategory(c)} />)}
          </Popover>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="px-5 pt-4 flex items-start gap-3">
          <Initials name={name} size={40} gold />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-bold text-slate-900 truncate">{name}</h2>
              <button type="button" aria-label={thread.starred ? "Unstar" : "Star"}
                onClick={() => void run("", { action: "toggle-star", starred: !thread.starred }, { starred: !thread.starred }, { starred: thread.starred })}>
                <Star size={14} className={thread.starred ? "fill-[#F28C28] text-[#F28C28]" : "text-slate-300 hover:text-slate-500"} />
              </button>
              <span title={[thread.leadTitle, thread.leadCompany, thread.leadPhone].filter(Boolean).join(" · ") || "No extra details"} className="text-slate-300"><Info size={13} /></span>
              <button type="button" onClick={() => void copy(thread.leadEmail, "Email address")} className="text-slate-300 hover:text-slate-500" aria-label="Copy email"><Copy size={13} /></button>
            </div>
            <p className="text-[11.5px] text-slate-500 truncate">
              {thread.leadEmail}{thread.leadCompany ? ` · ${thread.leadCompany}` : ""}{thread.leadTitle ? ` · ${thread.leadTitle}` : ""}
            </p>
            <button type="button" onClick={() => setShowTo((v) => !v)} className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-semibold text-slate-700">
              to {me.name || "me"} (SDR) {showTo ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
            {showTo && (
              <div className="mt-1.5 rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-[12px] text-slate-600 space-y-0.5">
                <p><span className="text-slate-400 w-12 inline-block">From</span>{lastInbound?.fromEmail || thread.leadEmail}</p>
                <p><span className="text-slate-400 w-12 inline-block">To</span>{lastInbound?.toEmail || mailbox}</p>
                <p><span className="text-slate-400 w-12 inline-block">Date</span>{fmtFull(lastInbound?.time || thread.lastReplyAt)}</p>
                {thread.reminderAt && <p><span className="text-slate-400 w-12 inline-block">Task</span>Reminder {fmtShortStamp(thread.reminderAt)}</p>}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative">
              <button type="button" onClick={() => setMenu(menu === "label" ? "" : "label")} title="Labels"
                className={cx("inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-bold", firstLabel ? "text-white" : "text-slate-500 border border-dashed border-slate-300 hover:border-slate-400")}
                style={firstLabel ? { background: labelHex(firstLabel) } : undefined}>
                {firstLabel ? <>{firstLabel}{thread.labels.length > 1 ? ` +${thread.labels.length - 1}` : ""}</> : <><Tag size={11} /> Label</>}
              </button>
              <Popover open={menu === "label"} onClose={close} align="right" className="w-52">
                {labels.map((l) => {
                  const on = thread.labels.some((x) => x.toLowerCase() === l.name.toLowerCase());
                  return (
                    <button key={l.name} type="button" onClick={() => {
                      const next = on ? thread.labels.filter((x) => x.toLowerCase() !== l.name.toLowerCase()) : [...thread.labels, l.name];
                      void run(on ? `Removed ${l.name}` : `Labelled ${l.name}`, { action: "set-labels", labels: next }, { labels: next }, { labels: thread.labels });
                    }} className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-slate-700 hover:bg-slate-50">
                      <span className="w-4 h-2.5 rounded-[3px]" style={{ background: l.color }} />
                      <span className="flex-1 text-left truncate">{l.name}</span>
                      {on && <Check size={14} className="text-[#8B2E3A]" />}
                    </button>
                  );
                })}
              </Popover>
            </div>
            <span className="text-[11px] text-slate-400 whitespace-nowrap">{fmtShortStamp(primary?.time || thread.lastReplyAt)}</span>
          </div>
        </div>

        {thread.note && (
          <button type="button" onClick={() => { setNoteText(thread.note); setModal("note"); }}
            className="mx-5 mt-3 w-[calc(100%-2.5rem)] text-left flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[12.5px] text-amber-900">
            <StickyNote size={14} className="mt-0.5 shrink-0 text-amber-600" /><span className="line-clamp-2">{thread.note}</span>
          </button>
        )}

        <div className="px-5 @min-[1250px]:px-6 py-5">
          {loading && !primary ? (
            <div className="space-y-2.5" role="status">
              <div className="skln h-3.5 w-24 rounded" /><div className="skln h-3.5 w-full rounded" /><div className="skln h-3.5 w-5/6 rounded" /><div className="skln h-3.5 w-1/3 rounded" />
            </div>
          ) : primary ? (
            <>
              {primary.subject && <p className="text-[12px] font-semibold text-slate-400 mb-2">{primary.subject}</p>}
              <div className="text-[14.5px] leading-[1.7] text-slate-800 break-words [&_a]:text-[#8B2E3A] [&_a]:underline [&_p]:my-3 [&_p:first-child]:mt-0 [&_img]:max-w-full [&_img]:h-auto [&_ul]:list-disc [&_ul]:pl-6 [&_blockquote]:border-l-2 [&_blockquote]:border-slate-200 [&_blockquote]:pl-3 [&_blockquote]:text-slate-500"
                dangerouslySetInnerHTML={{ __html: normalizeInboxHtml(primary.body) }} />
              {older.length > 0 && <hr className="my-6 border-slate-200" />}
              {(expandedOld ? older : older.slice(0, 2)).map((m) => (
                <div key={m.messageId} className="mb-5">
                  <p className="text-[13px] text-slate-500 mb-3">
                    On {fmtFull(m.time)}, {m.manualReply ? `${m.sentBy || me.name} <${m.fromEmail || mailbox}>` : m.fromEmail || "unknown sender"} wrote:
                  </p>
                  <div className="pl-4 border-l-2 border-slate-200 text-[13.5px] leading-relaxed text-slate-500 break-words [&_p]:my-2 [&_a]:underline [&_img]:max-w-full"
                    dangerouslySetInnerHTML={{ __html: normalizeInboxHtml(m.body) }} />
                </div>
              ))}
              {older.length > 2 && (
                <button type="button" onClick={() => setExpandedOld((v) => !v)} className="text-[12.5px] font-semibold text-[#8B2E3A] hover:underline">
                  {expandedOld ? "Show fewer messages" : `Show ${older.length - 2} earlier message${older.length - 2 === 1 ? "" : "s"}`}
                </button>
              )}
            </>
          ) : (
            <div className="text-[14px] leading-relaxed text-slate-700">
              {snippet ? <p>{snippet}</p> : <p className="text-slate-400">{activity === "all" ? "The full conversation is still syncing." : "No messages match this filter."}</p>}
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 px-4 pb-4 pt-1">
        <Composer
          resetKey={key}
          tabs={[{ key: "reply", label: "Reply" }, { key: "replyall", label: "Reply all" }]}
          tab={tab}
          onTab={setTab}
          recipients={tab === "replyall" && ccAll ? `${replyTo}, ${ccAll}` : undefined}
          placeholder="Type your reply..."
          templates={templates}
          signature={me.name}
          toast={toast}
          onSend={(html, atts) => sendReply(html, atts)}
          onSendArchive={(html, atts) => sendReply(html, atts, true)}
          onSchedule={async (html, at, atts) => {
            await act(thread, {
              action: "schedule-send", body: html, whenISO: localStamp(at),
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
              cc: tab === "replyall" ? ccAll : "", attachments: atts.map((a) => ({ name: a.name, type: a.type, dataBase64: a.dataBase64 })),
              replyToMessageId: lastInbound?.messageId || "",
            });
            toast(`Reply scheduled for ${fmtFull(at.toISOString())}`);
          }}
          onGenerate={async () => {
            const j = await act(thread, { action: "generate-reply" });
            return String(j.html || "");
          }}
        />
      </div>

      {modal === "deal" && (
        <Modal title="Move to pipeline" subtitle={`${name}${thread.leadCompany ? ` · ${thread.leadCompany}` : ""}`} onClose={() => setModal("")}
          footer={<>
            <GhostBtn onClick={() => setModal("")}>Cancel</GhostBtn>
            <PrimaryBtn disabled={!dealStage || dealBusy} icon={dealBusy ? Loader2 : DollarSign} onClick={async () => {
              const c = categories.find((x) => x.name === dealStage);
              if (!c) return;
              setDealBusy(true);
              await setCategory(c);
              setDealBusy(false);
              setModal("");
            }}>Create deal</PrimaryBtn>
          </>}>
          <p className="text-[13px] text-slate-600 mb-3">Choose this lead&apos;s stage. This updates their category and adds a row to your meetings pipeline.</p>
          <div className="space-y-1.5">
            {(posCats.length ? posCats : categories).map((c) => (
              <label key={`${c.id}-${c.name}`} className={cx("flex items-center gap-3 px-3 py-2.5 rounded-xl border cursor-pointer", dealStage === c.name ? "border-[var(--select-border)] bg-[var(--select-soft)]" : "border-slate-200 hover:bg-slate-50")}>
                <input type="radio" name="deal-stage" checked={dealStage === c.name} onChange={() => setDealStage(c.name)} className="accent-[var(--select)]" />
                <span className="text-[13.5px] font-medium text-slate-800 flex-1">{c.name}</span>
                <span className={cx("px-1.5 py-0.5 rounded border text-[10.5px] font-semibold", categoryTone(c.name))}>{prettyCategory(c.name)}</span>
              </label>
            ))}
          </div>
        </Modal>
      )}

      {modal === "task" && (
        <Modal title="Add task" subtitle="Tasks appear under Reminders until you clear them." onClose={() => setModal("")}
          footer={<>
            {thread.reminderAt && <GhostBtn className="mr-auto" onClick={async () => {
              setTaskBusy(true);
              const j = await run("Task cleared", { action: "set-reminder", remindAt: "" }, { reminderAt: null });
              setTaskBusy(false);
              if (j) setModal("");
            }}>Clear task</GhostBtn>}
            <GhostBtn onClick={() => setModal("")}>Cancel</GhostBtn>
            <PrimaryBtn disabled={taskBusy || !taskWhen} icon={taskBusy ? Loader2 : ListChecks} onClick={async () => {
              const at = new Date(taskWhen);
              if (Number.isNaN(at.getTime())) { toast("Choose a valid date and time", "warn"); return; }
              setTaskBusy(true);
              const j = await run(`Task set for ${fmtFull(at.toISOString())}`, { action: "set-reminder", remindAt: at.toISOString(), note: taskTitle }, { reminderAt: at.toISOString() });
              setTaskBusy(false);
              if (j) setModal("");
            }}>Save task</PrimaryBtn>
          </>}>
          <label className="block text-[12px] font-semibold text-slate-600 mb-1">Task</label>
          <input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#8B2E3A]" />
          <label className="block text-[12px] font-semibold text-slate-600 mt-3 mb-1">Due</label>
          <input type="datetime-local" value={taskWhen} onChange={(e) => setTaskWhen(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#8B2E3A]" />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {[{ l: "In 1 hour", d: new Date(Date.now() + 3_600_000) }, { l: "Tomorrow 9 AM", d: addDays(1) }, { l: "In 3 days", d: addDays(3) }, { l: "Next Monday", d: nextMonday() }].map((o) => (
              <button key={o.l} type="button" onClick={() => setTaskWhen(inputStamp(o.d))} className="px-2.5 py-1 rounded-lg border border-slate-200 text-[12px] text-slate-600 hover:bg-slate-50">{o.l}</button>
            ))}
          </div>
        </Modal>
      )}

      {modal === "note" && (
        <NoteModal
          title={`Note on ${name}`}
          subtitle="Only your team can see this note."
          value={noteText}
          onChange={setNoteText}
          saving={noteSaving}
          onClose={() => setModal("")}
          onClear={thread.note ? async () => {
            setNoteSaving(true);
            const j = await run("Note cleared", { action: "save-note", note: "" }, { note: "" });
            setNoteSaving(false);
            if (j) { setNoteText(""); setModal(""); }
          } : undefined}
          onSave={async () => {
            setNoteSaving(true);
            const j = await run("Note saved", { action: "save-note", note: noteText.trim() }, { note: noteText.trim() }, { note: thread.note });
            setNoteSaving(false);
            if (j) setModal("");
          }}
        />
      )}
    </div>
  );
}
