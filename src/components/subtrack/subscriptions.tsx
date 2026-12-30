"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, Wallet, Layers, Clock, CalendarDays, Check, Pencil, Trash2, FileText, Download, Eye, Upload, BellRing } from "lucide-react";
import InvoiceViewer from "@/components/subtrack/invoice-viewer";
import type { InvoiceJSON, SubscriptionJSON } from "@/lib/subtrack/types";
import VendorLogo from "@/components/subtrack/vendor-logo";
import { Btn, Card, CardHeader, Empty, ErrorNote, Field, IconBtn, Loading, MON, Modal, Page, PageHeader, Segmented, Stat, cx, fmtSize, inputBase, inputCls, inr, money, thCls, Toolbar, SearchBox, useSubtrackApi, useToast } from "@/components/subtrack/ui";

const USD_INR = 86;
const pad = (n: number) => String(n).padStart(2, "0");
const addDays = (ymd: string, d: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10);
type Filter = "due" | "paid" | "all";
const EMPTY = { name: "", account: "", amount: "", currency: "INR", cycle: "monthly", billingDay: "1", notes: "" };

export default function Subscriptions() {
  const api = useSubtrackApi();
  const { say, node: toast } = useToast();
  const [subs, setSubs] = useState<SubscriptionJSON[]>([]);
  const [nowIso, setNowIso] = useState(() => new Date().toISOString());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("due");
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState("");
  const [currency, setCurrency] = useState<"all" | "INR" | "USD">("all");
  const [busy, setBusy] = useState("");
  const [editing, setEditing] = useState<SubscriptionJSON | "new" | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [confirmDelete, setConfirmDelete] = useState<SubscriptionJSON | null>(null);
  const [invoiceFor, setInvoiceFor] = useState<SubscriptionJSON | null>(null);

  const load = useCallback(async () => {
    if (!api.actor) return;
    setError("");
    try {
      const j = await api.get<{ subscriptions: SubscriptionJSON[]; now: string }>("/subscriptions");
      setSubs(j.subscriptions); setNowIso(j.now);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load subscriptions."); }
    setLoading(false);
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  const base = new Date(nowIso);
  const sel = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offset, 1));
  const selY = sel.getUTCFullYear(), selM = sel.getUTCMonth();
  const monthLabel = `${MON[selM]} ${selY}`;
  const today = nowIso.slice(0, 10);
  const lastDay = new Date(Date.UTC(selY, selM + 1, 0)).getUTCDate();
  const renewYmd = (day: number) => `${selY}-${pad(selM + 1)}-${pad(Math.min(day, lastDay))}`;
  const daysFrom = (ymd: string) => Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  const isPaid = (s: SubscriptionJSON) => !!s.paidUntil && s.paidUntil >= renewYmd(s.billingDay);

  const nextOf = (s: SubscriptionJSON) => {
    const t = new Date(`${today}T00:00:00Z`);
    for (let k = 0; k < 2; k++) {
      const y = t.getUTCFullYear(), m = t.getUTCMonth() + k;
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const d = new Date(Date.UTC(y, m, Math.min(s.billingDay, last)));
      if (d.getTime() >= t.getTime()) return { ymd: d.toISOString().slice(0, 10), days: Math.round((d.getTime() - t.getTime()) / 86400000) };
    }
    return { ymd: today, days: 0 };
  };

  const stats = useMemo(() => {
    const inrSum = subs.filter((s) => s.currency === "INR").reduce((a, s) => a + s.amount, 0);
    const usdSum = subs.filter((s) => s.currency === "USD").reduce((a, s) => a + s.amount, 0);
    const upcoming = subs.map((s) => ({ s, ...nextOf(s) })).filter((x) => !(x.s.paidUntil && x.s.paidUntil >= x.ymd)).sort((a, b) => a.days - b.days);
    return { inrSum, usdSum, combined: inrSum + usdSum * USD_INR, dueSoon: upcoming.filter((x) => x.days <= 7).length, next: upcoming[0] };
  }, [subs, today]);

  const groups = useMemo(() => {
    const by = new Map<string, number>();
    for (const s of subs) {
      const v = s.currency === "USD" ? s.amount * USD_INR : s.amount;
      const k = /microsoft/i.test(s.vendor) || /microsoft/i.test(s.name) ? "Microsoft" : s.name.trim();
      by.set(k, (by.get(k) || 0) + v);
    }
    const sorted = [...by.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 5);
    const rest = sorted.slice(5).reduce((a, [, v]) => a + v, 0);
    const colors = ["#8B2E3A", "#B4505E", "#CF7F89", "#E2AEB5", "#F0D3D7", "#CBD5E1"];
    const list = top.map(([label, value], i) => ({ label, value, color: colors[i] }));
    if (rest > 0) list.push({ label: `${sorted.length - 5} others`, value: rest, color: colors[5] });
    return list;
  }, [subs]);
  const groupTotal = groups.reduce((a, g) => a + g.value, 0) || 1;

  const paidN = subs.filter(isPaid).length;
  const pct = subs.length ? Math.round((paidN / subs.length) * 100) : 0;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return subs
      .filter((s) => (filter === "due" ? !isPaid(s) : filter === "paid" ? isPaid(s) : true))
      .filter((s) => currency === "all" || s.currency === currency)
      .filter((s) => !q || `${s.name} ${s.account || ""} ${s.vendor}`.toLowerCase().includes(q))
      .sort((a, b) => Number(isPaid(a)) - Number(isPaid(b)) || a.billingDay - b.billingDay || a.name.localeCompare(b.name));
  }, [subs, filter, currency, query, offset]);

  const monthOptions = Array.from({ length: 14 }, (_, i) => i - 2).map((o) => {
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + o, 1));
    return { o, label: `${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}${o === 0 ? " · this month" : ""}` };
  });

  async function togglePaid(s: SubscriptionJSON) {
    const ymd = renewYmd(s.billingDay);
    const paid = isPaid(s);
    setBusy(s.id);
    try {
      const upd = await api.send<SubscriptionJSON>(`/subscriptions/${s.id}`, "PATCH", { paidUntil: paid ? addDays(ymd, -1) : ymd });
      setSubs((p) => p.map((x) => (x.id === s.id ? upd : x)));
      say(paid ? `${s.name} marked unpaid for ${monthLabel}` : `${s.name} marked paid for ${monthLabel}`);
    } catch (e) { say(e instanceof Error ? e.message : "That didn't save.", false); }
    setBusy("");
  }

  function openForm(s: SubscriptionJSON | "new") {
    setEditing(s);
    setForm(s === "new" ? EMPTY : { name: s.name, account: s.account || "", amount: String(s.amount || ""), currency: s.currency, cycle: s.cycle, billingDay: String(s.billingDay), notes: s.notes || "" });
  }

  async function save() {
    const day = Number(form.billingDay);
    if (!form.name.trim()) return say("Add a name.", false);
    if (!Number.isInteger(day) || day < 1 || day > 31) return say("Billing day must be between 1 and 31.", false);
    const body = { name: form.name.trim(), vendor: form.name.trim(), account: form.account.trim() || null, amount: Number(form.amount) || 0, currency: form.currency, cycle: form.cycle, billingDay: day, notes: form.notes.trim() || null };
    setBusy("save");
    try {
      if (editing === "new") {
        const created = await api.send<SubscriptionJSON>("/subscriptions", "POST", body);
        setSubs((p) => [...p, created]);
        say(`${created.name} added`);
      } else if (editing) {
        const upd = await api.send<SubscriptionJSON>(`/subscriptions/${editing.id}`, "PATCH", body);
        setSubs((p) => p.map((x) => (x.id === upd.id ? upd : x)));
        say("Changes saved");
      }
      setEditing(null);
    } catch (e) { say(e instanceof Error ? e.message : "That didn't save.", false); }
    setBusy("");
  }

  async function remove(s: SubscriptionJSON) {
    setBusy(s.id);
    try {
      await api.send(`/subscriptions/${s.id}`, "DELETE");
      setSubs((p) => p.filter((x) => x.id !== s.id));
      say(`${s.name} deleted`);
    } catch (e) { say(e instanceof Error ? e.message : "Couldn't delete.", false); }
    setBusy(""); setConfirmDelete(null);
  }

  async function testSlack() {
    setBusy("slack");
    try {
      const j = await api.send<{ message: string; posted: boolean }>("/reminders", "POST");
      say(j.message, j.posted || !/set up/.test(j.message));
    } catch (e) { say(e instanceof Error ? e.message : "Couldn't reach Slack.", false); }
    setBusy("");
  }

  const dueCount = subs.filter((s) => !isPaid(s)).length;

  return (
    <Page>
      <PageHeader title="Subscriptions" subtitle="Every tool we pay for, what it costs, and what's due this month."
        actions={<>
          <Btn kind="secondary" onClick={testSlack} disabled={busy === "slack"}><BellRing size={15} />{busy === "slack" ? "Sending…" : "Send Slack reminder"}</Btn>
          <Btn onClick={() => openForm("new")}><Plus size={15} />Add subscription</Btn>
        </>} />
      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
        <Stat label="Monthly spend" icon={<Wallet size={15} />} value={inr(stats.combined)} sub={`${money(stats.inrSum, "INR")} + ${money(stats.usdSum, "USD")} (at ₹${USD_INR}/$)`} />
        <Stat label="Subscriptions" icon={<Layers size={15} />} value={subs.length} sub={`across ${new Set(subs.map((s) => s.vendor.toLowerCase())).size} services`} onClick={() => setFilter("all")} />
        <Stat label="Due in the next 7 days" icon={<Clock size={15} />} tone={stats.dueSoon ? "warn" : "default"} value={stats.dueSoon} sub="unpaid renewals" onClick={() => { setOffset(0); setFilter("due"); }} />
        <Stat label="Next renewal" icon={<CalendarDays size={15} />} value={stats.next ? (stats.next.days === 0 ? "Today" : `In ${stats.next.days} day${stats.next.days === 1 ? "" : "s"}`) : "—"} sub={stats.next ? `${stats.next.s.name} · ${money(stats.next.s.amount, stats.next.s.currency)}` : "Nothing unpaid"} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-3 mb-4">
        <Card className="p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-slate-900">Spend by service</h2>
            <span className="text-xs text-slate-500">per month, in ₹</span>
          </div>
          <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-100">
            {groups.filter((g) => g.value > 0).map((g) => <div key={g.label} style={{ width: `${(g.value / groupTotal) * 100}%`, background: g.color }} title={`${g.label}: ${inr(g.value)}`} />)}
          </div>
          <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
            {groups.map((g) => (
              <li key={g.label} className="flex items-center gap-2 text-sm min-w-0">
                <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: g.color }} />
                <span className="truncate text-slate-700">{g.label}</span>
                <span className="ml-auto shrink-0 font-semibold text-slate-900 tabular-nums">{inr(g.value)}</span>
                <span className="w-9 shrink-0 text-right text-xs text-slate-400 tabular-nums">{Math.round((g.value / groupTotal) * 100)}%</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-slate-900">Paid in {monthLabel}</h2>
            <span className="text-sm font-semibold text-slate-900 tabular-nums">{pct}%</span>
          </div>
          <div className="mt-4 h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} /></div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div><div className="text-xs text-slate-500">Paid</div><div className="mt-1 text-base font-semibold text-emerald-600 tabular-nums">{paidN}</div></div>
            <div><div className="text-xs text-slate-500">Still to pay</div><div className="mt-1 text-base font-semibold text-slate-900 tabular-nums">{subs.length - paidN}</div></div>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="All subscriptions" subtitle={`${rows.length} shown · ${monthLabel}`} />
        <Toolbar right={<SearchBox value={query} onChange={setQuery} placeholder="Search services or accounts" className="w-64" />}>
          <Segmented value={filter} onChange={setFilter} options={[{ value: "due", label: `Due${dueCount ? ` · ${dueCount}` : ""}` }, { value: "paid", label: "Paid" }, { value: "all", label: "All" }]} />
          <select value={offset} onChange={(e) => setOffset(Number(e.target.value))} className={cx(inputBase, "w-auto")} aria-label="Month">
            {monthOptions.map((m) => <option key={m.o} value={m.o}>{m.label}</option>)}
          </select>
          <select value={currency} onChange={(e) => setCurrency(e.target.value as "all" | "INR" | "USD")} className={cx(inputBase, "w-auto")} aria-label="Currency">
            <option value="all">All currencies</option><option value="INR">INR only</option><option value="USD">USD only</option>
          </select>
        </Toolbar>
        {loading ? <Loading /> : rows.length === 0 ? (
          <Empty icon={filter === "due" ? <Check size={20} /> : <Search size={20} />} title={filter === "due" ? "All paid" : "Nothing found"}>{filter === "due" ? `Nothing left to pay in ${monthLabel}.` : "No subscriptions match these filters."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className={cx(thCls, "pl-5")}>Service</th><th className={thCls}>Account</th><th className={cx(thCls, "text-right")}>Amount</th><th className={thCls}>Renews</th><th className={thCls}>Status</th><th className={cx(thCls, "pr-5 text-right")}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((s) => {
                  const paid = isPaid(s);
                  const ymd = renewYmd(s.billingDay);
                  const d = daysFrom(ymd);
                  const when = paid ? "" : d < 0 ? `${-d} day${d === -1 ? "" : "s"} overdue` : d === 0 ? "Due today" : `In ${d} day${d === 1 ? "" : "s"}`;
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3"><div className="flex items-center gap-3 min-w-0"><VendorLogo name={s.name} vendor={s.vendor} /><div className="min-w-0"><div className="font-medium text-slate-900 truncate">{s.name}</div>{s.notes && <div className="text-xs text-slate-400 truncate max-w-[220px]" title={s.notes}>{s.notes}</div>}</div></div></td>
                      <td className="px-3 py-3 text-slate-600 max-w-[200px] truncate" title={s.account || ""}>{s.account || "—"}</td>
                      <td className="px-3 py-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">{money(s.amount, s.currency)}<span className="ml-1 text-xs font-normal text-slate-400">/{s.cycle === "yearly" ? "yr" : "mo"}</span></td>
                      <td className="px-3 py-3 whitespace-nowrap"><div className="text-slate-900">{Math.min(s.billingDay, lastDay)} {MON[selM]} {selY}</div>{when && <div className={cx("text-xs", d < 0 || d === 0 ? "text-red-600" : d <= 2 ? "text-amber-600" : "text-slate-400")}>{when}</div>}</td>
                      <td className="px-3 py-3">
                        <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", paid ? "bg-emerald-50 text-emerald-700" : d < 0 ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700")}>
                          <span className={cx("h-1.5 w-1.5 rounded-full", paid ? "bg-emerald-500" : d < 0 ? "bg-red-500" : "bg-amber-500")} />{paid ? "Paid" : d < 0 ? "Overdue" : "Due"}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" onClick={() => togglePaid(s)} disabled={busy === s.id}
                            className={cx("mr-1 inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-50", paid ? "border-slate-200 text-slate-500 hover:bg-slate-100" : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100")}>
                            <Check size={13} />{paid ? "Undo" : "Mark paid"}
                          </button>
                          <IconBtn title="Invoices" onClick={() => setInvoiceFor(s)}><FileText size={15} /></IconBtn>
                          <IconBtn title="Edit" onClick={() => openForm(s)}><Pencil size={15} /></IconBtn>
                          <IconBtn title="Delete" danger onClick={() => setConfirmDelete(s)}><Trash2 size={15} /></IconBtn>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editing && (
        <Modal title={editing === "new" ? "Add subscription" : `Edit ${editing.name}`} onClose={() => setEditing(null)}
          footer={<><Btn kind="secondary" onClick={() => setEditing(null)}>Cancel</Btn><Btn onClick={save} disabled={busy === "save"}>{busy === "save" ? "Saving…" : editing === "new" ? "Add subscription" : "Save changes"}</Btn></>}>
          <div className="space-y-3.5">
            <Field label="Name"><div className="flex items-center gap-2.5">{form.name.trim() && <VendorLogo key={form.name.trim().toLowerCase()} name={form.name.trim()} vendor={form.name.trim()} size={36} />}<input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Notion" className={inputCls} /></div></Field>
            <Field label="Account or seat" hint="Optional"><input value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })} placeholder="e.g. team@company.com" className={inputCls} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount"><input type="number" min={0} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0" className={inputCls} /></Field>
              <Field label="Currency"><select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} className={inputCls}><option value="INR">INR (₹)</option><option value="USD">USD ($)</option></select></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Billing day" hint="Day of the month, 1–31"><input type="number" min={1} max={31} value={form.billingDay} onChange={(e) => setForm({ ...form, billingDay: e.target.value })} className={inputCls} /></Field>
              <Field label="Billing cycle"><select value={form.cycle} onChange={(e) => setForm({ ...form, cycle: e.target.value })} className={inputCls}><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></Field>
            </div>
            <Field label="Notes" hint="Optional"><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={cx(inputCls, "h-auto py-2")} /></Field>
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title="Delete subscription?" onClose={() => setConfirmDelete(null)}
          footer={<><Btn kind="secondary" onClick={() => setConfirmDelete(null)}>Cancel</Btn><Btn kind="danger" onClick={() => remove(confirmDelete)} disabled={busy === confirmDelete.id}>Delete</Btn></>}>
          <p className="text-sm text-slate-600"><span className="font-semibold text-slate-900">{confirmDelete.name}</span>{confirmDelete.account ? ` (${confirmDelete.account})` : ""} will be removed. Its invoices stay on the Invoices page.</p>
        </Modal>
      )}

      {invoiceFor && <InvoicesModal sub={invoiceFor} onClose={() => setInvoiceFor(null)} say={say} />}
      {toast}
    </Page>
  );
}

function InvoicesModal({ sub, onClose, say }: { sub: SubscriptionJSON; onClose: () => void; say: (m: string, ok?: boolean) => void }) {
  const api = useSubtrackApi();
  const [list, setList] = useState<InvoiceJSON[] | null>(null);
  const [viewing, setViewing] = useState<InvoiceJSON | null>(null);
  const closeViewer = useCallback(() => setViewing(null), []);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    try { setList((await api.get<{ invoices: InvoiceJSON[] }>(`/subscriptions/${sub.id}/invoices`)).invoices); } catch { setList([]); }
  }, [api, sub.id]);
  useEffect(() => { void load(); }, [load]);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) return say("That file is larger than 4 MB.", false);
    setUploading(true);
    try { await api.upload(`/subscriptions/${sub.id}/invoices`, [file]); say("Invoice uploaded"); await load(); } catch (err) { say(err instanceof Error ? err.message : "Upload failed.", false); }
    setUploading(false);
  }
  async function del(inv: InvoiceJSON) {
    try { await api.send(`/invoices/${inv.id}`, "DELETE"); setList((l) => (l || []).filter((x) => x.id !== inv.id)); say("Invoice deleted"); } catch (err) { say(err instanceof Error ? err.message : "Couldn't delete.", false); }
  }

  return (
    <>
    <Modal title={`Invoices · ${sub.name}`} onClose={onClose}
      footer={<><input ref={fileRef} type="file" hidden onChange={onPick} accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt" /><Btn kind="secondary" onClick={onClose}>Close</Btn><Btn onClick={() => fileRef.current?.click()} disabled={uploading}><Upload size={15} />{uploading ? "Uploading…" : "Upload invoice"}</Btn></>}>
      {list === null ? <Loading /> : list.length === 0 ? <Empty>No invoices for {sub.name} yet.</Empty> : (
        <ul className="divide-y divide-slate-100 -my-2">
          {list.map((inv) => (
            <li key={inv.id} className="flex items-center gap-3 py-2.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500"><FileText size={16} /></span>
              <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-slate-900" title={inv.filename}>{inv.filename}</div><div className="text-xs text-slate-500">{fmtSize(inv.size)} · {new Date(inv.uploadedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</div></div>
              <IconBtn title="View" onClick={() => setViewing(inv)}><Eye size={15} /></IconBtn>
              <IconBtn title="Download" href={api.withActor(`/invoices/${inv.id}`)}><Download size={15} /></IconBtn>
              <IconBtn title="Delete" danger onClick={() => del(inv)}><Trash2 size={15} /></IconBtn>
            </li>
          ))}
        </ul>
      )}
    </Modal>
    {viewing && <InvoiceViewer key={viewing.id} invoice={viewing} onClose={closeViewer} />}
    </>
  );
}
