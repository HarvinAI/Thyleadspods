"use client";

import { useCallback, useState } from "react";
import { Coins, Download } from "lucide-react";
import { GhostBtn, Modal, PrimaryBtn } from "@/components/enterprise/sdr/accounts/ui";
import { announceBalance } from "@/components/enterprise/reveal-contact";
import { withBase } from "@/lib/base-path";
import { upgradeIfLocked } from "@/lib/enterprise/upgrade-event";

type Short = { message: string; label: string; exportable: number; total: number; need: number; balance: number; fileName: string; request: (partial: boolean) => Promise<Response | null> };
type Say = (ok: boolean, msg: string) => void;

function saveBlob(blob: Blob, fileName: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

const contacts = (n: number) => `${n.toLocaleString()} contact${n === 1 ? "" : "s"}`;

export function useCreditExport(actor: string, say: Say) {
  const [short, setShort] = useState<Short | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshBalance = useCallback(() => {
    fetch(`/api/enterprise/credits?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (typeof j?.wallet?.balance === "number") announceBalance(j.wallet.balance); })
      .catch(() => undefined);
  }, [actor]);

  const send = useCallback(async (request: (partial: boolean) => Promise<Response | null>, fileName: string, partial: boolean): Promise<boolean> => {
    const r = await request(partial).catch(() => null);
    if (!r) { say(false, "Export failed. Try again."); return false; }
    if (!r.ok) {
      if (await upgradeIfLocked(r)) return false;
      const j = (await r.json().catch(() => ({}))) as { error?: string; code?: string; exportable?: number; total?: number; need?: number; balance?: number; exportLabel?: string };
      if (r.status === 402 && j.code === "insufficient_credits") {
        setShort({ message: j.error || "", label: j.exportLabel || "", exportable: Number(j.exportable) || 0, total: Number(j.total) || 0, need: Number(j.need) || 0, balance: Number(j.balance) || 0, fileName, request });
        return false;
      }
      say(false, j.error || "Export failed. Try again.");
      return false;
    }
    saveBlob(await r.blob(), fileName);
    const count = Number(r.headers.get("X-Export-Count") || 0);
    const total = Number(r.headers.get("X-Export-Total") || 0);
    say(true, partial && total > count ? `Exported ${contacts(count)} of ${total.toLocaleString()}. Add credits to export the rest.` : "Export complete. Your file is downloading.");
    refreshBalance();
    return true;
  }, [say, refreshBalance]);

  const run = useCallback((request: (partial: boolean) => Promise<Response | null>, fileName: string) => send(request, fileName, false), [send]);

  const exportCovered = async () => {
    if (!short) return;
    setBusy(true);
    const ok = await send(short.request, short.fileName, true);
    setBusy(false);
    if (ok) setShort(null);
  };

  const modal = short ? (
    <Modal title="Not enough credits" onClose={() => setShort(null)} width={480}
      footer={<>
        <GhostBtn onClick={() => setShort(null)}>Cancel</GhostBtn>
        {short.exportable > 0 && (
          <button type="button" onClick={() => void exportCovered()} disabled={busy}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            <Download size={14} />{busy ? "Exporting…" : short.label || `Export ${contacts(short.exportable)}`}
          </button>
        )}
        <PrimaryBtn onClick={() => { window.location.href = withBase("/billing"); }}><Coins size={14} />Add credits</PrimaryBtn>
      </>}>
      <div className="space-y-3 text-[14px] leading-relaxed text-slate-700">
        <p>{short.message || `You don't have enough credits to export the full list. You can export ${contacts(short.exportable)} of ${short.total.toLocaleString()} now, or add credits to export everything.`}</p>
        <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[12.5px] text-slate-500">
          1 credit per account · 1 credit per lead without an email or phone. This list needs {short.need.toLocaleString()} credit{short.need === 1 ? "" : "s"} and your team has {short.balance.toLocaleString()}.
        </p>
      </div>
    </Modal>
  ) : null;

  return { run, modal };
}
