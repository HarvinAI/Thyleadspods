"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Send } from "lucide-react";
import { Modal } from "@/components/enterprise/sdr/accounts/ui";
import { Btn } from "@/components/enterprise/data-building/shared";
import { cx } from "@/components/enterprise/head/kit";
import { Unlock } from "@/components/enterprise/crm/unlock";
import { crmPost, crmStatus, type CrmStatus } from "@/components/enterprise/crm/api";
import type { Provider } from "@/lib/crm/types";

export function SendToCrm({ actor, listId, listName, onClose, say }: { actor: string; listId: string; listName: string; onClose: () => void; say: (ok: boolean, text: string) => void }) {
  const [status, setStatus] = useState<CrmStatus | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Provider | "">("");
  const [what, setWhat] = useState<"both" | "companies" | "people">("both");
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const r = await crmStatus(actor);
    if (r.ok) setStatus(r.data); else setError(r.error);
  }, [actor]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(t); }, [load]);

  const conns = status?.connections || [];
  const conn = conns.find((c) => c.provider === picked) || conns.find((c) => c.status === "active") || conns[0];
  const synced = conn?.lists.find((l) => l.id === listId && !l.once);

  const run = async (action: "sendList" | "stopList") => {
    if (!conn) return;
    setBusy(action); setError("");
    const r = await crmPost(actor, { action, provider: conn.provider, listId, companies: what !== "people", people: what !== "companies", keep });
    setBusy("");
    if (r.ok) { say(true, r.data.message || "Done."); onClose(); return; }
    if (r.locked) { void load(); return; }
    setError(r.error);
  };

  const ready = !!status && status.included && !!conn && status.unlocked;
  const option = (on: boolean) => cx("h-9 px-3.5 rounded-lg border text-[13px] font-medium", on ? "border-[#8B2E3A] bg-[#FAEFF1] text-[#8B2E3A]" : "border-slate-200 text-slate-700 hover:border-slate-300");
  return (
    <Modal title="Send to CRM" subtitle={listName} onClose={onClose} width={480}
      footer={ready ? <>{synced && <Btn onClick={() => void run("stopList")} busy={busy === "stopList"}>Stop syncing</Btn>}<Btn variant="primary" onClick={() => void run("sendList")} busy={busy === "sendList"} disabled={conn.status !== "active"} icon={<Send size={14} />}>{keep ? "Keep in sync" : `Send to ${conn.label}`}</Btn></> : undefined}>
      {!status && !error && <div className="py-8 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" aria-label="Loading" /></div>}
      {error && <p role="alert" className="mb-3 text-[13px] text-red-700">{error}</p>}
      {status && !status.included && <p className="text-[13.5px] text-slate-700">CRM sync is included from the Growth plan. <Link href="/billing" className="font-medium text-[#8B2E3A] hover:underline">See plans</Link></p>}
      {status?.included && !conn && <p className="text-[13.5px] text-slate-700">{status.admin ? <>No CRM is connected yet. <Link href="/integrations" className="font-medium text-[#8B2E3A] hover:underline">Connect HubSpot or Salesforce</Link></> : "No CRM is connected yet. Ask your workspace admin to connect HubSpot or Salesforce in Integrations."}</p>}
      {status?.included && conn && !status.unlocked && <Unlock actor={actor} onDone={() => void load()} />}
      {ready && (
        <div className="space-y-4">
          {conns.length > 1 && <div role="group" aria-label="CRM" className="flex gap-2">{conns.map((c) => <button key={c.provider} type="button" aria-pressed={c === conn} onClick={() => setPicked(c.provider)} className={option(c === conn)}>{c.label}</button>)}</div>}
          {conn.status !== "active" && <p className="text-[13px] text-amber-800">{conn.status === "paused" ? `${conn.label} sync is paused.` : `${conn.label} needs to be connected again.`} An admin can fix this in Integrations.</p>}
          {synced && <p className="text-[13px] text-slate-600">This list already stays in sync with {conn.label}.</p>}
          <div role="group" aria-label="What to send" className="flex gap-2 flex-wrap">
            {([["both", "Companies and people"], ["companies", "Companies"], ["people", "People"]] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={what === v} onClick={() => setWhat(v)} className={option(what === v)}>{l}</button>)}
          </div>
          <label className="flex items-start gap-2.5 text-[13.5px] text-slate-800 cursor-pointer">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="mt-0.5 accent-[#8B2E3A]" />
            <span>Keep this list in sync<span className="block text-[12.5px] text-slate-500">New companies, people and details go to {conn.label} on their own.</span></span>
          </label>
          <p className="text-[12.5px] text-slate-500">Records already in {conn.label} are matched, not duplicated.</p>
        </div>
      )}
    </Modal>
  );
}
