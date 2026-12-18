"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  Archive, ExternalLink, Filter, Inbox as InboxIcon, Loader2, Mail, MoreHorizontal, Paperclip, Reply, Search, Send, Star, Trash2, X,
} from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { aeSend, useAeActor } from "@/components/enterprise/ae/ae-ui";
import { Composer, type ComposerAttachment } from "@/components/enterprise/sdr/inbox/composer";
import { Initials, MenuItem, Modal, Popover, PrimaryBtn, GhostBtn, escapeHtml, fmtFull, fmtListTime, htmlToText, textToHtml, type ToastFn } from "@/components/enterprise/sdr/inbox/parts";
import ContactPanel from "./contact-panel";

type Item = { id: string; threadId: string; fromName: string; fromEmail: string; subject: string; snippet: string; at: number; unread: boolean; count: number };
type Message = { id: string; fromName: string; fromEmail: string; to: string; cc: string; subject: string; at: number; html: string; text: string; messageId: string; references: string };
type Thread = { id: string; subject: string; messages: Message[] };
type Status = { connected: boolean; supported?: boolean; mode?: string; canSend?: boolean; needsPassword?: boolean; mailbox?: { email: string; provider: string }; providers?: string[]; suggested?: string; error?: string };

const FOLDERS = [
  { key: "inbox", label: "Inbox", icon: InboxIcon },
  { key: "sent", label: "Sent", icon: Send },
  { key: "starred", label: "Starred", icon: Star },
];

const iso = (ms: number) => (ms ? new Date(ms).toISOString() : "");

function MessageBody({ html, text }: { html: string; text: string }) {
  const ref = useRef<HTMLIFrameElement | null>(null);
  const [h, setH] = useState(120);
  const doc = useMemo(() => {
    const body = html || textToHtml(text || "");
    return `<!doctype html><html><head><base target="_blank"><style>body{margin:0;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#1e293b;word-wrap:break-word}img{max-width:100%;height:auto}blockquote{margin:0 0 0 8px;padding-left:10px;border-left:2px solid #e2e8f0;color:#64748b}a{color:#2563eb}</style></head><body>${body}</body></html>`;
  }, [html, text]);
  const fit = () => {
    const d = ref.current?.contentDocument;
    if (d?.body) setH(Math.min(4000, d.body.scrollHeight + 8));
  };
  return <iframe ref={ref} title="Email" sandbox="allow-same-origin allow-popups" srcDoc={doc} onLoad={fit} className="w-full border-0" style={{ height: h }} />;
}

export type AeEmailHandle = { compose: () => void };

const AeEmail = forwardRef<AeEmailHandle, { toast: ToastFn; apiPath?: string; showContact?: boolean }>(function AeEmail({ toast, apiPath = "/api/ae/inbox/mail", showContact = true }, ref) {
  const actor = useAeActor();
  const [status, setStatus] = useState<Status | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [next, setNext] = useState("");
  const [folder, setFolder] = useState("inbox");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState("");
  const [thread, setThread] = useState<Thread | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [menu, setMenu] = useState("");
  const [tab, setTab] = useState("reply");
  const [composeOpen, setComposeOpen] = useState(false);
  const [connectEmail, setConnectEmail] = useState("");
  const [connecting, setConnecting] = useState("");
  const [forwardTo, setForwardTo] = useState("");
  const replyRef = useRef<HTMLDivElement | null>(null);

  useImperativeHandle(ref, () => ({ compose: () => setComposeOpen(true) }), []);

  const load = useCallback(async (more?: string) => {
    if (!actor) return;
    if (!more) setLoading(true);
    const p = new URLSearchParams({ actor, folder });
    if (query) p.set("q", query);
    if (more) p.set("page", more);
    try {
      const r = await fetch(`${apiPath}?${p}`, { cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      setStatus({ connected: !!j.connected, supported: j.supported, mode: j.mode, canSend: j.canSend, needsPassword: j.needsPassword, mailbox: j.mailbox, providers: j.providers, suggested: j.suggested, error: r.ok ? "" : j.error || "Couldn't load your inbox. Try again." });
      if (j.suggested) setConnectEmail((e) => e || j.suggested);
      const list = (j.items || []) as Item[];
      setItems((prev) => (more ? [...prev, ...list] : list));
      setNext(j.nextPageToken || "");
    } catch {
      setStatus((s) => ({ ...(s || { connected: false }), error: "Network error. Check your connection and try again." }));
    } finally {
      setLoading(false);
    }
  }, [actor, folder, query, apiPath]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const m = sp.get("mailbox");
    if (!m) return;
    toast(sp.get("detail") || (m === "connected" ? "Mailbox connected" : "Couldn't connect your mailbox. Try again."), m === "connected" ? "ok" : "err");
    sp.delete("mailbox"); sp.delete("detail");
    const rest = sp.toString();
    window.history.replaceState({}, "", window.location.pathname + (rest ? `?${rest}` : ""));
  }, [toast]);

  useEffect(() => {
    if (!items.length) { setSelected(""); return; }
    if (!selected || !items.some((i) => i.id === selected)) setSelected(items[0].id);
  }, [items, selected]);

  useEffect(() => {
    if (!actor || !selected) { setThread(null); return; }
    let off = false;
    setThreadLoading(true);
    fetch(`${apiPath}?actor=${encodeURIComponent(actor)}&thread=${encodeURIComponent(selected)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (off) return;
        setThread(j.thread || null);
        if (!j.thread && j.error) toast(j.error, "err");
        setItems((prev) => prev.map((i) => (i.id === selected ? { ...i, unread: false } : i)));
      })
      .catch(() => { if (!off) toast("Couldn't open this email. Try again.", "err"); })
      .finally(() => { if (!off) setThreadLoading(false); });
    return () => { off = true; };
  }, [actor, selected, toast, apiPath]);

  async function connect(provider: string) {
    setConnecting(provider);
    const r = await aeSend<{ url: string }>(apiPath, "POST", actor, { action: "connect", provider, email: connectEmail });
    setConnecting("");
    if (!r.ok || !r.data.url) { toast(r.error || "Couldn't start sign-in. Try again.", "err"); return; }
    window.location.href = r.data.url;
  }

  async function threadAction(action: "archive" | "trash") {
    if (!thread) return;
    const r = await aeSend(apiPath, "POST", actor, { action, thread: thread.id });
    if (!r.ok) { toast(r.error, "err"); return; }
    toast(action === "archive" ? "Archived" : "Moved to trash");
    setItems((prev) => prev.filter((i) => i.id !== thread.id));
    setSelected("");
  }

  const last = thread?.messages[thread.messages.length - 1];
  const mine = (status?.mailbox?.email || "").toLowerCase();
  const counterpart = thread?.messages.slice().reverse().find((m) => m.fromEmail !== mine) || last;

  async function sendReply(html: string, atts: ComposerAttachment[]) {
    if (!thread || !last) return;
    if (atts.length) { toast("Attachments aren't supported here yet. Share a link instead.", "warn"); throw new Error("attachments"); }
    let to = counterpart?.fromEmail === mine ? last.to : counterpart?.fromEmail || last.fromEmail;
    let cc = "";
    let subject = thread.subject.startsWith("Re:") ? thread.subject : `Re: ${thread.subject}`;
    let body = html;
    if (tab === "all") cc = [last.to, last.cc].join(",").split(",").map((s) => s.trim()).filter((s) => s && !s.toLowerCase().includes(mine) && !s.toLowerCase().includes((to || "").toLowerCase())).join(", ");
    if (tab === "forward") {
      to = forwardTo.trim();
      subject = `Fwd: ${thread.subject}`;
      body = `${html}<br><br>---------- Forwarded message ----------<br>From: ${escapeHtml(last.fromName)} &lt;${escapeHtml(last.fromEmail)}&gt;<br>Subject: ${escapeHtml(thread.subject)}<br><br>${last.html || textToHtml(last.text)}`;
    }
    const recipient = to;
    if (!recipient) { toast("Enter a recipient to forward this email", "warn"); throw new Error("no recipient"); }
    const r = await aeSend(apiPath, "POST", actor, {
      action: "send", to: recipient, cc, subject, html: body,
      threadId: tab === "forward" ? "" : thread.id, inReplyTo: tab === "forward" ? "" : last.messageId, references: tab === "forward" ? "" : last.references,
    });
    if (!r.ok) { toast(r.error, "err"); throw new Error(r.error); }
    toast(tab === "forward" ? `Forwarded to ${recipient}` : `Reply sent to ${recipient}`);
    setForwardTo("");
    setThread((t) => (t ? { ...t, messages: [...t.messages, { id: `local-${Date.now()}`, fromName: "You", fromEmail: mine, to: recipient, cc, subject, at: Date.now(), html: body, text: htmlToText(body), messageId: "", references: "" }] } : t));
  }
  if (status && !status.connected) {
    return (
      <div className="flex-1 grid place-items-center bg-white rounded-2xl border border-slate-200/80 p-8">
        <div className="max-w-md text-center">
          <span className="mx-auto w-14 h-14 rounded-2xl bg-[#FAEFF1] text-[#8B2E3A] grid place-items-center"><Mail size={26} /></span>
          <h2 className="mt-4 text-[20px] font-bold text-slate-900">Connect your work inbox</h2>
          <p className="mt-1.5 text-[13.5px] text-slate-500">Sign in with your work email to read and reply to prospect emails here. Harvin uses it for your inbox only and never adds it to campaigns.</p>
          <input value={connectEmail} onChange={(e) => setConnectEmail(e.target.value)} placeholder="you@company.com"
            className="mt-5 w-full h-11 px-3.5 rounded-xl border border-slate-200 text-[14px] focus:outline-none focus:border-[#8B2E3A]/60" />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void connect("google")} disabled={!!connecting || !(status.providers || []).includes("google")}
              className="h-11 rounded-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[14px] font-semibold disabled:opacity-50 inline-flex items-center justify-center gap-2">
              {connecting === "google" && <Loader2 size={15} className="animate-spin" />} Sign in with Google
            </button>
            <button type="button" onClick={() => void connect("microsoft")} disabled={!!connecting || !(status.providers || []).includes("microsoft")}
              className="h-11 rounded-xl border border-slate-200 text-slate-700 text-[14px] font-semibold hover:bg-slate-50 disabled:opacity-50 inline-flex items-center justify-center gap-2">
              {connecting === "microsoft" && <Loader2 size={15} className="animate-spin" />} Sign in with Microsoft
            </button>
          </div>
          {!(status.providers || []).length && <p className="mt-3 text-[12.5px] text-amber-700">Mailbox sign-in isn&apos;t set up for your workspace yet. Contact your admin.</p>}
          {(status.providers || []).includes("microsoft") && <p className="mt-3 text-[12px] text-slate-400">Outlook mailboxes can connect, but reading them here is coming soon. Google is fully supported.</p>}
        </div>
      </div>
    );
  }

  if (status?.connected && status.supported === false && status.mode === "smtp") {
    return (
      <div className="flex-1 grid place-items-center bg-white rounded-2xl border border-slate-200/80 p-8">
        <div className="max-w-md w-full text-center">
          <span className={cx("mx-auto w-14 h-14 rounded-2xl grid place-items-center", status.canSend ? "bg-emerald-50 text-emerald-600" : "bg-[#FAEFF1] text-[#8B2E3A]")}><Mail size={26} /></span>
          {status.canSend ? (
            <>
              <h2 className="mt-4 text-[19px] font-bold text-slate-900">Sending from {status.mailbox?.email} is on</h2>
              <p className="mt-1.5 text-[13.5px] text-slate-500">Emails you write here are sent from this mailbox. To read your inbox in Harvin, sign in with Google.</p>
              <button type="button" onClick={() => setComposeOpen(true)} className="mt-5 inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[14px] font-semibold"><Send size={15} /> New email</button>
            </>
          ) : (
            <SmtpEnable email={status.mailbox?.email || ""} apiPath={apiPath} toast={toast} onDone={() => void load()} />
          )}
          {(status.providers || []).includes("google") && (
            <div className="mt-6 pt-5 border-t border-slate-100">
              <p className="text-[12.5px] text-slate-500">Want to read, reply and send from your full inbox here?</p>
              <button type="button" onClick={() => { setConnectEmail(status.mailbox?.email || connectEmail); void connect("google"); }} disabled={!!connecting}
                className="mt-2 h-10 px-4 rounded-xl border border-slate-200 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-2">
                {connecting === "google" && <Loader2 size={14} className="animate-spin" />} Sign in with Google
              </button>
            </div>
          )}
        </div>
        {composeOpen && <ComposeModal apiPath={apiPath} toast={toast} onClose={() => setComposeOpen(false)} onSent={() => setComposeOpen(false)} />}
      </div>
    );
  }

  if (status?.connected && status.supported === false) {
    return (
      <div className="flex-1 grid place-items-center bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
        <div className="max-w-md">
          <Mail size={28} className="mx-auto text-slate-300" />
          <p className="mt-3 text-[15px] font-semibold text-slate-800">{status.mailbox?.email} is connected</p>
          <p className="mt-1 text-[13px] text-slate-500">Reading Outlook mailboxes in Harvin isn&apos;t available yet. Connect a Google Workspace inbox to read and reply here.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex gap-3">
      <section className="flex flex-col w-[300px] @min-[1300px]:w-[360px] shrink-0 bg-white rounded-2xl border border-slate-200/80 min-h-0">
        <div className="p-4 flex items-center gap-2">
          <form onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }} className="flex-1 min-w-0 flex items-center gap-2 h-10 px-3 rounded-xl border border-slate-200 focus-within:border-[#8B2E3A]/60">
            <Search size={15} className="text-slate-400 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search emails" className="flex-1 min-w-0 bg-transparent text-[13.5px] focus:outline-none" />
            {query && <button type="button" onClick={() => { setQ(""); setQuery(""); }} className="text-slate-400" aria-label="Clear search"><X size={14} /></button>}
          </form>
          <div className="relative">
            <button type="button" onClick={() => setMenu(menu === "folder" ? "" : "folder")} title="Filter" className={cx("w-10 h-10 grid place-items-center rounded-xl border", folder !== "inbox" ? "border-[var(--select-border)] text-[var(--select)] bg-[var(--select-soft)]" : "border-slate-200 text-slate-500 hover:bg-slate-50")}><Filter size={15} /></button>
            <Popover open={menu === "folder"} onClose={() => setMenu("")} align="right" className="w-44">
              {FOLDERS.map((f) => <MenuItem key={f.key} icon={f.icon} label={f.label} active={folder === f.key} onClick={() => { setFolder(f.key); setMenu(""); }} />)}
            </Popover>
          </div>
        </div>
        {status?.error && <p className="mx-4 mb-2 p-2.5 rounded-lg bg-amber-50 text-amber-800 text-[12.5px]">{status.error} <button type="button" onClick={() => void load()} className="font-semibold underline">Try again</button></p>}
        <ul className="flex-1 min-h-0 overflow-y-auto">
          {loading && !items.length ? Array.from({ length: 6 }).map((_, i) => <li key={i} className="mx-4 my-2 h-[76px] rounded-xl skln" />) : items.length === 0 ? (
            <li className="py-14 text-center text-[13px] text-slate-400">{query ? "No emails match your search." : "No emails in this folder."}</li>
          ) : items.map((m) => {
            const on = m.id === selected;
            return (
              <li key={m.id}>
                <button type="button" onClick={() => setSelected(m.id)}
                  className={cx("w-full text-left flex gap-3 px-4 py-3.5 border-l-[3px] border-b border-b-slate-100", on ? "bg-[var(--select-soft)] border-l-[#8B2E3A]" : "border-l-transparent hover:bg-slate-50")}>
                  <Initials name={m.fromName || m.fromEmail} size={42} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className={cx("flex-1 truncate text-[14.5px] text-slate-900", m.unread ? "font-extrabold" : "font-semibold")}>{m.fromName || m.fromEmail}</span>
                      <span className="shrink-0 text-[12px] text-slate-400">{fmtListTime(iso(m.at))}</span>
                    </span>
                    <span className="block truncate text-[13px] text-slate-700 mt-0.5">{m.subject}</span>
                    <span className="block truncate text-[12.5px] text-slate-400">{m.snippet}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {next && <li className="p-3"><button type="button" onClick={() => void load(next)} className="w-full h-9 rounded-lg border border-slate-200 text-[13px] text-slate-600 hover:bg-slate-50">Load more</button></li>}
        </ul>
      </section>

      <section className="flex-1 min-w-0 bg-white rounded-2xl border border-slate-200/80 min-h-0 flex flex-col overflow-hidden">
        {!thread ? (
          <div className="flex-1 grid place-items-center text-center">{threadLoading || loading ? <Loader2 size={22} className="animate-spin text-slate-300" /> : <p className="text-[13.5px] text-slate-400">Select an email to read it.</p>}</div>
        ) : (
          <>
            <div className="flex items-center gap-4 px-6 py-4 border-b border-slate-100 shrink-0">
              <Initials name={counterpart?.fromName || ""} size={52} />
              <div className="min-w-0 flex-1">
                <p className="text-[19px] font-bold text-slate-900 truncate">{counterpart?.fromName || counterpart?.fromEmail}</p>
                <p className="text-[13px] text-slate-500 truncate">{counterpart?.fromEmail}</p>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" title="Reply" onClick={() => { setTab("reply"); replyRef.current?.scrollIntoView({ behavior: "smooth" }); }} className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><Reply size={17} /></button>
                <button type="button" title="Archive" onClick={() => void threadAction("archive")} className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><Archive size={17} /></button>
                <button type="button" title="Delete" onClick={() => void threadAction("trash")} className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><Trash2 size={17} /></button>
                <div className="relative">
                  <button type="button" title="More" onClick={() => setMenu(menu === "more" ? "" : "more")} className="w-9 h-9 grid place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><MoreHorizontal size={17} /></button>
                  <Popover open={menu === "more"} onClose={() => setMenu("")} align="right" className="w-56">
                    <MenuItem icon={ExternalLink} label="Open in Gmail" onClick={() => { setMenu(""); window.open(`https://mail.google.com/mail/u/0/#all/${thread.id}`, "_blank", "noopener,noreferrer"); }} />
                    <MenuItem icon={Send} label="Forward" onClick={() => { setMenu(""); setTab("forward"); replyRef.current?.scrollIntoView({ behavior: "smooth" }); }} />
                  </Popover>
                </div>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              <div className="flex items-center gap-3 px-6 pt-4 pb-2">
                <h2 className="text-[17px] font-bold text-slate-900 flex-1 min-w-0 truncate">{thread.subject}</h2>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[12px] text-slate-600">{FOLDERS.find((f) => f.key === folder)?.label}</span>
                <span className="text-[12.5px] text-slate-500 shrink-0">{fmtFull(iso(last?.at || 0))}</span>
              </div>
              {thread.messages.map((m) => (
                <article key={m.id} className="px-6 py-4 border-b border-slate-100">
                  <div className="flex items-start gap-3">
                    <Initials name={m.fromName || m.fromEmail} size={40} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] text-slate-900"><b>{m.fromName}</b> <span className="text-slate-500">&lt;{m.fromEmail}&gt;</span></p>
                      <p className="text-[12.5px] text-slate-500">to {m.to.toLowerCase().includes(mine) ? "me" : m.to}</p>
                    </div>
                    <span className="text-[12.5px] text-slate-500 shrink-0">{fmtFull(iso(m.at))}</span>
                  </div>
                  <div className="mt-3 pl-[52px]"><MessageBody html={m.html} text={m.text} /></div>
                </article>
              ))}
              <div ref={replyRef} className="px-6 py-4">
                {tab === "forward" && (
                  <input value={forwardTo} onChange={(e) => setForwardTo(e.target.value)} placeholder="Forward to (email)"
                    className="mb-2 w-full h-10 px-3 rounded-lg border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#8B2E3A]/60" />
                )}
                <Composer
                  tabs={[{ key: "reply", label: "Reply" }, { key: "all", label: "Reply all" }, { key: "forward", label: "Forward" }]}
                  tab={tab} onTab={setTab} placeholder="Write a reply" toast={toast} onSend={sendReply} resetKey={thread.id}
                  recipients={tab === "forward" ? forwardTo : counterpart?.fromEmail}
                />
              </div>
            </div>
          </>
        )}
      </section>

      {thread && showContact && (
        <aside className="hidden @min-[1250px]:flex flex-col w-[320px] @min-[1500px]:w-[360px] shrink-0 min-h-0">
          <ContactPanel probe={{ email: counterpart?.fromEmail, name: counterpart?.fromName }} toast={toast} />
        </aside>
      )}

      {composeOpen && <ComposeModal apiPath={apiPath} toast={toast} onClose={() => setComposeOpen(false)} onSent={() => { setComposeOpen(false); if (folder === "sent") void load(); }} />}
    </div>
  );
});

export default AeEmail;

function ComposeModal({ toast, onClose, onSent, apiPath = "/api/ae/inbox/mail" }: { toast: ToastFn; onClose: () => void; onSent: () => void; apiPath?: string }) {
  const actor = useAeActor();
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    const r = await aeSend(apiPath, "POST", actor, { action: "send", to, subject, html: textToHtml(body) });
    setBusy(false);
    if (!r.ok) { toast(r.error, "err"); return; }
    toast(`Email sent to ${to}`);
    onSent();
  }
  return (
    <Modal title="New email" subtitle="Sent from your connected work inbox." onClose={onClose} width={560}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn icon={busy ? Loader2 : Send} onClick={() => void send()} disabled={busy || !to.trim() || !body.trim()}>Send</PrimaryBtn></>}>
      <div className="space-y-2.5">
        <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="To (separate multiple addresses with commas)" className="w-full h-10 px-3 rounded-lg border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#8B2E3A]/60" />
        <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="w-full h-10 px-3 rounded-lg border border-slate-200 text-[13.5px] focus:outline-none focus:border-[#8B2E3A]/60" />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={9} placeholder="Write your email" className="w-full px-3 py-2.5 rounded-lg border border-slate-200 text-[13.5px] resize-none focus:outline-none focus:border-[#8B2E3A]/60" />
        <p className="flex items-center gap-1.5 text-[11.5px] text-slate-400"><Paperclip size={12} /> To share a file, paste a link.</p>
      </div>
    </Modal>
  );
}

function SmtpEnable({ email, apiPath, toast, onDone }: { email: string; apiPath: string; toast: ToastFn; onDone: () => void }) {
  const actor = useAeActor();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function enable() {
    setBusy(true); setErr("");
    const r = await aeSend(apiPath, "POST", actor, { action: "enable-smtp", password });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setPassword("");
    toast(`Sending from ${email} is on`);
    onDone();
  }
  return (
    <>
      <h2 className="mt-4 text-[19px] font-bold text-slate-900">Turn on sending from {email}</h2>
      <p className="mt-1.5 text-[13.5px] text-slate-500">This mailbox was connected for campaigns, so Harvin doesn&apos;t have its password. Enter its app password once to send from here. It&apos;s stored encrypted.</p>
      <form onSubmit={(e) => { e.preventDefault(); if (password && !busy) void enable(); }} className="mt-5 flex gap-2">
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="App password" autoComplete="new-password"
          className="flex-1 min-w-0 h-11 px-3.5 rounded-xl border border-slate-200 text-[14px] focus:outline-none focus:border-[#8B2E3A]/60" />
        <button type="submit" disabled={!password || busy} className="h-11 px-4 rounded-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[14px] font-semibold disabled:opacity-50 inline-flex items-center gap-2">
          {busy && <Loader2 size={14} className="animate-spin" />} Turn on
        </button>
      </form>
      {err && <p className="mt-2 text-[12.5px] text-rose-600 text-left">{err}</p>}
      <p className="mt-3 text-[11.5px] text-slate-400 text-left">For Gmail: Google Account → Security → 2-Step Verification → App passwords. The app password this mailbox uses for campaigns also works.</p>
    </>
  );
}
