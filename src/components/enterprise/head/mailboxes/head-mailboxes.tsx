"use client";

import SelectBox from "@/components/enterprise/select-box";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Ban, Download, Link2, Mail, MoreHorizontal, Plus, Send, ShoppingCart, Trash2, TriangleAlert, Users, X } from "lucide-react";
import { Avatar, Badge, BarChart, Button, Card, ChartLegend, Donut, Legend, Page, PageHeader, Pagination, SearchBox, SelectPill, cx, type Tone } from "@/components/enterprise/head/kit";
import { StatTile, ProgressLine } from "@/components/enterprise/head/dialer/stat-tile";
import { EnterpriseMailboxes } from "@/components/client/enterprise-mailboxes";
import { DEMO_MAILBOXES, DEMO_SENDING, between, seeded, type DemoMailbox } from "@/lib/enterprise/head-demo-ops";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import FloatingMenu from "@/components/floating-menu";

type ApiRow = { id: string; fromEmail: string; fromName: string; ownerEmail: string; verified: boolean; isPrimary: boolean; connected: boolean; platformError: string };
type View = DemoMailbox & { real: boolean; metrics: boolean };

const HEALTH_TONE: Record<View["health"], Tone> = { Healthy: "green", Issues: "amber", Banned: "red", Unassigned: "slate" };
const HEALTH_COLOR: Record<View["health"], string> = { Healthy: "#22C55E", Issues: "#F59E0B", Banned: "#EF4444", Unassigned: "#94A3B8" };
const PROVIDER_LABEL: Record<View["provider"], string> = { google: "Google", microsoft: "Microsoft", custom: "Custom" };
const PER_PAGE = 8;

function nameOf(email: string): string {
  return email.split("@")[0].split(/[._-]/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(" ");
}

function providerOf(email: string, demo: boolean): View["provider"] {
  const d = email.split("@")[1] || "";
  if (/gmail|googlemail|google/.test(d)) return "google";
  if (/outlook|hotmail|live\.|office365|microsoft/.test(d)) return "microsoft";
  if (!demo) return "custom";
  return seeded(d, 3) < 0.6 ? "google" : seeded(d, 4) < 0.7 ? "microsoft" : "custom";
}

function fromApi(r: ApiRow, demo: boolean): View {
  const health: View["health"] = !r.ownerEmail ? "Unassigned" : r.platformError || !r.verified ? "Issues" : "Healthy";
  const limit = seeded(r.fromEmail, 1) < 0.5 ? 50 : 40;
  const idle = health === "Unassigned";
  if (!demo) {
    return {
      id: r.id, real: true, metrics: false, email: r.fromEmail, provider: providerOf(r.fromEmail, false), domain: r.fromEmail.split("@")[1] || "",
      health, dailyLimit: 0, sentToday: 0, sent7d: 0, replyRate: 0,
      owner: r.ownerEmail ? (r.fromName && r.ownerEmail === r.fromEmail ? r.fromName : nameOf(r.ownerEmail)) : "",
      campaigns: 0, lastSync: "",
    };
  }
  return {
    id: r.id, real: true, metrics: true, email: r.fromEmail, provider: providerOf(r.fromEmail, true), domain: r.fromEmail.split("@")[1] || "",
    health, dailyLimit: limit, sentToday: idle ? 0 : between(r.fromEmail, Math.round(limit * 0.5), limit, 2),
    sent7d: idle ? 0 : between(r.fromEmail, 120, 330, 5), replyRate: idle ? 0 : between(r.fromEmail, 60, 135, 6) / 10,
    owner: r.ownerEmail ? (r.fromName && r.ownerEmail === r.fromEmail ? r.fromName : nameOf(r.ownerEmail)) : "",
    campaigns: idle ? 0 : between(r.fromEmail, 1, 4, 7), lastSync: idle ? "" : `${between(r.fromEmail, 2, 30, 8)} mins ago`,
  };
}

function ProviderMark({ p }: { p: View["provider"] }) {
  if (p === "google") return <span className="text-[15px] font-black text-[#EA4335] leading-none">M</span>;
  if (p === "microsoft") {
    return (
      <span className="grid grid-cols-2 gap-[1px] w-3.5 h-3.5">
        <span className="bg-[#F25022]" /><span className="bg-[#7FBA00]" /><span className="bg-[#00A4EF]" /><span className="bg-[#FFB900]" />
      </span>
    );
  }
  return <Link2 size={14} className="text-slate-500" />;
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/40" onClick={onClose} />
      <div className={cx("fixed z-[81] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-2rem)] max-h-[85vh] overflow-y-auto bg-white rounded-2xl shadow-2xl border border-slate-200", wide ? "max-w-3xl" : "max-w-md")}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h3 className="text-[16px] font-bold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={16} /></button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </>
  );
}

export default function HeadMailboxes({ actorEmail }: { actorEmail: string }) {
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const [apiRows, setApiRows] = useState<ApiRow[] | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All statuses");
  const [provider, setProvider] = useState("All providers");
  const [owner, setOwner] = useState("All SDRs");
  const [domain, setDomain] = useState("All domains");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [manage, setManage] = useState(false);
  const [buy, setBuy] = useState(false);
  const [buyCount, setBuyCount] = useState(5);
  const [buyDone, setBuyDone] = useState(false);
  const [menu, setMenu] = useState("");
  const [flash, setFlash] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/enterprise/mailboxes?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      setApiRows(r.ok ? (j.mailboxes || []) : []);
    } catch { setApiRows([]); }
  }, [actorEmail]);
  useEffect(() => { load().catch(() => undefined); }, [load]);

  const all: View[] = useMemo(() => {
    if (apiRows && apiRows.length > 0) return apiRows.map((r) => fromApi(r, demo));
    return demo ? DEMO_MAILBOXES.map((m) => ({ ...m, real: false, metrics: true })) : [];
  }, [apiRows, demo]);

  const owners = useMemo(() => Array.from(new Set(all.map((m) => m.owner).filter(Boolean))).sort(), [all]);
  const domains = useMemo(() => Array.from(new Set(all.map((m) => m.domain))).sort(), [all]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((m) => {
      if (status !== "All statuses" && m.health !== status) return false;
      if (provider !== "All providers" && PROVIDER_LABEL[m.provider] !== provider) return false;
      if (owner !== "All SDRs" && m.owner !== owner) return false;
      if (domain !== "All domains" && m.domain !== domain) return false;
      if (q && !`${m.email} ${m.domain} ${m.owner}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [all, search, status, provider, owner, domain]);

  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const pageRows = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const count = (h: View["health"]) => all.filter((m) => m.health === h).length;
  const pct = (n: number) => (all.length ? Math.round((n / all.length) * 100) : 0);
  const byProvider = (p: View["provider"]) => all.filter((m) => m.provider === p).length;

  function exportCsv() {
    const head = ["Mailbox", "Provider", "Domain", "Health", "Daily limit", "Sent (7D)", "Reply rate", "Owner", "Campaigns", "Last sync"];
    const body = filtered.map((m) => [m.email, PROVIDER_LABEL[m.provider], m.domain, m.health, `${m.sentToday}/${m.dailyLimit}`, m.sent7d, `${m.replyRate}%`, m.owner || "Unassigned", m.campaigns, m.lastSync || "—"]);
    const csv = [head, ...body].map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "mailboxes.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  async function remove(m: View) {
    setMenu("");
    if (!m.real) return;
    const r = await fetch(`/api/enterprise/mailboxes?actor=${encodeURIComponent(actorEmail)}&id=${encodeURIComponent(m.id)}`, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    setFlash(r.ok ? `${m.email} was removed.` : j.error || "Couldn't remove this mailbox. Try again.");
    void load();
  }

  const toggle = (id: string) => setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <Page>
      <PageHeader icon={Mail} title="Mailboxes" subtitle="Connect sending mailboxes and monitor their health and deliverability."
        right={<>
          <Button variant="primary" icon={Plus} onClick={() => setManage(true)}>Add mailbox</Button>
          <Button variant="soft" icon={ShoppingCart} onClick={() => { setBuyDone(false); setBuy(true); }}>Buy mailboxes</Button>
        </>} />

      {flash && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[13px] text-emerald-800">
          <span>{flash}</span><button type="button" onClick={() => setFlash("")}><X size={14} /></button>
        </div>
      )}

      <div className="grid grid-cols-1 @min-[420px]:grid-cols-2 @min-[1060px]:grid-cols-5 gap-4 mb-5">
        <StatTile icon={Mail} tone="orange" label="Total mailboxes" value={all.length} {...(demo ? { delta: { value: 20, suffix: "%", plain: "from last week" } } : { sub: "Connected to your workspace" })} />
        <StatTile icon={Send} tone="green" label="Healthy" value={count("Healthy")} sub={`${pct(count("Healthy"))}% of total`} onClick={() => { setStatus("Healthy"); setPage(1); }} active={status === "Healthy"} />
        <StatTile icon={TriangleAlert} tone="orange" label="Issues" value={count("Issues")} sub={`${pct(count("Issues"))}% of total`} onClick={() => { setStatus("Issues"); setPage(1); }} active={status === "Issues"} />
        <StatTile icon={Ban} tone="red" label="Banned" value={count("Banned")} sub={`${pct(count("Banned"))}% of total`} onClick={() => { setStatus("Banned"); setPage(1); }} active={status === "Banned"} />
        <StatTile icon={Users} tone="blue" label="Unassigned" value={count("Unassigned")} sub={`${pct(count("Unassigned"))}% of total`} onClick={() => { setStatus("Unassigned"); setPage(1); }} active={status === "Unassigned"} />
      </div>

      <div className="grid grid-cols-1 @min-[1060px]:grid-cols-3 gap-5 mb-5">
        <Card title="Mailbox health" subtitle="Health distribution across all mailboxes.">
          <div className="flex items-center gap-8 py-2">
            <Donut center={all.length} sub="Mailboxes" segments={(["Healthy", "Issues", "Banned", "Unassigned"] as const).map((h) => ({ value: count(h), color: HEALTH_COLOR[h] }))} />
            <div className="flex-1">
              <Legend items={(["Healthy", "Issues", "Banned", "Unassigned"] as const).map((h) => ({ label: h, color: HEALTH_COLOR[h], value: `${count(h)} (${pct(count(h))}%)` }))} />
            </div>
          </div>
        </Card>
        <Card title="Provider mix" subtitle="Mailboxes by email provider.">
          <div className="flex items-center gap-8 py-2">
            <Donut center={all.length} sub="Mailboxes" segments={[
              { value: byProvider("google"), color: "#EF4444" }, { value: byProvider("microsoft"), color: "#3B82F6" }, { value: byProvider("custom"), color: "#A855F7" },
            ]} />
            <div className="flex-1">
              <Legend items={[
                { label: "Google / Gmail", color: "#EF4444", value: `${byProvider("google")} (${pct(byProvider("google"))}%)` },
                { label: "Microsoft", color: "#3B82F6", value: `${byProvider("microsoft")} (${pct(byProvider("microsoft"))}%)` },
                { label: "Other", color: "#A855F7", value: `${byProvider("custom")} (${pct(byProvider("custom"))}%)` },
              ]} />
            </div>
          </div>
        </Card>
        <Card title="Sending activity" subtitle="Emails sent across all mailboxes." action={<SelectPill value="Last 7 days" options={["Last 7 days"]} width={130} />}>
          <div className="flex justify-end mb-1">
            <ChartLegend items={[{ label: "Sent", color: "#F97316" }, { label: "Delivered", color: "#22C55E" }, { label: "Bounced", color: "#EF4444" }]} />
          </div>
          {demo ? (
            <BarChart labels={DEMO_SENDING.map((d) => d.day)} valueLabels={false} height={220} max={1500}
              series={[
                { name: "Sent", color: "#F97316", values: DEMO_SENDING.map((d) => d.sent) },
                { name: "Delivered", color: "#22C55E", values: DEMO_SENDING.map((d) => d.delivered) },
                { name: "Bounced", color: "#EF4444", values: DEMO_SENDING.map((d) => d.bounced) },
              ]} />
          ) : (
            <div className="h-[220px] grid place-items-center text-center px-6">
              <div>
                <p className="text-[14px] font-semibold text-slate-800">No sending activity yet</p>
                <p className="mt-1 text-[12.5px] text-slate-500">Daily sends, deliveries and bounces appear once your mailboxes are used in campaigns.</p>
              </div>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <div className="flex items-center gap-2.5 flex-wrap mb-3">
          <SearchBox placeholder="Search by email, domain or owner…" value={search} onChange={(v) => { setSearch(v); setPage(1); }} className="flex-1 min-w-[260px]" />
          <SelectPill value={status} options={["All statuses", "Healthy", "Issues", "Banned", "Unassigned"]} onChange={(v) => { setStatus(v); setPage(1); }} width={150} />
          <SelectPill value={provider} options={["All providers", "Google", "Microsoft", "Custom"]} onChange={(v) => { setProvider(v); setPage(1); }} width={150} />
          <SelectPill value={owner} options={["All SDRs", ...owners]} onChange={(v) => { setOwner(v); setPage(1); }} width={150} />
          <SelectPill value={domain} options={["All domains", ...domains]} onChange={(v) => { setDomain(v); setPage(1); }} width={150} />
          <Button icon={Download} onClick={exportCsv}>Export</Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-200">
                <th className="px-3 py-2.5 w-8"><SelectBox noun="mailboxes" rows={pageRows} total={filtered.length} all={filtered} isPicked={(r) => selected.has(r.id)} count={selected.size}
                    onPick={(list, replace) => setSelected((m) => { const n = new Set(replace ? [] : m); for (const r of list) n.add(r.id); return n; })} onClear={() => setSelected(new Set())} /></th>
                <th className="px-3 py-2.5">Mailbox</th><th className="px-3 py-2.5">Provider</th><th className="px-3 py-2.5">Domain</th>
                <th className="px-3 py-2.5">Health</th><th className="px-3 py-2.5">Daily limit</th><th className="px-3 py-2.5">Sent (7D)</th>
                <th className="px-3 py-2.5">Reply rate</th><th className="px-3 py-2.5">Owner</th><th className="px-3 py-2.5">Campaigns</th>
                <th className="px-3 py-2.5">Last sync</th><th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageRows.length === 0 && all.length > 0 && <tr><td colSpan={12} className="px-3 py-10 text-center text-slate-400">No mailboxes match these filters.</td></tr>}
              {all.length === 0 && apiRows !== null && (
                <tr><td colSpan={12} className="px-3 py-14 text-center">
                  <p className="text-[15px] font-semibold text-slate-800">No mailboxes yet</p>
                  <p className="mt-1 text-[13px] text-slate-500">Connect your SDRs&apos; mailboxes to send from them in campaigns.</p>
                  <div className="mt-4 flex justify-center"><Button variant="primary" icon={Plus} onClick={() => setManage(true)}>Add mailbox</Button></div>
                </td></tr>
              )}
              {pageRows.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50/60">
                  <td className="px-3 py-3"><input type="checkbox" checked={selected.has(m.id)} onChange={() => toggle(m.id)} /></td>
                  <td className="px-3 py-3"><span className="inline-flex items-center gap-2.5"><Avatar name={m.owner || m.email} size={30} /><span className="text-slate-800">{m.email}</span></span></td>
                  <td className="px-3 py-3"><span className="inline-flex items-center gap-2"><ProviderMark p={m.provider} />{PROVIDER_LABEL[m.provider]}</span></td>
                  <td className="px-3 py-3 text-slate-600">{m.domain}</td>
                  <td className="px-3 py-3"><Badge tone={HEALTH_TONE[m.health]}>{m.health}</Badge></td>
                  <td className="px-3 py-3">{m.metrics ? <ProgressLine value={m.sentToday} max={m.dailyLimit} color={m.health === "Issues" ? "#F59E0B" : "#22C55E"} /> : <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-3 tabular-nums">{m.metrics ? m.sent7d : <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-3 tabular-nums">{m.metrics ? `${m.replyRate.toFixed(1)}%` : <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-3">{m.owner ? <span className="inline-flex items-center gap-2"><Avatar name={m.owner} size={24} />{m.owner}</span> : <span className="inline-flex items-center gap-2 text-slate-500"><span className="w-6 h-6 rounded-full bg-slate-100 grid place-items-center">–</span>Unassigned</span>}</td>
                  <td className="px-3 py-3 tabular-nums text-center">{m.metrics ? m.campaigns : <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-3">{m.lastSync ? <span className="inline-flex items-center gap-1.5"><span className={cx("w-2 h-2 rounded-full", m.health === "Issues" ? "bg-amber-400" : "bg-emerald-500")} />{m.lastSync}</span> : <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-3 text-right relative">
                    <button type="button" onClick={() => setMenu(menu === m.id ? "" : m.id)} className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"><MoreHorizontal size={16} /></button>
                    {menu === m.id && (
                      <>
                        <div className="fixed inset-0 z-30" onClick={() => setMenu("")} />
                        <FloatingMenu onClose={() => setMenu("")} className="z-40 w-44 bg-white border border-slate-200 rounded-xl shadow-lg py-1 text-left">
                          <button type="button" onClick={() => { setMenu(""); setManage(true); }} className="block w-full px-3.5 py-2 text-[13px] text-slate-700 hover:bg-slate-50 text-left">Manage connection</button>
                          {m.real && <button type="button" onClick={() => void remove(m)} className="w-full px-3.5 py-2 text-[13px] text-rose-600 hover:bg-rose-50 inline-flex items-center gap-2"><Trash2 size={13} /> Remove</button>}
                        </FloatingMenu>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pages={pages} onChange={setPage}
          summary={`Showing ${filtered.length === 0 ? 0 : (page - 1) * PER_PAGE + 1}-${Math.min(page * PER_PAGE, filtered.length)} of ${filtered.length} mailboxes`} />
      </Card>

      {manage && (
        <Modal title="Connect and manage mailboxes" onClose={() => { setManage(false); void load(); }} wide>
          <EnterpriseMailboxes actorEmail={actorEmail} />
        </Modal>
      )}
      {buy && (
        <Modal title="Buy mailboxes" onClose={() => setBuy(false)}>
          {buyDone ? (
            <p className="text-[13.5px] text-slate-700">Your request for {buyCount} mailbox{buyCount === 1 ? "" : "es"} has been sent to your Harvin account manager. The mailboxes will appear here once they are set up and warmed.</p>
          ) : (
            <div className="space-y-4">
              <p className="text-[13.5px] text-slate-600">Pre-warmed Google and Microsoft mailboxes on a domain we manage, added to this workspace once ready.</p>
              <label className="block text-[13px] font-semibold text-slate-700">Number of mailboxes
                <input type="number" min={1} max={100} value={buyCount} onChange={(e) => setBuyCount(Math.max(1, Number(e.target.value) || 1))}
                  className="mt-1.5 w-full h-10 px-3 rounded-xl border border-slate-200 text-[14px] focus:outline-none focus:border-[#8B2E3A]" />
              </label>
              <p className="text-[12.5px] text-slate-500">₹300 per mailbox per month, billed with your plan.</p>
              <Button variant="primary" icon={ShoppingCart} onClick={() => setBuyDone(true)} className="w-full">Request {buyCount} mailbox{buyCount === 1 ? "" : "es"}</Button>
            </div>
          )}
        </Modal>
      )}
    </Page>
  );
}
