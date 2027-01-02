"use client";

import { useCallback, useState } from "react";
import { Coins, Download } from "lucide-react";
import { GhostBtn, Modal, PrimaryBtn } from "@/components/enterprise/sdr/accounts/ui";
import { announceBalance } from "@/components/enterprise/reveal-contact";
import { withBase } from "@/lib/base-path";
import { EXPORT_RATE_TEXT, creditsLabel } from "@/lib/enterprise/pricing";
import { upgradeIfLocked } from "@/lib/enterprise/upgrade-event";

type ExportRequest = (partial: boolean, confirmed: boolean) => Promise<Response | null>;
type Short = { message: string; label: string; exportable: number; total: number; need: number; balance: number; fileName: string; request: ExportRequest; confirm: boolean };
type Say = (ok: boolean, msg: string) => void;

function saveBlob(blob: Blob, fileName: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

const contacts = (n: number) => `${n.toLocaleString()} contact${n === 1 ? "" : "s"}`;

export async function chargedCsv<T>(rows: T[], opts: { actor: string; source: string; partial: boolean; confirmed: boolean; company: (row: T) => { domain: string; name: string }; csv: (rows: T[]) => string }): Promise<Response> {
  const r = await fetch("/api/enterprise/export-charge", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ actor: opts.actor, source: opts.source, partial: opts.partial, confirmed: opts.confirmed, companies: rows.map(opts.company) }),
  });
  if (!r.ok) return r;
  const { keep = [] } = (await r.json()) as { keep?: boolean[] };
  const out = rows.filter((_, i) => keep[i]);
  return new Response(opts.csv(out), { headers: { "Content-Type": "text/csv;charset=utf-8", "X-Export-Count": String(out.length), "X-Export-Total": String(rows.length) } });
}

export function useCreditExport(actor: string, say: Say) {
  const [short, setShort] = useState<Short | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshBalance = useCallback(() => {
    fetch(`/api/enterprise/credits?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (typeof j?.wallet?.balance === "number") announceBalance(j.wallet.balance); })
      .catch(() => undefined);
  }, [actor]);

  const send = useCallback(async (request: ExportRequest, fileName: string, partial: boolean, confirmed = false): Promise<boolean> => {
    const r = await request(partial, confirmed).catch(() => null);
    if (!r) { say(false, "Export failed. Try again."); return false; }
    if (!r.ok) {
      if (await upgradeIfLocked(r)) return false;
      const j = (await r.json().catch(() => ({}))) as { error?: string; code?: string; exportable?: number; total?: number; need?: number; balance?: number; exportLabel?: string };
      if (r.status === 402 && (j.code === "insufficient_credits" || j.code === "confirm_export")) {
        setShort({ message: j.error || "", label: j.exportLabel || "", exportable: Number(j.exportable) || 0, total: Number(j.total) || 0, need: Number(j.need) || 0, balance: Number(j.balance) || 0, fileName, request, confirm: j.code === "confirm_export" });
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

  const run = useCallback((request: ExportRequest, fileName: string) => send(request, fileName, false), [send]);

  const exportCovered = async () => {
    if (!short) return;
    setBusy(true);
    const ok = await send(short.request, short.fileName, !short.confirm, true);
    setBusy(false);
    if (ok) setShort(null);
  };

  const modal = short ? (
    <Modal title={short.confirm ? "Export companies" : "Not enough credits"} onClose={() => setShort(null)} width={480}
      footer={<>
        <GhostBtn onClick={() => setShort(null)}>Cancel</GhostBtn>
        {short.confirm && <PrimaryBtn busy={busy} onClick={() => void exportCovered()}><Download size={14} />{`Use ${creditsLabel(short.need)}`}</PrimaryBtn>}
        {!short.confirm && short.exportable > 0 && (
          <button type="button" onClick={() => void exportCovered()} disabled={busy}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-slate-200 bg-white text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            <Download size={14} />{busy ? "Exporting…" : short.label || `Export ${contacts(short.exportable)}`}
          </button>
        )}
        {!short.confirm && <PrimaryBtn onClick={() => { window.location.href = withBase("/billing"); }}><Coins size={14} />Add credits</PrimaryBtn>}
      </>}>
      <div className="space-y-3 text-[14px] leading-relaxed text-slate-700">
        <p>{short.message || `You don't have enough credits to export the full list. You can export ${contacts(short.exportable)} of ${short.total.toLocaleString()} now, or add credits to export everything.`}</p>
        <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[12.5px] text-slate-500">
          {`${EXPORT_RATE_TEXT} Harvin found, charged once. Exporting it again is free, and so are companies you uploaded. You have ${creditsLabel(short.balance)}.`}
        </p>
      </div>
    </Modal>
  ) : null;

  return { run, modal };
}
