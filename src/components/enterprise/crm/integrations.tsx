"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ExternalLink, Loader2, Pause, Play, RefreshCw, SlidersHorizontal, Unplug, X } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { HeadCorner } from "@/components/enterprise/head/head-corner";
import { Modal } from "@/components/enterprise/sdr/accounts/ui";
import { Btn } from "@/components/enterprise/data-building/shared";
import { Unlock } from "@/components/enterprise/crm/unlock";
import { MappingModal } from "@/components/enterprise/crm/mapping";
import { crmPost, crmStatus, type CrmConn, type CrmStatus, type SyncRun } from "@/components/enterprise/crm/api";
import { PROVIDER_LABEL, type Provider, type SyncSettings } from "@/lib/crm/types";

const n = (v: number | undefined) => (v || 0).toLocaleString("en-US");
const when = (s: string | null | undefined) => (s ? new Date(s).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const BLURB: Record<Provider, string> = {
  hubspot: "Companies, contacts and deals. Sign in with an account that can manage apps in HubSpot.",
  salesforce: "Accounts, contacts, leads and opportunities. Needs an edition with API access, such as Enterprise or Unlimited.",
};

function Toggle({ on, onChange, label, hint, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <div className="min-w-0"><p className="text-[13.5px] text-slate-900">{label}</p>{hint && <p className="text-[12.5px] text-slate-500 mt-0.5">{hint}</p>}</div>
      <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
        className={cx("relative shrink-0 mt-0.5 w-9 h-5 rounded-full transition-colors disabled:opacity-50", on ? "bg-[#8B2E3A]" : "bg-slate-300")}>
        <span style={{ backgroundColor: "#ffffff" }} className={cx("absolute top-0.5 left-0.5 w-4 h-4 rounded-full transition-transform", on && "translate-x-4")} />
      </button>
    </div>
  );
}

const STATUS: Record<SyncRun["status"], { text: string; cls: string }> = {
  running: { text: "Syncing", cls: "text-slate-600" }, done: { text: "Done", cls: "text-emerald-700" }, partial: { text: "Done with problems", cls: "text-amber-800" }, error: { text: "Stopped", cls: "text-red-700" },
};

function summary(c: Record<string, number>) {
  const parts = [
    c.companiesIn ? `${n(c.companiesIn)} ${c.companiesIn === 1 ? "company" : "companies"} in` : "", c.peopleIn ? `${n(c.peopleIn)} ${c.peopleIn === 1 ? "person" : "people"} in` : "", c.created ? `${n(c.created)} created in CRM` : "", c.updated ? `${n(c.updated)} updated in CRM` : "",
    c.deletedRead ? `${n(c.deletedRead)} removed` : "", c.failed ? `${n(c.failed)} failed` : "",
  ].filter(Boolean);
  return parts.join(", ") || "No changes";
}

function History({ runs }: { runs: SyncRun[] }) {
  const [open, setOpen] = useState("");
  if (!runs.length) return <p className="px-5 py-4 text-[13px] text-slate-500">The first sync hasn&apos;t started yet.</p>;
  return (
    <ul>
      {runs.map((r) => {
        const more = r.errorCount > 0 || !!r.message;
        return (
          <li key={r.id} className="border-t border-slate-100 first:border-t-0">
            <button type="button" disabled={!more} aria-expanded={more ? open === r.id : undefined} onClick={() => setOpen(open === r.id ? "" : r.id)} className="w-full grid grid-cols-[130px_150px_1fr_16px] items-center gap-3 px-5 py-2.5 text-left text-[13px] enabled:hover:bg-slate-50">
              <span className="text-slate-600">{when(r.startedAt)}</span><span className={STATUS[r.status].cls}>{STATUS[r.status].text}</span>
              <span className="min-w-0 truncate text-slate-700">{summary(r.counts)}</span>{more && <ChevronDown size={14} className={cx("text-slate-400 transition-transform", open === r.id && "rotate-180")} />}
            </button>
            {open === r.id && (
              <div className="px-5 pb-3 space-y-1 text-[12.5px]">
                {r.message && <p className="text-slate-700">{r.message}</p>}
                {r.errors.map((e, i) => <p key={i} className="text-slate-600"><span className="font-medium text-slate-800">{e.name || e.object}:</span> {e.message}</p>)}
                {r.errorCount > r.errors.length && <p className="text-slate-500">And {n(r.errorCount - r.errors.length)} more.</p>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Connected({ actor, c, admin, reload, say, connect }: { actor: string; c: CrmConn; admin: boolean; reload: () => void; say: (ok: boolean, text: string) => void; connect: () => void }) {
  const [busy, setBusy] = useState("");
  const [modal, setModal] = useState<"" | "mapping" | "disconnect" | "overwrite">("");
  const [removeList, setRemoveList] = useState(false);
  const s = c.settings;

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action);
    const r = await crmPost(actor, { action, provider: c.provider, ...extra });
    setBusy("");
    say(r.ok, r.ok ? r.data.message || "Saved." : r.error);
    reload();
    return r.ok;
  };
  const set = (patch: Partial<SyncSettings>) => void act("settings", { settings: patch });
  const saving = busy === "settings" || !admin;

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-start justify-between gap-4 px-5 py-4 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[15px] font-semibold text-slate-900">{c.label}</h2>
            <span className={cx("text-[12px] font-medium px-2 py-0.5 rounded-full", c.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800")}>{c.status === "active" ? "Connected" : c.status === "paused" ? "Paused" : "Needs attention"}</span>
          </div>
          <p className="mt-1 text-[13px] text-slate-600">
            {c.accountUrl ? <a href={c.accountUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">{c.accountName}<ExternalLink size={12} /></a> : c.accountName}
            {c.connectedBy && <span className="text-slate-500">, connected by {c.connectedBy}</span>}
          </p>
          <p className="mt-1 text-[13px] text-slate-500" role="status">
            {c.syncing ? <span className="inline-flex items-center gap-1.5 text-slate-700"><Loader2 size={13} className="animate-spin" />{c.progress || "Syncing"}</span> : c.lastSyncAt ? `Last synced ${when(c.lastSyncAt)}${c.status === "active" && c.nextSyncAt ? `, next ${when(c.nextSyncAt)}` : ""}` : c.status === "active" ? "The first sync starts in a few seconds." : ""}
          </p>
        </div>
        {admin && (
          <div className="flex gap-2 flex-wrap">
            {c.status === "reconnect" ? <Btn variant="primary" size="sm" onClick={connect}>Connect again</Btn> : <>
              {c.status === "active" && <Btn size="sm" icon={<RefreshCw size={13} />} onClick={() => void act("syncNow")} busy={busy === "syncNow"} disabled={c.syncing}>Sync now</Btn>}
              <Btn size="sm" icon={c.status === "paused" ? <Play size={13} /> : <Pause size={13} />} onClick={() => void act(c.status === "paused" ? "resume" : "pause")} busy={busy === "pause" || busy === "resume"}>{c.status === "paused" ? "Resume" : "Pause"}</Btn>
              <Btn size="sm" icon={<SlidersHorizontal size={13} />} onClick={() => setModal("mapping")}>Field mapping</Btn></>}
            <Btn size="sm" icon={<Unplug size={13} />} onClick={() => { setRemoveList(false); setModal("disconnect"); }}>Disconnect</Btn>
          </div>
        )}
      </div>
      {c.lastError && <p role="alert" className="mx-5 mb-4 rounded-lg bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900">{c.lastError}</p>}

      <div className="flex gap-x-8 gap-y-2 flex-wrap border-t border-slate-100 px-5 py-3.5 text-[13px] text-slate-600">
        <span><b className="font-semibold text-slate-900">{n(c.totals?.companies)}</b> {c.totals?.companies === 1 ? "company" : "companies"}</span><span><b className="font-semibold text-slate-900">{n(c.totals?.people)}</b> {c.totals?.people === 1 ? "person" : "people"}</span><span><b className="font-semibold text-slate-900">{n(c.totals?.deals)}</b> {c.provider === "salesforce" ? (c.totals?.deals === 1 ? "opportunity" : "opportunities") : c.totals?.deals === 1 ? "deal" : "deals"}</span>
        {!!c.withoutWebsite && <span title="Harvin identifies companies by website. These are still used for matching.">{n(c.withoutWebsite)} without a website, not shown in Harvin</span>}
        {c.listId && <Link href={`/data-building/lists?list=${encodeURIComponent(c.listId)}`} className="font-medium text-[#8B2E3A] hover:underline">Open in Harvin</Link>}
      </div>

      {s && (
        <div className="grid md:grid-cols-2 gap-x-10 border-t border-slate-100 px-5 py-4">
          <div>
            <p className="text-[13px] font-semibold text-slate-900">{c.label} to Harvin</p>
            <Toggle on={s.pull} disabled={saving} onChange={(v) => set({ pull: v })} label="Bring in companies and people" hint={`They appear as a list called “${c.label} companies and people”.`} />
            <Toggle on={s.excludeCustomers} disabled={saving || !s.pull} onChange={(v) => set({ excludeCustomers: v })} label="Leave customers and open deals out of new searches" />
            <Toggle on={s.excludeExisting} disabled={saving || !s.pull} onChange={(v) => set({ excludeExisting: v })} label="Leave every company in the CRM out of new searches" />
          </div>
          <div className="max-md:mt-4 max-md:border-t max-md:border-slate-100 max-md:pt-4">
            <p className="text-[13px] font-semibold text-slate-900">Harvin to {c.label}</p>
            <Toggle on={s.push} disabled={saving} onChange={(v) => set({ push: v })} label="Send new details and synced lists" hint="Fills blank fields with what Harvin finds." />
            <Toggle on={s.allLists} disabled={saving || !s.push} onChange={(v) => set({ allLists: v })} label="Send every saved list" hint="Otherwise, pick lists with Send to CRM." />
            <Toggle on={s.createNew} disabled={saving} onChange={(v) => set({ createNew: v })} label="Create records that don't exist yet" />
            <Toggle on={s.peopleNeedEmail} disabled={saving || !s.createNew} onChange={(v) => set({ peopleNeedEmail: v })} label="Only create people who have an email" />
            {c.provider === "salesforce" && <Toggle on={s.peopleAs === "lead"} disabled={saving || !s.createNew} onChange={(v) => set({ peopleAs: v ? "lead" : "contact" })} label="Create people as Leads" hint="Otherwise they're created as Contacts on the account." />}
            <Toggle on={s.overwrite} disabled={saving} onChange={(v) => (v ? setModal("overwrite") : set({ overwrite: false }))} label="Replace existing CRM values" hint="Off means your team's edits always win." />
          </div>
        </div>
      )}

      {c.lists.length > 0 && (
        <div className="border-t border-slate-100 px-5 py-4">
          <p className="text-[13px] font-semibold text-slate-900 mb-2">Lists going to {c.label}</p>
          <ul className="space-y-1">
            {c.lists.map((l) => (
              <li key={l.id} className="flex items-center gap-3 text-[13px] text-slate-700">
                <span className="min-w-0 truncate">{l.name || "List"}</span><span className="text-slate-500">{l.once ? "Sending once" : "Stays in sync"}</span>
                <button type="button" aria-label={`Stop sending ${l.name || "this list"}`} title="Stop" disabled={!!busy} onClick={() => void act("stopList", { listId: l.id })} className="grid place-items-center w-6 h-6 rounded text-slate-400 hover:bg-slate-100 hover:text-slate-900"><X size={13} /></button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {c.runs && <div className="border-t border-slate-100"><p className="px-5 pt-4 pb-2 text-[13px] font-semibold text-slate-900">Recent syncs</p><div className="max-h-[320px] overflow-y-auto"><History runs={c.runs} /></div></div>}

      {modal === "mapping" && <MappingModal actor={actor} provider={c.provider} onClose={() => setModal("")} onSaved={(m) => { setModal(""); say(true, m); reload(); }} />}
      {modal === "overwrite" && (
        <Modal title="Replace existing CRM values?" onClose={() => setModal("")} width={460}
          footer={<><Btn onClick={() => setModal("")}>Cancel</Btn><Btn variant="danger" busy={busy === "settings"} onClick={() => void act("settings", { settings: { overwrite: true } }).then(() => setModal(""))}>Replace values</Btn></>}>
          <p className="text-[13.5px] text-slate-700">When Harvin has a different value for a mapped field, it replaces what&apos;s in {c.label}, including values your team typed. Names, emails and websites are never replaced. Replaced values can only be restored from {c.label}&apos;s own history.</p>
        </Modal>
      )}
      {modal === "disconnect" && (
        <Modal title={`Disconnect ${c.label}?`} onClose={() => setModal("")} width={480}
          footer={<><Btn onClick={() => setModal("")}>Cancel</Btn><Btn variant="danger" busy={busy === "disconnect"} onClick={() => void act("disconnect", { deleteImported: removeList }).then((ok) => { if (ok) setModal(""); })}>Disconnect</Btn></>}>
          <p className="text-[13.5px] text-slate-700">Syncing stops and Harvin loses access. Nothing in {c.label} is changed. Your sync settings and history are removed, and {c.label} customers are no longer left out of new searches.</p>
          <label className="mt-4 flex items-start gap-2.5 text-[13.5px] text-slate-800 cursor-pointer"><input type="checkbox" checked={removeList} onChange={(e) => setRemoveList(e.target.checked)} className="mt-0.5 accent-[#8B2E3A]" />Also delete the companies and people that came from {c.label}</label>
        </Modal>
      )}
    </section>
  );
}

export default function Integrations({ actor }: { actor: string }) {
  const [status, setStatus] = useState<CrmStatus | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [starting, setStarting] = useState("");
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const r = await crmStatus(actor);
    setFailed(!r.ok);
    if (r.ok) setStatus(r.data); else setNote({ ok: false, text: r.error });
  }, [actor]);
  const say = useCallback((ok: boolean, text: string) => setNote({ ok, text }), []);

  useEffect(() => { const t = window.setTimeout(() => {
    void load();
    const q = new URLSearchParams(window.location.search), problem = q.get("problem"), connected = q.get("connected");
    if (connected === "hubspot" || connected === "salesforce") setNote({ ok: true, text: `${PROVIDER_LABEL[connected]} is connected. The first sync is starting now.` });
    else if (problem) setNote({ ok: false, text: problem.slice(0, 300) });
    if (problem || connected) window.history.replaceState(null, "", window.location.pathname);
  }, 0); return () => window.clearTimeout(t); }, [load]);

  const busy = !!status?.connections.some((c) => c.syncing || (c.status === "active" && !c.lastSyncAt));
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, busy ? 4000 : 30_000);
    return () => window.clearInterval(t);
  }, [busy, load]);

  const connect = async (provider: Provider, sandbox = false) => {
    setStarting(`${provider}${sandbox}`);
    const r = await crmPost<{ url: string }>(actor, { action: "connect", provider, sandbox });
    if (r.ok) { window.location.assign(r.data.url); return; }
    setStarting(""); say(false, r.error);
    if (r.locked) void load();
  };

  const open = !!status && status.included && status.unlocked;
  return (
    <div className="px-8 pt-6 pb-10 max-w-[1100px] space-y-5">
      <div className="flex items-center justify-between gap-4 flex-wrap"><h1 className="text-[22px] leading-tight font-semibold tracking-tight text-slate-900">Integrations</h1><HeadCorner /></div>
      <p className="text-[14px] text-slate-600 max-w-[760px]">Connect HubSpot or Salesforce and keep both sides up to date. Changes sync about every 10 minutes, and syncing is free.</p>
      {note && <p role={note.ok ? "status" : "alert"} className={cx("flex items-start justify-between gap-3 rounded-lg px-4 py-2.5 text-[13.5px]", note.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800")}>{note.text}<button type="button" aria-label="Dismiss" onClick={() => setNote(null)} className="shrink-0 mt-0.5"><X size={14} /></button></p>}
      {!status && !failed && <div className="py-16 grid place-items-center text-slate-400"><Loader2 size={20} className="animate-spin" aria-label="Loading" /></div>}

      {status && !status.included && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <p className="text-[15px] font-semibold text-slate-900">CRM sync is included from the Growth plan</p>
          <p className="text-[13.5px] text-slate-600">{status.connections.length ? "Your connection is kept, but nothing syncs until you upgrade." : "Upgrade to connect HubSpot or Salesforce."}</p>
          <Link href="/billing" className="inline-flex items-center h-9 px-4 rounded-lg bg-[#8B2E3A] text-white text-[13px] font-semibold hover:bg-[#7A2833]">See plans</Link>
        </section>
      )}
      {status && !status.unlocked && (status.included || status.connections.length > 0) && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 max-w-[620px]">
          <p className="text-[15px] font-semibold text-slate-900">Confirm it&apos;s you</p>
          <Unlock actor={actor} onDone={() => void load()} />
        </section>
      )}
      {status?.unlocked && status.connections.map((c) => <Connected key={c.provider} actor={actor} c={c} admin={status.admin} reload={() => void load()} say={say} connect={() => void connect(c.provider)} />)}
      {open && status.available.filter((a) => !status.connections.some((c) => c.provider === a.provider)).map((a) => (
        <section key={a.provider} className="rounded-xl border border-slate-200 bg-white px-5 py-4 flex items-center justify-between gap-4 flex-wrap">
          <div className="min-w-0"><h2 className="text-[15px] font-semibold text-slate-900">{a.label}</h2><p className="mt-1 text-[13px] text-slate-600">{BLURB[a.provider]}</p></div>
          {!a.ready ? <span className="text-[13px] text-slate-500">Coming soon</span> : !status.admin ? <span className="text-[13px] text-slate-500">Ask your workspace admin to connect this</span> : (
            <div className="flex gap-2">
              {a.provider === "salesforce" && <Btn size="sm" onClick={() => void connect(a.provider, true)} busy={starting === "salesforcetrue"} disabled={!!starting}>Connect a sandbox</Btn>}
              <Btn size="sm" variant="primary" onClick={() => void connect(a.provider)} busy={starting === `${a.provider}false`} disabled={!!starting}>Connect {a.label}</Btn>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
