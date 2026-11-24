"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, RefreshCw, UserPlus, X } from "lucide-react";
import { Avatar } from "@/components/enterprise/head/kit";
import { BTN, BTN_PRIMARY, Dot, Metrics, Notice, Section } from "@/components/enterprise/head/dialer/ui";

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
    return { ok: r.ok, error: r.ok ? "" : String(j.error || "Something went wrong. Try again."), data: j };
  } catch { return { ok: false, error: "Couldn't connect. Try again.", data: {} }; }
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
      if (!r.ok) setError(j.error || "Couldn't load your calling setup. Try again.");
      else { setView(j); setError(j.error || ""); }
    } catch { setError("Couldn't connect. Try again."); } finally { setLoading(false); }
  }, [actor]);
  useEffect(() => { void load(); }, [load]);
  return { view, error, loading, load };
}

function Modal({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/30 grid place-items-center p-4" onClick={onClose}>
      <div className="w-full max-w-[460px] bg-white rounded-lg border border-slate-200 shadow-xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900">{title}</h3>
            {sub && <p className="text-[12.5px] text-slate-500 mt-0.5">{sub}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

const input = "w-full h-9 px-3 rounded-md border border-slate-200 text-[13px] bg-white focus:outline-none focus:border-slate-400";
const label = "block mt-3 text-[12.5px] font-medium text-slate-700 mb-1.5";
const primary = "inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md bg-[var(--primary)] hover:opacity-90 text-white text-[13px] font-medium disabled:opacity-60";
const secondary = "h-9 px-3.5 rounded-md border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50";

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
    <Modal title={`Assign a calling seat to ${member.name}`} sub={member.email} onClose={() => !busy && onClose()}>
      <div className="grid grid-cols-2 gap-2">
        <div><label className={label}>First name</label><input value={firstName} onChange={(e) => setFirstName(e.target.value)} className={input} /></div>
        <div><label className={label}>Last name</label><input value={lastName} onChange={(e) => setLastName(e.target.value)} className={input} /></div>
      </div>
      <label className={label}>Mobile number</label>
      <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" className={input} />
      <p className="mt-1 text-[11.5px] text-slate-500">Calls made outside the browser ring this phone first. Include the country code.</p>
      <label className="mt-3 flex items-center gap-2 text-[13px] text-slate-700 cursor-pointer">
        <input type="checkbox" checked={browserCalling} onChange={(e) => setBrowserCalling(e.target.checked)} /> Enable browser calling (headset)
      </label>
      <p className="mt-3 text-[12px] text-slate-500">This uses one of your company&apos;s calling seats. They&apos;ll receive an email to activate it.</p>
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
    <Modal title="Request a calling number" sub="The Harvin team purchases it and adds it to your company's numbers." onClose={() => !busy && onClose()}>
      <label className={label}>Country</label>
      <select value={country} onChange={(e) => setCountry(e.target.value)} className={input}>
        {COUNTRIES.map((c) => <option key={c}>{c}</option>)}
      </select>
      <label className={label}>Additional details (optional)</label>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="For example, quantity or local area code" className="w-full px-3 py-2 rounded-md border border-slate-200 text-[13px] resize-none focus:outline-none focus:border-slate-400" />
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
  if (loading && !view) return <Loading />;
  if (!view) return <Notice tone="error">{error || "Couldn't load your calling setup. Try again."}</Notice>;
  const left = Math.max(0, view.limit - view.used);
  const byId = new Map(view.numbers.map((n) => [n.numberId, n.number]));
  const active = view.team.filter((m) => m.seat?.active).length;
  const invited = view.team.filter((m) => m.seat && !m.seat.active).length;
  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {view.limit === 0 && <Notice tone="warn">Calling seats aren&apos;t enabled for your company yet. Contact Harvin to turn them on.</Notice>}
      <Metrics items={[
        { label: "Seats in use", value: <>{view.used}<span className="text-[15px] text-slate-400 font-normal"> / {view.limit}</span></>, sub: left > 0 ? `${left} free` : view.limit > 0 ? "All seats in use" : "None available" },
        { label: "Active", value: active, sub: "Can make calls" },
        { label: "Invited", value: invited, sub: "Pending activation" },
        { label: "Without a seat", value: view.team.filter((m) => !m.seat).length, sub: "On your team" },
      ]} />
      <Section title="Team" meta={`${view.team.length} ${view.team.length === 1 ? "person" : "people"}`} flush
        action={<button onClick={() => void load()} className={BTN}><RefreshCw size={13} />Refresh</button>}>
        {view.team.length === 0 ? <p className="px-5 py-12 text-center text-[13px] text-slate-500">No one on your team yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead>
                <tr className="h-10 border-b border-slate-200 text-left text-[12px] text-slate-500">
                  <th className="pl-5 pr-3 font-medium">Person</th><th className="px-3 font-medium">Role</th><th className="px-3 font-medium">Seat</th><th className="px-3 font-medium">Outbound numbers</th><th className="pl-3 pr-5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {view.team.map((m) => (
                  <tr key={m.email} className="h-[52px] hover:bg-slate-50">
                    <td className="pl-5 pr-3">
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <Avatar name={m.name} size={28} />
                        <span className="min-w-0"><span className="block font-medium text-slate-900 truncate">{m.name}</span><span className="block text-[11.5px] text-slate-500 truncate">{m.email}</span></span>
                      </span>
                    </td>
                    <td className="px-3 text-slate-600 capitalize">{m.role}</td>
                    <td className="px-3">
                      {m.seat
                        ? <span className="inline-flex items-center gap-1.5 text-slate-800"><Dot className={m.seat.active ? "bg-emerald-500" : "bg-amber-500"} />{m.seat.active ? "Active" : "Invited"}</span>
                        : <span className="text-slate-400">No seat</span>}
                    </td>
                    <td className="px-3 text-slate-700 tabular-nums">{m.seat?.numberIds.map((id) => byId.get(id)).filter(Boolean).join(", ") || <span className="text-slate-400">—</span>}</td>
                    <td className="pl-3 pr-5 text-right">
                      {!m.seat && view.canManage && (
                        <button onClick={() => setAdding(m)} disabled={left === 0} title={left === 0 ? "All calling seats are in use" : "Assign a calling seat"} className={BTN}>
                          <UserPlus size={13} />Assign seat
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      {adding && <SeatDialog actor={actorEmail} member={adding} onClose={() => setAdding(null)} onDone={() => { setAdding(null); void load(); }} />}
    </div>
  );
}

function Loading() {
  return <div className="space-y-4" aria-busy><div className="h-[96px] rounded-lg skln" /><div className="h-[320px] rounded-lg skln" /></div>;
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
      {holders.length === 0 && <span className="text-slate-400">{direction === "inbound" ? "No one assigned" : "No one assigned"}</span>}
      {holders.map((e) => (
        <span key={e} className="inline-flex items-center gap-1 h-6 px-2 rounded bg-slate-100 text-slate-700 text-[12px]">
          {nameOf(e)}
          {canManage && <button disabled={busy} onClick={() => void change(e, "remove")} className="text-slate-400 hover:text-rose-600" aria-label={`Remove ${nameOf(e)}`}><X size={11} /></button>}
        </span>
      ))}
      {canManage && free.length > 0 && (direction === "outbound" || holders.length === 0) && (
        <select value="" disabled={busy} onChange={(e) => e.target.value && void change(e.target.value, "add")}
          className="h-6 px-1.5 rounded border border-dashed border-slate-300 text-[12px] text-slate-600 bg-white">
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
  if (loading && !view) return <Loading />;
  if (!view) return <Notice tone="error">{error || "Couldn't load your calling setup. Try again."}</Notice>;
  const canManage = view.canManage && !readOnly;
  const pending = view.requests.filter((r) => r.pending);
  const withSeat = view.team.filter((m) => m.seat);
  const done = (e: string) => { setActionErr(e); void load(); };
  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      {actionErr && <Notice tone="error">{actionErr}</Notice>}
      {pending.length > 0 && (
        <Notice tone="good">
          {pending.map((r) => (
            <p key={r.id}>{r.byName || r.by} requested a {r.country} number{r.at ? ` on ${day(r.at)}` : ""}. It will appear here once it&apos;s ready.</p>
          ))}
        </Notice>
      )}
      <Section title="Numbers" meta={`${view.numbers.length} for your company`} flush
        action={<>
          <button onClick={() => void load()} className={BTN}><RefreshCw size={13} />Refresh</button>
          {!view.demo && <button onClick={() => setAsking(true)} className={BTN_PRIMARY}><Plus size={13} />Request a number</button>}
        </>}>
        {view.numbers.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <p className="text-[13.5px] text-slate-700">No numbers yet</p>
            <p className="mt-1 text-[12.5px] text-slate-500">Request a number and the Harvin team will set it up for your company.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead>
                <tr className="h-10 border-b border-slate-200 text-left text-[12px] text-slate-500">
                  <th className="pl-5 pr-3 font-medium">Number</th>
                  <th className="px-3 font-medium">Outbound calls</th>
                  <th className="pl-3 pr-5 font-medium">Inbound calls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {view.numbers.map((n) => (
                  <tr key={n.numberId} className="hover:bg-slate-50">
                    <td className="pl-5 pr-3 py-3"><p className="text-slate-900 font-medium tabular-nums">{n.number}</p>{n.name && <p className="text-[11.5px] text-slate-500">{n.name}</p>}</td>
                    <td className="px-3 py-3"><AssignCell actor={actorEmail} n={n} people={withSeat} direction="outbound" canManage={canManage} onDone={done} /></td>
                    <td className="pl-3 pr-5 py-3"><AssignCell actor={actorEmail} n={n} people={withSeat} direction="inbound" canManage={canManage} onDone={done} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      {canManage && view.numbers.length > 0 && withSeat.length === 0 && <Notice>Assign teammates a calling seat before giving them numbers.</Notice>}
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
