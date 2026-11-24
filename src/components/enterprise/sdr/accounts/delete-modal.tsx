"use client";

import { useEffect, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { GhostBtn, Modal } from "@/components/enterprise/sdr/accounts/ui";

function DangerBtn({ children, onClick, busy, disabled }: { children: React.ReactNode; onClick: () => void; busy?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled}
      className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-rose-600 text-white text-[13.5px] font-semibold hover:bg-rose-700 disabled:opacity-60">
      {busy ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}{children}
    </button>
  );
}

export function DeleteAccountsModal({ actor, rows, onClose, onDone }: {
  actor: string;
  rows: Array<{ projectId: string; domain: string; name: string }>;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [leadCount, setLeadCount] = useState<number | null>(null);
  const [alsoLeads, setAlsoLeads] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const items = rows.map((r) => ({ projectId: r.projectId, domain: r.domain }));

  useEffect(() => {
    let off = false;
    fetch("/api/sdr/accounts/delete", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, items: rows.map((r) => ({ projectId: r.projectId, domain: r.domain })), preview: true }),
    })
      .then((r) => r.json())
      .then((j) => { if (!off) { if (j.error) setErr(j.error); setLeadCount(Number(j.leads) || 0); } })
      .catch(() => { if (!off) setLeadCount(0); });
    return () => { off = true; };
  }, [actor, rows]);

  async function run() {
    setBusy(true); setErr("");
    const r = await fetch("/api/sdr/accounts/delete", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, items, alsoLeads }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setErr(j.error || "Couldn't delete these accounts."); return; }
    const a = Number(j.accounts) || 0;
    const l = Number(j.leads) || 0;
    onDone(`Deleted ${a} account${a === 1 ? "" : "s"}${l ? ` and ${l} lead${l === 1 ? "" : "s"}` : ""}.`);
  }

  const n = rows.length;
  const what = n === 1 ? rows[0].name || rows[0].domain : `${n} accounts`;
  return (
    <Modal title={n === 1 ? "Delete this account?" : `Delete ${n} accounts?`} onClose={onClose}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><DangerBtn onClick={() => void run()} busy={busy} disabled={leadCount === null}>Delete {n === 1 ? "account" : `${n} accounts`}</DangerBtn></>}>
      <div className="space-y-4">
        <p className="text-[13.5px] text-slate-700">
          <b>{what}</b> will be removed from your accounts. Use this for accounts imported by mistake. This can&apos;t be undone, but you can import them again later.
        </p>
        {leadCount === null ? (
          <p className="text-[12.5px] text-slate-500 inline-flex items-center gap-2"><Loader2 size={13} className="animate-spin" />Checking linked leads…</p>
        ) : leadCount > 0 ? (
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 px-3.5 py-3 cursor-pointer hover:bg-slate-50">
            <input type="checkbox" checked={alsoLeads} onChange={(e) => setAlsoLeads(e.target.checked)} className="mt-0.5 accent-rose-600" />
            <span className="text-[13px] text-slate-700">
              Also delete the <b>{leadCount}</b> lead{leadCount === 1 ? "" : "s"} of {n === 1 ? "this account" : "these accounts"}
              <span className="block text-[12px] text-slate-500 mt-0.5">Leave this unchecked to keep the leads.</span>
            </span>
          </label>
        ) : (
          <p className="text-[12.5px] text-slate-500">No leads are linked to {n === 1 ? "this account" : "these accounts"}.</p>
        )}
        {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
      </div>
    </Modal>
  );
}

export function DeleteLeadsModal({ actor, rows, onClose, onDone }: {
  actor: string;
  rows: Array<{ projectId: string; id: string; name: string }>;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function run() {
    setBusy(true); setErr("");
    const r = await fetch("/api/sdr/leads/delete", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actor, items: rows.map((x) => ({ projectId: x.projectId, id: x.id })) }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setErr(j.error || "Couldn't delete these leads."); return; }
    const l = Number(j.leads) || 0;
    onDone(`Deleted ${l} lead${l === 1 ? "" : "s"}.`);
  }
  const n = rows.length;
  return (
    <Modal title={n === 1 ? "Delete this lead?" : `Delete ${n} leads?`} onClose={onClose}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><DangerBtn onClick={() => void run()} busy={busy}>Delete {n === 1 ? "lead" : `${n} leads`}</DangerBtn></>}>
      <div className="space-y-3">
        <p className="text-[13.5px] text-slate-700">
          <b>{n === 1 ? rows[0].name || "This lead" : `${n} leads`}</b> will be removed from your leads. Use this for leads imported by mistake. This can&apos;t be undone, but you can import them again later.
        </p>
        <p className="text-[12.5px] text-slate-500">Their accounts won&apos;t be affected.</p>
        {err && <p className="text-[12.5px] text-rose-600">{err}</p>}
      </div>
    </Modal>
  );
}
