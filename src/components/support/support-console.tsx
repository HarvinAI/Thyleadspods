"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bot, CalendarClock, CheckCircle2, Clock, Headphones, Inbox, Loader2, MessageSquare, RotateCcw, Search, Send, Settings, ThumbsDown, ThumbsUp, Ticket, TicketCheck, User, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

type Conv = {
  id: string; userEmail: string; userName: string; userRole: string; company: string; page: string; status: string; assignedTo: string; assignedName: string;
  subject: string; lastMessage: string; lastMessageAt: string | null; handoffAt: string | null; createdAt: string | null; unread: number; rating: number | null; meeting: { start: string; meetLink?: string } | null;
};
type Msg = { id: string; from: string; authorName: string; text: string; at: string };
type ListResp = { items: Conv[]; counts: Record<string, number>; me: { name: string; superadmin: boolean } };
type SettingsResp = { canEdit: boolean; agents: Array<{ email: string; name: string }>; staff: Array<{ name: string; email: string; role: string }>; calendar: { email: string; connected: boolean; account: string; error: string; connectedAt: string | null }; meetingMinutes: number; dayStart: number; dayEnd: number };

const cx = (...a: Array<string | false | null | undefined>) => a.filter(Boolean).join(" ");
const BRAND = "#171717";
const BOXES = [
  { key: "waiting", label: "Waiting", icon: Clock },
  { key: "mine", label: "Assigned to me", icon: User },
  { key: "open", label: "All open", icon: Inbox },
  { key: "bot", label: "With assistant", icon: Bot },
  { key: "closed", label: "Closed", icon: CheckCircle2 },
];
const ago = (iso: string | null) => {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};
const ROLE: Record<string, string> = { ent_admin: "SDR head", sdr: "SDR", ae: "Account Executive", client: "Client", enterprise: "Member" };

function Avatar({ name, dark }: { name: string; dark?: boolean }) {
  return <span className={cx("w-9 h-9 rounded-full grid place-items-center text-[13px] font-bold shrink-0", dark ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-800")}>{(name || "?").slice(0, 1).toUpperCase()}</span>;
}

function SettingsPanel({ actor, say }: { actor: string; say: (t: string) => void }) {
  const [data, setData] = useState<SettingsResp | null>(null);
  const [agents, setAgents] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  const params = useSearchParams();
  const load = useCallback(async () => {
    const j = await fetch(`/api/support/settings?actor=${encodeURIComponent(actor)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as SettingsResp | null;
    if (j && !("error" in (j as object))) { setData(j); setAgents(j.agents.map((a) => a.email)); }
  }, [actor]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t); }, [load]);
  useEffect(() => {
    const c = params.get("calendar");
    if (c) say(c === "connected" ? "Support calendar connected." : c === "denied" ? "Calendar access was not granted." : "Couldn't connect the calendar. Try again.");
  }, [params, say]);
  async function post(body: Record<string, unknown>) {
    const r = await fetch("/api/support/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) }).catch(() => null);
    return r ? await r.json().catch(() => ({})) : {};
  }
  if (!data) return <div className="p-8"><Loader2 className="animate-spin text-neutral-400" /></div>;
  const staff = data.staff.filter((s) => !q || `${s.name} ${s.email}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="p-6 max-w-[900px] space-y-5 overflow-y-auto">
      <section className="bg-white rounded-2xl border border-neutral-200 p-5">
        <h3 className="text-[15px] font-bold text-neutral-900">Customer success team</h3>
        <p className="text-[13px] text-neutral-500 mt-0.5">Pick the Thyleads members who answer client chats. They see Support Inbox in their sidebar and get a notification and an email when a client asks for a person. Only the superadmin can change this.</p>
        {data.canEdit ? (
          <>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Thyleads members" className="mt-4 w-full h-10 px-3 rounded-lg border border-neutral-200 text-[13.5px] focus:outline-none focus:border-neutral-400" />
            <ul className="mt-2 max-h-72 overflow-y-auto divide-y divide-neutral-100 rounded-xl border border-neutral-200">
              {staff.map((s) => {
                const on = agents.includes(s.email.toLowerCase());
                return (
                  <li key={s.email} className="flex items-center gap-3 px-3 py-2.5">
                    <input type="checkbox" checked={on} onChange={() => setAgents((a) => on ? a.filter((x) => x !== s.email.toLowerCase()) : [...a, s.email.toLowerCase()])} className="w-4 h-4 accent-neutral-900" aria-label={`Add ${s.name}`} />
                    <Avatar name={s.name} /><span className="min-w-0 flex-1"><span className="block text-[13.5px] font-semibold text-neutral-900 truncate">{s.name}</span><span className="block text-[12px] text-neutral-500 truncate">{s.email} · {s.role}</span></span>
                  </li>
                );
              })}
            </ul>
            <button type="button" disabled={busy === "agents"} onClick={async () => { setBusy("agents"); const j = await post({ action: "agents", emails: agents }); setBusy(""); say(j.message || j.error || "Saved."); void load(); }}
              className="mt-3 h-10 px-4 rounded-lg text-white text-[13.5px] font-semibold disabled:opacity-60" style={{ background: BRAND }}>{busy === "agents" ? "Saving…" : `Save team (${agents.length})`}</button>
          </>
        ) : <ul className="mt-3 text-[13.5px] text-neutral-700">{data.agents.map((a) => <li key={a.email}>{a.name} · {a.email}</li>)}</ul>}
      </section>

      <section className="bg-white rounded-2xl border border-neutral-200 p-5">
        <h3 className="text-[15px] font-bold text-neutral-900">Call requests</h3>
        <p className="text-[13px] text-neutral-500 mt-0.5">Clients request a call by raising a ticket. Open it in the Tickets tab, paste a meeting link and Harvin emails it to the client&apos;s login email and posts it on their ticket.</p>
      </section>
    </div>
  );
}

type TicketRow = {
  id: string; number: number; kind: string; kindLabel: string; subject: string; details: string; preferred: string; status: string; statusLabel: string; assignedName: string;
  meetingLink: string; meetingAt: string; userEmail: string; userName: string; company: string; events: Array<{ at: string | null; by: string; text: string }>; createdAt: string | null; updatedAt: string | null;
};

function TicketsPanel({ actor, say, initial }: { actor: string; say: (t: string) => void; initial: string }) {
  const [status, setStatus] = useState(initial ? "all" : "open");
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ items: TicketRow[]; counts: Record<string, number> } | null>(null);
  const [sel, setSel] = useState(initial);
  const [link, setLink] = useState("");
  const [when, setWhen] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    const j = await fetch(`/api/support/agent?${new URLSearchParams({ actor, view: "tickets", status, q })}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (j?.items) setData(j);
  }, [actor, status, q]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); const i = window.setInterval(() => void load(), 8000); return () => { window.clearTimeout(t); window.clearInterval(i); }; }, [load]);
  const t = data?.items.find((x) => x.id === sel) || null;
  async function update(body: Record<string, unknown>, tag: string) {
    if (!t) return;
    setBusy(tag);
    const r = await fetch("/api/support/agent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, action: "ticket", ticketId: t.id, ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy("");
    say(j.message || j.error || "Done.");
    if (r?.ok) { setLink(""); setWhen(""); setNote(""); void load(); }
  }
  const field = "w-full h-10 px-3 rounded-lg border border-neutral-200 text-[13.5px] focus:outline-none focus:border-neutral-900";
  return (
    <div className="flex-1 min-h-0 grid grid-cols-[220px_380px_minmax(0,1fr)] border-t border-neutral-200 bg-white">
      <nav className="border-r border-neutral-200 p-3 space-y-1 bg-neutral-50/60">
        {[["open", "Open", Ticket], ["in_progress", "In progress", Clock], ["resolved", "Resolved", TicketCheck], ["all", "All tickets", Inbox]].map(([k, label, Icon]) => {
          const I = Icon as typeof Ticket;
          const n = k === "all" ? undefined : data?.counts[k as string];
          return (
            <button key={k as string} type="button" onClick={() => setStatus(k as string)} className={cx("w-full flex items-center gap-2.5 h-10 px-3 rounded-lg text-[13.5px] font-semibold", status === k ? "bg-white shadow-sm text-neutral-900 border border-neutral-200" : "text-neutral-600 hover:bg-white")}>
              <I size={16} /><span className="flex-1 text-left">{label as string}</span>{n ? <span className={cx("min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-bold grid place-items-center", k === "open" ? "bg-neutral-900 text-white" : "bg-neutral-200 text-neutral-700")}>{n}</span> : null}
            </button>
          );
        })}
      </nav>
      <div className="border-r border-neutral-200 flex flex-col min-h-0">
        <label className="m-3 flex items-center gap-2 h-10 px-3 rounded-lg border border-neutral-200"><Search size={15} className="text-neutral-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, company or subject" className="flex-1 min-w-0 text-[13px] focus:outline-none" /></label>
        <ul className="flex-1 overflow-y-auto">
          {data && data.items.length === 0 && <li className="px-5 py-12 text-center text-[13px] text-neutral-500">No tickets here.</li>}
          {data?.items.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => setSel(x.id)} className={cx("w-full text-left px-4 py-3 border-b border-neutral-100 flex gap-3", sel === x.id ? "bg-neutral-100" : "hover:bg-neutral-50")}>
                <span className={cx("w-9 h-9 rounded-full grid place-items-center shrink-0", x.status === "resolved" ? "bg-neutral-100 text-neutral-500" : "bg-neutral-900 text-white")}>{x.kind === "call" ? <CalendarClock size={16} /> : <Ticket size={16} />}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2"><span className="text-[13.5px] font-semibold text-neutral-900 truncate">{x.subject}</span><span className="ml-auto text-[11.5px] text-neutral-400 shrink-0">{ago(x.updatedAt)}</span></span>
                  <span className="block text-[12px] text-neutral-500 truncate">#{x.number} · {x.kindLabel} · {x.userName}{x.company ? ` (${x.company})` : ""}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="min-h-0 overflow-y-auto">
        {!t ? <div className="h-full grid place-items-center text-[13.5px] text-neutral-400">Pick a ticket.</div> : (
          <div className="p-6 max-w-[760px] space-y-5">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] text-neutral-500">#{t.number} · {t.kindLabel} · raised {ago(t.createdAt)} ago</p>
                <h2 className="text-[20px] font-semibold text-neutral-900 mt-0.5">{t.subject}</h2>
                <p className="text-[13px] text-neutral-600 mt-1">{t.userName}{t.company ? ` · ${t.company}` : ""} · <span className="text-neutral-900">{t.userEmail}</span></p>
              </div>
              <select value={t.status} onChange={(e) => void update({ status: e.target.value }, "status")} className="h-9 px-3 rounded-lg border border-neutral-300 text-[13px] font-semibold bg-white" aria-label="Status">
                <option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option>
              </select>
            </div>
            {(t.preferred || t.details) && (
              <div className="rounded-xl border border-neutral-200 p-4 space-y-2 text-[13.5px]">
                {t.preferred && <p><span className="text-neutral-500">Preferred time:</span> <span className="text-neutral-900 font-medium">{t.preferred}</span></p>}
                {t.details && <p className="text-neutral-800 whitespace-pre-line">{t.details}</p>}
              </div>
            )}
            <div className="rounded-xl border border-neutral-900 p-4">
              <p className="text-[14px] font-semibold text-neutral-900 flex items-center gap-2"><CalendarClock size={15} />{t.meetingLink ? "Meeting link sent" : "Send the meeting link"}</p>
              {t.meetingLink ? <p className="text-[13px] text-neutral-600 mt-1 break-all">{t.meetingAt ? `${t.meetingAt} · ` : ""}<a href={t.meetingLink} target="_blank" rel="noreferrer" className="underline">{t.meetingLink}</a></p>
                : <p className="text-[12.5px] text-neutral-500 mt-0.5">Create the meeting from your Harvin mail calendar, paste the link here and Harvin emails it to {t.userEmail}.</p>}
              <div className="mt-3 grid grid-cols-1 @min-[700px]:grid-cols-2 gap-2">
                <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://meet.google.com/…" className={field} />
                <input value={when} onChange={(e) => setWhen(e.target.value)} placeholder="When, e.g. Tue 28 Oct, 4:00 PM IST" className={field} />
              </div>
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Optional note for the client" className="mt-2 w-full px-3 py-2 rounded-lg border border-neutral-200 text-[13.5px] focus:outline-none focus:border-neutral-900 resize-none" />
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={!link.trim() || !!busy} onClick={() => void update({ meetingLink: link, meetingAt: when, note }, "link")} className="h-9 px-4 rounded-lg bg-neutral-900 text-white text-[13px] font-semibold disabled:opacity-40 inline-flex items-center gap-1.5">{busy === "link" && <Loader2 size={14} className="animate-spin" />}<Send size={14} />{t.meetingLink ? "Send a new link" : "Email the link"}</button>
                <button type="button" disabled={!note.trim() || !!busy || !!link.trim()} onClick={() => void update({ note }, "note")} className="h-9 px-4 rounded-lg border border-neutral-300 text-[13px] font-semibold text-neutral-700 disabled:opacity-40">Post note only</button>
              </div>
            </div>
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-wide text-neutral-400 mb-2">Activity</p>
              <ol className="border-l border-neutral-200 ml-1.5 space-y-3">
                {t.events.slice().reverse().map((e, i) => (
                  <li key={i} className="pl-4 relative"><span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-neutral-900 ring-2 ring-white" />
                    <p className="text-[13px] text-neutral-900">{e.text}</p><p className="text-[11.5px] text-neutral-400">{e.by}{e.at ? ` · ${new Date(e.at).toLocaleString()}` : ""}</p></li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function SupportConsole() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const params = useSearchParams();
  const [tab, setTab] = useState<"inbox" | "tickets" | "settings">(params.get("tab") === "settings" ? "settings" : params.get("tab") === "tickets" ? "tickets" : "inbox");
  const [box, setBox] = useState("waiting");
  const [q, setQ] = useState("");
  const [list, setList] = useState<ListResp | null>(null);
  const [denied, setDenied] = useState("");
  const [sel, setSel] = useState(params.get("c") || "");
  const [conv, setConv] = useState<Conv | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [past, setPast] = useState(0);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const say = useCallback((t: string) => { setToast(t); window.setTimeout(() => setToast(""), 3500); }, []);
  const lastAt = msgs.length ? msgs[msgs.length - 1].at : "";

  const loadList = useCallback(async () => {
    if (!actor) return;
    const r = await fetch(`/api/support/agent?${new URLSearchParams({ actor, box, q })}`, { cache: "no-store" }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (!r?.ok) { setDenied(j?.error || "You don't have access to the support inbox."); return; }
    setList(j);
  }, [actor, box, q]);

  const loadConv = useCallback(async (after?: string) => {
    if (!actor || !sel) return;
    const sp = new URLSearchParams({ actor, id: sel });
    if (after) sp.set("after", after);
    const j = await fetch(`/api/support/agent?${sp}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null) as { conversation: Conv; messages: Msg[]; past: number } | null;
    if (!j?.conversation) return;
    setConv(j.conversation); setPast(j.past || 0);
    if (after) setMsgs((cur) => { const seen = new Set(cur.map((m) => m.id)); return [...cur, ...j.messages.filter((m) => !seen.has(m.id))]; });
    else setMsgs(j.messages);
  }, [actor, sel]);

  useEffect(() => { const t = window.setTimeout(() => void loadList(), 0); const i = window.setInterval(() => void loadList(), 5000); return () => { window.clearTimeout(t); window.clearInterval(i); }; }, [loadList]);
  useEffect(() => { const t = window.setTimeout(() => void loadConv(), 0); return () => window.clearTimeout(t); }, [loadConv]);
  useEffect(() => { if (!sel) return; const i = window.setInterval(() => void loadConv(lastAt || undefined), 2500); return () => window.clearInterval(i); }, [sel, lastAt, loadConv]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs.length]);

  async function act(action: string, extra: Record<string, unknown> = {}) {
    const r = await fetch("/api/support/agent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, id: sel, action, ...extra }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) { say(j.error || "Something went wrong."); return false; }
    if (Array.isArray(j.messages)) setMsgs((cur) => { const seen = new Set(cur.map((m) => m.id)); return [...cur, ...(j.messages as Msg[]).filter((m) => !seen.has(m.id))]; });
    void loadConv(); void loadList();
    return true;
  }
  async function sendReply() {
    const t = reply.trim();
    if (!t) return;
    setSending(true);
    const ok = await act("reply", { text: t });
    setSending(false);
    if (ok) setReply("");
  }

  if (denied) return <div className="p-10 text-center text-[14px] text-neutral-500">{denied}</div>;
  const items = list?.items || [];

  return (
    <div className="h-[calc(100dvh-0px)] flex flex-col bg-[#F8F8F7]">
      <div className="flex items-center justify-between px-6 pt-5 pb-3">
        <div>
          <h1 className="text-[24px] font-bold text-neutral-900 flex items-center gap-2"><Headphones size={22} />Support Inbox</h1>
          <p className="text-[13.5px] text-neutral-500">Live chats from clients. Replies appear instantly in their chat window.</p>
        </div>
        <div className="inline-flex p-1 rounded-xl border border-neutral-200 bg-white">
          {(["inbox", "tickets", "settings"] as const).map((t) => <button key={t} type="button" onClick={() => setTab(t)} className={cx("h-9 px-4 rounded-lg text-[13px] font-semibold inline-flex items-center gap-1.5", tab === t ? "bg-neutral-900 text-white" : "text-neutral-600")}>{t === "inbox" ? <MessageSquare size={14} /> : t === "tickets" ? <Ticket size={14} /> : <Settings size={14} />}{t === "inbox" ? "Chats" : t === "tickets" ? "Tickets" : "Settings"}</button>)}
        </div>
      </div>

      {tab === "settings" ? <SettingsPanel actor={actor} say={say} /> : tab === "tickets" ? <TicketsPanel actor={actor} say={say} initial={params.get("t") || ""} /> : (
        <div className="flex-1 min-h-0 grid grid-cols-[220px_340px_minmax(0,1fr)_280px] border-t border-neutral-200 bg-white">
          <nav className="border-r border-neutral-200 p-3 space-y-1 bg-neutral-50/60">
            {BOXES.map((b) => {
              const Icon = b.icon;
              const n = list?.counts[b.key];
              return (
                <button key={b.key} type="button" onClick={() => setBox(b.key)} className={cx("w-full flex items-center gap-2.5 h-10 px-3 rounded-lg text-[13.5px] font-semibold", box === b.key ? "bg-white shadow-sm text-neutral-900 border border-neutral-200" : "text-neutral-600 hover:bg-white")}>
                  <Icon size={16} /><span className="flex-1 text-left">{b.label}</span>{n ? <span className={cx("min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-bold grid place-items-center", b.key === "waiting" ? "text-white" : "bg-neutral-200 text-neutral-700")} style={b.key === "waiting" ? { background: BRAND } : undefined}>{n}</span> : null}
                </button>
              );
            })}
          </nav>
          <div className="border-r border-neutral-200 flex flex-col min-h-0">
            <label className="m-3 flex items-center gap-2 h-10 px-3 rounded-lg border border-neutral-200"><Search size={15} className="text-neutral-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, company or topic" className="flex-1 min-w-0 text-[13px] focus:outline-none" /></label>
            <ul className="flex-1 overflow-y-auto">
              {list && items.length === 0 && <li className="px-5 py-12 text-center text-[13px] text-neutral-500">No chats here.</li>}
              {items.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => { setSel(c.id); setMsgs([]); }} className={cx("w-full text-left px-4 py-3 border-b border-neutral-100 flex gap-3", sel === c.id ? "bg-neutral-100" : "hover:bg-neutral-50")}>
                    <Avatar name={c.userName} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2"><span className="text-[13.5px] font-semibold text-neutral-900 truncate">{c.userName}</span><span className="ml-auto text-[11.5px] text-neutral-400 shrink-0">{ago(c.lastMessageAt)}</span></span>
                      <span className="block text-[12px] text-neutral-500 truncate">{c.company || c.userEmail}</span>
                      <span className={cx("block text-[12.5px] truncate mt-0.5", c.unread ? "text-neutral-900 font-semibold" : "text-neutral-500")}>{c.lastMessage}</span>
                    </span>
                    {c.unread > 0 && <span className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0" style={{ background: BRAND }} />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col min-h-0">
            {!conv || conv.id !== sel ? <div className="flex-1 grid place-items-center text-[13.5px] text-neutral-400">{sel ? <Loader2 className="animate-spin" /> : "Pick a chat to start."}</div> : (
              <>
                <div className="flex items-center gap-3 px-5 h-16 border-b border-neutral-200">
                  <Avatar name={conv.userName} />
                  <div className="min-w-0 flex-1"><p className="text-[14.5px] font-semibold text-neutral-900 truncate">{conv.userName}{conv.company ? ` · ${conv.company}` : ""}</p><p className="text-[12px] text-neutral-500 truncate">{conv.status === "waiting" ? "Waiting for a reply" : conv.status === "open" ? `With ${conv.assignedName}` : conv.status === "bot" ? "Talking to the assistant" : "Closed"}</p></div>
                  {conv.status !== "closed" && conv.assignedTo !== actor && <button type="button" onClick={() => void act("claim")} className="h-9 px-3.5 rounded-lg text-white text-[13px] font-semibold" style={{ background: BRAND }}>Join chat</button>}
                  {conv.status !== "closed" ? <button type="button" onClick={() => void act("close")} className="h-9 px-3.5 rounded-lg border border-neutral-200 text-[13px] font-semibold text-neutral-700 hover:bg-neutral-50 inline-flex items-center gap-1.5"><X size={14} />Close</button>
                    : <button type="button" onClick={() => void act("reopen")} className="h-9 px-3.5 rounded-lg border border-neutral-200 text-[13px] font-semibold text-neutral-700 hover:bg-neutral-50 inline-flex items-center gap-1.5"><RotateCcw size={14} />Reopen</button>}
                </div>
                <div className="flex-1 overflow-y-auto px-6 py-5 space-y-3 bg-neutral-50/50">
                  {msgs.map((m) => {
                    if (m.from === "system") return <p key={m.id} className="text-center text-[12px] text-neutral-500 whitespace-pre-line">{m.text}</p>;
                    const ours = m.from === "agent" || m.from === "bot";
                    return (
                      <div key={m.id} className={cx("flex", ours ? "justify-end" : "justify-start")}>
                        <div className="max-w-[72%]">
                          <p className={cx("text-[11px] text-neutral-500 mb-0.5", ours ? "text-right mr-1" : "ml-1")}>{m.from === "user" ? conv.userName : m.from === "bot" ? "Harvin Assistant" : m.authorName} · {new Date(m.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</p>
                          <div className={cx("px-3.5 py-2.5 rounded-2xl text-[13.5px] leading-relaxed whitespace-pre-line break-words", m.from === "user" ? "bg-white border border-neutral-200 text-neutral-800 rounded-bl-md" : m.from === "bot" ? "bg-neutral-100 text-neutral-800 border border-neutral-200 rounded-br-md" : "text-white rounded-br-md")}
                            style={m.from === "agent" ? { background: BRAND } : undefined}>{m.text}</div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={endRef} />
                </div>
                <div className="p-4 border-t border-neutral-200">
                  <div className="flex items-end gap-2 rounded-xl border border-neutral-200 focus-within:border-neutral-400 px-3 py-2">
                    <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={2} placeholder={conv.status === "closed" ? "Reopen the chat to reply" : `Reply to ${conv.userName.split(" ")[0]}… (Enter to send, Shift+Enter for a new line)`} disabled={conv.status === "closed"}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendReply(); } }} className="flex-1 resize-none text-[13.5px] focus:outline-none bg-transparent" />
                    <button type="button" onClick={() => void sendReply()} disabled={!reply.trim() || sending || conv.status === "closed"} className="h-9 px-4 rounded-lg text-white text-[13px] font-semibold disabled:opacity-40 inline-flex items-center gap-1.5" style={{ background: BRAND }}>{sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}Send</button>
                  </div>
                </div>
              </>
            )}
          </div>
          <aside className="border-l border-neutral-200 p-5 space-y-4 overflow-y-auto">
            {conv && conv.id === sel ? (
              <>
                <div className="text-center"><div className="mx-auto w-fit"><Avatar name={conv.userName} dark /></div><p className="mt-2 text-[15px] font-semibold text-neutral-900">{conv.userName}</p><p className="text-[12.5px] text-neutral-500 break-all">{conv.userEmail}</p></div>
                <dl className="text-[13px] space-y-2.5">
                  {[["Company", conv.company || "Not available"], ["Role", ROLE[conv.userRole] || conv.userRole || "Not available"], ["Was on", conv.page || "Not available"], ["Started", conv.createdAt ? new Date(conv.createdAt).toLocaleString() : ""], ["Asked for a person", conv.handoffAt ? new Date(conv.handoffAt).toLocaleString() : "Not yet"], ["Earlier chats", String(past)]].map(([k, v]) => (
                    <div key={k}><dt className="text-[11.5px] uppercase tracking-wide text-neutral-400 font-semibold">{k}</dt><dd className="text-neutral-800 break-words">{v}</dd></div>
                  ))}
                  {conv.meeting && <div><dt className="text-[11.5px] uppercase tracking-wide text-neutral-400 font-semibold">Booked call</dt><dd className="text-neutral-800">{new Date(conv.meeting.start).toLocaleString()}{conv.meeting.meetLink && <a href={conv.meeting.meetLink} target="_blank" rel="noreferrer" className="block text-neutral-900 underline break-all">{conv.meeting.meetLink}</a>}</dd></div>}
                  {conv.rating != null && <div><dt className="text-[11.5px] uppercase tracking-wide text-neutral-400 font-semibold">Feedback</dt><dd className="inline-flex items-center gap-1.5 text-neutral-800">{(conv.rating || 0) >= 3 ? <><ThumbsUp size={14} />Helpful</> : <><ThumbsDown size={14} />Not helpful</>}</dd></div>}
                </dl>
              </>
            ) : <p className="text-[13px] text-neutral-400">Customer details show here.</p>}
          </aside>
        </div>
      )}
      {toast && <div className="fixed bottom-6 left-1/2 -tranneutral-x-1/2 z-[90] px-4 py-2.5 rounded-xl bg-neutral-900 text-white text-[13px] shadow-lg">{toast}</div>}
    </div>
  );
}
