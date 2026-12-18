"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertOctagon, Archive, ArrowLeft, Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, File, Forward, Inbox,
  Mail, MailOpen, MoreHorizontal, PenLine, Plus, Reply, Search, Send, SlidersHorizontal, Star, Tag, Trash2, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { cx } from "@/components/enterprise/head/kit";
import { SDR_WORK_LABEL_DEFAULTS, labelColor, sdrWorkEmails, type SdrWorkEmail, type SdrWorkFolder } from "@/lib/enterprise/sdr-demo-inbox";
import { Composer } from "./composer";
import { GhostBtn, Initials, MenuItem, Modal, Popover, PrimaryBtn, escapeHtml, fmtFull, fmtListTime, htmlToText, type ToastFn } from "./parts";

type Folder = SdrWorkFolder | "archived";

const FOLDERS: Array<{ key: SdrWorkFolder; label: string; icon: LucideIcon }> = [
  { key: "inbox", label: "Inbox", icon: Inbox },
  { key: "starred", label: "Starred", icon: Star },
  { key: "snoozed", label: "Snoozed", icon: Clock },
  { key: "sent", label: "Sent", icon: Send },
  { key: "drafts", label: "Drafts", icon: File },
  { key: "important", label: "Important", icon: Bookmark },
  { key: "spam", label: "Spam", icon: AlertOctagon },
  { key: "trash", label: "Trash", icon: Trash2 },
];

type Mailbox = { fromEmail: string; ownerEmail: string; verified?: boolean };
type Mail_ = Omit<SdrWorkEmail, "folder"> & { folder: Folder; html?: string };

function storeKey(email: string) { return `sdr-work-email:${email.toLowerCase()}`; }

function chipStyle(color: string): React.CSSProperties {
  return { color, background: `${color}14`, borderColor: `${color}40` };
}

function snoozeTimes(): Array<{ label: string; at: Date }> {
  const later = new Date(Date.now() + 3 * 3_600_000);
  const tom = new Date(Date.now() + 86_400_000); tom.setHours(9, 0, 0, 0);
  const mon = new Date(); mon.setDate(mon.getDate() + (((8 - mon.getDay()) % 7) || 7)); mon.setHours(9, 0, 0, 0);
  return [{ label: "Later today", at: later }, { label: "Tomorrow", at: tom }, { label: "Next week", at: mon }];
}

export default function WorkEmail({ toast, registerSync }: { toast: ToastFn; registerSync: (fn: () => Promise<void>) => void }) {
  const { user } = useAuth();
  const actor = user?.email || "";
  const first = (user?.name || "").split(/\s+/)[0] || "";
  const demo = isDemoCompanyUser(user);
  const [emails, setEmails] = useState<Mail_[]>([]);
  const [mailboxes, setMailboxes] = useState<{ loaded: boolean; rows: Mailbox[] }>({ loaded: false, rows: [] });
  const [folder, setFolder] = useState<Folder>("inbox");
  const [label, setLabel] = useState("");
  const [search, setSearch] = useState("");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [newest, setNewest] = useState(true);
  const [selectedId, setSelectedId] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState("");
  const [mode, setMode] = useState("reply");
  const [fwdTo, setFwdTo] = useState("");
  const [compose, setCompose] = useState<null | { to: string; cc: string; subject: string; body: string; draftId?: string }>(null);
  const [extraLabels, setExtraLabels] = useState<string[]>([]);
  const [newLabel, setNewLabel] = useState<string | null>(null);
  const [showTo, setShowTo] = useState(false);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    if (!actor || loaded.current) return;
    loaded.current = true;
    let saved: { emails?: Mail_[]; labels?: string[] } | null = null;
    try { saved = JSON.parse(window.localStorage.getItem(storeKey(actor)) || "null"); } catch { saved = null; }
    const base = !demo ? [] : saved?.emails?.length ? saved.emails : sdrWorkEmails({ first, email: actor });
    const labels = saved?.labels || [];
    void Promise.resolve().then(() => {
      setEmails(base);
      setExtraLabels(labels);
      const firstInbox = base.find((e) => e.folder === "inbox");
      if (firstInbox) setSelectedId(firstInbox.id);
    });
  }, [actor, first, demo]);

  useEffect(() => {
    if (!demo || !actor || !loaded.current || !emails.length) return;
    try { window.localStorage.setItem(storeKey(actor), JSON.stringify({ emails, labels: extraLabels })); } catch {}
  }, [emails, extraLabels, actor, demo]);

  const loadMailboxes = useCallback(() => {
    if (!actor) return Promise.resolve();
    return fetch(`/api/enterprise/mailboxes?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { mailboxes: [] }))
      .then((j: { mailboxes?: Mailbox[] }) => {
        const mine = (j.mailboxes || []).filter((m) => (m.ownerEmail || "").toLowerCase() === actor.toLowerCase());
        setMailboxes({ loaded: true, rows: mine });
      })
      .catch(() => setMailboxes({ loaded: true, rows: [] }));
  }, [actor]);

  useEffect(() => { void loadMailboxes(); }, [loadMailboxes]);

  useEffect(() => {
    registerSync(async () => {
      await loadMailboxes();
      const now = Date.now();
      setEmails((prev) => prev.map((e) => e.folder === "snoozed" && e.snoozedUntil && new Date(e.snoozedUntil).getTime() <= now ? { ...e, folder: "inbox", unread: true, snoozedUntil: undefined } : e));
      toast("Work inbox refreshed");
    });
  }, [registerSync, loadMailboxes, toast]);

  const primary = mailboxes.rows.find((r) => r.verified) || mailboxes.rows[0];

  const labelCatalog = useMemo(() => {
    const names = [...(demo ? SDR_WORK_LABEL_DEFAULTS.map((l) => l.name) : []), ...extraLabels];
    return Array.from(new Set(names)).map((n) => ({
      name: n,
      color: labelColor(n, SDR_WORK_LABEL_DEFAULTS),
      count: emails.filter((e) => e.folder !== "trash" && e.labels.includes(n)).length,
    }));
  }, [extraLabels, emails, demo]);
  const colorOf = (n: string) => labelColor(n, SDR_WORK_LABEL_DEFAULTS);

  const inFolder = useCallback((e: Mail_, f: Folder) => {
    if (f === "starred") return e.starred && e.folder !== "trash" && e.folder !== "spam";
    if (f === "important") return e.important && e.folder !== "trash" && e.folder !== "spam";
    return e.folder === f;
  }, []);

  const counts = useMemo(() => ({
    inbox: emails.filter((e) => e.folder === "inbox" && e.unread).length,
    drafts: emails.filter((e) => e.folder === "drafts").length,
    spam: emails.filter((e) => e.folder === "spam").length,
  }), [emails]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    let list = needle
      ? emails.filter((e) => `${e.fromName} ${e.fromEmail} ${e.to} ${e.subject} ${e.preview} ${e.body.join(" ")}`.toLowerCase().includes(needle) && e.folder !== "trash")
      : label
        ? emails.filter((e) => e.folder !== "trash" && e.folder !== "spam")
        : emails.filter((e) => inFolder(e, folder));
    if (label) list = list.filter((e) => e.labels.includes(label));
    if (onlyUnread) list = list.filter((e) => e.unread);
    list = [...list].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    return newest ? list : list.reverse();
  }, [emails, folder, label, search, onlyUnread, newest, inFolder]);

  const selected = emails.find((e) => e.id === selectedId) || null;
  const idx = visible.findIndex((e) => e.id === selectedId);

  const update = (id: string, fields: Partial<Mail_>) => setEmails((prev) => prev.map((e) => (e.id === id ? { ...e, ...fields } : e)));
  const open = (id: string) => { setSelectedId(id); update(id, { unread: false }); setMode("reply"); setShowTo(false); };
  const step = (dir: 1 | -1) => { const n = visible[idx + dir]; if (n) open(n.id); };

  function moveAway(id: string, fields: Partial<Mail_>, msg: string) {
    const pos = visible.findIndex((e) => e.id === id);
    update(id, fields);
    if (id === selectedId) {
      const next = visible[pos + 1] || visible[pos - 1];
      setSelectedId(next && next.id !== id ? next.id : "");
    }
    toast(msg);
  }

  function archive(id: string) { moveAway(id, { folder: "archived" }, "Archived. Use search to find it again."); }
  function remove(id: string) {
    const e = emails.find((x) => x.id === id);
    if (!e) return;
    if (e.folder === "trash") {
      setEmails((prev) => prev.filter((x) => x.id !== id));
      if (id === selectedId) setSelectedId("");
      toast("Permanently deleted");
    } else moveAway(id, { folder: "trash" }, "Moved to Trash");
  }
  function snooze(id: string, at: Date, label: string) {
    setMenu("");
    moveAway(id, { folder: "snoozed", snoozedUntil: at.toISOString() }, `Snoozed until ${label.toLowerCase()} (${fmtFull(at.toISOString())})`);
  }
  function toggleLabel(id: string, name: string) {
    const e = emails.find((x) => x.id === id);
    if (!e) return;
    const has = e.labels.includes(name);
    update(id, { labels: has ? e.labels.filter((l) => l !== name) : [...e.labels, name] });
    toast(has ? `Removed "${name}"` : `Labelled "${name}"`);
  }
  function createLabel(n: string) {
    const name = n.trim().slice(0, 32);
    if (!name) return;
    if (labelCatalog.some((l) => l.name.toLowerCase() === name.toLowerCase())) { toast(`"${name}" already exists`, "warn"); return; }
    setExtraLabels((p) => [...p, name]);
    toast(`Label "${name}" created`);
  }
  function bulk(kind: "read" | "archive" | "trash") {
    const ids = Array.from(checked);
    if (!ids.length) return;
    setEmails((prev) => prev.map((e) => !checked.has(e.id) ? e : kind === "read" ? { ...e, unread: false } : kind === "archive" ? { ...e, folder: "archived" } : { ...e, folder: "trash" }));
    if (checked.has(selectedId) && kind !== "read") setSelectedId("");
    setChecked(new Set());
    toast(`${ids.length} email${ids.length === 1 ? "" : "s"} ${kind === "read" ? "marked read" : kind === "archive" ? "archived" : "moved to Trash"}`);
  }

  function saveDraft(d: { to: string; cc?: string; subject: string; html: string; draftId?: string }) {
    const text = htmlToText(d.html);
    const id = d.draftId || `d${Date.now()}`;
    const draft: Mail_ = {
      id, fromName: user?.name || first || "Me", fromEmail: actor, to: d.to, subject: d.subject || "(no subject)",
      preview: text.slice(0, 120), at: new Date().toISOString(), labels: [], starred: false, unread: false, important: false,
      folder: "drafts", body: text.split(/\n{2,}/), html: d.html,
    };
    setEmails((prev) => [draft, ...prev.filter((e) => e.id !== id)]);
    return id;
  }

  const notConnectedMsg = primary
    ? `Saved to Drafts. Sending from ${primary.fromEmail} in Harvin isn't available yet.`
    : "Saved to Drafts. Connect your work email in Mailboxes to send from here.";

  const list = (
    <section className="flex flex-col w-[300px] @min-[1100px]:w-[340px] @min-[1250px]:w-[380px] @min-[1500px]:w-[420px] shrink-0 bg-white rounded-2xl border border-slate-200/80 min-h-0">
      <div className="px-3.5 pt-3.5 pb-2 flex items-center gap-2">
        <label className="flex-1 min-w-0 flex items-center gap-2 h-11 px-3.5 rounded-xl border border-slate-200 focus-within:border-[#8B2E3A]/60">
          <Search size={16} className="text-slate-400 shrink-0" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search work email..."
            className="flex-1 min-w-0 bg-transparent text-[13.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none" />
          {search && <button type="button" onClick={() => setSearch("")} className="text-slate-400 hover:text-slate-700" aria-label="Clear search"><X size={14} /></button>}
        </label>
        <div className="relative">
          <button type="button" onClick={() => setMenu(menu === "filter" ? "" : "filter")} title="Filter"
            className={cx("w-11 h-11 grid place-items-center rounded-xl border text-slate-500 hover:bg-slate-50", onlyUnread || label ? "border-[#8B2E3A]/50 text-[#8B2E3A] bg-[#FAEFF1]" : "border-slate-200")}>
            <SlidersHorizontal size={16} />
          </button>
          <Popover open={menu === "filter"} onClose={() => setMenu("")} align="right" className="w-60 max-h-[60vh] overflow-y-auto">
            <MenuItem icon={MailOpen} label="Unread only" active={onlyUnread} onClick={() => setOnlyUnread((v) => !v)} />
            <p className="px-3 pt-2 text-[11.5px] font-semibold text-slate-500">Label</p>
            <MenuItem label="Any label" active={!label} onClick={() => setLabel("")} />
            {labelCatalog.map((l) => <MenuItem key={l.name} label={l.name} hint={l.count || undefined} active={label === l.name} onClick={() => setLabel(label === l.name ? "" : l.name)} />)}
          </Popover>
        </div>
      </div>
      <div className="px-3.5 pb-2.5 flex items-center justify-between gap-2 min-h-[40px]">
        {checked.size > 0 ? (
          <div className="flex items-center gap-1 text-[12.5px]">
            <span className="font-semibold text-slate-700 mr-1">{checked.size} selected</span>
            <button type="button" onClick={() => bulk("read")} className="px-2 py-1 rounded-md text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"><MailOpen size={13} /> Read</button>
            <button type="button" onClick={() => bulk("archive")} className="px-2 py-1 rounded-md text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"><Archive size={13} /> Archive</button>
            <button type="button" onClick={() => bulk("trash")} className="px-2 py-1 rounded-md text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"><Trash2 size={13} /> Delete</button>
            <button type="button" onClick={() => setChecked(new Set())} className="p-1 rounded-md text-slate-400 hover:bg-slate-100" aria-label="Clear selection"><X size={13} /></button>
          </div>
        ) : (
          <span className="text-[13px] text-slate-500 tabular-nums">{visible.length ? `1–${Math.min(50, visible.length)}` : "0"} of {visible.length.toLocaleString()} emails</span>
        )}
        <div className="relative shrink-0">
          <button type="button" onClick={() => setMenu(menu === "sort" ? "" : "sort")} className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 text-[13px] font-semibold text-slate-800 hover:bg-slate-50">
            {newest ? "Newest first" : "Oldest first"} <ChevronDown size={14} className="text-slate-500" />
          </button>
          <Popover open={menu === "sort"} onClose={() => setMenu("")} align="right" className="w-44">
            <MenuItem label="Newest first" active={newest} onClick={() => { setNewest(true); setMenu(""); }} />
            <MenuItem label="Oldest first" active={!newest} onClick={() => { setNewest(false); setMenu(""); }} />
          </Popover>
        </div>
      </div>
      <ul className="flex-1 min-h-0 overflow-y-auto px-2 pb-2 space-y-1">
        {visible.length === 0 && (
          <li className="py-16 px-6 text-center">
            <Mail size={26} className="mx-auto text-slate-300 mb-2" />
            <p className="text-[13.5px] font-semibold text-slate-600">{search ? "No matching emails" : "No emails in this folder"}</p>
            {!demo && !search && mailboxes.loaded && !primary && (
              <p className="mt-1 text-[12.5px] text-slate-500">Connect your work email to see your inbox here. <Link href="/mailboxes" className="text-[#8B2E3A] font-semibold hover:underline">Connect mailbox</Link></p>
            )}
          </li>
        )}
        {visible.slice(0, 50).map((e) => {
          const on = e.id === selectedId;
          const who = e.folder === "sent" || e.folder === "drafts" ? `To: ${e.to}` : e.fromName;
          return (
            <li key={e.id}>
              <div role="button" tabIndex={0} onClick={() => e.folder === "drafts" ? setCompose({ to: e.to, cc: "", subject: e.subject, body: e.html || e.body.map((p) => `<p>${escapeHtml(p)}</p>`).join(""), draftId: e.id }) : open(e.id)}
                onKeyDown={(ev) => { if (ev.key === "Enter") open(e.id); }}
                className={cx("flex gap-3 px-3 py-3.5 rounded-xl cursor-pointer transition-colors", on ? "bg-[var(--select-soft)]" : "hover:bg-slate-50")}>
                <input type="checkbox" checked={checked.has(e.id)} aria-label={`Select ${e.subject}`} onClick={(ev) => ev.stopPropagation()}
                  onChange={() => setChecked((p) => { const n = new Set(p); if (n.has(e.id)) n.delete(e.id); else n.add(e.id); return n; })}
                  className="mt-3 w-4 h-4 accent-[var(--select)] shrink-0" />
                <Initials name={e.folder === "sent" || e.folder === "drafts" ? e.to : e.fromName} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <p className={cx("text-[14.5px] truncate", e.unread ? "font-bold text-slate-900" : "font-semibold text-slate-800")}>{who}</p>
                    {e.folder === "drafts" && <span className="text-[11px] font-semibold text-rose-500">Draft</span>}
                    <span className="ml-auto text-[12px] text-slate-500 shrink-0">{fmtListTime(e.at)}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className={cx("text-[13.5px] truncate", e.unread ? "font-semibold text-slate-900" : "font-medium text-slate-800")}>{e.subject}</p>
                      <p className="text-[12.5px] text-slate-500 truncate">{e.preview}</p>
                    </div>
                    <button type="button" onClick={(ev) => { ev.stopPropagation(); update(e.id, { starred: !e.starred }); }} className="mt-0.5 shrink-0" aria-label={e.starred ? "Unstar" : "Star"}>
                      <Star size={17} className={e.starred ? "fill-[#F28C28] text-[#F28C28]" : "text-slate-400 hover:text-slate-600"} />
                    </button>
                  </div>
                  {e.labels.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {e.labels.map((l) => <span key={l} className="px-2 py-0.5 rounded-md border text-[11.5px] font-semibold" style={chipStyle(colorOf(l))}>{l}</span>)}
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );

  const iconBtn = "w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40";

  const reader = (
    <section className="flex-1 min-w-0 bg-white rounded-2xl border border-slate-200/80 min-h-0 flex flex-col overflow-hidden">
      {!selected ? (
        <div className="flex-1 grid place-items-center text-center px-6">
          <div>
            <Mail size={30} className="mx-auto text-slate-300 mb-2" />
            <p className="text-[14px] font-semibold text-slate-600">No email selected</p>
            <p className="text-[12.5px] text-slate-400 mt-1">Choose an email from the list to read it.</p>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between px-4 h-14 border-b border-slate-100 shrink-0">
            <div className="flex items-center gap-0.5">
              <button type="button" title="Back to list" onClick={() => setSelectedId("")} className={iconBtn}><ArrowLeft size={18} /></button>
              <button type="button" title="Archive" onClick={() => archive(selected.id)} className={iconBtn}><Archive size={18} /></button>
              <button type="button" title={selected.folder === "trash" ? "Delete permanently" : "Delete"} onClick={() => remove(selected.id)} className={iconBtn}><Trash2 size={18} /></button>
              <button type="button" title={selected.unread ? "Mark as read" : "Mark as unread"} onClick={() => { update(selected.id, { unread: !selected.unread }); toast(selected.unread ? "Marked as read" : "Marked as unread"); }} className={iconBtn}>
                {selected.unread ? <MailOpen size={18} /> : <Mail size={18} />}
              </button>
              <div className="relative">
                <button type="button" title="Snooze" onClick={() => setMenu(menu === "snooze" ? "" : "snooze")} className={iconBtn}><Clock size={18} /></button>
                <Popover open={menu === "snooze"} onClose={() => setMenu("")} className="w-60">
                  {snoozeTimes().map((s) => <MenuItem key={s.label} icon={Clock} label={s.label} hint={fmtListTime(s.at.toISOString())} onClick={() => snooze(selected.id, s.at, s.label)} />)}
                </Popover>
              </div>
              <div className="relative">
                <button type="button" title="Label" onClick={() => setMenu(menu === "label" ? "" : "label")} className={iconBtn}><Tag size={18} /></button>
                <Popover open={menu === "label"} onClose={() => setMenu("")} className="w-56 max-h-72 overflow-y-auto">
                  {labelCatalog.map((l) => (
                    <button key={l.name} type="button" onClick={() => toggleLabel(selected.id, l.name)} className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-slate-700 hover:bg-slate-50">
                      <span className="w-4 h-2.5 rounded-[3px]" style={{ background: l.color }} />
                      <span className="flex-1 text-left truncate">{l.name}</span>
                      {selected.labels.includes(l.name) && <Check size={14} className="text-[#8B2E3A]" />}
                    </button>
                  ))}
                </Popover>
              </div>
              <div className="relative">
                <button type="button" title="More" onClick={() => setMenu(menu === "more" ? "" : "more")} className={iconBtn}><MoreHorizontal size={18} /></button>
                <MoreMenu open={menu === "more"} email={selected} onClose={() => setMenu("")}
                  onImportant={() => { update(selected.id, { important: !selected.important }); toast(selected.important ? "Removed from Important" : "Marked as important"); }}
                  onSpam={() => selected.folder === "spam" ? moveAway(selected.id, { folder: "inbox" }, "Moved to Inbox") : moveAway(selected.id, { folder: "spam" }, "Reported as spam")}
                  onForward={() => { setMode("forward"); composerRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }}
                  onRestore={selected.folder === "trash" || selected.folder === "archived" || selected.folder === "snoozed" ? () => moveAway(selected.id, { folder: "inbox", snoozedUntil: undefined }, "Moved to Inbox") : undefined} />
              </div>
            </div>
            <div className="flex items-center gap-0.5">
              <span className="text-[12px] text-slate-400 tabular-nums mr-1 hidden @min-[1100px]:inline">{idx >= 0 ? `${idx + 1} of ${visible.length}` : ""}</span>
              <button type="button" title="Newer" disabled={idx <= 0} onClick={() => step(-1)} className={iconBtn}><ChevronLeft size={18} /></button>
              <button type="button" title="Older" disabled={idx < 0 || idx >= visible.length - 1} onClick={() => step(1)} className={iconBtn}><ChevronRight size={18} /></button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="px-6 pt-5">
              <div className="flex items-center gap-3 flex-wrap">
                <h2 className="text-[21px] font-bold text-slate-900 leading-tight">{selected.subject}</h2>
                {selected.labels.map((l) => <span key={l} className="px-2 py-0.5 rounded-md border text-[12px] font-semibold" style={chipStyle(colorOf(l))}>{l}</span>)}
              </div>
              <div className="flex items-start gap-3 mt-5">
                <Initials name={selected.fromName} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] text-slate-900 truncate"><b>{selected.fromName}</b> <span className="text-slate-500 text-[13px]">&lt;{selected.fromEmail}&gt;</span></p>
                  <button type="button" onClick={() => setShowTo((v) => !v)} className="text-[13px] text-slate-500 inline-flex items-center gap-1 hover:text-slate-800">
                    to {selected.to.toLowerCase() === actor.toLowerCase() ? "me" : selected.to} {showTo ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
                  {showTo && (
                    <div className="mt-1.5 rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-[12px] text-slate-600 space-y-0.5">
                      <p><span className="text-slate-400 w-12 inline-block">From</span>{selected.fromEmail}</p>
                      <p><span className="text-slate-400 w-12 inline-block">To</span>{selected.to}</p>
                      <p><span className="text-slate-400 w-12 inline-block">Date</span>{fmtFull(selected.at)}</p>
                    </div>
                  )}
                </div>
                <span className="text-[13px] text-slate-500 shrink-0 hidden @min-[1100px]:inline">{fmtFull(selected.at)}</span>
                <button type="button" onClick={() => update(selected.id, { starred: !selected.starred })} aria-label={selected.starred ? "Unstar" : "Star"}>
                  <Star size={19} className={selected.starred ? "fill-[#F28C28] text-[#F28C28]" : "text-slate-400 hover:text-slate-600"} />
                </button>
                <button type="button" title="Reply" onClick={() => { setMode("reply"); composerRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }} className="text-slate-500 hover:text-slate-800"><Reply size={19} /></button>
                <div className="relative">
                  <button type="button" title="More" onClick={() => setMenu(menu === "more2" ? "" : "more2")} className="text-slate-500 hover:text-slate-800"><MoreHorizontal size={19} /></button>
                  <MoreMenu open={menu === "more2"} email={selected} onClose={() => setMenu("")} align="right"
                    onImportant={() => { update(selected.id, { important: !selected.important }); toast(selected.important ? "Removed from Important" : "Marked as important"); }}
                    onSpam={() => selected.folder === "spam" ? moveAway(selected.id, { folder: "inbox" }, "Moved to Inbox") : moveAway(selected.id, { folder: "spam" }, "Reported as spam")}
                    onForward={() => { setMode("forward"); composerRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }} />
                </div>
              </div>
              {selected.html ? (
                <div className="mt-5 text-[15px] text-slate-800 leading-relaxed [&_p]:my-3" dangerouslySetInnerHTML={{ __html: selected.html }} />
              ) : (
                <div className="mt-5 space-y-4 text-[15px] text-slate-800 leading-relaxed whitespace-pre-line">
                  {selected.body.map((p, i) => <p key={i}>{p}</p>)}
                </div>
              )}
              {selected.quoted && (
                <div className="mt-6 pt-5 border-t border-slate-200">
                  <p className="text-[13.5px] text-slate-500">{selected.quoted.header}</p>
                  <div className="mt-3 pl-4 border-l-2 border-slate-200 space-y-3 text-[14px] text-slate-500 whitespace-pre-line">
                    {selected.quoted.lines.map((l, i) => <p key={i}>{l}</p>)}
                  </div>
                </div>
              )}
            </div>
            <div ref={composerRef} className="px-6 pt-6 pb-5">
              {mode === "forward" && (
                <label className="flex items-center gap-2 mb-2 h-10 px-3 rounded-xl border border-slate-200 text-[13px]">
                  <span className="text-slate-400">To</span>
                  <input value={fwdTo} onChange={(e) => setFwdTo(e.target.value)} placeholder="name@company.com" className="flex-1 min-w-0 bg-transparent focus:outline-none" />
                </label>
              )}
              <Composer
                resetKey={`${selected.id}-${mode}`}
                tabs={[{ key: "reply", label: "Reply" }, { key: "forward", label: "Forward" }]}
                tab={mode}
                onTab={setMode}
                placeholder={mode === "reply" ? "Type your reply..." : "Add a note to forward..."}
                signature={user?.name || ""}
                imageTool
                toast={toast}
                onSend={async (html) => {
                  if (mode === "forward" && !/\S+@\S+\.\S+/.test(fwdTo)) throw new Error("Enter a valid email address to forward to");
                  const subject = mode === "reply" ? (/^re:/i.test(selected.subject) ? selected.subject : `Re: ${selected.subject}`) : `Fwd: ${selected.subject.replace(/^(re|fwd):\s*/i, "")}`;
                  saveDraft({ to: mode === "reply" ? selected.fromEmail : fwdTo, subject, html });
                  setFwdTo("");
                  toast(notConnectedMsg, "warn");
                }}
              />
            </div>
          </div>
        </>
      )}
    </section>
  );

  return (
    <div className="flex-1 min-h-0 flex gap-3">
      <aside className="hidden @min-[900px]:flex flex-col w-[214px] @min-[1250px]:w-[244px] shrink-0 bg-white rounded-2xl border border-slate-200/80 min-h-0">
        <div className="flex-1 overflow-y-auto p-3.5">
          <button type="button" onClick={() => setCompose({ to: "", cc: "", subject: "", body: "" })}
            className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[14.5px] font-semibold shadow-sm">
            <PenLine size={16} /> Compose
          </button>
          <p className="mt-2.5 px-1 text-[11.5px] text-slate-500 leading-snug">
            {!mailboxes.loaded ? "Checking your mailbox..." : primary
              ? <>Connected as <b className="text-slate-700">{primary.fromEmail}</b></>
              : <Link href="/mailboxes" className="text-[#8B2E3A] font-semibold hover:underline">Connect your work email</Link>}
          </p>
          <nav className="mt-3 space-y-0.5">
            {FOLDERS.map((f) => {
              const on = folder === f.key && !label && !search;
              const Icon = f.icon;
              const n = f.key === "inbox" ? counts.inbox : f.key === "drafts" ? counts.drafts : f.key === "spam" ? counts.spam : 0;
              return (
                <button key={f.key} type="button" onClick={() => { setFolder(f.key); setLabel(""); setSearch(""); setChecked(new Set()); }}
                  className={cx("w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[14px]", on ? "bg-[var(--select-soft)] text-[var(--select)] font-semibold" : "text-slate-600 hover:bg-slate-50")}>
                  <span className="flex items-center gap-3"><Icon size={16} className={on ? "text-[var(--select)]" : "text-slate-400"} />{f.label}</span>
                  {n > 0 && <span className={cx("text-[12.5px] tabular-nums", on ? "text-[var(--select)]" : "text-slate-400")}>{n}</span>}
                </button>
              );
            })}
          </nav>
          <div className="mt-4 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between px-3 mb-1.5">
              <span className="text-[13px] font-semibold text-slate-700">Labels</span>
              <button type="button" title="Create label" onClick={() => setNewLabel(newLabel === null ? "" : null)} className="text-slate-400 hover:text-slate-700"><Plus size={15} /></button>
            </div>
            {labelCatalog.filter((l) => l.count > 0 || extraLabels.includes(l.name) || SDR_WORK_LABEL_DEFAULTS.slice(0, 6).some((d) => d.name === l.name)).map((l) => (
              <button key={l.name} type="button" onClick={() => setLabel(label === l.name ? "" : l.name)}
                className={cx("w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[14px]", label === l.name ? "bg-slate-100 text-slate-900 font-semibold" : "text-slate-600 hover:bg-slate-50")}>
                <span className="flex items-center gap-3 min-w-0"><span className="w-4 h-2.5 rounded-[3px] shrink-0" style={{ background: l.color }} /><span className="truncate">{l.name}</span></span>
                <span className="text-[12.5px] text-slate-400 tabular-nums">{l.count || ""}</span>
              </button>
            ))}
            {newLabel !== null ? (
              <form onSubmit={(e) => { e.preventDefault(); createLabel(newLabel); setNewLabel(null); }} className="flex items-center gap-1 px-1.5 mt-1">
                <input autoFocus value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Label name" onKeyDown={(e) => { if (e.key === "Escape") setNewLabel(null); }}
                  className="flex-1 min-w-0 h-8 px-2 rounded-lg border border-slate-200 text-[12.5px] focus:outline-none focus:border-[#8B2E3A]" />
                <button type="submit" className="h-8 w-8 grid place-items-center rounded-lg bg-[#8B2E3A] text-white" aria-label="Save label"><Check size={14} /></button>
              </form>
            ) : (
              <button type="button" onClick={() => setNewLabel("")} className="mt-1 w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[14px] text-slate-600 hover:bg-slate-50">
                <Plus size={15} className="text-slate-400" /> Create label
              </button>
            )}
          </div>
          {demo && <p className="mt-4 px-3 text-[10.5px] font-semibold uppercase tracking-wider text-amber-600/80">Sample data shown until your work email syncs</p>}
        </div>
      </aside>
      {list}
      {reader}
      {compose && (
        <ComposeModal initial={compose} toast={toast} onClose={() => setCompose(null)}
          onSaveDraft={(d) => { saveDraft({ ...d, draftId: compose.draftId }); setCompose(null); toast("Draft saved"); }}
          onSend={(d) => { saveDraft({ ...d, draftId: compose.draftId }); setCompose(null); toast(notConnectedMsg, "warn"); }} />
      )}
    </div>
  );
}

function MoreMenu({ open, email, onClose, onImportant, onSpam, onForward, onRestore, align }: {
  open: boolean; email: Mail_; onClose: () => void; onImportant: () => void; onSpam: () => void; onForward: () => void; onRestore?: () => void; align?: "left" | "right";
}) {
  return (
    <Popover open={open} onClose={onClose} align={align} className="w-56">
      <MenuItem icon={Forward} label="Forward" onClick={() => { onClose(); onForward(); }} />
      <MenuItem icon={Bookmark} label={email.important ? "Remove from Important" : "Mark as important"} onClick={() => { onClose(); onImportant(); }} />
      {onRestore && <MenuItem icon={Inbox} label="Move to Inbox" onClick={() => { onClose(); onRestore(); }} />}
      <MenuItem icon={AlertOctagon} label={email.folder === "spam" ? "Not spam" : "Report spam"} danger={email.folder !== "spam"} onClick={() => { onClose(); onSpam(); }} />
    </Popover>
  );
}

function ComposeModal({ initial, toast, onClose, onSend, onSaveDraft }: {
  initial: { to: string; cc: string; subject: string; body: string };
  toast: ToastFn;
  onClose: () => void;
  onSend: (d: { to: string; cc: string; subject: string; html: string }) => void;
  onSaveDraft: (d: { to: string; cc: string; subject: string; html: string }) => void;
}) {
  const [to, setTo] = useState(initial.to);
  const [cc, setCc] = useState(initial.cc);
  const [showCc, setShowCc] = useState(!!initial.cc);
  const [subject, setSubject] = useState(initial.subject);
  const ed = useRef<HTMLDivElement | null>(null);
  useEffect(() => { if (ed.current) ed.current.innerHTML = initial.body; }, [initial.body]);
  const html = () => ed.current?.innerHTML || "";
  const valid = (s: string) => s.split(/[,;]/).map((x) => x.trim()).filter(Boolean).every((x) => /\S+@\S+\.\S+/.test(x));
  return (
    <Modal title="New message" onClose={onClose} width={620}
      footer={<>
        <GhostBtn className="mr-auto" onClick={() => onSaveDraft({ to, cc, subject, html: html() })}>Save draft</GhostBtn>
        <GhostBtn onClick={onClose}>Discard</GhostBtn>
        <PrimaryBtn icon={Send} onClick={() => {
          if (!to.trim() || !valid(to)) { toast("Add at least one valid recipient", "warn"); return; }
          if (cc.trim() && !valid(cc)) { toast("One or more Cc addresses aren't valid", "warn"); return; }
          if (!htmlToText(html()) && !subject.trim()) { toast("Add a subject or message before sending", "warn"); return; }
          onSend({ to, cc, subject, html: html() });
        }}>Send</PrimaryBtn>
      </>}>
      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
        <label className="flex items-center gap-2 px-3 h-10 text-[13.5px]">
          <span className="text-slate-400 w-14">To</span>
          <input autoFocus value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@company.com" className="flex-1 min-w-0 focus:outline-none" />
          {!showCc && <button type="button" onClick={() => setShowCc(true)} className="text-[12px] font-semibold text-slate-500 hover:text-slate-800">Cc</button>}
        </label>
        {showCc && (
          <label className="flex items-center gap-2 px-3 h-10 text-[13.5px]">
            <span className="text-slate-400 w-14">Cc</span>
            <input value={cc} onChange={(e) => setCc(e.target.value)} className="flex-1 min-w-0 focus:outline-none" />
          </label>
        )}
        <label className="flex items-center gap-2 px-3 h-10 text-[13.5px]">
          <span className="text-slate-400 w-14">Subject</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} className="flex-1 min-w-0 focus:outline-none" />
        </label>
        <div ref={ed} contentEditable suppressContentEditableWarning role="textbox" aria-label="Message"
          className="min-h-[220px] max-h-[45vh] overflow-y-auto px-3 py-3 text-[14px] leading-relaxed text-slate-800 focus:outline-none [&_p]:my-1" />
      </div>
    </Modal>
  );
}
