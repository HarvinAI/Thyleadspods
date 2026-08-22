"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import { PageLoader } from "@/components/page-loader";
import {
  Phone, PhoneCall, PhoneIncoming, PhoneOutgoing, Users, ListChecks, Hash, LayoutDashboard,
  Search, RefreshCw, AlertTriangle, Clock, IndianRupee, Play, Plug, Loader2, Trash2, Plus, X, Tag,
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
  { key: "lists", label: "Contact Lists", icon: ListChecks },
  { key: "users", label: "Users", icon: Users },
  { key: "numbers", label: "Virtual Numbers", icon: Hash },
] as const;
type SubTab = (typeof SUBTABS)[number]["key"];

function hhmmss(seconds: number): string {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${m}:${p(sec)}`;
}

function when(iso: string | null): string {
  if (!iso) return "—";
  // Timestamps without a zone are the platform's local time (IST); treat them as such
  // rather than letting the browser read them as UTC and shift every call by 5½ hours.
  const raw = /[zZ]|[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso.replace(" ", "T")}+05:30`;
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime())) return "—";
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
          {tab === "calls" && <CallLogsTab />}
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

function CallLogsTab() {
  const [calls, setCalls] = useState<Call[]>([]);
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

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? <PageLoader /> : visible.length === 0 ? <Empty text="No calls to show." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12.5px] whitespace-nowrap">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <Th>Contact</Th><Th>Contacted on</Th><Th>User</Th><Th>Virtual number</Th><Th>Team</Th>
                  <Th right>Duration</Th><Th>Call type</Th><Th right>Cost (INR)</Th><Th>Recording</Th>
                  <Th>Call reason</Th><Th>Call outcome</Th><Th>Tags</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((c) => (
                  <tr key={c.id} className={`hover:bg-slate-50 ${busyId === c.id ? "opacity-60" : ""}`}>
                    <td className="px-3 py-2">
                      <p className="font-semibold text-slate-900">{c.candidate_name || "—"}</p>
                      <p className="text-[11px] text-slate-500 font-mono">{c.candidate_number || ""}</p>
                    </td>
                    <td className="px-3 py-2 text-slate-600">{when(c.call_start_time)}</td>
                    <td className="px-3 py-2 text-slate-600">{c.creator || "—"}</td>
                    <td className="px-3 py-2 text-slate-600 font-mono text-[11.5px]">{c.virtual_number || "—"}</td>
                    <td className="px-3 py-2 text-slate-600">{c.team || "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{hhmmss(c.call_duration)}</td>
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
                  </tr>
                ))}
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
