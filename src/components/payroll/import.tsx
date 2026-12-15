"use client";

import { useState } from "react";
import { FileUp } from "lucide-react";
import { Btn, Modal, thCls } from "@/components/subtrack/ui";
import { usePayroll } from "@/components/payroll/shell";

type Result = { row: number; name: string; action: "create" | "update" | "unchanged" | "skip"; issues: string[]; salary: string };
type Preview = { columns: Record<string, string>; results: Result[]; created: number; updated: number };

const LABEL: Record<string, string> = { create: "Add", update: "Update", unchanged: "No change", skip: "Skip" };

export default function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const api = usePayroll();
  const [file, setFile] = useState<{ name: string; headers: string[]; rows: Array<Record<string, unknown>> } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(""); setPreview(null); setBusy(true);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", raw: /\.csv$/i.test(f.name) });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "", raw: true });
      const headers = rows.length ? Object.keys(rows[0]) : [];
      if (!rows.length) throw new Error("The first sheet has no rows.");
      setFile({ name: f.name, headers, rows });
      setPreview(await api.send<Preview>("/import", "POST", { headers, rows, apply: false }));
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't read that file."); }
    setBusy(false);
  };

  const apply = async () => {
    if (!file) return;
    setBusy(true); setErr("");
    try {
      const r = await api.send<Preview>("/import", "POST", { headers: file.headers, rows: file.rows, apply: true });
      onDone(`Imported: ${r.created} added, ${r.updated} updated`);
    } catch (e) { setErr(e instanceof Error ? e.message : "Import failed."); setBusy(false); }
  };

  const willChange = preview?.results.filter((r) => r.action === "create" || r.action === "update").length || 0;
  return (
    <Modal wide title="Import employees" onClose={onClose}
      footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn onClick={apply} disabled={busy || !willChange}>Import {willChange || ""} {willChange === 1 ? "row" : "rows"}</Btn></>}>
      <p className="text-sm text-slate-600">Upload the Zoho Payroll employee export, or any sheet with a header row (CSV or Excel). Matching is by employee code, then email, then PAN, so importing again updates people instead of adding them twice.</p>
      <label className="mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 py-6 text-sm text-slate-600 hover:border-[#8B2E3A] hover:text-[#8B2E3A]">
        <FileUp size={16} /> {file ? file.name : "Choose a .csv or .xlsx file"}
        <input type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      {busy && !preview && <p className="mt-3 text-sm text-slate-500">Reading…</p>}
      {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
      {preview && (
        <>
          <p className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Columns understood</p>
          <p className="mt-1 text-xs text-slate-600">{Object.entries(preview.columns).map(([h, t]) => `${h} → ${t}`).join(" · ") || "None"}</p>
          <p className="mt-1 text-xs text-slate-400">Ignored: {file?.headers.filter((h) => !preview.columns[h]).join(", ") || "nothing"}</p>
          <div className="mt-3 max-h-72 overflow-y-auto rounded-lg border border-slate-200">
            <table className="w-full text-xs">
              <thead><tr><th className={thCls}>Row</th><th className={thCls}>Name</th><th className={thCls}>Action</th><th className={thCls}>Salary</th><th className={thCls}>Problems</th></tr></thead>
              <tbody>
                {preview.results.map((r) => (
                  <tr key={r.row} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2 text-slate-400">{r.row}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">{r.name || "—"}</td>
                    <td className="px-3 py-2">{LABEL[r.action]}</td>
                    <td className="px-3 py-2 text-slate-600">{r.salary || "—"}</td>
                    <td className="px-3 py-2 text-amber-700">{r.issues.join(" ") || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">Values with problems are left out; everything else in the row is imported.</p>
        </>
      )}
    </Modal>
  );
}
