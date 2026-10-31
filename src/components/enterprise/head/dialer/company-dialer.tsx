"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Loader2, Phone, PhoneCall, PhoneIncoming, Plus, RefreshCw, UserPlus, X } from "lucide-react";
import { PageLoader } from "@/components/page-loader";

type Seat = { userId: string; active: boolean; numberIds: string[]; createdHere: boolean };
type Member = { email: string; name: string; role: string; seat: Seat | null };
type Num = { numberId: string; number: string; name: string; outbound: string[]; inbound: string };
type Req = { id: string; country: string; note: string; by: string; byName: string; at: string | null; pending: boolean };
type View = { configured: boolean; limit: number; used: number; team: Member[]; numbers: Num[]; requests: Req[]; canManage: boolean; demo: boolean; me: string; error?: string };

const COUNTRIES = ["India", "United States", "United Kingdom", "Australia", "Canada", "Singapore", "United Arab Emirates", "Germany"];

function day(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
}

async function send(actor: string, body: Record<string, unknown>): Promise<{ ok: boolean; error: string; data: Record<string, unknown> }> {
  try {
    const r = await fetch("/api/enterprise/dialer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor, ...body }) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, error: r.ok ? "" : String(j.error || "Something went wrong"), data: j };
  } catch { return { ok: false, error: "Network error", data: {} }; }
}

export function useCompanyDialer(actor: string) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    if (!actor) return;
    setLoading(true);
    try {
      const r = await fetch(`/api/enterprise/dialer?actor=${encodeURIComponent(actor)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) setError(j.error || "Couldn't load your calling setup");
      else { setView(j); setError(j.error || ""); }
    } catch { setError("Network error"); } finally { setLoading(false); }
  }, [actor]);
  useEffect(() => { void load(); }, [load]);
  return { view, error, loading, load };
}

function Note({ text, tone = "error" }: { text: string; tone?: "error" | "info" }) {
  return <p className={`rounded-lg border px-3 py-2 text-[12.5px] ${tone === "error" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-slate-200 bg-slate-50 text-slate-600"}`}>{text}</p>;
}

function Modal({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/30 grid place-items-center p-4" onClick={onClose}>
      <div className="w-full max-w-[460px] bg-white rounded-2xl shadow-2xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[17px] font-bold text-slate-900">{title}</h3>
            {sub && <p className="text-[12.5px] text-slate-500 mt-0.5">{sub}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const input = "w-full h-10 px-3 rounded-xl border border-slate-200 text-[13.5px] bg-white focus:outline-none focus:ring-2 focus:ring-[#C94C1E]/20";
const label = "block mt-3 text-[12.5px] font-semibold text-slate-700 mb-1.5";
const primary = "inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[13.5px] font-semibold disabled:opacity-60";
const secondary = "h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-semibold text-slate-700";

function SeatDialog({ actor, member, onClose, onDone }: { actor: string; member: Member; onClose: () => void; onDone: () => void }) {
  const [first, ...rest] = member.name.split(" ");
  const [firstName, setFirstName] = useState(first || "");
  const [lastName, setLastName] = useState(rest.join(" "));
  const [phone, setPhone] = useState("");
  const [browserCalling, setBrowserCalling] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit() {
    setBusy(true); setErr("");
    const r = await send(actor, { action: "seat", email: member.email, firstName, lastName, phone, browserCalling });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onDone();
  }
  return (
    <Modal title={`Give ${member.name} a calling seat`} sub={member.email} onClose={() => !busy && onClose()}>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={label}>First name</label><input value={firstName} onChange={(e) => setFirstName(e.target.value)} className={input} /></div>
        <div><label className={label}>Last name</label><input value={lastName} onChange={(e) => setLastName(e.target.value)} className={input} /></div>
      </div>
      <label className={label}>Their own mobile number</label>
      <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" className={input} />
      <p className="mt-1 text-[11.5px] text-slate-500">Calls placed without the browser ring this phone first. Include the country code.</p>
      <label className="mt-3 flex items-center gap-2 text-[13px] text-slate-700 cursor-pointer">
        <input type="checkbox" checked={browserCalling} onChange={(e) => setBrowserCalling(e.target.checked)} /> Call from the browser (headset)
      </label>
      <p className="mt-3 text-[12px] text-slate-500">This uses one of your company&apos;s calling seats. They&apos;ll get an email to activate it.</p>
      {err && <p className="mt-2 text-[12.5px] text-rose-600">{err}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={secondary}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void submit()} className={primary}>{busy && <Loader2 size={15} className="animate-spin" />} Create seat</button>
      </div>
    </Modal>
  );
}

export function RequestNumberDialog({ actor, onClose, onDone }: { actor: string; onClose: () => void; onDone: () => void }) {
  const [country, setCountry] = useState(COUNTRIES[0]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function submit() {
    setBusy(true); setErr("");
    const r = await send(actor, { action: "request", country, note });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onDone();
  }
  return (
    <Modal title="Request a calling number" sub="The Harvin team buys it and adds it to your company's numbers." onClose={() => !busy && onClose()}>
      <label className={label}>Country</label>
      <select value={country} onChange={(e) => setCountry(e.target.value)} className={input}>
        {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
      </select>
      <label className={label}>Anything we should know? (optional)</label>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="e.g. how many numbers, local area code" className="w-full px-3 py-2 rounded-xl border border-slate-200 text-[13.5px] resize-none" />
      {err && <p className="mt-2 text-[12.5px] text-rose-600">{err}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={secondary}>Cancel</button>
        <button type="button" disabled={busy} onClick={() => void submit()} className={primary}>{busy && <Loader2 size={15} className="animate-spin" />} Send request</button>
      </div>
    </Modal>
  );
}

export function CompanyDialerSeats({ actorEmail }: { actorEmail: string }) {
  const { view, error, loading, load } = useCompanyDialer(actorEmail);
  const [adding, setAdding] = useState<Member | null>(null);
  if (loading && !view) return <PageLoader />;
  if (!view) return <Note text={error || "Couldn't load your calling setup"} />;
  const left = Math.max(0, view.limit - view.used);
  const byId = new Map(view.numbers.map((n) => [n.numberId, n.number]));
  return (
    <div className="space-y-3">
      {error && <Note text={error} />}
      <div className="flex items-center gap-3 flex-wrap">
        <p className="text-[13px] text-slate-600">
          {view.limit > 0 ? <><b className="text-slate-900">{view.used}</b> of <b className="text-slate-900">{view.limit}</b> calling seats used</> : "Calling seats aren't enabled for your company yet. Ask Harvin to turn them on."}
        </p>
        <button onClick={() => void load()} title="Refresh" className="ml-auto p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"><RefreshCw size={14} /></button>
      </div>
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-[12.5px]">
          <thead className="bg-slate-50 text-slate-500 text-left">
            <tr><th className="px-3 py-2 font-semibold">Person</th><th className="px-3 py-2 font-semibold">Role</th><th className="px-3 py-2 font-semibold">Calling seat</th><th className="px-3 py-2 font-semibold">Numbers</th><th className="px-3 py-2" /></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {view.team.map((m) => (
              <tr key={m.email}>
                <td className="px-3 py-2.5"><p className="font-semibold text-slate-800">{m.name}</p><p className="text-[11.5px] text-slate-400">{m.email}</p></td>
                <td className="px-3 py-2.5 text-slate-600">{m.role}</td>
                <td className="px-3 py-2.5">
                  {m.seat ? (
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-semibold border ${m.seat.active ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-700 border-amber-200"}`}>
                      <CheckCircle2 size={11} /> {m.seat.active ? "Active" : "Invited"}
                    </span>
                  ) : <span className="text-slate-400">None</span>}
                </td>
                <td className="px-3 py-2.5 text-slate-600 font-mono">{m.seat?.numberIds.map((id) => byId.get(id)).filter(Boolean).join(", ") || "—"}</td>
                <td className="px-3 py-2.5 text-right">
                  {!m.seat && view.canManage && (
                    <button onClick={() => setAdding(m)} disabled={left === 0} title={left === 0 ? "All your calling seats are in use" : "Create a calling seat"}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#C94C1E]/40 text-[#C94C1E] text-[12px] font-semibold hover:bg-[#FEF3EE] disabled:opacity-40">
                      <UserPlus size={13} /> Give seat
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {view.team.length === 0 && <p className="px-4 py-8 text-center text-[13px] text-slate-500">Nobody on your team yet.</p>}
      </div>
      {adding && <SeatDialog actor={actorEmail} member={adding} onClose={() => setAdding(null)} onDone={() => { setAdding(null); void load(); }} />}
    </div>
  );
}

function AssignCell({ actor, n, people, direction, canManage, onDone }: { actor: string; n: Num; people: Member[]; direction: "outbound" | "inbound"; canManage: boolean; onDone: (err: string) => void }) {
  const [busy, setBusy] = useState(false);
  const holders = direction === "inbound" ? (n.inbound ? [n.inbound] : []) : n.outbound;
  const nameOf = (e: string) => people.find((p) => p.email === e)?.name || e;
  const free = people.filter((p) => p.seat && !holders.includes(p.email));
  async function change(email: string, operation: "add" | "remove") {
    setBusy(true);
    const r = await send(actor, { action: "assign", numberId: n.numberId, email, direction, operation });
    setBusy(false);
    onDone(r.ok ? "" : r.error);
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {holders.length === 0 && <span className="text-slate-400">{direction === "inbound" ? "Nobody rings" : "Nobody"}</span>}
      {holders.map((e) => (
        <span key={e} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11.5px]">
          {nameOf(e)}
          {canManage && <button disabled={busy} onClick={() => void change(e, "remove")} className="text-slate-400 hover:text-rose-600" aria-label={`Remove ${nameOf(e)}`}><X size={11} /></button>}
        </span>
      ))}
      {canManage && free.length > 0 && (direction === "outbound" || holders.length === 0) && (
        <select value="" disabled={busy} onChange={(e) => e.target.value && void change(e.target.value, "add")}
          className="h-7 px-1.5 rounded-md border border-slate-200 text-[11.5px] text-slate-600 bg-white">
          <option value="">+ Add</option>
          {free.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}
        </select>
      )}
      {busy && <Loader2 size={12} className="animate-spin text-slate-400" />}
    </div>
  );
}

export function CompanyDialerNumbers({ actorEmail, readOnly = false }: { actorEmail: string; readOnly?: boolean }) {
  const { view, error, loading, load } = useCompanyDialer(actorEmail);
  const [asking, setAsking] = useState(false);
  const [actionErr, setActionErr] = useState("");
  if (loading && !view) return <PageLoader />;
  if (!view) return <Note text={error || "Couldn't load your calling setup"} />;
  const canManage = view.canManage && !readOnly;
  const pending = view.requests.filter((r) => r.pending);
  const withSeat = view.team.filter((m) => m.seat);
  return (
    <div className="space-y-3">
      {error && <Note text={error} />}
      {actionErr && <Note text={actionErr} />}
      <div className="flex items-center gap-3 flex-wrap">
        <p className="text-[13px] text-slate-600"><b className="text-slate-900">{view.numbers.length}</b> number{view.numbers.length === 1 ? "" : "s"} for your company</p>
        <button onClick={() => void load()} title="Refresh" className="ml-auto p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"><RefreshCw size={14} /></button>
        {!view.demo && (
          <button onClick={() => setAsking(true)} className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[12.5px] font-semibold">
            <Plus size={14} /> Buy a number
          </button>
        )}
      </div>
      {pending.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 space-y-1">
          {pending.map((r) => (
            <p key={r.id} className="flex items-start gap-2 text-[12.5px] text-emerald-800">
              <CheckCircle2 size={14} className="shrink-0 mt-0.5" />
              {r.byName || r.by} asked for a {r.country} number{r.at ? ` on ${day(r.at)}` : ""}. Harvin will add it here once it&apos;s ready.
            </p>
          ))}
        </div>
      )}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {view.numbers.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <span className="mx-auto w-11 h-11 rounded-full bg-[#FFF5EC] text-[#C94C1E] grid place-items-center"><PhoneCall size={18} /></span>
            <p className="mt-3 text-[14px] font-semibold text-slate-800">No numbers yet</p>
            <p className="mt-1 text-[12.5px] text-slate-500">Request one and the Harvin team will set it up for your company.</p>
          </div>
        ) : (
          <table className="w-full text-[12.5px]">
            <thead className="bg-slate-50 text-slate-500 text-left">
              <tr>
                <th className="px-3 py-2 font-semibold">Number</th>
                <th className="px-3 py-2 font-semibold"><span className="inline-flex items-center gap-1"><Phone size={12} /> Calls out from it</span></th>
                <th className="px-3 py-2 font-semibold"><span className="inline-flex items-center gap-1"><PhoneIncoming size={12} /> Rings when called</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {view.numbers.map((n) => (
                <tr key={n.numberId}>
                  <td className="px-3 py-2.5"><p className="font-mono text-slate-800">{n.number}</p>{n.name && <p className="text-[11.5px] text-slate-400">{n.name}</p>}</td>
                  <td className="px-3 py-2.5"><AssignCell actor={actorEmail} n={n} people={withSeat} direction="outbound" canManage={canManage} onDone={(e) => { setActionErr(e); void load(); }} /></td>
                  <td className="px-3 py-2.5"><AssignCell actor={actorEmail} n={n} people={withSeat} direction="inbound" canManage={canManage} onDone={(e) => { setActionErr(e); void load(); }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {canManage && view.numbers.length > 0 && withSeat.length === 0 && <Note tone="info" text="Give teammates a calling seat under Users before assigning numbers to them." />}
      {asking && <RequestNumberDialog actor={actorEmail} onClose={() => setAsking(false)} onDone={() => { setAsking(false); void load(); }} />}
    </div>
  );
}

export function CompanyNumbersCard({ actorEmail }: { actorEmail: string }) {
  const { view } = useCompanyDialer(actorEmail);
  if (!view || view.numbers.length === 0) return null;
  const nameOf = (e: string) => view.team.find((p) => p.email === e)?.name || e;
  return (
    <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-[13.5px] font-bold text-slate-900">Your company&apos;s numbers</p>
      <ul className="mt-2 divide-y divide-slate-100">
        {view.numbers.map((n) => {
          const mine = n.outbound.includes(view.me) || n.inbound === view.me;
          return (
            <li key={n.numberId} className="py-2">
              <p className="flex items-center gap-2 font-mono text-[13px] text-slate-800">
                {n.number}
                {mine && <span className="font-sans px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10.5px] font-semibold">Yours</span>}
              </p>
              <p className="text-[11.5px] text-slate-500">{n.outbound.length ? n.outbound.map(nameOf).join(", ") : "Not assigned yet"}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
