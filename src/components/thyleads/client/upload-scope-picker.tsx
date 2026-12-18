"use client";

import { useCallback, useEffect, useState } from "react";
import { FileUp, ChevronDown, X, Loader2 } from "lucide-react";

export type UploadScope = { batchId: string; label: string; ids: Set<string> };

type UploadItem = {
  batchId: string;
  fileName: string;
  uploadedBy: string;
  uploadedAt: string | null;
  added: number;
  updated: number;
  undoneAt: string | null;
  legacy?: boolean;
};

export function uploadLabel(u: { fileName?: string; legacy?: boolean; uploadedAt?: string | null }): string {
  if (u.fileName) return u.fileName;
  const when = u.uploadedAt ? new Date(u.uploadedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  return u.legacy ? `Earlier import${when ? ` · ${when}` : ""}` : "Upload";
}

export async function fetchUploadScope(projectId: string, actorEmail: string, batchId: string, label: string): Promise<UploadScope> {
  const res = await fetch(`/api/uploads/members?actor=${encodeURIComponent(actorEmail)}&projectId=${encodeURIComponent(projectId)}&batchId=${encodeURIComponent(batchId)}`, { cache: "no-store" });
  const json: { domains?: string[]; rowIds?: string[]; error?: string } = await res.json();
  if (!res.ok) throw new Error(json.error || "Could not load that upload");
  return { batchId, label, ids: new Set(json.domains || json.rowIds || []) };
}

export default function UploadScopePicker({ projectId, actorEmail, kind, value, onChange }: {
  projectId: string;
  actorEmail: string;
  kind: "accounts" | "leads";
  value: UploadScope | null;
  onChange: (scope: UploadScope | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<UploadItem[] | null>(null);
  const [loadingId, setLoadingId] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch(`/api/uploads?projectId=${encodeURIComponent(projectId)}&kind=${kind}`, { cache: "no-store" });
      const json: { uploads?: UploadItem[] } = await res.json();
      setItems(Array.isArray(json.uploads) ? json.uploads : []);
    } catch {
      setItems([]);
      setError("Could not load uploads");
    }
  }, [projectId, kind]);

  useEffect(() => { if (open) void load(); }, [open, load]);

  async function pick(u: UploadItem) {
    setLoadingId(u.batchId);
    setError("");
    try {
      onChange(await fetchUploadScope(projectId, actorEmail, u.batchId, uploadLabel(u)));
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load that upload");
    } finally {
      setLoadingId("");
    }
  }

  const noun = kind === "accounts" ? "account" : "lead";

  return (
    <div className="relative shrink-0">
      {value ? (
        <div className="inline-flex items-center h-9 bg-[#FAEFF1] border border-[#8B2E3A]/40 rounded-lg overflow-hidden">
          <button onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1.5 pl-2.5 pr-2 h-full text-xs font-semibold text-[#8B2E3A] max-w-[220px]" title={value.label}>
            <FileUp size={12} className="shrink-0" />
            <span className="truncate">{value.label}</span>
            <span className="shrink-0 text-[10.5px] font-bold tabular-nums">{value.ids.size.toLocaleString()}</span>
          </button>
          <button onClick={() => onChange(null)} className="h-full px-2 text-[#8B2E3A]/70 hover:text-rose-600 border-l border-[#8B2E3A]/20" title="Show every upload again"><X size={12} /></button>
        </div>
      ) : (
        <button onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg" title={`Show only the ${noun}s from one upload`}>
          <FileUp size={12} className="text-slate-500" /> From upload <ChevronDown size={11} />
        </button>
      )}
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-1 z-40 w-[360px] max-h-[420px] overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg py-1">
            <p className="px-3 pt-2 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Show only the {noun}s from</p>
            {error && <p className="px-3 py-2 text-[11.5px] text-rose-600">{error}</p>}
            {items === null ? (
              <p className="px-3 py-4 text-[12px] text-slate-400 inline-flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Loading uploads…</p>
            ) : items.length === 0 ? (
              <p className="px-3 py-4 text-[12px] text-slate-400">No uploads found for this client yet.</p>
            ) : (
              items.map((u) => {
                const active = value?.batchId === u.batchId;
                const when = u.uploadedAt ? new Date(u.uploadedAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
                return (
                  <button
                    key={u.batchId}
                    onClick={() => void pick(u)}
                    disabled={!!u.undoneAt || loadingId === u.batchId}
                    className={`w-full text-left px-3 py-2 flex items-start gap-2 disabled:opacity-50 ${active ? "bg-[var(--select-soft)]" : "hover:bg-slate-50"}`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-semibold text-slate-800 truncate">
                        {u.fileName || (u.legacy ? "Earlier import" : "Upload")}
                        {u.legacy && <span className="ml-1.5 align-middle text-[9px] font-bold uppercase px-1 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">before tracking</span>}
                        {u.undoneAt && <span className="ml-1.5 align-middle text-[9px] font-bold uppercase px-1 py-0.5 rounded bg-slate-100 text-slate-500">undone</span>}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {when}{u.uploadedBy ? ` · ${u.uploadedBy}` : ""}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {u.legacy ? `${u.added.toLocaleString()} ${noun}${u.added === 1 ? "" : "s"} first appeared` : `${u.added.toLocaleString()} added · ${u.updated.toLocaleString()} updated`}
                      </p>
                    </div>
                    {loadingId === u.batchId && <Loader2 size={13} className="animate-spin text-[#8B2E3A] mt-1 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
