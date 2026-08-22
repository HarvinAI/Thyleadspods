"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import { PageLoader } from "@/components/page-loader";
import {
  Phone, PhoneCall, PhoneIncoming, PhoneOutgoing, Users, ListChecks, Hash, LayoutDashboard,
  Search, RefreshCw, AlertTriangle, Clock, IndianRupee, Play, Plug, Loader2, Trash2, Plus, X, Tag,
  ArrowUpRight, ArrowDownLeft, MoreHorizontal, Copy, Radio, Grid3x3, Delete, Pause, Square,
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
  tags: Tag[]; team: string;
};
type DialerUser = { first_name: string; last_name: string; email: string; is_active: boolean; phone: string; status: string | null; team: string; virtual_numbers: Array<{ number: number | string; country_code: string; name: string }> };
type Num = { name: string; number: string; country_code: string; virtual_number_id: string; created_at: string };
type ContactList = { id: number; list_id: string; title: string; total_contacts: number; assigned_contacts: number; created_at: string };
type Analytics = { user: string; total_calls: number; answered_calls: number; total_minutes: string | null; team: string };

const SUBTABS = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "calls", label: "Call Logs", icon: PhoneCall },
  { key: "autodial", label: "Autodial", icon: Radio },
  { key: "lists", label: "Contact Lists", icon: ListChecks },
  { key: "users", label: "Users", icon: Users },
  { key: "numbers", label: "Virtual Numbers", icon: Hash },
] as const;
type SubTab = (typeof SUBTABS)[number]["key"];

/**
 * Call duration arrives in MINUTES, not seconds.
 *
 * Worth stating plainly because it is not what the field name suggests and the mistake is
 * invisible: read as seconds, a four-minute call renders as "0:04" and looks plausible.
 * Confirmed against the account — the durations of all 60 calls sum to 40.716, which is
 * exactly the 40.720 total minutes the analytics endpoint reports for the same period.
 */
function duration(minutes: number): string {
  const total = Math.round((Number(minutes) || 0) * 60);
  if (total <= 0) return "—";
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
}

/** Timestamps without a zone are the platform's own local time (IST), not UTC — reading
 *  them as UTC would shift every call by five and a half hours. */
function parseTs(iso: string | null): Date | null {
  if (!iso) return null;
  const raw = /[zZ]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso.replace(" ", "T")}+05:30`;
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

  const [tab, setTab] = useState<SubTab>("dashboard");
  const [configured, setConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    let off = false;
    fetch("/api/dialer/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!off) setConfigured(!!j.configured); })
      .catch(() => { if (!off) setConfigured(false); });
    return () => { off = true; };
  }, []);

  if (!user) return null;
  if (!canAccess) {
    return <div className="px-8 py-16 text-center text-sm text-slate-500">You don&apos;t have access to the Dialer.</div>;
  }

  return (
    <div className="px-8 py-6 space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-[22px] font-bold text-slate-900 inline-flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-[#C94C1E]/10 text-[#C94C1E] grid place-items-center"><Phone size={18} /></span>
            Dialer
          </h1>
          <p className="text-[12.5px] text-slate-500 mt-1">Outbound calling — logs, contacts, numbers and the people making the calls.</p>
        </div>
      </div>

      {configured === false && <NotConnected />}
      {configured && <DialPad actorEmail={user.email} />}

      <div className="border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
        {SUBTABS.map((t) => {
          const Icon = t.icon;
          const on = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold border-b-2 whitespace-nowrap transition-colors ${
                on ? "border-[#C94C1E] text-[#C94C1E]" : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <Icon size={14} /> {t.label}
            </button>
          );
        })}
      </div>

      {configured !== false && (
        <>
          {tab === "dashboard" && <DashboardTab />}
          {tab === "calls" && <CallLogsTab actorEmail={user.email} />}
          {tab === "autodial" && <AutodialTab actorEmail={user.email} />}
          {tab === "lists" && <ContactListsTab actorEmail={user.email} />}
          {tab === "users" && <UsersTab />}
          {tab === "numbers" && <NumbersTab />}
        </>
      )}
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

function DashboardTab() {
  const [rows, setRows] = useState<Analytics[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [days, setDays] = useState(30);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);
    try {
      const r = await fetch(`/api/dialer/analytics?from=${from.toISOString()}&to=${to.toISOString()}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load calling activity"); setRows([]); }
      else setRows(j.rows || []);
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [days]);
  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => rows.reduce((a, r) => ({
    calls: a.calls + (Number(r.total_calls) || 0),
    answered: a.answered + (Number(r.answered_calls) || 0),
    minutes: a.minutes + (parseFloat(r.total_minutes || "0") || 0),
  }), { calls: 0, answered: 0, minutes: 0 }), [rows]);
  const connectRate = totals.calls ? Math.round((totals.answered / totals.calls) * 100) : 0;

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        {[7, 30, 90].map((d) => (
          <button key={d} onClick={() => setDays(d)} className={`px-3 py-1.5 text-[12px] font-semibold rounded-lg border transition-colors ${days === d ? "bg-[#C94C1E] text-white border-[#C94C1E]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}>
            Last {d} days
          </button>
        ))}
        <button onClick={() => void load()} className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {error && <ErrorNote text={error} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <Stat icon={PhoneOutgoing} label="Calls placed" value={totals.calls.toLocaleString()} tone="slate" />
        <Stat icon={PhoneIncoming} label="Answered" value={totals.answered.toLocaleString()} tone="emerald" />
        <Stat icon={Play} label="Connect rate" value={`${connectRate}%`} tone="violet" />
        <Stat icon={Clock} label="Talk time" value={`${Math.round(totals.minutes).toLocaleString()} min`} tone="amber" />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 text-[13px] font-bold text-slate-900">By user</div>
        {rows.length === 0 ? <Empty text="No calls in this period." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <Th>User</Th><Th>Team</Th><Th right>Calls</Th><Th right>Answered</Th><Th right>Connect</Th><Th right>Minutes</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const rate = r.total_calls ? Math.round((r.answered_calls / r.total_calls) * 100) : 0;
                  return (
                    <tr key={r.user} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-medium text-slate-800">{r.user}</td>
                      <td className="px-3 py-2 text-slate-500">{r.team || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{(r.total_calls || 0).toLocaleString()}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{(r.answered_calls || 0).toLocaleString()}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{rate}%</td>
                      <td className="px-3 py-2 text-right tabular-nums">{Math.round(parseFloat(r.total_minutes || "0") || 0).toLocaleString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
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

function CallLogsTab({ actorEmail }: { actorEmail: string }) {
  const [calls, setCalls] = useState<Call[]>([]);
  const [flash, setFlash] = useState("");
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [dispositions, setDispositions] = useState<{ call_reason: string[]; call_outcome: string[]; call_tag: Tag[] }>({ call_reason: [], call_outcome: [], call_tag: [] });
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const r = await fetch(`/api/dialer/calls?page=${page}&pageSize=50`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load call logs"); setCalls([]); }
      else { setCalls(j.calls || []); setCount(j.count || 0); }
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [page]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    fetch("/api/dialer/dispositions", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setDispositions({ call_reason: j.call_reason || [], call_outcome: j.call_outcome || [], call_tag: j.call_tag || [] }))
      .catch(() => undefined);
  }, []);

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
    if (!q) return calls;
    return calls.filter((c) =>
      [c.candidate_name, c.candidate_number, c.creator, c.virtual_number, c.team, c.campaign_name]
        .some((v) => String(v || "").toLowerCase().includes(q)));
  }, [calls, search]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contact, number, user, team…"
            className="pl-8 pr-3 py-1.5 w-72 text-[12.5px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20"
          />
        </div>
        <span className="text-[11.5px] text-slate-500">
          Showing <span className="font-semibold text-slate-700">{visible.length.toLocaleString()}</span>{count ? ` of ${count.toLocaleString()}` : ""}
        </span>
        <button onClick={() => void load()} className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg">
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
                  <Th>Contact</Th><Th>Contacted on</Th><Th>User</Th><Th>Virtual number</Th><Th>Team</Th>
                  <Th right>Duration</Th><Th>Call type</Th><Th right>Cost (INR)</Th><Th>Recording</Th>
                  <Th>Call reason</Th><Th>Call outcome</Th><Th>Tags</Th><Th />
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
                          <p className="font-semibold text-slate-900 truncate">{c.candidate_name || "—"}</p>
                          <p className="text-[12px] text-slate-400">{c.candidate_number || ""}</p>
                        </div>
                        {c.candidate_number && (
                          <CallButton number={c.candidate_number} name={c.candidate_name} actorEmail={actorEmail} onFlash={setFlash} />
                        )}
                      </div>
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
                    <td className="px-3 py-2.5">
                      <p className="text-slate-800">{userLabel(c.creator)}</p>
                      <p className="text-[12px] text-slate-400">{c.creator || ""}</p>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">{c.virtual_number || "—"}</td>
                    <td className="px-3 py-2.5 text-slate-600">{c.team || "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{duration(c.call_duration)}</td>
                    <td className="px-3 py-2">
                      <span className={`text-[10.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                        /in/i.test(c.call_type || "") ? "bg-sky-50 text-sky-700" : "bg-slate-100 text-slate-600"
                      }`}>{c.call_type || "—"}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                      {c.cost ? <span className="inline-flex items-center"><IndianRupee size={10} />{Number(c.cost).toFixed(2)}</span> : "—"}
                    </td>
                    <td className="px-3 py-2">
                      {c.recording_url
                        ? <audio controls preload="none" src={c.recording_url} className="h-7 w-44 align-middle" />
                        : <span className="text-slate-400">—</span>}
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
                    <td className="px-3 py-2">
                      <TagCell
                        selected={c.tags || []}
                        all={dispositions.call_tag}
                        disabled={busyId === c.id}
                        onChange={(tags) => void patch(c, { tagIds: tags.map((t) => t.id) }, { tags })}
                      />
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <RowMenu call={c} actorEmail={actorEmail} onFlash={setFlash} />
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
function CallButton({ number, name, actorEmail, onFlash, big }: { number: string; name?: string; actorEmail: string; onFlash: (s: string) => void; big?: boolean }) {
  const [busy, setBusy] = useState(false);
  async function ring() {
    setBusy(true);
    try {
      const r = await fetch("/api/dialer/call", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ number, name, actor: actorEmail }),
      });
      const j = await r.json();
      onFlash(r.ok ? `Calling ${name || number} — your phone will ring first, then we'll connect you.` : (j.error || "Couldn't place the call"));
    } catch { onFlash("Network error — call not placed"); } finally {
      setBusy(false);
      window.setTimeout(() => onFlash(""), 6000);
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
function RowMenu({ call, actorEmail, onFlash }: { call: Call; actorEmail: string; onFlash: (s: string) => void }) {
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
                  onFlash(r && r.ok ? `Calling ${call.candidate_name || num}…` : "Couldn't place the call");
                  window.setTimeout(() => onFlash(""), 6000);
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
      className="text-[12px] text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1 max-w-[170px] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20 disabled:opacity-50"
    >
      <option value="">—</option>
      {opts.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

function TagCell({ selected, all, onChange, disabled }: { selected: Tag[]; all: Tag[]; onChange: (t: Tag[]) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        className="inline-flex items-center gap-1 max-w-[190px] text-[12px] text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1 hover:bg-slate-50 disabled:opacity-50"
      >
        <Tag size={11} className="shrink-0 text-slate-400" />
        <span className="truncate">{selected.length ? selected.map((t) => t.name).join(", ") : "—"}</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute z-30 right-0 mt-1 w-56 max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg py-1">
            {all.length === 0 ? <p className="px-3 py-2 text-[11.5px] text-slate-400">No tags set up yet.</p> : all.map((t) => {
              const on = selected.some((s) => s.id === t.id);
              return (
                <button
                  key={t.id}
                  onClick={() => onChange(on ? selected.filter((s) => s.id !== t.id) : [...selected, t])}
                  className="w-full text-left px-3 py-1.5 text-[12px] hover:bg-slate-50 flex items-center justify-between gap-2"
                >
                  <span className="truncate">{t.name}</span>
                  {on && <X size={11} className="text-slate-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The keypad.
 *
 * Collapsed to a button until wanted: it is the thing you reach for occasionally, and a
 * permanent keypad would take the top of every screen for something used once an hour.
 */
function DialPad({ actorEmail }: { actorEmail: string }) {
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState("");
  const [flash, setFlash] = useState("");
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
  const ready = number.replace(/[^\d]/g, "").length >= 8;

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-[#C94C1E] bg-white border border-[#C94C1E]/30 hover:bg-[#FEF3EE] rounded-lg"
      >
        <Grid3x3 size={13} /> {open ? "Hide keypad" : "Keypad"}
      </button>
      {flash && <span className="text-[12px] font-semibold text-emerald-700">{flash}</span>}

      {open && (
        <div className="w-full">
          <div className="inline-block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <input
              value={number}
              onChange={(e) => setNumber(e.target.value.replace(/[^\d+ ]/g, ""))}
              placeholder="+91 98765 43210"
              className="w-56 px-3 py-2 text-[16px] font-mono tracking-wide text-slate-900 border border-slate-200 rounded-lg text-center focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20"
            />
            <div className="grid grid-cols-3 gap-1.5 mt-3">
              {keys.map((k) => (
                <button
                  key={k}
                  onClick={() => setNumber((n) => n + k)}
                  className="w-[60px] h-11 rounded-xl border border-slate-200 bg-white text-[17px] font-semibold text-slate-700 hover:bg-slate-50 active:bg-slate-100"
                >
                  {k}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 mt-3">
              <CallButton number={number.replace(/[^\d+]/g, "")} actorEmail={actorEmail} onFlash={setFlash} big />
              <button
                onClick={() => setNumber((n) => n.slice(0, -1))}
                disabled={!number}
                className="px-3 py-1.5 text-[12px] font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-40"
              >
                <Delete size={13} />
              </button>
              {!ready && number.length > 0 && <span className="text-[11.5px] text-slate-400">Enter a full number</span>}
            </div>
          </div>
        </div>
      )}
    </div>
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
function AutodialTab({ actorEmail }: { actorEmail: string }) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/dialer/autodial", { cache: "no-store" });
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
        <button onClick={() => setCreating(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg">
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

      {creating && <NewAutodialModal actorEmail={actorEmail} onClose={() => setCreating(false)} onDone={() => { setCreating(false); void load(); }} />}
    </div>
  );
}

function NewAutodialModal({ actorEmail, onClose, onDone }: { actorEmail: string; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [gap, setGap] = useState(20);
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const contacts = useMemo(() => raw.split(/\r?\n/).map((line) => {
    const [name, number] = line.includes(",") ? line.split(",") : ["", line];
    const n = String(number || "").replace(/[^\d+]/g, "").trim();
    if (n.replace(/[^\d]/g, "").length < 8) return null;
    return { name: String(name || "").trim(), number: n };
  }).filter(Boolean) as Array<{ name: string; number: string }>, [raw]);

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
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What is this run for?" className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20" />
        <div className="flex items-center gap-2">
          <label className="text-[12.5px] text-slate-600">Gap between calls</label>
          <input type="number" min={5} max={600} value={gap} onChange={(e) => setGap(Number(e.target.value) || 20)} className="w-20 px-2 py-1.5 text-[13px] border border-slate-200 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20" />
          <span className="text-[12.5px] text-slate-500">seconds</span>
        </div>
        <textarea
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          rows={8}
          placeholder={"One per line — Name, +919876543210\nOr just the number."}
          className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg font-mono resize-y focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20"
        />
        <p className="text-[11.5px] text-slate-500">{contacts.length.toLocaleString()} contact{contacts.length === 1 ? "" : "s"} recognised. Up to 500 per session.</p>
        <p className="text-[11.5px] text-slate-500">
          Your own phone rings first on each call, then we connect you to the contact. The session is created paused — it dials only once you press Start.
        </p>
        {error && <ErrorNote text={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} disabled={busy} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">Cancel</button>
          <button onClick={() => void save()} disabled={busy || contacts.length === 0} className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-40">
            {busy && <Loader2 size={13} className="animate-spin" />} Create
          </button>
        </div>
      </div>
    </>
  );
}

// ── Contact lists ────────────────────────────────────────────────────────────

function ContactListsTab({ actorEmail }: { actorEmail: string }) {
  const [lists, setLists] = useState<ContactList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const r = await fetch("/api/dialer/contact-lists", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) { setError(j.error || "Couldn't load contact lists"); setLists([]); }
      else setLists(j.lists || []);
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button onClick={() => setCreating(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg">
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
                    <DeleteList listId={l.list_id} title={l.title} onDone={load} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {creating && <NewListModal actorEmail={actorEmail} onClose={() => setCreating(false)} onDone={() => { setCreating(false); void load(); }} />}
    </div>
  );
}

function DeleteList({ listId, title, onDone }: { listId: string; title: string; onDone: () => void }) {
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
          await fetch(`/api/dialer/contact-lists?listId=${encodeURIComponent(listId)}`, { method: "DELETE" }).catch(() => undefined);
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
function NewListModal({ actorEmail, onClose, onDone }: { actorEmail: string; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState(actorEmail);
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const contacts = useMemo(() => raw.split(/\r?\n/).map((line) => {
    const [name, number] = line.includes(",") ? line.split(",") : ["", line];
    const n = String(number || "").replace(/[^\d+]/g, "").trim();
    if (!n) return null;
    return { name: String(name || "").trim(), number: n };
  }).filter(Boolean) as Array<{ name: string; number: string }>, [raw]);

  async function save() {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/dialer/contact-lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, user: owner, contacts }),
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
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="List name" className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20" />
          <input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Owner email" className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20" />
          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            rows={8}
            placeholder={"One contact per line — Name, +919876543210\nOr just the number."}
            className="w-full px-3 py-2 text-[13px] border border-slate-200 rounded-lg font-mono resize-y focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20"
          />
          <p className="text-[11.5px] text-slate-500">{contacts.length.toLocaleString()} contact{contacts.length === 1 ? "" : "s"} recognised.</p>
        </div>
        {error && <ErrorNote text={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} disabled={busy} className="px-4 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50">Cancel</button>
          <button onClick={() => void save()} disabled={busy || !title.trim() || contacts.length === 0} className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-lg disabled:opacity-40">
            {busy && <Loader2 size={13} className="animate-spin" />} Create list
          </button>
        </div>
      </div>
    </>
  );
}

// ── Users ────────────────────────────────────────────────────────────────────

function UsersTab() {
  const [users, setUsers] = useState<DialerUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/dialer/users", { cache: "no-store" });
        const j = await r.json();
        if (!r.ok) setError(j.error || "Couldn't load users");
        else setUsers(j.users || []);
      } catch { setError("Network error"); } finally { setLoading(false); }
    })();
  }, []);

  if (loading) return <PageLoader />;
  return (
    <div className="space-y-3">
      {error && <ErrorNote text={error} />}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {users.length === 0 ? <Empty text="No calling users yet." /> : (
          <table className="w-full text-[12.5px]">
            <thead className="bg-slate-50 text-slate-500">
              <tr><Th>Name</Th><Th>Email</Th><Th>Team</Th><Th>Phone</Th><Th>Numbers</Th><Th>Status</Th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.email} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-semibold text-slate-900">{`${u.first_name || ""} ${u.last_name || ""}`.trim() || "—"}</td>
                  <td className="px-3 py-2 text-slate-600 font-mono text-[11.5px]">{u.email}</td>
                  <td className="px-3 py-2 text-slate-600">{u.team || "—"}</td>
                  <td className="px-3 py-2 text-slate-600 font-mono text-[11.5px]">{u.phone || "—"}</td>
                  <td className="px-3 py-2 text-slate-600">{(u.virtual_numbers || []).length || "—"}</td>
                  <td className="px-3 py-2">
                    <span className={`text-[10.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${u.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                      {u.is_active ? "Active" : (u.status || "Inactive")}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ── Virtual numbers ──────────────────────────────────────────────────────────

function NumbersTab() {
  const [numbers, setNumbers] = useState<Num[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/dialer/numbers", { cache: "no-store" });
        const j = await r.json();
        if (!r.ok) setError(j.error || "Couldn't load numbers");
        else setNumbers(j.numbers || []);
      } catch { setError("Network error"); } finally { setLoading(false); }
    })();
  }, []);

  if (loading) return <PageLoader />;
  return (
    <div className="space-y-3">
      {error && <ErrorNote text={error} />}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {numbers.length === 0 ? <Empty text="No virtual numbers on the account." /> : (
          <table className="w-full text-[12.5px]">
            <thead className="bg-slate-50 text-slate-500">
              <tr><Th>Number</Th><Th>Name</Th><Th>Country</Th><Th right>Assigned to</Th><Th>Added</Th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {numbers.map((n) => (
                <tr key={n.virtual_number_id || n.number} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-semibold text-slate-900 font-mono">{n.number}</td>
                  <td className="px-3 py-2 text-slate-600">{n.name || "—"}</td>
                  <td className="px-3 py-2 text-slate-600">{n.country_code || "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-600">{(n as unknown as { outbound_user_ids?: unknown[] }).outbound_user_ids?.length || 0}</td>
                  <td className="px-3 py-2 text-slate-500">{when(n.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
