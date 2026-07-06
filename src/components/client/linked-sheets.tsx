"use client";

import { useEffect, useState, useCallback } from "react";
import { Link2, Plus, X } from "lucide-react";

type LinkedSheet = {
  key: string;
  tabTitle: string;
  sheetUrl: string;
  rowCount: number;
  lastSyncAt: string | null;
  lastSyncError?: string;
};

export default function LinkedSheets({
  projectId,
  kind,
  actorEmail,
  canManage,
  onAdd,
  onChanged,
  refreshKey = 0,
}: {
  projectId: string;
  kind: "accounts" | "leads";
  actorEmail: string;
  canManage: boolean;
  onAdd: () => void;
  onChanged?: () => void;
  refreshKey?: number;
}) {
  const [sheets, setSheets] = useState<LinkedSheet[]>([]);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/${kind}/sheets?projectId=${encodeURIComponent(projectId)}`);
      const j = await res.json();
      setSheets(Array.isArray(j.sheets) ? j.sheets : []);
    } catch {}
  }, [projectId, kind]);

  useEffect(() => { load(); }, [load, refreshKey]);

  async function remove(key: string) {
    if (!window.confirm("Unlink this sheet? Its rows stay in the dashboard (data is retained) — it just stops syncing from this sheet.")) return;
    setBusy(key);
    try {
      await fetch(`/api/${kind}/sheets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actor: actorEmail, projectId, sheetKey: key }),
      });
      await load();
      onChanged?.();
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 mb-1.5">
        Linked sheets ({sheets.length})
      </div>
      {sheets.length === 0 && (
        <div className="text-[11px] text-slate-400 mb-1.5">No Google Sheets linked yet.</div>
      )}
      <div className="space-y-1 mb-1.5">
        {sheets.map((s) => (
          <div key={s.key} className="flex items-center gap-2 text-[11.5px] text-slate-700">
            <Link2 size={11} className="text-emerald-500 shrink-0" />
            <span className="truncate flex-1" title={s.tabTitle}>{s.tabTitle || "Untitled"}</span>
            <span className="text-[10px] text-slate-400 tabular-nums shrink-0">{(s.rowCount || 0).toLocaleString()}</span>
            {canManage && (
              <button
                onClick={() => remove(s.key)}
                disabled={busy === s.key}
                className="text-slate-300 hover:text-rose-500 shrink-0 disabled:opacity-40"
                title="Unlink (keeps the data)"
              >
                <X size={12} />
              </button>
            )}
          </div>
        ))}
      </div>
      {canManage && (
        <button
          onClick={onAdd}
          className="w-full inline-flex items-center gap-1.5 px-2 py-1.5 text-[11.5px] font-semibold text-[#6800FF] hover:bg-[#6800FF]/5 rounded-lg"
        >
          <Plus size={12} /> Add another Google Sheet
        </button>
      )}
    </div>
  );
}
