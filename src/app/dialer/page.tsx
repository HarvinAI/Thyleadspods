"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import { PageLoader } from "@/components/page-loader";
import { useSoftphone } from "@/lib/use-softphone";
import { useSharedSoftphone } from "@/lib/softphone-context";
import { toE164, looksDialable, pastedNumber } from "@/lib/dialer-number";
import { announceCallEnded } from "@/components/dialer/call-wrap-up";
import { NoteModal, NoteTrigger } from "@/components/notes/note-modal";
import { StarRow } from "@/components/dialer/star-row";
import {
  Phone, PhoneCall, Users, ListChecks, Hash, LayoutDashboard,
  Search, RefreshCw, AlertTriangle, Play, Plug, Loader2, Trash2, Plus, X, Tag,
  ArrowUpRight, ArrowDownLeft, MoreHorizontal, Copy, Radio, Grid3x3, Delete, Pause, Square,
  CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Download, Headphones, Mic, MicOff, PhoneOff,
  PhoneIncoming, Play as PlayIcon, Eye, Pencil, Star, ClipboardPaste,
} from "lucide-react";

/**
 * The Dialer.
 *
 * Calling is presented as part of the product, never as somebody else's tool — the same
 * stance the email engine takes. No vendor name appears in this file, in a route path or
 * in anything a user can see.
 */

type Tag = { id: number; name: string };
type Call = {
  id: number; call_id: string | null; candidate_name: string; candidate_number: string | null;
  creator: string; virtual_number: string | null; call_reason: string | null; call_outcome: string | null;
  cost: string | null; notes: string | null; call_type: string | null; call_start_time: string | null;
  status: string; call_duration: number; recording_url: string; campaign_name: string | null;
  tags: Tag[]; team: string; creatorName?: string; client?: string;
  memberEmail?: string; memberName?: string; contactNamed?: boolean;
  note?: { rating: number; notes: string; memberName: string; memberEmail: string } | null;
};
type DialerUser = { first_name: string; last_name: string; email: string; is_active: boolean; phone: string; status: string | null; team: string; virtual_numbers: Array<{ number: number | string; country_code: string; name: string }> };
type Num = { name: string; number: string; country_code: string; virtual_number_id: string; created_at: string;
  region?: string; location?: string; lineType?: string; assignedTo?: string[]; status?: string };
type ContactList = { id: number; list_id: string; title: string; total_contacts: number; assigned_contacts: number; created_at: string };
type Analytics = { user: string; total_calls: number; answered_calls: number; total_minutes: string | null; team: string };

/**
 * The rail down the left, in two groups.
 *
 * The split is not decorative: "Set up" is exactly the set gated behind `canCall`, so
 * somebody who only reads a colleague's calls sees the first group and nothing else. The
 * grouping states the rule the permission check was already applying.
 */
const SUBTAB_GROUPS = [
  {
    label: "Calling",
    items: [
      { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
      { key: "calls", label: "Call Logs", icon: PhoneCall },
      { key: "autodial", label: "Autodial", icon: Radio },
    ],
  },
  {
    label: "Set up",
    items: [
      { key: "lists", label: "Contact Lists", icon: ListChecks },
      { key: "users", label: "Users", icon: Users },
      { key: "numbers", label: "Virtual Numbers", icon: Hash },
    ],
  },
] as const;
type SubTab = (typeof SUBTAB_GROUPS)[number]["items"][number]["key"];

/**
 * Call duration arrives in MINUTES, not seconds.
 *
 * Worth stating plainly because it is not what the field name suggests and the mistake is
 * invisible: read as seconds, a four-minute call renders as "0:04" and looks plausible.
 * Confirmed against the account — the durations of all 60 calls sum to 40.716, which is
 * exactly the 40.720 total minutes the analytics endpoint reports for the same period.
 */
function duration(minutes: number): string {
  // Truncated, not rounded — the platform's own screens floor, and a dashboard that
  // disagrees with the vendor's by a second invites a hunt for a bug that is not there.
  const total = Math.floor((Number(minutes) || 0) * 60);
  if (total <= 0) return "—";
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
}

/**
 * A timestamp with no zone on it is UTC.
 *
 * The platform's documentation says otherwise — that naive timestamps are Asia/Kolkata —
 * and following that put every call 5½ hours early: an 11:50 PM call read as 6:20 PM.
 * Checked against a call visible in both interfaces at once: the API returns
 * 2026-08-21T11:20:36 and the vendor's own screen shows 4:50 PM for it, which is the same
 * instant only if the stored value is UTC. Rendering is then left to the browser, so it
 * reads in whatever zone the person is sitting in.
 */
function parseTs(iso: string | null): Date | null {
  if (!iso) return null;
  const raw = /[zZ]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso.replace(" ", "T")}Z`;
  const d = new Date(raw);
  return Number.isFinite(d.getTime()) ? d : null;
}

function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] || "th"}`;
}

/** "21st Aug 2026" over "04:50 PM" — the date is what you scan, the time is detail. */
function stamp(iso: string | null): { date: string; time: string } {
  const d = parseTs(iso);
  if (!d) return { date: "—", time: "" };
  return {
    date: `${ordinal(d.getDate())} ${d.toLocaleString("en-IN", { month: "short" })} ${d.getFullYear()}`,
    time: d.toLocaleString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }).toUpperCase(),
  };
}

function when(iso: string | null): string {
  const d = parseTs(iso);
  if (!d) return "—";
  return d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export default function DialerPage() {
  const { user } = useAuth();
  const canAccess = !!user && hasTabAccess(user.role, user.accessTabs, "dialer");
  if (!user) return null;
  if (!canAccess) {
    return <div className="px-8 py-16 text-center text-sm text-slate-500">You don&apos;t have access to the Dialer.</div>;
  }
  return <DialerWorkspace actorEmail={user.email} />;
}

/**
 * The Dialer, for whoever is looking at it.
 *
 * One component serves both sides of the product: our staff see every client's calls,
 * and a client sees only their own. The scope is a prop here and a server-side decision
 * there — the API resolves it from the caller's identity rather than trusting `client`,
 * so a client cannot widen their view by editing a request.
 *
 * Clients also have no seat on the calling platform, so the parts that place calls are
 * not rendered for them. They would not be dead buttons, they would be somebody else's
 * phone line.
 */
export function DialerWorkspace({ actorEmail, client = "", canCall = true }: { actorEmail: string; client?: string; canCall?: boolean }) {

  const [tab, setTab] = useState<SubTab>("dashboard");
  const [configured, setConfigured] = useState<boolean | null>(null);
  // Set when this person has been given a view of a colleague's seat. Everything on the
  // page is then that colleague's, which the page has to say out loud — a call log with
  // somebody else's calls in it and no explanation is worse than an empty one.
  const [viewing, setViewing] = useState<{ seat: string; name: string; canCall?: boolean } | null>(null);
  // What came back from authorising browser calling.
  //
  // The callback has always redirected here with a status and, when it failed, a reason —
  // and nothing read either. Accepting the consent screen and landing on an unchanged
  // badge was the entire feedback, whether it had worked, been declined, or been refused.
  const [callingResult, setCallingResult] = useState<{ status: string; why: string } | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const status = p.get("calling");
    if (!status) return;
    setCallingResult({ status, why: p.get("why") || "" });
    // Cleared from the address bar so a refresh does not replay it.
    p.delete("calling"); p.delete("why");
    const rest = p.toString();
    window.history.replaceState({}, "", window.location.pathname + (rest ? `?${rest}` : ""));
  }, []);
  // Appended to every read so the server knows which client is being asked about; it
  // still decides whether that is allowed.
  // Looking at a colleague, when an admin has allowed it. Appended to every read, so the
  // whole page answers for that person rather than each tab deciding separately.
  const [viewMember, setViewMember] = useState("");
  const [canSee, setCanSee] = useState<Array<{ email: string; name: string }>>([]);
  useEffect(() => {
    let off = false;
    fetch(`/api/dialer/view-access?mine=1&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!off) setCanSee(j.canSee || []); })
      .catch(() => undefined);
    return () => { off = true; };
  }, [actorEmail]);
  const scopeQs = `${client ? `&client=${encodeURIComponent(client)}` : ""}${viewMember ? `&view=${encodeURIComponent(viewMember)}` : ""}`;
  // Lifted to the page so the call panel survives moving between sub-tabs, and stored so
  // it survives a reload too — refreshing mid-call is exactly when you still need to see
  // who you are talking to. Dropped after an hour so a forgotten call cannot haunt the
  // tab forever.
  const [active, setActive] = useState<ActiveCall | null>(null);
  // Shared with the rest of the app rather than owned here, so leaving this page does not
  // take the call with it. The provider also owns the audio elements and the call panel.
  const softphone = useSharedSoftphone();
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(ACTIVE_CALL_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as ActiveCall;
      if (saved?.number && Date.now() - (saved.startedAt || 0) < 3_600_000) setActive(saved);
      else sessionStorage.removeItem(ACTIVE_CALL_KEY);
    } catch { /* a corrupt entry is simply no call */ }
  }, []);
  useEffect(() => {
    try {
      if (active) sessionStorage.setItem(ACTIVE_CALL_KEY, JSON.stringify(active));
      else sessionStorage.removeItem(ACTIVE_CALL_KEY);
    } catch { /* private mode — the panel just will not survive a reload */ }
  }, [active]);

  useEffect(() => {
    let off = false;
    // The client goes along, as it does on every other call here. Without it this one
    // question is asked unscoped, and a workspace whose answer depends on which client is
    // open — the demo one — gets told calling is not set up and renders nothing else.
    const clientQs = client ? `&client=${encodeURIComponent(client)}` : "";
    fetch(`/api/dialer/status?actor=${encodeURIComponent(actorEmail)}${clientQs}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!off) { setConfigured(!!j.configured); setViewing(j.viewing || null); } })
      .catch(() => { if (!off) setConfigured(false); });
    return () => { off = true; };
  }, [actorEmail, client]);

  // A viewer reads; they do not dial — unless the seat was shared with them for calling
  // too, which is a separate thing to be given.
  const mayCall = canCall && (!viewing || !!viewing.canCall);

  return (
    <div className="h-full flex flex-col bg-[#F8F8F7]">
      <header className="bg-white border-b border-slate-200 px-6 py-3 flex items-start justify-between gap-4 flex-wrap shrink-0">
        <div>
          <h1 className="text-base font-bold text-slate-900 inline-flex items-center gap-2">
            <span className="w-8 h-8 rounded-lg bg-[var(--primary)]/10 text-[var(--primary)] grid place-items-center"><Phone size={16} /></span>
            Dialer
          </h1>
          <p className="text-[11px] text-slate-500 mt-0.5">Outbound calling — logs, contacts, numbers and the people making the calls.</p>
        </div>
        {canSee.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <Eye size={13} className="text-slate-400" />
            <select
              value={viewMember}
              onChange={(e) => setViewMember(e.target.value)}
              title="Look at a colleague's calling. Read only."
              className={`px-2.5 py-1.5 text-[12.5px] font-medium border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20 ${
                viewMember ? "text-[#6800FF] border-[#6800FF]/40 bg-[#F0E6FF]" : "text-slate-700 border-slate-200 bg-white"
              }`}>
              <option value="">My calls</option>
              {canSee.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}
            </select>
          </span>
        )}
        {configured && mayCall && !viewMember && (
          <div className="flex items-center gap-2">
            {softphone && <SoftphoneBadge phone={softphone} actorEmail={actorEmail} />}
            <DialPad actorEmail={actorEmail} onCall={setActive} softphone={softphone ?? undefined} />
          </div>
        )}
      </header>

      <div className="flex-1 flex min-h-0">
        {/* The rail. Same shape as the Inbox's, so moving between the two screens does not
            mean learning a second way to get around. */}
        <aside className="w-60 shrink-0 border-r border-slate-200 bg-white overflow-y-auto">
          <div className="p-3 space-y-5">
            {SUBTAB_GROUPS.map((group) => {
              const items = group.items.filter((t) => canCall || !["lists", "users", "numbers"].includes(t.key));
              if (items.length === 0) return null;
              return (
                <div key={group.label}>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 px-2">{group.label}</p>
                  <div className="space-y-0.5">
                    {items.map((t) => {
                      const Icon = t.icon;
                      const on = tab === t.key;
                      return (
                        <button
                          key={t.key}
                          onClick={() => setTab(t.key)}
                          className={`w-full text-left px-2 py-1.5 rounded-lg text-[13px] flex items-center gap-2.5 transition-colors ${
                            on
                              ? "bg-[var(--primary-light)] text-[var(--primary)] font-semibold"
                              : "text-slate-600 hover:bg-slate-50"
                          }`}
                          aria-current={on ? "page" : undefined}
                        >
                          <Icon size={15} className={on ? "text-[var(--primary)] shrink-0" : "text-slate-400 shrink-0"} />
                          <span className="truncate">{t.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        <main className="flex-1 min-w-0 overflow-y-auto px-8 py-6 space-y-5">
      {configured === false && <NotConnected />}

      {viewMember && (
        <div className="rounded-xl border border-[#6800FF]/30 bg-[#F0E6FF] px-4 py-2.5 flex items-center gap-2 text-[12.5px] text-[#6800FF]">
          <Eye size={14} className="shrink-0" />
          <span>
            You&apos;re looking at <b>{canSee.find((p) => p.email === viewMember)?.name || viewMember}</b>&apos;s calls and figures. Read only.
          </span>
          <button onClick={() => setViewMember("")} className="ml-auto font-semibold hover:underline">Back to mine</button>
        </div>
      )}

      {callingResult && (() => {
        const good = callingResult.status === "connected";
        const text = good
          ? "Browser calling is connected. Calls will play in this browser."
          : callingResult.status === "declined"
            ? "You declined the authorisation, so browser calling is still off."
            : callingResult.status === "noemail"
              ? "The calling platform did not say which account was authorised, so nothing could be saved. Try again and pick an account on the consent screen."
              : `Browser calling could not be connected.${callingResult.why ? ` ${callingResult.why}` : ""}`;
        return (
          <div className={`rounded-xl border px-4 py-2.5 flex items-start gap-2 text-[12.5px] ${
            good ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"
          }`}>
            {good ? <Headphones size={14} className="shrink-0 mt-px" /> : <AlertTriangle size={14} className="shrink-0 mt-px" />}
            <span>{text}</span>
            <button onClick={() => setCallingResult(null)} className="ml-auto text-slate-400 hover:text-slate-600" aria-label="Dismiss">
              <X size={13} />
            </button>
          </div>
        );
      })()}

      {viewing && (
        <div className={`rounded-xl border px-4 py-2.5 flex items-center gap-2 text-[12.5px] ${
          viewing.canCall ? "border-sky-200 bg-sky-50 text-sky-900" : "border-amber-200 bg-amber-50 text-amber-900"
        }`}>
          <Eye size={14} className="shrink-0" />
          {viewing.canCall ? (
            <span>You&apos;re sharing <b>{viewing.name}</b>&apos;s seat. Calls you make go out on their number and are logged under your name.</span>
          ) : (
            <span>You&apos;re seeing <b>{viewing.name}</b>&apos;s calls, numbers and dashboard. Read only — calling from this seat is disabled.</span>
          )}
        </div>
      )}

      {configured !== false && (
        <>
          {tab === "dashboard" && <DashboardTab actorEmail={actorEmail} scopeQs={scopeQs} />}
          {tab === "calls" && <CallLogsTab actorEmail={actorEmail} scopeQs={scopeQs} canCall={mayCall} onCall={setActive} softphone={softphone ?? undefined} />}
          {tab === "autodial" && <AutodialTab actorEmail={actorEmail} scopeQs={scopeQs} canCall={mayCall} client={client} />}
          {tab === "lists" && <ContactListsTab actorEmail={actorEmail} client={client} />}
          {tab === "users" && <UsersTab actorEmail={actorEmail} />}
          {tab === "numbers" && <NumbersTab actorEmail={actorEmail} />}
        </>
      )}

      {/* The softphone's own panel is rendered by the app shell so it survives leaving this
          page. This one is for calls placed the network way, which only happen from here. */}
      {!softphone?.busy && active && (
        <ActiveCallPanel
          call={active}
          onClose={() => setActive(null)}
          onAnswered={(at) => setActive((c) => (c && !c.answeredAt ? { ...c, answeredAt: at } : c))}
        />
      )}
        </main>
      </div>
    </div>
  );
}

/** Shown when no calling credential is present — a setup state, not an error. */
function NotConnected() {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-2.5">
      <Plug size={16} className="text-amber-600 mt-0.5 shrink-0" />
      <div className="text-[12.5px] text-amber-900">
        <p className="font-bold">Calling isn&apos;t connected yet.</p>
        <p className="mt-0.5">Add the calling credential to the server environment as <code className="font-mono text-[11.5px] bg-amber-100 px-1 py-0.5 rounded">DIALER_API_KEY</code> and restart. Everything here fills in once it&apos;s set.</p>
      </div>
    </div>
  );
}

function ErrorNote({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12.5px] text-rose-800 inline-flex items-start gap-2">
      <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {text}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="text-center text-[12.5px] text-slate-400 py-12">{text}</p>;
}

// ── Dashboard ────────────────────────────────────────────────────────────────

type DashTotals = { users: number; totalCalls: number; uniqueCalls: number; answered: number; unanswered: number; durationMinutes: number };
type DashCall = { id: number; number: string; name: string; at: string | null; minutes: number; answered: boolean; recording: boolean; user: string; line: string; type: string };
type DashSeries = { date: string; total: number; answered: number; unanswered: number };
type DashUser = { user: string; name?: string; team: string; totalCalls: number; minutes: number; answered: number; unanswered: number };

/** "40m 42s" — the shape the totals are read in, not raw minutes. */
function hms(minutes: number): string {
  const total = Math.floor((Number(minutes) || 0) * 60);
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function isoDay(d: Date): string { return d.toISOString().slice(0, 10); }

function DashboardTab({ actorEmail, scopeQs }: { actorEmail: string; scopeQs: string }) {
  const [range, setRange] = useState<"today" | "yesterday" | "custom">("today");
  const [from, setFrom] = useState(() => isoDay(new Date()));
  const [to, setTo] = useState(() => isoDay(new Date()));

  // A preset drives the dates; picking Custom leaves whatever was last shown, so the
  // pickers open on something sensible rather than an empty range.
  useEffect(() => {
    if (range === "custom") return;
    const day = isoDay(new Date(Date.now() - (range === "yesterday" ? 86_400_000 : 0)));
    setFrom(day);
    setTo(day);
  }, [range]);
  const [userFilter, setUserFilter] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [data, setData] = useState<{ totals: DashTotals | null; series: DashSeries[]; byUser: DashUser[]; users: string[]; teams: string[]; calls?: DashCall[]; truncated?: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const qs = new URLSearchParams({ from: `${from}T00:00:00`, to: `${to}T23:59:59`, actor: actorEmail });
    if (userFilter) qs.set("user", userFilter);
    if (teamFilter) qs.set("team", teamFilter);
    try {
      const r = await fetch(`/api/dialer/dashboard?${qs}${scopeQs}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load the dashboard"); setData(null); }
      else setData(j);
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [from, to, userFilter, teamFilter, actorEmail, scopeQs]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = data?.byUser || [];
    return q ? all.filter((r) => r.user.toLowerCase().includes(q) || (r.team || "").toLowerCase().includes(q)) : all;
  }, [data, search]);
  const pageRows = rows.slice((page - 1) * perPage, page * perPage);
  const filtersOn = !!userFilter || !!teamFilter;

  function downloadCsv() {
    const head = ["User", "Email", "Team", "Total calls", "Answered", "Unanswered", "Total duration"];
    const body = rows.map((r) => [r.name || userLabel(r.user), r.user, r.team || "", r.totalCalls, r.answered, r.unanswered, hms(r.minutes)]);
    const csv = [head, ...body].map((line) => line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = `calling-${from}-to-${to}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      {/* Filters over the range, mirroring how the numbers are actually interrogated:
          narrow to a person or a team first, then look at the period. */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* The roster is everyone in the range, never just whoever is selected — picking
            one person used to leave only that person in the list, so moving to a
            colleague meant going back through "all users" first. */}
        <Dropdown label="Users" value={userFilter} onChange={(v) => { setUserFilter(v); setPage(1); }}
          options={(data?.users || []).map((u) => {
            const row = (data?.byUser || []).find((b) => b.user === u);
            return { value: u, label: `${row?.name || userLabel(u)}${row ? `  (${row.totalCalls})` : ""}` };
          })} />
        <Dropdown label="Team" value={teamFilter} onChange={(v) => { setTeamFilter(v); setPage(1); }}
          options={(data?.teams || []).map((t) => ({ value: t, label: t }))} />
        <Dropdown label="List" value="" onChange={() => undefined} options={[]} disabled
          hint="Calls are not tagged to a contact list by the platform, so there is nothing to filter on yet." />
        {filtersOn && (
          <button onClick={() => { setUserFilter(""); setTeamFilter(""); setPage(1); }} className="text-[12.5px] font-semibold text-emerald-600 hover:text-emerald-700 px-1">
            Clear all
          </button>
        )}
        {/* Today, yesterday, or pick the dates — the three questions actually asked of a
            call log, rather than two date boxes to fill in every time. */}
        <div className="ml-auto inline-flex items-center gap-1.5">
          {([["today", "Today"], ["yesterday", "Yesterday"], ["custom", "Custom"]] as const).map(([key, label]) => (
            <button key={key} onClick={() => setRange(key)}
              className={`px-3 py-1.5 text-[12.5px] font-semibold rounded-lg border transition-colors ${
                range === key ? "text-[#6800FF] border-[#6800FF]/40 bg-[#F0E6FF]" : "text-slate-600 border-slate-200 bg-white hover:bg-slate-50"
              }`}>
              {label}
            </button>
          ))}
          {range === "custom" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 rounded-lg">
              <CalendarDays size={13} className="text-slate-400" />
              <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="text-[12.5px] text-slate-700 bg-transparent focus:outline-none" />
              <span className="text-slate-300">–</span>
              <input type="date" value={to} min={from} max={isoDay(new Date())} onChange={(e) => setTo(e.target.value)} className="text-[12.5px] text-slate-700 bg-transparent focus:outline-none" />
            </span>
          )}
        </div>
      </div>

      {error && <ErrorNote text={error} />}
      {data?.truncated && (
        <p className="text-[11.5px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 inline-flex items-center gap-1.5">
          <AlertTriangle size={12} /> This range has more calls than one read can cover — the figures below are the most recent portion of it. Narrow the dates for an exact total.
        </p>
      )}

      {loading ? <PageLoader /> : (
        <>
          {/* One person's page is their three numbers and nothing else; the whole team's
              keeps the total, because that is the figure the rest are read against. */}
          <div className={`grid grid-cols-2 gap-3 ${userFilter ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>
            {!userFilter && <Metric label="Total calls" value={(data?.totals?.totalCalls ?? 0).toLocaleString()} />}
            <Metric label="Answered" value={(data?.totals?.answered ?? 0).toLocaleString()} tone="emerald"
              hint="Picked up — the platform recorded audio, which it only does when somebody answered." />
            <Metric label="Unanswered" value={(data?.totals?.unanswered ?? 0).toLocaleString()} tone="rose"
              hint="No recording, so nobody picked up." />
            <Metric label="Total duration" value={hms(data?.totals?.durationMinutes || 0)} />
          </div>

          {/* Volume over time is a shape, and one person over one day has no shape worth
              drawing — it is dropped rather than shown as a flat line. */}
          {!userFilter && <CallVolumeChart series={data?.series || []} />}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2 flex-wrap">
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search"
                  className="pl-8 pr-3 py-1.5 w-64 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
              </div>
              <button onClick={downloadCsv} disabled={rows.length === 0} title="Download as CSV"
                className="ml-auto p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40">
                <Download size={14} />
              </button>
            </div>
            {rows.length === 0 ? <Empty text="Nobody made a call in this period." /> : (
              <table className="w-full text-[13px]">
                <thead className="bg-slate-50 text-slate-500">
                  <tr><Th>User</Th><Th>Team</Th><Th right>Total calls</Th><Th right>Answered</Th><Th right>Unanswered</Th><Th right>Total duration</Th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageRows.map((r) => {
                    const on = userFilter === r.user;
                    return (
                    <tr key={r.user}
                      onClick={() => setUserFilter(on ? "" : r.user)}
                      title={on ? "Show everyone again" : `Show ${r.name || userLabel(r.user)}'s calls`}
                      className={`cursor-pointer ${on ? "bg-[#F0E6FF]" : "hover:bg-slate-50"}`}>
                      <td className="px-3 py-3">
                        <p className={on ? "text-[#6800FF] font-semibold" : "text-slate-900"}>{r.name || userLabel(r.user)}</p>
                        <p className="text-[12px] text-slate-400">{r.user}</p>
                      </td>
                      <td className="px-3 py-3 text-slate-600">{r.team || "—"}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-800">{r.totalCalls.toLocaleString()}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-emerald-700">{r.answered.toLocaleString()}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-rose-600">{r.unanswered.toLocaleString()}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-slate-800">{hms(r.minutes)}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {rows.length > 0 && (
              <div className="px-4 py-2.5 border-t border-slate-100 flex items-center gap-3 text-[12px] text-slate-500">
                <span>Rows per page:</span>
                <select value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }} className="border border-slate-200 rounded-lg px-2 py-1 focus:outline-none">
                  {[10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <span className="ml-2 tabular-nums">
                  {(page - 1) * perPage + 1}–{Math.min(page * perPage, rows.length)} of {rows.length}
                </span>
                <div className="ml-auto flex items-center gap-1">
                  <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="p-1 rounded-lg hover:bg-slate-100 disabled:opacity-30"><ChevronLeft size={16} /></button>
                  <button disabled={page * perPage >= rows.length} onClick={() => setPage((p) => p + 1)} className="p-1 rounded-lg hover:bg-slate-100 disabled:opacity-30"><ChevronRight size={16} /></button>
                </div>
              </div>
            )}
          </div>

        </>
      )}
    </div>
  );
}

/**
 * The wrap-up on a call — read at a glance, and writable here too.
 *
 * The prompt at hang-up catches most of them, but not the call you took on your mobile, or
 * the one you meant to write up and did not. The cell is kept to one line — a rating and
 * the opening of the note, the rest on hover — because a call log is read by scanning it
 * and a paragraph in a cell stops that.
 */
function NoteCell({ call, actorEmail, editable, onSaved }: {
  call: Call; actorEmail: string; editable: boolean; onSaved: () => void;
}) {
  const note = call.note;
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(note?.rating || 0);
  const [text, setText] = useState(note?.notes || "");
  const [saving, setSaving] = useState(false);

  function start() {
    setRating(note?.rating || 0);
    setText(note?.notes || "");
    setOpen(true);
  }

  async function save(clear = false) {
    setSaving(true);
    try {
      await fetch("/api/dialer/call-note", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: actorEmail,
          number: call.candidate_number || "",
          callId: String(call.call_id || call.id || ""),
          contactName: call.candidate_name || "",
          // Stamped to the call, so it comes back on this row and not another.
          at: call.call_start_time || undefined,
          replace: true,
          rating: clear ? 0 : rating,
          notes: clear ? "" : text,
        }),
      });
      setOpen(false);
      onSaved();
    } catch { /* the row keeps what it had */ } finally { setSaving(false); }
  }

  const has = !!note && (!!note.rating || !!note.notes);
  const who = call.candidate_name || call.candidate_number || "this call";

  return (
    <>
      <NoteTrigger
        value={note?.notes || ""}
        at={call.call_start_time || undefined}
        by={note?.memberName}
        kind="call"
        badges={(note?.rating || 0) > 0 ? (
          <span className="inline-flex items-center gap-0.5">
            <Star size={10} className="text-amber-400" fill="currentColor" />
            <span className="text-[10.5px] font-semibold text-slate-500 tabular-nums">{note?.rating}</span>
          </span>
        ) : undefined}
        canEdit={editable}
        onOpen={start}
        className="w-full max-w-[260px]"
      />

      {open && (
        <NoteModal
          title="Call notes"
          subtitle={<>Notes for <span className="font-semibold text-slate-700">{who}</span> — how it went, and what happens next.</>}
          value={text}
          onChange={setText}
          onClose={() => setOpen(false)}
          onSave={() => void save()}
          onClear={has ? () => void save(true) : undefined}
          saving={saving}
          hint="Only you and an admin can see this."
          above={<StarRow rating={rating} onRate={setRating} />}
        />
      )}
    </>
  );
}


/**
 * A headline figure, and — where it means something — the way into the calls behind it.
 *
 * Not every figure is a filter. "Call duration" has no set of calls that *are* forty
 * minutes, so it stays a plain card rather than pretending to be clickable and doing
 * nothing when pressed.
 */
function Metric({ label, value, hint, tone, active, onClick }: {
  label: string; value: string; hint?: string;
  tone?: "emerald" | "rose"; active?: boolean; onClick?: () => void;
}) {
  const colour = tone === "emerald" ? "text-emerald-700" : tone === "rose" ? "text-rose-600" : "text-slate-900";
  const body = (
    <>
      <p className="text-[13px] text-slate-500">{label}</p>
      <p className={`text-[28px] font-semibold mt-1 tabular-nums leading-none ${colour}`}>{value}</p>
    </>
  );
  if (!onClick) {
    return <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5" title={hint}>{body}</div>;
  }
  return (
    <button
      onClick={onClick}
      title={hint}
      aria-pressed={!!active}
      className={`text-left rounded-xl border px-4 py-3.5 transition-colors ${
        active ? "border-[#6800FF] bg-[#F0E6FF] ring-1 ring-[#6800FF]/30" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
      }`}
    >
      {body}
    </button>
  );
}

function Dropdown({ label, value, options, onChange, disabled, hint }: {
  label: string; value: string; options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void; disabled?: boolean; hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  const dead = disabled || options.length === 0;
  return (
    <div className="relative">
      <button
        onClick={() => !dead && setOpen((v) => !v)}
        disabled={dead}
        title={hint}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium border rounded-lg ${
          dead ? "text-slate-300 border-slate-200 bg-white cursor-not-allowed"
               : value ? "text-[#6800FF] border-[#6800FF]/40 bg-[#F0E6FF]" : "text-slate-700 border-slate-200 bg-white hover:bg-slate-50"
        }`}
      >
        {chosen ? chosen.label : label}
        <ChevronDown size={13} />
      </button>
      {open && !dead && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute z-30 left-0 mt-1 w-56 max-h-64 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg py-1">
            <button onClick={() => { onChange(""); setOpen(false); }} className="w-full text-left px-3 py-1.5 text-[12.5px] text-slate-500 hover:bg-slate-50">All {label.toLowerCase()}</button>
            {options.map((o) => (
              <button key={o.value} onClick={() => { onChange(o.value); setOpen(false); }}
                className={`w-full text-left px-3 py-1.5 text-[12.5px] hover:bg-slate-50 ${o.value === value ? "font-semibold text-[#6800FF]" : "text-slate-700"}`}>
                {o.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Call volume over the period.
 *
 * Drawn by hand rather than pulled in as a chart library: three series over at most a few
 * hundred points does not justify a dependency, and the lines carry the product's own
 * colours instead of a library's defaults.
 *
 * Sized from the container it is actually in, measured rather than assumed. A viewBox
 * stretched to fit distorts stroke widths along one axis, which is the kind of thing that
 * looks subtly wrong without anyone being able to say why.
 */
function CallVolumeChart({ series }: { series: DashSeries[] }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(960);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(320, entry.contentRect.width)));
    ro.observe(el);
    setWidth(Math.max(320, el.clientWidth));
    return () => ro.disconnect();
  }, []);

  const LINES = [
    { key: "total" as const, color: "#6366f1", label: "Total" },
    { key: "answered" as const, color: "#22c55e", label: "Answered" },
    { key: "unanswered" as const, color: "#d946ef", label: "Unanswered" },
  ];

  const H = 300, padL = 44, padR = 20, padT = 18, padB = 34;
  const plotW = Math.max(1, width - padL - padR);
  const plotH = H - padT - padB;

  // Round the top of the axis up to something a person would choose, so the labels read
  // 0/10/20/30 rather than 0/8/16/23/31.
  const peak = Math.max(1, ...series.map((s) => s.total));
  const step = niceStep(peak / 4);
  const max = Math.max(step, Math.ceil(peak / step) * step);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);

  const x = (i: number) => series.length <= 1 ? padL + plotW / 2 : padL + (i * plotW) / (series.length - 1);
  const y = (v: number) => padT + plotH * (1 - v / max);
  const line = (key: keyof DashSeries) =>
    series.map((s, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(Number(s[key]) || 0).toFixed(1)}`).join(" ");
  const area = (key: keyof DashSeries) =>
    series.length === 0 ? "" : `${line(key)} L${x(series.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;

  // Enough date labels to orient by, never so many that they collide.
  const maxLabels = Math.max(2, Math.min(series.length, Math.floor(plotW / 110)));
  const labelIdx = series.length <= maxLabels
    ? series.map((_, i) => i)
    : Array.from({ length: maxLabels }, (_, i) => Math.round((i * (series.length - 1)) / (maxLabels - 1)));

  const hovered = hover !== null ? series[hover] : null;
  // The tooltip flips to the other side of the cursor near the right edge, so it is never
  // clipped by the card.
  const tipLeft = hover !== null && x(hover) > width - 190;

  function onMove(e: React.MouseEvent<SVGSVGElement>) {
    if (series.length === 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left;
    if (series.length === 1) { setHover(0); return; }
    const i = Math.round(((px - padL) / plotW) * (series.length - 1));
    setHover(Math.max(0, Math.min(series.length - 1, i)));
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl">
      <div className="px-5 pt-4 flex items-center justify-between gap-3 flex-wrap">
        <p className="text-[14px] font-semibold text-slate-800">Call volume</p>
        <div className="flex items-center gap-4">
          {LINES.map((l) => (
            <span key={l.key} className="inline-flex items-center gap-1.5 text-[12px] text-slate-500">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: l.color }} /> {l.label}
            </span>
          ))}
        </div>
      </div>

      {series.length === 0 ? (
        <Empty text="No calls in this period." />
      ) : (
        <div ref={boxRef} className="relative px-2 pb-2">
          <svg
            width={width}
            height={H}
            className="block select-none"
            onMouseMove={onMove}
            onMouseLeave={() => setHover(null)}
          >
            <defs>
              {LINES.map((l) => (
                <linearGradient key={l.key} id={`vol-${l.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={l.color} stopOpacity={0.16} />
                  <stop offset="100%" stopColor={l.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>

            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke="#eef2f6" strokeWidth={1} />
                <text x={padL - 10} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#94a3b8">{t}</text>
              </g>
            ))}

            {/* A guideline under the cursor makes it obvious which day is being read. */}
            {hover !== null && (
              <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + plotH} stroke="#cbd5e1" strokeWidth={1} strokeDasharray="3 3" />
            )}

            {LINES.map((l) => <path key={`a-${l.key}`} d={area(l.key)} fill={`url(#vol-${l.key})`} />)}
            {LINES.map((l) => (
              <path key={l.key} d={line(l.key)} fill="none" stroke={l.color} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
            ))}

            {series.map((s, i) => (
              <g key={s.date}>
                {LINES.map((l) => (
                  <circle
                    key={l.key}
                    cx={x(i)}
                    cy={y(Number(s[l.key]) || 0)}
                    r={hover === i ? 4.5 : 3}
                    fill="#fff"
                    stroke={l.color}
                    strokeWidth={hover === i ? 2.5 : 2}
                  />
                ))}
              </g>
            ))}

            {labelIdx.map((i) => (
              <text
                key={i}
                x={x(i)}
                y={H - 12}
                textAnchor={i === 0 ? "start" : i === series.length - 1 ? "end" : "middle"}
                fontSize={11}
                fill="#94a3b8"
              >
                {shortDay(series[i].date)}
              </text>
            ))}
          </svg>

          {hovered && (
            <div
              className="pointer-events-none absolute top-6 bg-white border border-slate-200 rounded-xl shadow-lg px-3 py-2 text-[12px] min-w-[150px]"
              style={tipLeft ? { right: width - x(hover!) + 12 } : { left: x(hover!) + 12 }}
            >
              <p className="font-semibold text-slate-800">{shortDay(hovered.date, true)}</p>
              {LINES.map((l) => (
                <p key={l.key} className="text-slate-600 tabular-nums mt-0.5">
                  <span className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle" style={{ background: l.color }} />
                  {l.label}: <span className="font-semibold text-slate-800">{Number(hovered[l.key]) || 0}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** 1, 2, 5, 10, 20, 50… — the steps people actually count in. */
function niceStep(raw: number): number {
  const n = Math.max(1, raw);
  const mag = Math.pow(10, Math.floor(Math.log10(n)));
  const scaled = n / mag;
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return nice * mag;
}

/** "20 Aug" on the axis; the tooltip gets the year too. */
function shortDay(iso: string, withYear = false): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (!Number.isFinite(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC",
  });
}

function Stat({ icon: Icon, label, value, tone }: { icon: React.ComponentType<{ size?: number }>; label: string; value: string; tone: string }) {
  const chip: Record<string, string> = {
    slate: "bg-slate-100 text-slate-600", emerald: "bg-emerald-50 text-emerald-600",
    violet: "bg-violet-50 text-violet-600", amber: "bg-amber-50 text-amber-600",
  };
  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
      <span className={`w-8 h-8 rounded-md flex items-center justify-center ${chip[tone] || chip.slate}`}><Icon size={15} /></span>
      <p className="text-[26px] font-bold text-slate-900 mt-2 tabular-nums leading-none">{value}</p>
      <p className="text-[11.5px] font-semibold text-slate-500 mt-1">{label}</p>
    </div>
  );
}

function Th({ children, right }: { children?: React.ReactNode; right?: boolean }) {
  return <th className={`px-3 py-2 text-[10.5px] font-bold uppercase tracking-wider ${right ? "text-right" : "text-left"}`}>{children}</th>;
}

// ── Call logs ────────────────────────────────────────────────────────────────

function CallLogsTab({ actorEmail, scopeQs, canCall, onCall, softphone }: { actorEmail: string; scopeQs: string; canCall: boolean; onCall: (c: ActiveCall) => void; softphone?: Phone }) {
  const [calls, setCalls] = useState<Call[]>([]);
  const [flash, setFlash] = useState("");
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [dispositions, setDispositions] = useState<{ call_reason: string[]; call_outcome: string[]; call_tag: Tag[] }>({ call_reason: [], call_outcome: [], call_tag: [] });
  // Our own team, for saying who made a call. The platform cannot tell us — it has one
  // seat and every call comes back under it.
  const [members, setMembers] = useState<Array<{ email: string; name: string }>>([]);
  // Clients, so the column can be corrected by hand. Inference only covers numbers that
  // came from somewhere we know; most did not.
  const [clients, setClients] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [memberFilter, setMemberFilter] = useState("");
  // Everyone with a call in this range, from the server — the browser only ever had the
  // page it was looking at, so anyone quieter than fifty calls ago was missing entirely.
  const [callerCounts, setCallerCounts] = useState<Array<{ email: string; name: string; calls: number }>>([]);
  const [range, setRange] = useState<"all" | "today" | "yesterday" | "custom">("all");
  const [from, setFrom] = useState(() => isoDay(new Date()));
  const [to, setTo] = useState(() => isoDay(new Date()));
  useEffect(() => {
    if (range === "custom" || range === "all") return;
    const day = isoDay(new Date(Date.now() - (range === "yesterday" ? 86_400_000 : 0)));
    setFrom(day); setTo(day);
  }, [range]);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: "50", actor: actorEmail });
      // "All time" sends no dates at all, so the log still opens on everything.
      if (range !== "all") { qs.set("from", `${from}T00:00:00`); qs.set("to", `${to}T23:59:59`); }
      // Narrowing to one person happens on the server, over every page in the range.
      // Doing it here only ever filtered the fifty rows already fetched, which is a
      // different question and a much smaller answer.
      if (memberFilter) qs.set("user", memberFilter);
      const r = await fetch(`/api/dialer/calls?${qs}${scopeQs}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load call logs"); setCalls([]); }
      else {
        setCalls(j.calls || []);
        setCount(j.count || 0);
        if (Array.isArray(j.clients)) setClients(j.clients);
        if (Array.isArray(j.members)) setCallerCounts(j.members);
      }
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [page, actorEmail, scopeQs, range, from, to, memberFilter]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    fetch(`/api/dialer/dispositions?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setDispositions({ call_reason: j.call_reason || [], call_outcome: j.call_outcome || [], call_tag: j.call_tag || [] }))
      .catch(() => undefined);
    fetch(`/api/dialer/members?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setMembers(j.members || []))
      .catch(() => undefined);
  }, [actorEmail]);

  /** Say which client a call belongs to. Separate from the member edit so one control
   *  never clears the other. */
  // Naming is keyed on the number, so one edit renames every call with that number —
  // including the ones already on screen, which is why the whole list is walked and not
  // just the row that was edited.
  async function renameContact(c: Call, name: string) {
    const num = c.candidate_number || "";
    if (!num) return;
    const trimmed = name.trim();
    const key = num.replace(/\D/g, "").slice(-10);
    setCalls((prev) => prev.map((x) => (
      (x.candidate_number || "").replace(/\D/g, "").slice(-10) === key
        ? { ...x, candidate_name: trimmed, contactNamed: !!trimmed }
        : x
    )));
    try {
      const r = await fetch("/api/dialer/attribute", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, number: num, contactName: trimmed }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error || "Couldn't save that name"); void load(); return; }
      setFlash(trimmed ? `Saved as ${trimmed}` : "Name cleared");
      window.setTimeout(() => setFlash(""), 3000);
    } catch { setError("Network error"); void load(); }
  }

  async function setClient(c: Call, client: string) {
    const before = calls;
    setCalls((prev) => prev.map((x) => x.id === c.id ? { ...x, client } : x));
    try {
      // The actor is what authorises this. Without it the route answers 401 and the pick
      // was never stored — which looked like it had worked until the page was reloaded.
      const r = await fetch("/api/dialer/attribute", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, callId: c.call_id || c.id, number: c.candidate_number, client }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        setError(j.error || "Couldn't save the client for that call");
        setCalls(before);
      }
    } catch { setError("Couldn't save the client for that call"); setCalls(before); }
  }

  /** Say who made this call. Kept apart from the disposition writes: it is our record,
   *  not the platform's, and goes to our own store. */
  async function setMember(c: Call, memberEmail: string) {
    const m = members.find((x) => x.email === memberEmail);
    const before = calls;
    setCalls((prev) => prev.map((x) => x.id === c.id
      ? { ...x, memberEmail, memberName: m?.name || "" }
      : x));
    try {
      // Same as the client above: no actor meant a silent 401 and a pick that vanished on
      // the next load.
      const r = await fetch("/api/dialer/attribute", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, callId: c.call_id || c.id, number: c.candidate_number, memberEmail }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        setError(j.error || "Couldn't save who made that call");
        setCalls(before);
      }
    } catch { setError("Couldn't save who made that call"); setCalls(before); }
  }

  /** Write a field back, and keep the row showing what was chosen even while it saves. */
  async function patch(c: Call, body: Record<string, unknown>, optimistic: Partial<Call>) {
    setBusyId(c.id);
    const before = calls;
    setCalls((prev) => prev.map((x) => x.id === c.id ? { ...x, ...optimistic } : x));
    try {
      const r = await fetch("/api/dialer/calls", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId: c.call_id || c.id, number: c.candidate_number, ...body }),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        setError(j.error || "Couldn't save that");
        setCalls(before);
      }
    } catch { setError("Network error"); setCalls(before); } finally { setBusyId(null); }
  }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    // The member filter is the server's job now — it is the only side that can see every
    // page in the range. Narrowing here as well would silently re-introduce the bug the
    // moment the two rules drifted apart, so this is search and nothing else.
    if (!q) return calls;
    return calls.filter((c) =>
      [c.candidate_name, c.candidate_number, c.creator, c.memberName, c.virtual_number, c.campaign_name]
        .some((v) => String(v || "").toLowerCase().includes(q)));
  }, [calls, search]);

  /**
   * Everyone with a call in this range, with how many.
   *
   * The count is not decoration. It comes from the same pass that filters the rows, so
   * the number beside a name and the number of rows after picking that name are the same
   * number — if they ever disagree the filter is lying, and it is visible immediately
   * instead of a year later.
   *
   * Held steady while a filter is applied: once narrowed, the server only returns that
   * person's calls, and rebuilding the list from those would leave the dropdown showing
   * one name and no way back to the others.
   */
  const [allCallers, setAllCallers] = useState<Array<{ email: string; name: string; calls: number }>>([]);
  useEffect(() => { if (!memberFilter && callerCounts.length) setAllCallers(callerCounts); }, [callerCounts, memberFilter]);
  const callers = useMemo(
    () => (memberFilter ? allCallers : callerCounts).slice().sort((a, b) => a.name.localeCompare(b.name)),
    [callerCounts, allCallers, memberFilter],
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contact, number, user, team…"
            className="pl-8 pr-3 py-1.5 w-72 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20"
          />
        </div>
        <span className="text-[11.5px] text-slate-500">
          Showing <span className="font-semibold text-slate-700">{visible.length.toLocaleString()}</span>{count ? ` of ${count.toLocaleString()}` : ""}
        </span>
        <select
          value={memberFilter}
          onChange={(e) => { setMemberFilter(e.target.value); setPage(1); }}
          title="Show only one person's calls"
          className={`px-2.5 py-1.5 text-[12.5px] font-medium border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20 ${
            memberFilter ? "text-[#6800FF] border-[#6800FF]/40 bg-[#F0E6FF]" : "text-slate-700 border-slate-200 bg-white"
          }`}>
          <option value="">All members</option>
          {/* The count is the check: pick a name and the rows that come back should be
              exactly this many. If they are not, the filter is reading a short list. */}
          {callers.map((c) => <option key={c.email} value={c.email}>{c.name} ({c.calls.toLocaleString()})</option>)}
        </select>
        {/* The date buttons sit where the dashboard's do — right-hand side, same order —
            so moving between the two tabs does not move the controls under the cursor. */}
        <span className="ml-auto inline-flex items-center gap-1">
          {([["all", "All time"], ["today", "Today"], ["yesterday", "Yesterday"], ["custom", "Custom"]] as const).map(([key, label]) => (
            <button key={key} onClick={() => { setRange(key); setPage(1); }}
              className={`px-2.5 py-1.5 text-[12px] font-semibold rounded-lg border transition-colors ${
                range === key ? "text-[#6800FF] border-[#6800FF]/40 bg-[#F0E6FF]" : "text-slate-600 border-slate-200 bg-white hover:bg-slate-50"
              }`}>
              {label}
            </button>
          ))}
          {range === "custom" && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg">
              <CalendarDays size={13} className="text-slate-400" />
              <input type="date" value={from} max={to} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className="text-[12px] text-slate-700 bg-transparent focus:outline-none" />
              <span className="text-slate-300">–</span>
              <input type="date" value={to} min={from} max={isoDay(new Date())} onChange={(e) => { setTo(e.target.value); setPage(1); }} className="text-[12px] text-slate-700 bg-transparent focus:outline-none" />
            </span>
          )}
        </span>
        <button onClick={() => void load()} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {error && <ErrorNote text={error} />}
      {flash && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[12.5px] font-semibold text-emerald-800">{flash}</div>}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? <PageLoader /> : visible.length === 0 ? <Empty text="No calls to show." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px] whitespace-nowrap">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <Th>Contact</Th><Th>Client</Th><Th>Contacted on</Th><Th>Member</Th><Th>Virtual number</Th>
                  <Th right>Duration</Th><Th>Call type</Th><Th>Recording</Th>
                  <Th>Call reason</Th><Th>Call outcome</Th><Th>Notes</Th><Th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((c) => {
                  const ts = stamp(c.call_start_time);
                  const inbound = /in(coming|bound)/i.test(c.call_type || "");
                  return (
                  <tr key={c.id} className={`group hover:bg-slate-50 ${busyId === c.id ? "opacity-60" : ""}`}>
                    {/* Name over number, with the call button appearing on hover — the row
                        is a person, and the most likely thing to want is to ring them. */}
                    <td className="px-3 py-2.5 border-r border-slate-100">
                      <div className="flex items-center gap-2">
                        <div className="min-w-0">
                          <ContactName call={c} editable={canCall && !!c.candidate_number} onSave={(n) => void renameContact(c, n)} />
                          <p className="text-[12px] text-slate-400">{c.candidate_number || ""}</p>
                        </div>
                        {c.candidate_number && (
                          <CallButton number={c.candidate_number} name={c.candidate_name} actorEmail={actorEmail} onCall={onCall} onFlash={setFlash} softphone={softphone} />
                        )}
                      </div>
                    </td>
                    {/* Which of our clients this contact belongs to — the platform has no
                        idea, so it is resolved from where the number was imported. */}
                    <td className="px-3 py-2.5">
                      {canCall ? (
                        <select
                          value={c.client || ""}
                          onChange={(e) => void setClient(c, e.target.value)}
                          className={`text-[12px] bg-white border border-slate-200 rounded-lg px-2 py-1 max-w-[150px] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 ${
                            c.client ? "text-slate-800 font-medium" : "text-slate-400"
                          }`}
                          title={c.client ? `Belongs to ${c.client}` : "Not matched to a client — pick one"}
                        >
                          <option value="">Unassigned</option>
                          {/* A value set before the client list loaded, or a client no
                              longer in it, still shows rather than silently blanking. */}
                          {c.client && !clients.includes(c.client) && <option value={c.client}>{c.client}</option>}
                          {clients.map((cl) => <option key={cl} value={cl}>{cl}</option>)}
                        </select>
                      ) : c.client ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11.5px] font-semibold">{c.client}</span>
                      ) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-start gap-2">
                        <span className={inbound ? "text-emerald-500" : "text-rose-500"} title={c.call_type || ""}>
                          {inbound ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}
                        </span>
                        <div>
                          <p className="text-slate-800">{ts.date}</p>
                          <p className="text-[12px] text-slate-400">{ts.time}</p>
                        </div>
                      </div>
                    </td>
                    {/* Who of ours made the call. Editable because the platform has a
                        single seat and cannot distinguish us, so anything placed outside
                        this dashboard arrives with nobody against it. */}
                    <td className="px-3 py-2.5">
                      <select
                        value={c.memberEmail || ""}
                        onChange={(e) => void setMember(c, e.target.value)}
                        className={`text-[12px] bg-white border border-slate-200 rounded-lg px-2 py-1 max-w-[150px] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20 ${
                          c.memberName ? "text-slate-800 font-medium" : "text-slate-400"
                        }`}
                        title={c.memberEmail || "Nobody recorded — pick who made this call"}
                      >
                        <option value="">Unassigned</option>
                        {members.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">{c.virtual_number || "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{duration(c.call_duration)}</td>
                    <td className="px-3 py-2">
                      <span className={`text-[10.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                        /in/i.test(c.call_type || "") ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-600"
                      }`}>{c.call_type || "—"}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <Recording url={c.recording_url} minutes={c.call_duration} />
                    </td>
                    <td className="px-3 py-2">
                      <Picker
                        value={c.call_reason || ""}
                        options={dispositions.call_reason}
                        disabled={busyId === c.id}
                        onChange={(v) => void patch(c, { callReason: v }, { call_reason: v })}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Picker
                        value={c.call_outcome || ""}
                        options={dispositions.call_outcome}
                        disabled={busyId === c.id}
                        onChange={(v) => void patch(c, { callOutcome: v }, { call_outcome: v })}
                      />
                    </td>
                    <td className="px-3 py-2"><NoteCell call={c} actorEmail={actorEmail} editable={canCall} onSaved={() => void load()} /></td>
                    <td className="px-2 py-2.5 text-right">
                      <RowMenu call={c} actorEmail={actorEmail} onCall={onCall} onFlash={setFlash} />
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {count > 50 && (
        <div className="flex items-center justify-end gap-2">
          <button disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className="px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg disabled:opacity-40">Previous</button>
          <span className="text-[11.5px] text-slate-500">Page {page}</span>
          <button disabled={page * 50 >= count || loading} onClick={() => setPage((p) => p + 1)} className="px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg disabled:opacity-40">Next</button>
        </div>
      )}
    </div>
  );
}

/** A calling user is identified by email; the name above it is the readable half. */
function userLabel(email: string): string {
  const local = String(email || "").split("@")[0];
  if (!local) return "—";
  return local.split(/[._-]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/**
 * Ring this number.
 *
 * The call is two-legged: the platform rings the person pressing the button first, then
 * bridges to the contact. Saying so in the confirmation matters — otherwise the phone
 * ringing in your own hand looks like a bug.
 */
function CallButton({ number, name, actorEmail, onCall, onFlash, big, softphone }: { number: string; name?: string; actorEmail: string; onCall: (c: ActiveCall) => void; onFlash: (s: string) => void; big?: boolean; softphone?: Phone }) {
  const [busy, setBusy] = useState(false);
  async function ring() {
    setBusy(true);
    try {
      if (softphone?.state === "ready") {
        const res = await softphone.dial(number, name);
        if (!res.ok) { onFlash(res.error || "Couldn't place the call"); window.setTimeout(() => onFlash(""), 6000); }
        return;
      }
      const r = await fetch("/api/dialer/call", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ number, name, actor: actorEmail }),
      });
      const j = await r.json();
      if (r.ok) onCall({ number, name, from: j.from, startedAt: Date.now(), actor: actorEmail });
      else { onFlash(j.error || "Couldn't place the call"); window.setTimeout(() => onFlash(""), 6000); }
    } catch { onFlash("Network error — call not placed"); window.setTimeout(() => onFlash(""), 6000); } finally {
      setBusy(false);
    }
  }
  return (
    <button
      onClick={ring}
      disabled={busy}
      title={`Call ${name || number}`}
      className={big
        ? "inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
        : "shrink-0 p-1.5 rounded-lg text-slate-400 opacity-0 group-hover:opacity-100 hover:text-emerald-600 hover:bg-emerald-50 transition disabled:opacity-40"}
    >
      {busy ? <Loader2 size={big ? 13 : 15} className="animate-spin" /> : <PhoneCall size={big ? 13 : 15} />}
      {big && (busy ? "Calling…" : "Call")}
    </button>
  );
}

/** Per-row actions that would clutter the table if they were always visible. */
function RowMenu({ call, actorEmail, onCall, onFlash }: { call: Call; actorEmail: string; onCall: (c: ActiveCall) => void; onFlash: (s: string) => void }) {
  const [open, setOpen] = useState(false);
  const num = call.candidate_number || "";
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="p-1.5 rounded-lg border border-slate-200 text-slate-400 opacity-0 group-hover:opacity-100 hover:text-slate-700 hover:bg-slate-100 transition"
        title="More"
      >
        <MoreHorizontal size={14} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute z-30 right-0 mt-1 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
            {num && (
              <button
                onClick={async () => {
                  setOpen(false);
                  const r = await fetch("/api/dialer/call", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ number: num, name: call.candidate_name, actor: actorEmail }),
                  }).catch(() => null);
                  const j = r ? await r.json().catch(() => ({})) : {};
                  if (r && r.ok) onCall({ number: num, name: call.candidate_name, from: j.from, startedAt: Date.now(), actor: actorEmail });
                  else { onFlash(j.error || "Couldn't place the call"); window.setTimeout(() => onFlash(""), 6000); }
                }}
                className="w-full text-left px-3 py-1.5 text-[12.5px] hover:bg-slate-50 inline-flex items-center gap-2"
              >
                <PhoneCall size={12} className="text-emerald-600" /> Call again
              </button>
            )}
            {num && (
              <button
                onClick={() => { void navigator.clipboard?.writeText(num); setOpen(false); onFlash("Number copied"); window.setTimeout(() => onFlash(""), 2500); }}
                className="w-full text-left px-3 py-1.5 text-[12.5px] hover:bg-slate-50 inline-flex items-center gap-2"
              >
                <Copy size={12} className="text-slate-400" /> Copy number
              </button>
            )}
            {call.recording_url && (
              <a
                href={call.recording_url} target="_blank" rel="noreferrer"
                onClick={() => setOpen(false)}
                className="w-full text-left px-3 py-1.5 text-[12.5px] hover:bg-slate-50 inline-flex items-center gap-2"
              >
                <Play size={12} className="text-slate-400" /> Open recording
              </a>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** A disposition dropdown that still shows a value the org has since retired. */
function Picker({ value, options, onChange, disabled }: { value: string; options: string[]; onChange: (v: string) => void; disabled?: boolean }) {
  const opts = value && !options.includes(value) ? [value, ...options] : options;
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="text-[12px] text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1 max-w-[170px] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20 disabled:opacity-50"
    >
      <option value="">—</option>
      {opts.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

const ACTIVE_CALL_KEY = "dialer.activeCall";

export type ActiveCall = { number: string; name?: string; from: string; startedAt: number; answeredAt?: number; actor?: string };

/**
 * A call recording, in the space a table cell can spare.
 *
 * The browser's own <audio controls> is a media-page widget — volume slider, overflow
 * menu, its own download item — and none of that earns its width repeated down forty
 * rows. This keeps the part a call log is actually for: press play, see how far in you
 * are, scrub, take a copy.
 *
 * Nothing is fetched until play is pressed. A table where every row pulled its recording
 * on render would cost megabytes to look at a list.
 */
function Recording({ url, minutes }: { url: string; minutes: number }) {
  // Played through our own origin — see the recording route for why the platform's signed
  // URL cannot be handed to a media element directly.
  const src = url ? `/api/dialer/recording?u=${encodeURIComponent(url)}` : "";
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [total, setTotal] = useState(0);
  const ref = useRef<HTMLAudioElement | null>(null);

  // The log's own duration stands in until the file reports its real length.
  const length = total || Math.max(0, Math.floor((Number(minutes) || 0) * 60));
  const pct = length ? Math.min(100, (at / length) * 100) : 0;
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  function toggle() {
    const el = ref.current;
    if (!el) return;
    if (playing) { el.pause(); return; }
    // One recording at a time — two calls talking over each other helps nobody.
    document.querySelectorAll<HTMLAudioElement>("audio[data-recording]").forEach((a) => { if (a !== el) a.pause(); });
    void el.play().catch(() => setPlaying(false));
  }

  function seek(e: React.MouseEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el || !length) return;
    const box = e.currentTarget.getBoundingClientRect();
    el.currentTime = ((e.clientX - box.left) / box.width) * length;
  }

  if (!url) return <span className="text-slate-400">—</span>;

  return (
    <div className="inline-flex items-center gap-2">
      <audio
        ref={ref}
        data-recording
        preload="none"
        src={src}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setAt(0); }}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setTotal(d); }}
        className="hidden"
      />
      <button
        onClick={toggle}
        title={playing ? "Pause" : "Play recording"}
        className="w-7 h-7 shrink-0 rounded-full grid place-items-center bg-[#6800FF]/10 text-[#6800FF] hover:bg-[#6800FF]/20 transition-colors"
      >
        {playing ? <Pause size={12} /> : <PlayIcon size={12} className="ml-px" />}
      </button>
      <div onClick={seek} className="w-20 h-1.5 rounded-full bg-slate-200 cursor-pointer overflow-hidden" title="Seek">
        <div className="h-full rounded-full bg-[#6800FF] transition-[width] duration-150" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[11px] tabular-nums text-slate-400 w-8">{clock(at > 0 ? at : length)}</span>
      <a
        href={src}
        target="_blank"
        rel="noreferrer"
        download
        title="Download recording"
        className="p-1 rounded text-slate-300 hover:text-[#6800FF] transition-colors"
      >
        <Download size={12} />
      </a>
    </div>
  );
}

function ActiveCallPanel({ call, onClose, onAnswered }: { call: ActiveCall; onClose: () => void; onAnswered: (at: number) => void }) {
  const [state, setState] = useState<{ status: string; duration: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  // A number typed into the keypad arrives with nothing attached, so the panel used to
  // read the digits back to whoever had just typed them. Looked up after the panel is
  // already showing: the call should appear at once and gain the name a moment later.
  const [found, setFound] = useState<{ name: string; company: string; role: string } | null>(null);
  useEffect(() => {
    if (call.name || !call.number) return;
    let off = false;
    void fetch(`/api/dialer/lookup?number=${encodeURIComponent(call.number)}&actor=${encodeURIComponent(call.actor || "")}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!off && j?.identity?.name) setFound(j.identity); })
      .catch(() => undefined);
    return () => { off = true; };
  }, [call.number, call.name, call.actor]);
  const who = call.name || found?.name || "";
  const context = [found?.role, found?.company].map((v) => (v || "").trim()).filter(Boolean).join(" · ");

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let off = false;
    const poll = async () => {
      try {
        // The live state first: it comes from the platform's own call.status events, so
        // it knows the exact moment of answer. The call log only knows a call is over.
        const live = await fetch(`/api/dialer/call-state?number=${encodeURIComponent(call.number)}&since=${call.startedAt}`, { cache: "no-store" })
          .then((r) => r.json()).catch(() => null);
        if (off) return;
        const st = live?.state;
        if (st) {
          setState({ status: st.status || "", duration: st.durationSeconds ? st.durationSeconds / 60 : 0 });
          if (!call.answeredAt && st.answerTime) onAnswered(new Date(st.answerTime).getTime());
          if (st.completed) return;
          return;
        }
        // No event yet — fall back to the log, which at least reports a finished call for
        // anyone who has not set the webhook up.
        const r = await fetch(`/api/dialer/calls?number=${encodeURIComponent(call.number)}&pageSize=3`, { cache: "no-store" });
        const j = await r.json();
        const c = (j.calls || []).find((x: Call) => {
          const t = parseTs(x.call_start_time)?.getTime() || 0;
          return t >= call.startedAt - 60_000;
        });
        if (off || !c) return;
        setState({ status: c.status || "", duration: Number(c.call_duration) || 0 });
        if (!call.answeredAt && (/^answer/i.test(c.status || "") || (Number(c.call_duration) || 0) > 0)) {
          onAnswered(Date.now());
        }
      } catch { /* the panel keeps saying calling */ }
    };
    void poll();
    const t = setInterval(poll, 3000);
    return () => { off = true; clearInterval(t); };
  }, [call.number, call.startedAt, call.answeredAt, onAnswered]);

  const status = (state?.status || "").toLowerCase();
  const ended = !!status && !/progress|ringing|initiat|queue|dial/.test(status);

  // Announced once per call. The poll keeps running after the call finishes, so without
  // the guard the wrap-up would be re-raised every three seconds.
  const toldRef = useRef(false);
  useEffect(() => {
    if (!ended || toldRef.current) return;
    toldRef.current = true;
    announceCallEnded({ number: call.number, name: call.name });
  }, [ended, call.number, call.name]);
  const connected = /^answer/i.test(status) || !!call.answeredAt;
  const phase: "dialling" | "ringing" | "connected" | "ended" =
    ended ? "ended" : connected ? "connected" : status ? "ringing" : "dialling";

  const LABEL = { dialling: "Calling…", ringing: "Ringing…", connected: "On the call", ended: "Call ended" } as const;
  const talkSeconds = call.answeredAt ? Math.max(0, Math.floor((now - call.answeredAt) / 1000)) : 0;
  const clock = `${String(Math.floor(talkSeconds / 60)).padStart(2, "0")}:${String(talkSeconds % 60).padStart(2, "0")}`;

  return (
    <div className="fixed z-[80] bottom-5 right-5 w-[min(340px,92vw)] rounded-2xl bg-slate-900 text-white shadow-2xl border border-slate-800 overflow-hidden">
      <div className="px-4 py-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={`text-[10px] font-bold uppercase tracking-wider ${phase === "connected" ? "text-emerald-400" : "text-slate-400"}`}>
              {LABEL[phase]}
            </p>
            <p className="text-[17px] font-bold truncate mt-0.5">{who || call.number}</p>
            {who && <p className="text-[12.5px] text-slate-400 truncate">{call.number}</p>}
            {context && <p className="text-[11.5px] text-slate-500 truncate">{context}</p>}
            {call.name && <p className="text-[12.5px] text-slate-400 truncate">{call.number}</p>}
          </div>
          <span className={`w-9 h-9 rounded-full grid place-items-center shrink-0 ${
            phase === "ended" ? "bg-slate-700" : phase === "connected" ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
          }`}>
            <PhoneCall size={16} />
          </span>
        </div>

        <div className="mt-3 flex items-center justify-between text-[12px] text-slate-400">
          {/* Nothing is shown as a duration before the call connects — a running clock
              during ringing is the thing that made every call look longer than it was. */}
          <span className="tabular-nums">
            {phase === "ended" && state
              ? `Talk time ${duration(state.duration)}`
              : phase === "connected"
                ? clock
                : "—"}
          </span>
          <span className="truncate ml-3">from {call.from}</span>
        </div>

        {phase !== "ended" && (
          <p className="mt-2.5 text-[11.5px] text-slate-400 leading-snug">
            {phase === "connected"
              ? "You're connected. Hang up from your phone when you're done."
              : `Your phone rings first — answer it and you'll be connected to ${call.name || "them"}.`}
          </p>
        )}
      </div>
      <button onClick={onClose} className="w-full py-2.5 text-[12.5px] font-semibold bg-slate-800 hover:bg-slate-700 transition-colors">
        {phase === "ended" ? "Close" : "Hide"}
      </button>
    </div>
  );
}


const KEYPAD = [
  { d: "1", l: "" }, { d: "2", l: "ABC" }, { d: "3", l: "DEF" },
  { d: "4", l: "GHI" }, { d: "5", l: "JKL" }, { d: "6", l: "MNO" },
  { d: "7", l: "PQRS" }, { d: "8", l: "TUV" }, { d: "9", l: "WXYZ" },
  { d: "*", l: "" }, { d: "0", l: "+" }, { d: "#", l: "" },
];

type Phone = ReturnType<typeof useSoftphone>;

/**
 * Whether this browser can carry a call.
 *
 * Worth showing rather than hiding: the difference between a call you can hear and one
 * that rings your handset is the single most confusing thing about this product, and the
 * user should be able to see which one they are about to get.
 */
function SoftphoneBadge({ phone, actorEmail }: { phone: Phone; actorEmail: string }) {
  if (phone.state === "idle") {
    return (
      <a
        href={`/api/dialer/oauth/start?actor=${encodeURIComponent(actorEmail)}`}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
        title="Authorise this browser to make and receive calls with audio"
      >
        <Headphones size={13} /> Enable browser calling
      </a>
    );
  }
  // Linked, but the authorisation has lapsed. Retrying re-sends the same dead token, so
  // the only useful thing to offer is reconnecting.
  if (phone.needsReconnect) {
    return (
      <a href={`/api/dialer/oauth/start?actor=${encodeURIComponent(actorEmail)}`}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-amber-700 bg-white border border-amber-200 hover:bg-amber-50 rounded-lg"
        title="Browser calling was connected but the authorisation has expired">
        <Headphones size={13} /> Reconnect browser calling
      </a>
    );
  }
  if (phone.state === "connecting") {
    return <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-400"><Loader2 size={12} className="animate-spin" /> Connecting audio…</span>;
  }
  if (phone.state === "error") {
    return (
      <button onClick={() => void phone.retry()}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold bg-white border rounded-lg ${
          phone.sharedSeat ? "text-amber-700 border-amber-200 hover:bg-amber-50" : "text-rose-600 border-rose-200 hover:bg-rose-50"
        }`}
        title={phone.error}>
        <AlertTriangle size={12} />
        {/* A shared line held by a colleague is not a fault — saying "unavailable" sends
            people off to check a microphone that was never the problem. */}
        {phone.sharedSeat ? "Line in use by a colleague — retry" : "Audio unavailable — retry"}
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg" title={`Calls will play in this browser as ${phone.connectedAs}`}>
      <Headphones size={13} /> Audio ready
    </span>
  );
}

/**
 * The keypad.
 *
 * Modelled on a phone rather than a form — circular keys with their letters, a big green
 * call button, backspace only once there is something to delete. It opens over the page
 * instead of pushing the tab content down, because it is a thing you summon, use once and
 * dismiss.
 */
function DialPad({ actorEmail, onCall, softphone }: { actorEmail: string; onCall: (c: ActiveCall) => void; softphone?: Phone }) {
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  // What will actually be dialled, which is not always what was typed — ten digits become
  // a full international number, and the user should see that before pressing call.
  const dialled = toE164(number);
  const ready = looksDialable(number);

  function say(msg: string) {
    setFlash(msg);
    window.setTimeout(() => setFlash(""), 1600);
  }

  /** Take whatever is on the clipboard and keep the number out of it. */
  const acceptPasted = useCallback((text: string) => {
    const found = pastedNumber(text);
    if (!found) { setError("No phone number in what you pasted."); return; }
    setError("");
    setNumber(found);
    say("Pasted");
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); return; }
      // Let the field do its own typing, and let the clipboard shortcuts through — this
      // handler exists for tapping digits with the keypad open, not for fighting an input.
      if (e.target === inputRef.current) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9*#+]$/.test(e.key)) setNumber((n) => n + e.key);
      else if (e.key === "Backspace") setNumber((n) => n.slice(0, -1));
    };
    // ⌘V anywhere on the open keypad, not only inside the field — people paste at the
    // keypad, not at a particular pixel of it.
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData("text") || "";
      if (!text.trim()) return;
      e.preventDefault();
      acceptPasted(text);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("paste", onPaste); };
  }, [open, acceptPasted]);

  /** The explicit button, for when the clipboard shortcut is not the reflex. */
  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      acceptPasted(text);
    } catch {
      // Reading the clipboard needs permission the browser may refuse. Put the cursor
      // where a paste will land instead of failing silently.
      inputRef.current?.focus();
      setError("Press ⌘V to paste.");
    }
  }

  async function copyNumber() {
    const text = dialled || number;
    if (!text) return;
    try { await navigator.clipboard.writeText(text); say("Copied"); }
    catch { inputRef.current?.select(); setError("Press ⌘C to copy."); }
  }

  async function ring() {
    setBusy(true); setError("");
    try {
      // Prefer the softphone whenever it is registered: that is the only path where the
      // call is audible here and can be hung up from here.
      if (softphone?.state === "ready") {
        const res = await softphone.dial(dialled);
        if (!res.ok) { setError(res.error || "Couldn't place the call"); return; }
        setOpen(false); setNumber("");
        return;
      }
      const r = await fetch("/api/dialer/call", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ number: dialled, actor: actorEmail }),
      });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't place the call"); return; }
      onCall({ number, from: j.from, startedAt: Date.now(), actor: actorEmail });
      setOpen(false); setNumber("");
    } catch { setError("Network error"); } finally { setBusy(false); }
  }

  return (
    <>
      <button
        onClick={() => { setOpen(true); window.setTimeout(() => inputRef.current?.focus(), 0); }}
        title="Open the keypad"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg"
      >
        <Grid3x3 size={13} /> Keypad
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-[75] bg-black/40 backdrop-blur-sm" onClick={() => !busy && setOpen(false)} />
          <div className="fixed z-[75] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[300px] rounded-3xl bg-white shadow-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between">
              <p className="text-[12.5px] font-semibold text-slate-500">New call</p>
              <button onClick={() => setOpen(false)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
            </div>

            {/* A real input, not a label: that is what makes the number pasteable with ⌘V,
                selectable, copyable and editable in the middle, all of which people expect
                of something that looks like a text field and none of which a <p> can do. */}
            <div className="h-14 mt-2 flex flex-col items-center justify-center">
              <input
                ref={inputRef}
                value={number}
                onChange={(e) => { setError(""); setNumber(e.target.value.replace(/[^0-9+*#()\-.\s]/g, "")); }}
                onPaste={(e) => {
                  const text = e.clipboardData.getData("text");
                  if (!text.trim()) return;
                  e.preventDefault();
                  acceptPasted(text);
                }}
                inputMode="tel"
                autoComplete="tel"
                spellCheck={false}
                aria-label="Phone number"
                placeholder="Enter a number"
                className="w-full bg-transparent text-center text-[26px] font-light tracking-wide text-slate-900 tabular-nums leading-none outline-none placeholder:text-slate-300 placeholder:font-light"
              />
              {/* Only worth saying when it differs from what was typed. */}
              {dialled && dialled !== number && (
                <p className="text-[11px] text-slate-400 mt-1 tabular-nums">will dial {dialled}</p>
              )}
            </div>

            {/* Paste is the point of this row; copy is here because a number you just
                keyed in is often one you want to send to somebody else. */}
            <div className="flex items-center justify-center gap-1.5 -mt-1">
              <button
                onClick={() => void pasteFromClipboard()}
                title="Paste a number from the clipboard"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-[var(--primary)] hover:bg-slate-100 transition-colors"
              >
                <ClipboardPaste size={12} /> Paste
              </button>
              {number && (
                <button
                  onClick={() => void copyNumber()}
                  title="Copy this number"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-500 hover:text-[var(--primary)] hover:bg-slate-100 transition-colors"
                >
                  <Copy size={12} /> Copy
                </button>
              )}
              {number && (
                <button
                  onClick={() => { setNumber(""); setError(""); inputRef.current?.focus(); }}
                  title="Clear"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-rose-600 hover:bg-slate-100 transition-colors"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3 mt-2 justify-items-center">
              {KEYPAD.map((k) => (
                <button
                  key={k.d}
                  onClick={() => setNumber((n) => n + k.d)}
                  // Long-press 0 for +, the way a phone does it — the label already says so.
                  onContextMenu={k.d === "0" ? (e) => { e.preventDefault(); setNumber((n) => (n ? n : "") + "+"); } : undefined}
                  title={k.d === "0" ? "Right-click or long-press for +" : undefined}
                  className="w-[64px] h-[64px] rounded-full bg-slate-100 hover:bg-slate-200 active:bg-slate-300 transition-colors flex flex-col items-center justify-center leading-none"
                >
                  <span className="text-[24px] font-normal text-slate-900">{k.d}</span>
                  {k.l && <span className="text-[9px] font-semibold tracking-[0.12em] text-slate-500 mt-0.5">{k.l}</span>}
                </button>
              ))}
            </div>

            {error && <p className="mt-3 text-[11.5px] text-rose-600 text-center">{error}</p>}
            {!error && flash && <p className="mt-3 text-[11.5px] font-semibold text-emerald-600 text-center">{flash}</p>}

            <div className="grid grid-cols-3 items-center mt-4 justify-items-center">
              <span />
              <button
                onClick={() => void ring()}
                disabled={!ready || busy}
                title={ready ? "Call" : "Enter a full number"}
                className="w-[64px] h-[64px] rounded-full bg-emerald-500 hover:bg-emerald-600 text-white grid place-items-center shadow-sm disabled:bg-slate-200 disabled:text-slate-400 transition-colors"
              >
                {busy ? <Loader2 size={24} className="animate-spin" /> : <Phone size={24} />}
              </button>
              <button
                onClick={() => setNumber((n) => n.slice(0, -1))}
                className={`p-2 rounded-full text-slate-500 hover:bg-slate-100 ${number ? "" : "invisible"}`}
                title="Delete"
              >
                <Delete size={22} />
              </button>
            </div>

            <p className="mt-3 text-[11px] text-slate-400 text-center leading-snug">
              {softphone?.state === "ready"
                ? "The call plays here — check your headset."
                : "Your phone rings first, then we connect you."}
            </p>
          </div>
        </>
      )}
    </>
  );
}

type ImportRow = { name: string; number: string; role: string; company: string; source: string };
/**
 * Why there is nothing here, and what to do about it.
 *
 * "Nothing here with a phone number against it" is true of the name asked for and often
 * false of the data: meeting records are labelled by hand, so Xflow TP's contacts sit
 * under "XFlow" and CT C4S's under "Clevertap". Left at that, the answer is a dead end.
 *
 * So when a client comes back empty, the labels that do have contacts are offered
 * instead — and when there genuinely are none anywhere, it says that plainly rather than
 * implying something is hidden.
 */
function EmptyImport({ active, client, onPickLabel }: {
  active?: ImportSource; client: string; onPickLabel: (name: string) => void;
}) {
  if (active?.available === false) return <Empty text={active.note} />;

  const labels = (active?.labels || []).filter((l) => l.name.toLowerCase() !== client.toLowerCase());
  if (!client || labels.length === 0) {
    return <Empty text="Nothing here with a phone number against it." />;
  }

  return (
    <div className="px-6 py-8 text-center">
      <p className="text-[13px] font-semibold text-slate-700">Nothing is filed under &ldquo;{client}&rdquo;.</p>
      <p className="text-[12px] text-slate-500 mt-1 max-w-md mx-auto">
        Meeting records are labelled by hand, so a client&apos;s contacts are sometimes kept under a different name.
        These labels have contacts with a phone number:
      </p>
      <div className="mt-3 flex items-center justify-center gap-1.5 flex-wrap">
        {labels.slice(0, 12).map((l) => (
          <button
            key={l.name}
            onClick={() => onPickLabel(l.name)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-semibold text-slate-700 bg-white border border-slate-200 hover:border-[#6800FF] hover:text-[#6800FF] rounded-lg transition-colors"
          >
            {l.name} <span className="text-slate-400 tabular-nums">{l.count.toLocaleString()}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

type ImportSource = { key: string; label: string; available: boolean; clients: string[]; note: string; labels?: Array<{ name: string; count: number }> };

/**
 * Pull callable contacts out of our own data.
 *
 * Four fields, deliberately: name, number, role and company. That is what somebody reads
 * off the screen while a phone rings; the rest of a lead record is for building campaigns.
 *
 * Only Meeting Details can supply them today — Data Building and the Verified Database
 * carry email, title and company but no phone number at all, across every client. Rather
 * than offer three sources and let two open onto nothing, the unusable ones are shown
 * disabled with the reason, because a missing option reads as a bug and a stated one does
 * not.
 */
/**
 * Pull contacts out of the client data we already hold.
 *
 * On a client's own page the client is not a choice — it is the whole context — so it
 * arrives fixed and the picker is not offered. Choosing "Creatium" again from a list of
 * twenty-eight, while sitting on Creatium's page, is a question with one answer.
 */
function ImportContacts({ actorEmail, onImport, onClose, fixedClient }: { actorEmail: string; onImport: (rows: ImportRow[]) => void; onClose: () => void; fixedClient?: string }) {
  const [sources, setSources] = useState<ImportSource[]>([]);
  const [source, setSource] = useState("meetings");
  const [client, setClient] = useState(fixedClient || "");
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  useEffect(() => {
    fetch(`/api/dialer/importable?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setSources(j.sources || []))
      .catch(() => undefined);
  }, [actorEmail]);

  useEffect(() => {
    setLoading(true);
    const qs = new URLSearchParams({ source, actor: actorEmail });
    if (client) qs.set("client", client);
    fetch(`/api/dialer/importable?${qs}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { setRows(j.rows || []); setPicked(new Set()); })
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [source, client, actorEmail]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.name, r.number, r.role, r.company, r.source].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [rows, search]);

  const active = sources.find((s) => s.key === source);
  const allShown = visible.length > 0 && visible.every((r) => picked.has(r.number));

  return (
    <>
      <div className="fixed inset-0 z-[75] bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[75] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(900px,94vw)] h-[min(640px,88vh)] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15.5px] font-bold text-slate-900">Import contacts</h3>
            <p className="text-[12px] text-slate-500 mt-0.5">Name, number, role and company — the four things worth having on screen mid-call.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>

        <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2 flex-wrap">
          {sources.map((sc) => (
            <button
              key={sc.key}
              onClick={() => sc.available && (setSource(sc.key), setClient(""))}
              disabled={!sc.available}
              title={sc.note}
              className={`px-3 py-1.5 text-[12.5px] font-semibold rounded-lg border transition-colors ${
                !sc.available ? "text-slate-300 border-slate-200 cursor-not-allowed"
                  : source === sc.key ? "bg-[#6800FF] text-white border-[#6800FF]"
                  : "text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {sc.label}
            </button>
          ))}
          {/* Not offered when the client is already the context — see ImportContacts.
              Once they have stepped to another label it comes back, so they can step back. */}
          {(!fixedClient || client !== fixedClient) && active && active.clients.length > 0 && (
            <select
              value={client}
              onChange={(e) => setClient(e.target.value)}
              className="ml-1 px-2.5 py-1.5 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20"
            >
              <option value="">All clients</option>
              {/* A label stepped to from the empty state may not be a project name, so it
                  is added rather than silently reverting the picker to "All clients". */}
              {client && !active.clients.includes(client) && <option value={client}>{client}</option>}
              {active.clients.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          <div className="relative ml-auto">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, company, role…"
              className="pl-8 pr-3 py-1.5 w-60 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
          </div>
        </div>

        {active && !active.available && (
          <p className="px-5 py-3 text-[12.5px] text-amber-800 bg-amber-50 border-b border-amber-200">{active.note}</p>
        )}

        <div className="flex-1 overflow-auto">
          {loading ? <PageLoader /> : visible.length === 0 ? (
            <EmptyImport active={active} client={client} onPickLabel={(name) => setClient(name)} />
          ) : (
            <table className="w-full text-[12.5px]">
              <thead className="bg-slate-50 text-slate-500 sticky top-0">
                <tr>
                  <th className="px-3 py-2 w-8">
                    <input
                      type="checkbox"
                      checked={allShown}
                      onChange={() => setPicked((prev) => {
                        const next = new Set(prev);
                        if (allShown) visible.forEach((r) => next.delete(r.number));
                        else visible.forEach((r) => next.add(r.number));
                        return next;
                      })}
                      className="w-3.5 h-3.5 cursor-pointer accent-[#6800FF]"
                    />
                  </th>
                  <Th>Name</Th><Th>Number</Th><Th>Role</Th><Th>Company</Th><Th>Client</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((r) => (
                  <tr key={r.number} className="hover:bg-slate-50 cursor-pointer" onClick={() => setPicked((prev) => {
                    const next = new Set(prev);
                    if (next.has(r.number)) next.delete(r.number); else next.add(r.number);
                    return next;
                  })}>
                    <td className="px-3 py-2">
                      <input type="checkbox" readOnly checked={picked.has(r.number)} className="w-3.5 h-3.5 cursor-pointer accent-[#6800FF]" />
                    </td>
                    <td className="px-3 py-2 font-semibold text-slate-900">{r.name || "—"}</td>
                    <td className="px-3 py-2 text-slate-600 font-mono text-[11.5px]">{r.number}</td>
                    <td className="px-3 py-2 text-slate-600">{r.role || "—"}</td>
                    <td className="px-3 py-2 text-slate-600">{r.company || "—"}</td>
                    <td className="px-3 py-2 text-slate-500">{r.source || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-100 flex items-center gap-3">
          <span className="text-[12.5px] text-slate-500">
            <span className="font-semibold text-slate-800">{picked.size.toLocaleString()}</span> selected
            {rows.length > 0 && <span className="text-slate-400"> · {visible.length.toLocaleString()} shown</span>}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button onClick={onClose} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">Cancel</button>
            <button
              onClick={() => onImport(rows.filter((r) => picked.has(r.number)))}
              disabled={picked.size === 0}
              className="px-4 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-40"
            >
              Add {picked.size > 0 ? picked.size.toLocaleString() : ""} contact{picked.size === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ── Autodial ─────────────────────────────────────────────────────────────────

type Session = {
  sessionId: string; title: string; userEmail: string; virtualNumber: string; status: string;
  gapSeconds: number; total: number; dialled: number; answered: number; failed: number;
  startedAt: string | null; finishedAt: string | null; lastError: string;
};

const SESSION_TONE: Record<string, string> = {
  running: "bg-emerald-50 text-emerald-700 border-emerald-200",
  paused: "bg-amber-50 text-amber-700 border-amber-200",
  completed: "bg-slate-100 text-slate-600 border-slate-200",
  stopped: "bg-rose-50 text-rose-700 border-rose-200",
};

/**
 * Autodial sessions.
 *
 * The calling platform has no autodial API — it places single calls and keeps a log, and
 * expects the loop to live with whoever is driving it. So a session here is our own: the
 * list, the pacing, and where the engine got to. It runs on the worker, so closing this
 * page does not stop the calls.
 */
function AutodialTab({ actorEmail, scopeQs, canCall, client }: { actorEmail: string; scopeQs: string; canCall: boolean; client?: string }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/dialer/autodial?actor=${encodeURIComponent(actorEmail)}${scopeQs}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) setError(j.error || "Couldn't load sessions");
      else { setSessions(j.sessions || []); setError(""); }
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  // A running session moves on its own, so the page has to keep up with it.
  useEffect(() => {
    if (!sessions.some((s) => s.status === "running")) return;
    const t = setInterval(() => { void load(); }, 5000);
    return () => clearInterval(t);
  }, [sessions, load]);

  async function act(sessionId: string, action: string) {
    setBusy(sessionId);
    try {
      const r = await fetch("/api/dialer/autodial", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, action }),
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); setError(j.error || "That didn't work"); }
      await load();
    } catch { setError("Network error"); } finally { setBusy(""); }
  }

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button onClick={() => setCreating(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg">
          <Plus size={12} /> New autodial
        </button>
        <button onClick={() => void load()} className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {error && <ErrorNote text={error} />}

      {sessions.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl">
          <Empty text="No autodial sessions yet. Create one to dial a list of contacts back to back." />
        </div>
      ) : (
        <div className="space-y-2.5">
          {sessions.map((s) => {
            const pct = s.total ? Math.round((s.dialled / s.total) * 100) : 0;
            return (
              <div key={s.sessionId} className="bg-white border border-slate-200 rounded-xl px-4 py-3.5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-[14px] font-bold text-slate-900 truncate">{s.title}</p>
                      <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${SESSION_TONE[s.status] || SESSION_TONE.completed}`}>{s.status}</span>
                    </div>
                    <p className="text-[11.5px] text-slate-500 mt-0.5">
                      {s.userEmail} · one call every {s.gapSeconds}s
                      {s.startedAt ? ` · started ${when(s.startedAt)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {s.status === "running" ? (
                      <button onClick={() => void act(s.sessionId, "pause")} disabled={busy === s.sessionId} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-amber-700 bg-white border border-amber-300 hover:bg-amber-50 rounded-lg disabled:opacity-50">
                        <Pause size={12} /> Pause
                      </button>
                    ) : (s.status === "paused") ? (
                      <button onClick={() => void act(s.sessionId, "start")} disabled={busy === s.sessionId} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50">
                        <Play size={12} /> Start
                      </button>
                    ) : null}
                    {(s.status === "running" || s.status === "paused") && (
                      <button onClick={() => void act(s.sessionId, "stop")} disabled={busy === s.sessionId} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-rose-600 bg-white border border-rose-200 hover:bg-rose-50 rounded-lg disabled:opacity-50">
                        <Square size={11} /> Stop
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-3 flex-wrap text-[11.5px] text-slate-500">
                  <span className="font-semibold text-slate-700 tabular-nums">{s.dialled} / {s.total} dialled</span>
                  <span className="text-emerald-700 tabular-nums">{s.answered} answered</span>
                  {s.failed > 0 && <span className="text-rose-600 tabular-nums">{s.failed} failed</span>}
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                </div>
                {s.lastError && <p className="mt-2 text-[11.5px] text-rose-600 inline-flex items-center gap-1"><AlertTriangle size={11} /> {s.lastError}</p>}
              </div>
            );
          })}
        </div>
      )}

      {creating && <NewAutodialModal actorEmail={actorEmail} client={client} onClose={() => setCreating(false)} onDone={() => { setCreating(false); void load(); }} />}
    </div>
  );
}

function NewAutodialModal({ actorEmail, onClose, onDone, client }: { actorEmail: string; onClose: () => void; onDone: () => void; client?: string }) {
  const [title, setTitle] = useState("");
  const [gap, setGap] = useState(20);
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  // Imported contacts stay separate from pasted ones: they arrive carrying a role, a
  // company and a client, and flattening them into text would throw all of that away.
  const [imported, setImported] = useState<ImportRow[]>([]);

  const pasted = useMemo(() => raw.split(/\r?\n/).map((line) => {
    const [name, number] = line.includes(",") ? line.split(",") : ["", line];
    const n = String(number || "").replace(/[^\d+]/g, "").trim();
    if (n.replace(/[^\d]/g, "").length < 8) return null;
    return { name: String(name || "").trim(), number: n, role: "", company: "", client: "" };
  }).filter(Boolean) as Array<{ name: string; number: string; role: string; company: string; client: string }>, [raw]);

  const contacts = useMemo(() => {
    const seen = new Set<string>();
    // The same person can arrive from both routes; dialling them twice in one session is
    // how a number gets itself blocked.
    return [
      ...imported.map((r) => ({ name: r.name, number: r.number, role: r.role, company: r.company, client: r.source })),
      ...pasted,
    ].filter((c) => {
      const key = c.number.replace(/\D/g, "").slice(-10);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [imported, pasted]);

  async function save() {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/dialer/autodial", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, gapSeconds: gap, contacts, actor: actorEmail }),
      });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't create the session"); return; }
      onDone();
    } catch { setError("Network error"); } finally { setBusy(false); }
  }

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-sm" onClick={() => !busy && onClose()} />
      <div className="fixed z-[70] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(560px,92vw)] bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-3">
        <h3 className="text-[15.5px] font-bold text-slate-900">New autodial</h3>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What is this run for?" className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
        <div className="flex items-center gap-2">
          <label className="text-[12.5px] text-slate-600">Gap between calls</label>
          <input type="number" min={5} max={600} value={gap} onChange={(e) => setGap(Number(e.target.value) || 20)} className="w-20 px-2 py-1.5 text-[13px] border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
          <span className="text-[12.5px] text-slate-500">seconds</span>
        </div>
        <button
          onClick={() => setImporting(true)}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-[13px] font-semibold text-[#6800FF] bg-[#F0E6FF] border border-[#6800FF]/30 hover:bg-[#E3D3FF] rounded-lg"
        >
          <ListChecks size={14} /> Import from your data
        </button>

        {imported.length > 0 && (
          <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 max-h-40 overflow-auto">
            {imported.slice(0, 50).map((r) => (
              <div key={r.number} className="px-3 py-1.5 flex items-center gap-2 text-[12px]">
                <span className="font-semibold text-slate-800 truncate">{r.name || r.number}</span>
                {r.role && <span className="text-slate-400 truncate">· {r.role}</span>}
                {r.company && <span className="text-slate-400 truncate">· {r.company}</span>}
                <button onClick={() => setImported((prev) => prev.filter((x) => x.number !== r.number))}
                  className="ml-auto p-1 rounded text-slate-300 hover:text-rose-600" title="Remove"><X size={12} /></button>
              </div>
            ))}
            {imported.length > 50 && <p className="px-3 py-1.5 text-[11.5px] text-slate-400">and {imported.length - 50} more</p>}
          </div>
        )}

        <textarea
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          rows={5}
          placeholder={"Or paste — Name, +919876543210\nOne per line."}
          className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg font-mono resize-y focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20"
        />
        <p className="text-[11.5px] text-slate-500">{contacts.length.toLocaleString()} contact{contacts.length === 1 ? "" : "s"} ready. Up to 500 per session.</p>
        <p className="text-[11.5px] text-slate-500">
          Your own phone rings first on each call, then we connect you to the contact. The session is created paused — it dials only once you press Start.
        </p>
        {error && <ErrorNote text={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} disabled={busy} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">Cancel</button>
          <button onClick={() => void save()} disabled={busy || contacts.length === 0} className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-40">
            {busy && <Loader2 size={13} className="animate-spin" />} Create
          </button>
        </div>
      </div>
      {importing && (
        <ImportContacts
          actorEmail={actorEmail}
          fixedClient={client}
          onClose={() => setImporting(false)}
          onImport={(rows) => {
            setImported((prev) => {
              const seen = new Set(prev.map((x) => x.number));
              return [...prev, ...rows.filter((r) => !seen.has(r.number))];
            });
            setImporting(false);
          }}
        />
      )}
    </>
  );
}

// ── Contact lists ────────────────────────────────────────────────────────────

function ContactListsTab({ actorEmail, client }: { actorEmail: string; client?: string }) {
  const [lists, setLists] = useState<ContactList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const r = await fetch(`/api/dialer/contact-lists?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load contact lists"); setLists([]); }
      else setLists(j.lists || []);
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button onClick={() => setCreating(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg">
          <Plus size={12} /> New list
        </button>
        <button onClick={() => void load()} className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {error && <ErrorNote text={error} />}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? <PageLoader /> : lists.length === 0 ? <Empty text="No contact lists yet." /> : (
          <table className="w-full text-[12.5px]">
            <thead className="bg-slate-50 text-slate-500">
              <tr><Th>List</Th><Th right>Contacts</Th><Th right>Assigned</Th><Th>Created</Th><Th /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lists.map((l) => (
                <tr key={l.list_id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-semibold text-slate-900">{l.title}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{(l.total_contacts || 0).toLocaleString()}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{(l.assigned_contacts || 0).toLocaleString()}</td>
                  <td className="px-3 py-2 text-slate-500">{when(l.created_at)}</td>
                  <td className="px-3 py-2 text-right">
                    <DeleteList listId={l.list_id} title={l.title} actorEmail={actorEmail} onDone={load} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {creating && <NewListModal actorEmail={actorEmail} client={client} onClose={() => setCreating(false)} onDone={() => { setCreating(false); void load(); }} />}
    </div>
  );
}

function DeleteList({ listId, title, actorEmail, onDone }: { listId: string; title: string; actorEmail: string; onDone: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!confirming) {
    return <button onClick={() => setConfirming(true)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" title={`Delete ${title}`}><Trash2 size={13} /></button>;
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await fetch(`/api/dialer/contact-lists?listId=${encodeURIComponent(listId)}&actor=${encodeURIComponent(actorEmail)}`, { method: "DELETE" }).catch(() => undefined);
          setBusy(false); setConfirming(false); onDone();
        }}
        className="px-2 py-1 text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-50"
      >
        {busy ? <Loader2 size={11} className="animate-spin" /> : "Delete"}
      </button>
      <button onClick={() => setConfirming(false)} className="px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">Cancel</button>
    </span>
  );
}

/**
 * Contacts are pasted rather than typed one by one — a calling list comes out of a sheet,
 * and re-keying a hundred numbers into a form is not a thing anyone would do twice.
 */
function NewListModal({ actorEmail, onClose, onDone, client }: { actorEmail: string; onClose: () => void; onDone: () => void; client?: string }) {
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState(actorEmail);
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  // Same as autodial: imported rows carry a role and a company, and flattening them into
  // text would lose both — the platform has somewhere to put them.
  const [imported, setImported] = useState<ImportRow[]>([]);

  const pasted = useMemo(() => raw.split(/\r?\n/).map((line) => {
    const [name, number] = line.includes(",") ? line.split(",") : ["", line];
    const n = String(number || "").replace(/[^\d+]/g, "").trim();
    if (!n) return null;
    return { name: String(name || "").trim(), number: n, role: "", company: "" };
  }).filter(Boolean) as Array<{ name: string; number: string; role: string; company: string }>, [raw]);

  const contacts = useMemo(() => {
    const seen = new Set<string>();
    return [
      ...imported.map((r) => ({ name: r.name, number: r.number, role: r.role, company: r.company })),
      ...pasted,
    ].filter((c) => {
      const key = c.number.replace(/\D/g, "").slice(-10);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [imported, pasted]);

  async function save() {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/dialer/contact-lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, title, user: owner, contacts }),
      });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't create the list"); return; }
      onDone();
    } catch { setError("Network error"); } finally { setBusy(false); }
  }

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-sm" onClick={() => !busy && onClose()} />
      <div className="fixed z-[70] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(560px,92vw)] bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-3">
        <h3 className="text-[15.5px] font-bold text-slate-900">New contact list</h3>
        <div className="space-y-2">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="List name" className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
          <input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Owner email" className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
        <button
          onClick={() => setImporting(true)}
          className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-[13px] font-semibold text-[#6800FF] bg-[#F0E6FF] border border-[#6800FF]/30 hover:bg-[#E3D3FF] rounded-lg"
        >
          <ListChecks size={14} /> Import from your data
        </button>

        {imported.length > 0 && (
          <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 max-h-40 overflow-auto">
            {imported.slice(0, 50).map((r) => (
              <div key={r.number} className="px-3 py-1.5 flex items-center gap-2 text-[12px]">
                <span className="font-semibold text-slate-800 truncate">{r.name || r.number}</span>
                {r.role && <span className="text-slate-400 truncate">· {r.role}</span>}
                {r.company && <span className="text-slate-400 truncate">· {r.company}</span>}
                <button onClick={() => setImported((prev) => prev.filter((x) => x.number !== r.number))}
                  className="ml-auto p-1 rounded text-slate-300 hover:text-rose-600" title="Remove"><X size={12} /></button>
              </div>
            ))}
            {imported.length > 50 && <p className="px-3 py-1.5 text-[11.5px] text-slate-400">and {imported.length - 50} more</p>}
          </div>
        )}

          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            rows={8}
            placeholder={"One contact per line — Name, +919876543210\nOr just the number."}
            className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg font-mono resize-y focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20"
          />
          <p className="text-[11.5px] text-slate-500">{contacts.length.toLocaleString()} contact{contacts.length === 1 ? "" : "s"} recognised.</p>
        </div>
        {error && <ErrorNote text={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} disabled={busy} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">Cancel</button>
          <button onClick={() => void save()} disabled={busy || !title.trim() || contacts.length === 0} className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] rounded-lg disabled:opacity-40">
            {busy && <Loader2 size={13} className="animate-spin" />} Create list
          </button>
        </div>
      </div>
      {importing && (
        <ImportContacts
          actorEmail={actorEmail}
          fixedClient={client}
          onClose={() => setImporting(false)}
          onImport={(rows) => {
            setImported((prev) => {
              const seen = new Set(prev.map((x) => x.number));
              return [...prev, ...rows.filter((r) => !seen.has(r.number))];
            });
            setImporting(false);
          }}
        />
      )}
    </>
  );
}

// ── Users ────────────────────────────────────────────────────────────────────

type DialerUserRow = DialerUser & { name: string; team: string; user_id: string; licenses?: unknown[]; roles?: unknown[] };
type NumberRow = { name: string; number: string; country_code: string; virtual_number_id: string };

/**
 * Who can make calls, and what they call from.
 *
 * Assignment writes straight through to the calling platform. A number that existed only
 * in our database would be a promise the phone network never heard about, so there is
 * nothing stored here — this screen is a view of their account with controls on it.
 */
const SEAT_COLORS = ["#C94C1E", "#0ea5e9", "#10b981", "#f59e0b", "#8b5cf6", "#ec4899", "#14b8a6"];
/** Stable colour per person, so a face-less list is still scannable. */
function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return SEAT_COLORS[h % SEAT_COLORS.length];
}

function UsersTab({ actorEmail }: { actorEmail: string }) {
  const [users, setUsers] = useState<DialerUserRow[]>([]);
  const [numbers, setNumbers] = useState<NumberRow[]>([]);
  const [team, setTeam] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [search, setSearch] = useState("");
  const [assigning, setAssigning] = useState<DialerUserRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/dialer/users?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load users"); return; }
      setUsers(j.users || []); setNumbers(j.numbers || []); setTeam(j.team || ""); setError("");
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [actorEmail]);
  useEffect(() => { void load(); }, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => [u.name, u.email, u.phone].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [users, search]);

  const licensed = users.filter((u) => (u.licenses || []).length > 0).length;

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-3">
      {error && <ErrorNote text={error} />}
      {flash && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[12.5px] font-semibold text-emerald-800">{flash}</div>}

      <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 px-4 py-3 flex items-center gap-6 flex-wrap">
        <span className="text-[13px] text-slate-700"><b>{users.length}</b> calling {users.length === 1 ? "seat" : "seats"} <span className="text-slate-500">({licensed} licensed)</span></span>
        <span className="text-[13px] text-slate-700"><b>{numbers.length}</b> virtual {numbers.length === 1 ? "number" : "numbers"}</span>
        {team && <span className="text-[13px] text-slate-500">Team · {team}</span>}
        <button onClick={() => void load()} className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200">
          <div className="relative inline-block">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, number…"
              className="pl-8 pr-3 py-1.5 w-72 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20" />
          </div>
        </div>

        {visible.length === 0 ? <Empty text="No calling users on the account." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px] whitespace-nowrap">
              <thead className="bg-slate-50 text-slate-500">
                <tr><Th>User</Th><Th>Status</Th><Th>Team</Th><Th>Phone</Th><Th>Virtual numbers</Th><Th>Browser calling</Th><Th /></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((u) => {
                  const assigned = u.virtual_numbers || [];
                  return (
                    <tr key={u.email} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <span className="w-8 h-8 rounded-full grid place-items-center text-[12px] font-bold text-white shrink-0" style={{ background: avatarColor(u.email) }}>
                            {(u.name || u.email || "?").charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">{u.name}</p>
                            <p className="text-[11.5px] text-slate-400 truncate">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`text-[10.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${u.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                          {u.is_active ? "Active" : (u.status || "Inactive")}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{u.team || "—"}</td>
                      <td className="px-3 py-2.5 text-slate-600 font-mono text-[11.5px]">{u.phone || "—"}</td>
                      <td className="px-3 py-2.5">
                        {assigned.length === 0 ? <span className="text-slate-400">none</span> : (
                          <span className="inline-flex flex-wrap gap-1">
                            {assigned.map((n, i) => (
                              <span key={i} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px]">
                                {String(n.country_code || "")}{String(n.number || "")}
                              </span>
                            ))}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <BrowserCallingToggle user={u} actorEmail={actorEmail} onDone={(m) => { setFlash(m); void load(); window.setTimeout(() => setFlash(""), 4000); }} onError={setError} />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button onClick={() => setAssigning(u)} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-semibold text-[#C94C1E] bg-white border border-[#C94C1E]/30 hover:bg-[#FEF3EE] rounded-lg">
                          <Hash size={12} /> Assign number
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <SeatAccess actorEmail={actorEmail} onError={setError} onDone={(m) => { setFlash(m); window.setTimeout(() => setFlash(""), 4000); }} />

      <ViewAccess actorEmail={actorEmail} onError={setError} onDone={(m) => { setFlash(m); window.setTimeout(() => setFlash(""), 4000); }} />

      {assigning && (
        <AssignNumbers
          user={assigning}
          numbers={numbers}
          actorEmail={actorEmail}
          onClose={() => setAssigning(null)}
          onDone={(m) => { setAssigning(null); setFlash(m); void load(); window.setTimeout(() => setFlash(""), 4000); }}
        />
      )}
    </div>
  );
}

type ViewMember = { email: string; name: string; role: string; accountWide: boolean };

/**
 * Who may look at whose calling.
 *
 * Deliberately separate from Seat access above. That decides which line somebody works —
 * it replaces what they had. This only lets one person read another's calls and figures,
 * it stacks on top of their own line, and it never lets them dial from it.
 *
 * Admins are listed but not adjustable: they see the whole account already, so a grant
 * would change nothing.
 */
function ViewAccess({ actorEmail, onDone, onError }: { actorEmail: string; onDone: (m: string) => void; onError: (e: string) => void }) {
  const [members, setMembers] = useState<ViewMember[]>([]);
  const [grants, setGrants] = useState<Array<{ viewer: string; subject: string }>>([]);
  const [manageable, setManageable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [viewer, setViewer] = useState("");
  const [saving, setSaving] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/dialer/view-access?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) return;
      setManageable(!!j.manageable); setMembers(j.members || []); setGrants(j.grants || []);
    } catch { /* additive panel; a failure here should not break the tab */ } finally { setLoading(false); }
  }, [actorEmail]);
  useEffect(() => { void load(); }, [load]);

  const allowed = useMemo(
    () => new Set(grants.filter((g) => g.viewer === viewer).map((g) => g.subject)),
    [grants, viewer],
  );

  async function toggle(subject: string, allow: boolean) {
    setSaving(subject);
    setGrants((prev) => allow
      ? [...prev, { viewer, subject }]
      : prev.filter((g) => !(g.viewer === viewer && g.subject === subject)));
    try {
      const r = await fetch("/api/dialer/view-access", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, viewer, subject, allow }),
      });
      const j = await r.json();
      if (!r.ok) { onError(j.error || "Couldn't change that"); void load(); return; }
      const who = members.find((m) => m.email === viewer)?.name || viewer;
      const whose = members.find((m) => m.email === subject)?.name || subject;
      onDone(allow ? `${who} can now see ${whose}'s calls` : `${who} can no longer see ${whose}'s calls`);
    } catch { onError("Network error"); void load(); } finally { setSaving(""); }
  }

  if (loading || !manageable) return null;
  const chosen = members.find((m) => m.email === viewer);
  const others = members.filter((m) => m.email !== viewer);

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-3 flex-wrap">
        <div>
          <p className="text-[13px] font-bold text-slate-900">Who can see whose calls</p>
          <p className="text-[11.5px] text-slate-500">Read-only, and on top of their own line — it does not move anybody off the number they work.</p>
        </div>
        <select
          value={viewer}
          onChange={(e) => setViewer(e.target.value)}
          className="ml-auto px-2.5 py-1.5 text-[12.5px] border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20">
          <option value="">Pick a person…</option>
          {members.map((m) => <option key={m.email} value={m.email}>{m.name}</option>)}
        </select>
      </div>

      {!viewer ? (
        <Empty text="Pick somebody to choose whose calls they may look at." />
      ) : chosen?.accountWide ? (
        <div className="px-4 py-6 text-center text-[12.5px] text-slate-500">
          {chosen.name} is an admin and already sees the whole account.
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto">
          {others.map((m) => {
            const on = allowed.has(m.email);
            return (
              <li key={m.email} className="px-4 py-2.5 flex items-center gap-3">
                <span className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-bold text-white shrink-0" style={{ background: avatarColor(m.email) }}>
                  {(m.name || m.email).charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="text-[12.5px] font-semibold text-slate-900 truncate">{m.name}</p>
                  <p className="text-[11px] text-slate-400 truncate">{m.email}</p>
                </div>
                <button
                  onClick={() => void toggle(m.email, !on)}
                  disabled={saving === m.email}
                  className={`ml-auto inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-semibold rounded-lg border transition-colors disabled:opacity-50 ${
                    on ? "text-[#6800FF] bg-[#F0E6FF] border-[#6800FF]/30" : "text-slate-500 bg-white border-slate-200 hover:bg-slate-50"
                  }`}>
                  {saving === m.email ? <Loader2 size={11} className="animate-spin" /> : <Eye size={11} />}
                  {on ? "Can see" : "Cannot see"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

type SeatOption = { email: string; name: string; numbers: string[] };
type LineOption = { numberId: string; number: string; label: string; seatEmail: string; seatName: string };
type SeatMember = { email: string; name: string; role: string; accountWide: boolean; hasSeat: boolean; viewsSeat: string; canCall: boolean; numberId: string; number: string };

/**
 * Who looks at whose seat.
 *
 * The account has three calling seats and the portal has far more members than that, so
 * most of them open the Dialer to nothing — correctly, and uselessly. Pointing somebody at
 * a seat gives them that seat's calls, number and dashboard and nothing besides.
 *
 * Superadmins and admins are listed but not adjustable: they already see the whole
 * account, so a grant would change nothing and a control that does nothing is a lie.
 */
function SeatAccess({ actorEmail, onDone, onError }: { actorEmail: string; onDone: (m: string) => void; onError: (e: string) => void }) {
  const [seats, setSeats] = useState<SeatOption[]>([]);
  const [lines, setLines] = useState<LineOption[]>([]);
  const [members, setMembers] = useState<SeatMember[]>([]);
  const [manageable, setManageable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/dialer/seat-access?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) return;
      setManageable(!!j.manageable); setSeats(j.seats || []); setLines(j.lines || []); setMembers(j.members || []);
    } catch { /* the panel is additive; a failure here shouldn't break the tab */ } finally { setLoading(false); }
  }, [actorEmail]);
  useEffect(() => { void load(); }, [load]);

  async function set(member: SeatMember, numberId: string) {
    const line = lines.find((l) => l.numberId === numberId);
    setSaving(member.email);
    // Move it in the table first: the select has already changed under the cursor, and
    // snapping back for the length of a round trip reads as the click not registering.
    setMembers((prev) => prev.map((m) => (
      m.email === member.email
        ? { ...m, viewsSeat: line?.seatEmail || "", numberId, number: line?.number || "", canCall: false }
        : m
    )));
    try {
      const r = await fetch("/api/dialer/seat-access", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, email: member.email, seatEmail: line?.seatEmail || "", numberId }),
      });
      const j = await r.json();
      if (!r.ok) { onError(j.error || "Couldn't change that"); void load(); return; }
      onDone(line ? `${member.name} is on ${line.number}` : `${member.name} is back to their own line`);
      void load();
    } catch { onError("Network error"); void load(); } finally { setSaving(""); }
  }

  /** Reading a colleague's seat and sharing it to call from are separate permissions. */
  async function setCanCall(member: SeatMember, canCall: boolean) {
    setSaving(member.email);
    setMembers((prev) => prev.map((m) => (m.email === member.email ? { ...m, canCall } : m)));
    try {
      const r = await fetch("/api/dialer/seat-access", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, email: member.email, canCall }),
      });
      const j = await r.json();
      if (!r.ok) { onError(j.error || "Couldn't change that"); void load(); return; }
      onDone(canCall
        ? `${member.name} can now call from ${member.number || "that line"}`
        : `${member.name} can only see ${member.number || "that line"} now`);
    } catch { onError("Network error"); void load(); } finally { setSaving(""); }
  }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => `${m.name} ${m.email}`.toLowerCase().includes(q));
  }, [members, search]);

  /** The other people on the same line — who this person shares calls with. */
  function sharers(m: SeatMember): string[] {
    if (!m.numberId) return [];
    return members.filter((o) => o.email !== m.email && o.numberId === m.numberId).map((o) => o.name);
  }

  if (loading || !manageable) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-3 flex-wrap">
        <div>
          <p className="text-[13px] font-bold text-slate-900">Seat access</p>
          <p className="text-[11.5px] text-slate-500">Put a member on a line. They see that line&apos;s calls and nothing else; give the same line to two people and they share it — either can answer, and whoever reaches it first has it.</p>
        </div>
        <div className="relative ml-auto">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search members…"
            className="pl-8 pr-3 py-1.5 w-64 text-[12.5px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20" />
        </div>
      </div>

      {visible.length === 0 ? <Empty text="No members." /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] whitespace-nowrap">
            <thead className="bg-slate-50 text-slate-500">
              <tr><Th>Member</Th><Th>Role</Th><Th>Line</Th><Th>Can call from it</Th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((m) => (
                <tr key={m.email} className="hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-bold text-white shrink-0" style={{ background: avatarColor(m.email) }}>
                        {(m.name || m.email).charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{m.name}</p>
                        <p className="text-[11px] text-slate-400 truncate">{m.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-slate-600 capitalize">{m.role || "—"}</td>
                  <td className="px-3 py-2">
                    {m.accountWide && !m.numberId ? (
                      <span className="inline-flex items-center gap-2">
                        <span className="text-slate-400">Everything (admin)</span>
                        <select
                          value=""
                          disabled={saving === m.email}
                          onChange={(e) => void set(m, e.target.value)}
                          title="An admin sees everything; this only sets which line they call out on."
                          className="px-2 py-1 text-[12px] border border-slate-200 rounded-lg bg-white text-slate-500 focus:outline-none disabled:opacity-50">
                          <option value="">Calls from: seat default</option>
                          {lines.map((l) => (
                            <option key={l.numberId} value={l.numberId}>{l.number}{l.label ? ` · ${l.label}` : ""}</option>
                          ))}
                        </select>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <select
                          value={m.numberId}
                          disabled={saving === m.email}
                          onChange={(e) => void set(m, e.target.value)}
                          className="px-2 py-1 text-[12px] border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 disabled:opacity-50">
                          <option value="">{m.accountWide ? "Calls from: seat default" : m.hasSeat ? "Their own line" : "No line"}</option>
                          {lines.map((l) => (
                            <option key={l.numberId} value={l.numberId}>{l.number}{l.label ? ` · ${l.label}` : ""}</option>
                          ))}
                        </select>
                        {/* Sharing is the normal case here, so who else is on the line is
                            part of the answer rather than something to go looking for. */}
                        {sharers(m).length > 0 && (
                          <span className="text-[11px] text-slate-400 truncate" title={sharers(m).join(", ")}>with {sharers(m).join(", ")}</span>
                        )}
                        {saving === m.email && <Loader2 size={12} className="animate-spin text-slate-400" />}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {m.accountWide || !m.numberId ? (
                      <span className="text-slate-300">—</span>
                    ) : (
                      <button
                        onClick={() => void setCanCall(m, !m.canCall)}
                        disabled={saving === m.email}
                        title={m.canCall
                          ? "Their calls go out on that seat's number"
                          : "Read only — they can see the calls but not make them"}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11.5px] font-semibold rounded-lg border transition-colors disabled:opacity-50 ${
                          m.canCall ? "text-sky-700 bg-sky-50 border-sky-200" : "text-slate-500 bg-white border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <PhoneCall size={11} /> {m.canCall ? "Shared" : "Read only"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Browser calling is a per-user licence on the platform, so it toggles through to them. */
function BrowserCallingToggle({ user, actorEmail, onDone, onError }: { user: DialerUserRow; actorEmail: string; onDone: (m: string) => void; onError: (e: string) => void }) {
  const [busy, setBusy] = useState(false);
  const on = (user.licenses || []).some((l) => /browser/i.test(String((l as { name?: string })?.name ?? l)));

  async function toggle() {
    setBusy(true);
    try {
      const r = await fetch("/api/dialer/users", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, action: "user", email: user.email, browser_calls: !on }),
      });
      const j = await r.json();
      if (!r.ok) { onError(j.error || "Couldn't change that"); return; }
      onDone(`Browser calling ${!on ? "enabled" : "disabled"} for ${user.name}`);
    } catch { onError("Network error"); } finally { setBusy(false); }
  }

  return (
    <button onClick={() => void toggle()} disabled={busy}
      className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11.5px] font-semibold rounded-lg border transition-colors disabled:opacity-50 ${
        on ? "text-emerald-700 bg-emerald-50 border-emerald-200" : "text-slate-500 bg-white border-slate-200 hover:bg-slate-50"
      }`}>
      {busy ? <Loader2 size={11} className="animate-spin" /> : <Headphones size={11} />} {on ? "On" : "Off"}
    </button>
  );
}

/**
 * The contact's name, as we know it — and as it can be corrected.
 *
 * The platform only reports a name if one was supplied when the call was placed, so
 * anything keyed into the dialpad or rung in arrives nameless and the column reads "—".
 * The pencil fixes that, and because the name is stored against the number it fixes every
 * other call from the same person at the same time.
 *
 * Enter saves, Escape abandons; emptying the box puts the platform's own name back rather
 * than leaving a blank behind.
 */
function ContactName({ call, editable, onSave }: { call: Call; editable: boolean; onSave: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(call.candidate_name || "");
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => { if (editing) box.current?.select(); }, [editing]);

  function open() { setDraft(call.candidate_name || ""); setEditing(true); }
  function commit() {
    setEditing(false);
    if (draft.trim() !== (call.candidate_name || "").trim()) onSave(draft);
  }

  if (editing) {
    return (
      <input
        ref={box}
        value={draft}
        autoFocus
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          if (e.key === "Escape") { e.preventDefault(); setEditing(false); }
        }}
        placeholder="Name this contact"
        className="w-40 px-1.5 py-0.5 text-[12.5px] font-semibold text-slate-900 border border-[#6800FF]/40 rounded-md focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20"
      />
    );
  }

  return (
    <span className="flex items-center gap-1 min-w-0">
      <span
        className={`font-semibold truncate ${call.candidate_name ? "text-slate-900" : "text-slate-400"}`}
        title={call.contactNamed ? "Named here" : undefined}
      >
        {call.candidate_name || "\u2014"}
      </span>
      {editable && (
        <button
          onClick={open}
          // Kept out of the way until the row is under the cursor: thirteen of these down
          // a column is noise, and the name is what you are usually reading, not editing.
          className="p-0.5 rounded text-slate-300 opacity-0 group-hover:opacity-100 hover:text-[#6800FF] hover:bg-[#6800FF]/10 transition-opacity shrink-0 focus:opacity-100"
          title="Rename this contact"
          aria-label="Rename this contact"
        >
          <Pencil size={11} />
        </button>
      )}
    </span>
  );
}

/**
 * Give a user numbers to call from.
 *
 * The boxes show what they have now, not an empty form. The first version always opened
 * blank with an Assign/Remove switch, so assigning a number and reopening looked as though
 * nothing had happened — the dialog knew the state and simply never showed it.
 *
 * Tick and untick to say how it should be, then save: the difference against what was
 * already there becomes the adds and the removes. Outbound and inbound stay separate
 * because they mean different things on the platform — what your calls show as, versus
 * which line rings you.
 */
function AssignNumbers({ user, numbers, actorEmail, onClose, onDone }: {
  user: DialerUserRow; numbers: NumberRow[]; actorEmail: string; onClose: () => void; onDone: (m: string) => void;
}) {
  // What the platform says they have. The user record does not distinguish direction, so
  // an existing assignment is shown on both sides and the diff sorts out the rest.
  const held = useMemo(() => {
    const ids = new Set<string>();
    for (const n of user.virtual_numbers || []) {
      const id = String((n as { virtual_number_id?: string }).virtual_number_id || "");
      if (id) ids.add(id);
      // Older records carry only the number, so fall back to matching on that.
      const num = String((n as { number?: string | number }).number || "");
      const match = numbers.find((x) => x.number === num || `${x.country_code}${x.number}` === num);
      if (match) ids.add(match.virtual_number_id);
    }
    return ids;
  }, [user, numbers]);

  const [outbound, setOutbound] = useState<Set<string>>(() => new Set(held));
  const [inbound, setInbound] = useState<Set<string>>(() => new Set(held));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const added = (set: Set<string>) => [...set].filter((id) => !held.has(id));
  const removed = (set: Set<string>) => [...held].filter((id) => !set.has(id));
  const dirty = added(outbound).length || removed(outbound).length || added(inbound).length || removed(inbound).length;

  async function save() {
    setBusy(true); setError("");
    try {
      const calls: Array<{ operation: "add" | "remove"; outbound: string[]; inbound: string[] }> = [];
      const addOut = added(outbound), addIn = added(inbound);
      const remOut = removed(outbound), remIn = removed(inbound);
      if (addOut.length || addIn.length) calls.push({ operation: "add", outbound: addOut, inbound: addIn });
      if (remOut.length || remIn.length) calls.push({ operation: "remove", outbound: remOut, inbound: remIn });

      for (const c of calls) {
        const r = await fetch("/api/dialer/users", {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ actor: actorEmail, action: "numbers", userId: user.user_id, ...c }),
        });
        const j = await r.json();
        if (!r.ok) { setError(j.error || "Couldn't save that"); return; }
      }
      onDone(`Numbers updated for ${user.name}`);
    } catch { setError("Network error"); } finally { setBusy(false); }
  }

  const toggle = (set: Set<string>, put: (s: Set<string>) => void, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    put(next);
  };

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-sm" onClick={() => !busy && onClose()} />
      <div className="fixed z-[70] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(560px,94vw)] bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4">
        <div>
          <h3 className="text-[15.5px] font-bold text-slate-900">Numbers for {user.name}</h3>
          <p className="text-[12px] text-slate-500 mt-0.5">{user.email}</p>
        </div>

        {numbers.length === 0 ? <Empty text="No virtual numbers on the account." /> : (
          <div className="grid grid-cols-2 gap-4">
            <NumberPicker title="Outbound" hint="What their calls show as" numbers={numbers} held={held} chosen={outbound} onToggle={(id) => toggle(outbound, setOutbound, id)} />
            <NumberPicker title="Inbound" hint="Which line rings them" numbers={numbers} held={held} chosen={inbound} onToggle={(id) => toggle(inbound, setInbound, id)} />
          </div>
        )}

        {error && <ErrorNote text={error} />}

        <div className="flex items-center gap-2">
          <span className="text-[11.5px] text-slate-400">
            {dirty ? "Unsaved changes" : "Showing what they have now"}
          </span>
          <div className="ml-auto flex gap-2">
            <button onClick={onClose} disabled={busy} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">Cancel</button>
            <button onClick={() => void save()} disabled={busy || !dirty}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-40">
              {busy && <Loader2 size={13} className="animate-spin" />} Save
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function NumberPicker({ title, hint, numbers, held, chosen, onToggle }: {
  title: string; hint: string; numbers: NumberRow[]; held: Set<string>; chosen: Set<string>; onToggle: (id: string) => void;
}) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{title}</p>
      <p className="text-[11px] text-slate-400 mb-1.5">{hint}</p>
      <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 max-h-48 overflow-auto">
        {numbers.map((n) => (
          <button key={n.virtual_number_id} onClick={() => onToggle(n.virtual_number_id)}
            className="w-full px-3 py-2 flex items-center gap-2 text-left hover:bg-slate-50">
            <input type="checkbox" readOnly checked={chosen.has(n.virtual_number_id)} className="w-3.5 h-3.5 accent-[#C94C1E]" />
            <span className="font-mono text-[12px] text-slate-800">{n.country_code}{n.number}</span>
            {n.name && <span className="text-[11px] text-slate-400 truncate">{n.name}</span>}
            {held.has(n.virtual_number_id) && <span className="ml-auto text-[10px] font-bold uppercase tracking-wider text-emerald-600">has</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Virtual numbers ──────────────────────────────────────────────────────────

function NumbersTab({ actorEmail }: { actorEmail: string }) {
  const [numbers, setNumbers] = useState<Num[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/dialer/numbers?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) setError(j.error || "Couldn't load numbers");
      else { setNumbers(j.numbers || []); setError(""); }
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [actorEmail]);
  useEffect(() => { void load(); }, [load]);

  const locations = useMemo(
    () => Array.from(new Set(numbers.map((n) => n.location || n.region || "").filter(Boolean))).sort(),
    [numbers],
  );
  const statuses = useMemo(
    () => Array.from(new Set(numbers.map((n) => n.status || "").filter(Boolean))).sort(),
    [numbers],
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return numbers.filter((n) => {
      if (location && (n.location || n.region || "") !== location) return false;
      if (status && (n.status || "") !== status) return false;
      if (!q) return true;
      return [n.name, `${n.country_code || ""}${n.number}`, n.location, n.region, ...(n.assignedTo || [])]
        .some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [numbers, search, location, status]);
  const pageRows = rows.slice((page - 1) * perPage, page * perPage);
  const filtersOn = !!location || !!status;

  function downloadCsv() {
    const head = ["Region", "Name", "Number", "Location", "Status", "Assigned to", "Added"];
    const body = rows.map((n) => [
      n.region || "", n.name || "", `${n.country_code || ""}${n.number}`,
      n.location || "", n.status || "", (n.assignedTo || []).join(" / "), when(n.created_at),
    ]);
    const csv = [head, ...body].map((line) => line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "virtual-numbers.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-3">
      {error && <ErrorNote text={error} />}

      <div className="flex items-center gap-2 flex-wrap">
        <Dropdown label="Location" value={location} onChange={(v) => { setLocation(v); setPage(1); }}
          options={locations.map((l) => ({ value: l, label: l }))} />
        <Dropdown label="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }}
          options={statuses.map((v) => ({ value: v, label: v }))} />
        {filtersOn && (
          <button onClick={() => { setLocation(""); setStatus(""); setPage(1); }} className="text-[12.5px] font-semibold text-emerald-600 hover:text-emerald-700 px-1">
            Clear all
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search"
              className="pl-8 pr-3 py-1.5 w-64 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6800FF]/20" />
          </div>
          <button onClick={() => void load()} title="Refresh"
            className="ml-auto p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50">
            <RefreshCw size={14} />
          </button>
          <button onClick={downloadCsv} disabled={rows.length === 0} title="Download as CSV"
            className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40">
            <Download size={14} />
          </button>
        </div>

        {rows.length === 0 ? <Empty text={numbers.length === 0 ? "No virtual numbers assigned to you." : "No numbers match those filters."} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px] whitespace-nowrap">
              <thead className="bg-slate-50 text-slate-500">
                <tr><Th>Region</Th><Th>Name</Th><Th>Number</Th><Th>Location</Th><Th>Status</Th><Th>Assigned to</Th><Th>Added</Th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageRows.map((n) => {
                  const people = n.assignedTo || [];
                  return (
                  <tr key={n.virtual_number_id || n.number} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 text-slate-600">{n.region || "—"}</td>
                    <td className="px-3 py-2.5 font-semibold text-[#6800FF]">{n.name || "—"}</td>
                    <td className="px-3 py-2.5 text-slate-800 font-mono">{n.country_code || ""} {n.number}</td>
                    <td className="px-3 py-2.5 text-slate-600">{n.location || "—"}</td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11.5px] font-semibold border ${
                        n.status === "Active" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-50 text-slate-500 border-slate-200"
                      }`}>{n.status || "—"}</span>
                    </td>
                    {/* The people put on this line. The platform counts seats here; a seat
                        is not a person, and two people can share one. */}
                    <td className="px-3 py-2.5">
                      {people.length === 0 ? <span className="text-slate-400">Nobody</span> : (
                        <span className="inline-flex flex-wrap gap-1">
                          {people.map((p) => (
                            <span key={p} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11.5px]">{p}</span>
                          ))}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">{when(n.created_at)}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {rows.length > 0 && (
          <div className="px-4 py-2.5 border-t border-slate-100 flex items-center gap-3 text-[12px] text-slate-500">
            <span>Rows per page:</span>
            <select value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1); }} className="border border-slate-200 rounded-lg px-2 py-1 focus:outline-none">
              {[10, 25, 50].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
            <span className="ml-2 tabular-nums">{(page - 1) * perPage + 1}–{Math.min(page * perPage, rows.length)} of {rows.length}</span>
            <div className="ml-auto flex items-center gap-1">
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="p-1 rounded-lg hover:bg-slate-100 disabled:opacity-30"><ChevronLeft size={16} /></button>
              <button disabled={page * perPage >= rows.length} onClick={() => setPage((p) => p + 1)} className="p-1 rounded-lg hover:bg-slate-100 disabled:opacity-30"><ChevronRight size={16} /></button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
