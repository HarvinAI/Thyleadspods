"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Users, DollarSign, IndianRupee, AlertTriangle, Pencil, Trash2, MapPin, Mail, X } from "lucide-react";
import type { ClientJSON, Contact } from "@/lib/subtrack/types";
import { Btn, Card, Empty, ErrorNote, Field, IconBtn, Loading, Modal, Page, PageHeader, Segmented, Stat, cx, fmtYmd, inputCls, money, SearchBox, useSubtrackApi, useToast } from "@/components/subtrack/ui";

const MODEL: Record<string, string> = { retainer: "Retainer", paper_appointment: "Pay per appointment" };
const TERMS: Record<string, string> = { due_on_receipt: "Due on receipt", net_15: "Net 15", net_30: "Net 30" };
const STYLE: Record<string, string> = { monthly: "Monthly", quarterly: "Quarterly", pilot: "Pilot" };
type Form = {
  name: string; model: string; geography: string; billingStyle: string; paymentTerms: string; contractStart: string; contractEnd: string; autoRenew: boolean;
  infraCost: string; billingAmount: string; currency: string; additionalBilling: string; meetingTarget: string; targetVolume: string; contacts: Contact[]; notes: string;
};
const EMPTY: Form = { name: "", model: "retainer", geography: "", billingStyle: "monthly", paymentTerms: "net_30", contractStart: "", contractEnd: "", autoRenew: false, infraCost: "", billingAmount: "", currency: "USD", additionalBilling: "", meetingTarget: "", targetVolume: "", contacts: [{ name: "", email: "" }], notes: "" };

export default function Clients() {
  const api = useSubtrackApi();
  const { say, node: toast } = useToast();
  const [list, setList] = useState<ClientJSON[]>([]);
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [model, setModel] = useState<"all" | "retainer" | "paper_appointment">("all");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<ClientJSON | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<ClientJSON | null>(null);

  const load = useCallback(async () => {
    if (!api.actor) return;
    try { const j = await api.get<{ clients: ClientJSON[]; now: string }>("/clients"); setList(j.clients); setNowIso(j.now); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load clients."); }
    setLoading(false);
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  const todayMs = Date.parse(`${nowIso.slice(0, 10)}T00:00:00Z`);
  const daysToEnd = (ymd: string | null) => (ymd ? Math.round((Date.parse(`${ymd}T00:00:00Z`) - todayMs) / 86400000) : null);

  const stats = useMemo(() => ({
    retainers: list.filter((c) => c.model === "retainer").length,
    usd: list.filter((c) => c.currency === "USD").reduce((a, c) => a + c.billingAmount, 0),
    inr: list.filter((c) => c.currency === "INR").reduce((a, c) => a + c.billingAmount, 0),
    expiring: list.filter((c) => { const d = daysToEnd(c.contractEnd); return d !== null && d >= 0 && d <= 30 && !c.autoRenew; }).length,
  }), [list, todayMs]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter((c) => model === "all" || c.model === model)
      .filter((c) => !q || `${c.name} ${c.geography} ${c.contacts.map((x) => `${x.name} ${x.email}`).join(" ")}`.toLowerCase().includes(q));
  }, [list, model, query]);

  function openForm(c: ClientJSON | "new") {
    setEditing(c);
    setForm(c === "new" ? EMPTY : {
      name: c.name, model: c.model, geography: c.geography, billingStyle: c.billingStyle, paymentTerms: c.paymentTerms, contractStart: c.contractStart || "", contractEnd: c.contractEnd || "",
      autoRenew: c.autoRenew, infraCost: c.infraCost ? String(c.infraCost) : "", billingAmount: c.billingAmount ? String(c.billingAmount) : "", currency: c.currency,
      additionalBilling: c.additionalBilling || "", meetingTarget: c.meetingTarget ? String(c.meetingTarget) : "", targetVolume: c.targetVolume ? String(c.targetVolume) : "", contacts: c.contacts.length ? c.contacts : [{ name: "", email: "" }], notes: c.notes || "",
    });
  }

  async function save() {
    if (!form.name.trim()) return say("Add the client's name.", false);
    const body = { ...form, infraCost: Number(form.infraCost) || 0, billingAmount: Number(form.billingAmount) || 0, meetingTarget: Number(form.meetingTarget) || 0, targetVolume: Number(form.targetVolume) || 0, contacts: form.contacts.filter((c) => c.name.trim() || c.email.trim()) };
    setBusy("save");
    try {
      if (editing === "new") { const c = await api.send<ClientJSON>("/clients", "POST", body); setList((p) => [...p, c].sort((a, b) => a.name.localeCompare(b.name))); say(`${c.name} added`); }
      else if (editing) { const c = await api.send<ClientJSON>(`/clients/${editing.id}`, "PATCH", body); setList((p) => p.map((x) => (x.id === c.id ? c : x))); say("Changes saved"); }
      setEditing(null);
    } catch (e) { say(e instanceof Error ? e.message : "That didn't save.", false); }
    setBusy("");
  }

  async function remove(c: ClientJSON) {
    setBusy(c.id);
    try { await api.send(`/clients/${c.id}`, "DELETE"); setList((p) => p.filter((x) => x.id !== c.id)); say(`${c.name} deleted`); } catch (e) { say(e instanceof Error ? e.message : "Couldn't delete.", false); }
    setBusy(""); setConfirmDelete(null);
  }

  const setContact = (i: number, k: keyof Contact, v: string) => setForm((f) => ({ ...f, contacts: f.contacts.map((c, j) => (j === i ? { ...c, [k]: v } : c)) }));

  return (
    <Page>
      <PageHeader title="Clients" subtitle="Engagement terms for every client: model, billing, contract dates and who receives invoices."
        actions={<Btn onClick={() => openForm("new")}><Plus size={15} />Add client</Btn>} />
      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <Stat label="Clients" icon={<Users size={15} />} value={list.length} sub={`${stats.retainers} retainer · ${list.length - stats.retainers} pay per appointment`} />
        <Stat label="Billing in USD" icon={<DollarSign size={15} />} value={money(stats.usd, "USD")} sub="sum of client rates" />
        <Stat label="Billing in INR" icon={<IndianRupee size={15} />} value={money(stats.inr, "INR")} sub="sum of client rates" />
        <Stat label="Contracts ending in 30 days" icon={<AlertTriangle size={15} />} tone={stats.expiring ? "warn" : "default"} value={stats.expiring} sub="without auto-renew" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
        <Segmented value={model} onChange={setModel} options={[{ value: "all", label: "All" }, { value: "retainer", label: "Retainer" }, { value: "paper_appointment", label: "Pay per appointment" }]} />
        <SearchBox value={query} onChange={setQuery} placeholder="Search clients or contacts" className="w-64" />
      </div>

      {loading ? <Card><Loading /></Card> : rows.length === 0 ? <Card><Empty icon={<Users size={20} />} title={list.length ? "Nothing found" : "No clients yet"} action={list.length ? undefined : <Btn onClick={() => openForm("new")}><Plus size={15} />Add client</Btn>}>{list.length ? "No clients match these filters." : "Add a client to track its model, billing, contract dates and who receives invoices."}</Empty></Card> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3">
          {rows.map((c) => {
            const d = daysToEnd(c.contractEnd);
            const expiring = d !== null && d >= 0 && d <= 30 && !c.autoRenew;
            const expired = d !== null && d < 0 && !c.autoRenew;
            return (
              <Card key={c.id} className="flex flex-col">
                <div className="flex items-start justify-between gap-3 px-5 pt-4">
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold text-slate-900 truncate">{c.name}</h3>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className={cx("rounded-full px-2 py-0.5 text-[11px] font-semibold", c.model === "retainer" ? "bg-[#8B2E3A]/10 text-[#8B2E3A]" : "bg-sky-50 text-sky-700")}>{MODEL[c.model] || c.model}</span>
                      {c.geography && <span className="inline-flex items-center gap-1 text-xs text-slate-500"><MapPin size={12} />{c.geography}</span>}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-0.5"><IconBtn title="Edit" onClick={() => openForm(c)}><Pencil size={15} /></IconBtn><IconBtn title="Delete" danger onClick={() => setConfirmDelete(c)}><Trash2 size={15} /></IconBtn></div>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 py-4 text-sm">
                  <div><dt className="text-[11px] text-slate-500">Billing</dt><dd className="mt-0.5 font-medium text-slate-900">{money(c.billingAmount, c.currency)}{c.model === "paper_appointment" ? " / meeting" : ` · ${STYLE[c.billingStyle] || c.billingStyle}`}</dd></div>
                  {c.model === "paper_appointment" && <div><dt className="text-[11px] text-slate-500">Target volume</dt><dd className="mt-0.5 font-medium text-slate-900">{c.targetVolume ? `${c.targetVolume} appointments` : "—"}</dd></div>}
                  <div><dt className="text-[11px] text-slate-500">Payment terms</dt><dd className="mt-0.5 font-medium text-slate-900">{TERMS[c.paymentTerms] || c.paymentTerms}</dd></div>
                  <div><dt className="text-[11px] text-slate-500">Meeting target</dt><dd className="mt-0.5 font-medium text-slate-900">{c.meetingTarget ? `${c.meetingTarget} / month` : "—"}</dd></div>
                  <div><dt className="text-[11px] text-slate-500">Infra cost</dt><dd className="mt-0.5 font-medium text-slate-900">{money(c.infraCost, c.currency)}</dd></div>
                  <div className="col-span-2"><dt className="text-[11px] text-slate-500">Contract</dt><dd className="mt-0.5 flex flex-wrap items-center gap-1.5 font-medium text-slate-900">{fmtYmd(c.contractStart)} → {fmtYmd(c.contractEnd)}
                    {c.autoRenew && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Auto-renews</span>}
                    {expiring && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Ends in {d} day{d === 1 ? "" : "s"}</span>}
                    {expired && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">Ended</span>}
                  </dd></div>
                  {c.additionalBilling && <div className="col-span-2"><dt className="text-[11px] text-slate-500">Additional billing</dt><dd className="mt-0.5 text-slate-700">{c.additionalBilling}</dd></div>}
                </dl>
                {(c.contacts.length > 0 || c.notes) && (
                  <div className="mt-auto border-t border-slate-100 px-5 py-3 space-y-2">
                    {c.contacts.length > 0 && <div className="flex flex-wrap gap-1.5">{c.contacts.map((ct, i) => <span key={i} title={ct.email} className="inline-flex max-w-full items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700"><Mail size={11} className="shrink-0 text-slate-400" /><span className="truncate">{ct.name || ct.email}{ct.name && ct.email ? ` · ${ct.email}` : ""}</span></span>)}</div>}
                    {c.notes && <p className="text-xs text-slate-500">{c.notes}</p>}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {editing && (
        <Modal wide title={editing === "new" ? "Add client" : `Edit ${editing.name}`} onClose={() => setEditing(null)}
          footer={<><Btn kind="secondary" onClick={() => setEditing(null)}>Cancel</Btn><Btn onClick={save} disabled={busy === "save"}>{busy === "save" ? "Saving…" : editing === "new" ? "Add client" : "Save changes"}</Btn></>}>
          <div className="space-y-3.5">
            <Field label="Client name"><input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Model"><select value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} className={inputCls}><option value="retainer">Retainer</option><option value="paper_appointment">Pay per appointment</option></select></Field>
              <Field label="Geography"><input value={form.geography} onChange={(e) => setForm({ ...form, geography: e.target.value })} placeholder="e.g. US, EU, India" className={inputCls} /></Field>
              {form.model === "paper_appointment"
                ? <Field label="Target volume (appointments)"><input type="number" min={0} value={form.targetVolume} onChange={(e) => setForm({ ...form, targetVolume: e.target.value })} placeholder="e.g. 30" className={inputCls} /></Field>
                : <Field label="Billing style"><select value={form.billingStyle} onChange={(e) => setForm({ ...form, billingStyle: e.target.value })} className={inputCls}><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="pilot">Pilot</option></select></Field>}
              <Field label="Payment terms"><select value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} className={inputCls}><option value="due_on_receipt">Due on receipt</option><option value="net_15">Net 15</option><option value="net_30">Net 30</option></select></Field>
              <Field label={form.model === "paper_appointment" ? "Billing amount / meeting" : "Billing amount"}><input type="number" min={0} value={form.billingAmount} onChange={(e) => setForm({ ...form, billingAmount: e.target.value })} placeholder="0" className={inputCls} /></Field>
              <Field label="Currency"><select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} className={inputCls}><option value="USD">USD ($)</option><option value="INR">INR (₹)</option></select></Field>
              <Field label="Infra cost"><input type="number" min={0} value={form.infraCost} onChange={(e) => setForm({ ...form, infraCost: e.target.value })} placeholder="0" className={inputCls} /></Field>
              <Field label="Meeting target per month"><input type="number" min={0} value={form.meetingTarget} onChange={(e) => setForm({ ...form, meetingTarget: e.target.value })} placeholder="0" className={inputCls} /></Field>
              <Field label="Contract start"><input type="date" value={form.contractStart} onChange={(e) => setForm({ ...form, contractStart: e.target.value })} className={inputCls} /></Field>
              <Field label="Contract end"><input type="date" value={form.contractEnd} onChange={(e) => setForm({ ...form, contractEnd: e.target.value })} className={inputCls} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={form.autoRenew} onChange={(e) => setForm({ ...form, autoRenew: e.target.checked })} className="accent-[var(--select)]" />Renews automatically when the contract ends</label>
            <Field label="Additional billing" hint="Optional, e.g. $50 per extra meeting"><input value={form.additionalBilling} onChange={(e) => setForm({ ...form, additionalBilling: e.target.value })} className={inputCls} /></Field>
            <div>
              <span className="block text-[12px] font-medium text-slate-600 mb-1.5">Invoice contacts</span>
              <div className="space-y-2">
                {form.contacts.map((ct, i) => (
                  <div key={i} className="flex gap-2">
                    <input value={ct.name} onChange={(e) => setContact(i, "name", e.target.value)} placeholder="Name" className={inputCls} />
                    <input value={ct.email} onChange={(e) => setContact(i, "email", e.target.value)} placeholder="Email" className={inputCls} />
                    <IconBtn title="Remove contact" onClick={() => setForm((f) => ({ ...f, contacts: f.contacts.filter((_, j) => j !== i) }))}><X size={15} /></IconBtn>
                  </div>
                ))}
              </div>
              <button type="button" onClick={() => setForm((f) => ({ ...f, contacts: [...f.contacts, { name: "", email: "" }] }))} className="mt-2 text-sm font-medium text-[#8B2E3A] hover:underline">+ Add contact</button>
            </div>
            <Field label="Notes" hint="Optional"><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={cx(inputCls, "h-auto py-2")} /></Field>
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title="Delete client?" onClose={() => setConfirmDelete(null)}
          footer={<><Btn kind="secondary" onClick={() => setConfirmDelete(null)}>Cancel</Btn><Btn kind="danger" onClick={() => remove(confirmDelete)} disabled={busy === confirmDelete.id}>Delete</Btn></>}>
          <p className="text-sm text-slate-600"><span className="font-semibold text-slate-900">{confirmDelete.name}</span> and its billing details will be removed.</p>
        </Modal>
      )}
      {toast}
    </Page>
  );
}
