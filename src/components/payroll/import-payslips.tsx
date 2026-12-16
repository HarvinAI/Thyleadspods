"use client";

import { useState } from "react";
import { FileUp } from "lucide-react";
import { Btn, Modal, inr, thCls } from "@/components/subtrack/ui";
import { usePayroll } from "@/components/payroll/shell";

type Result = { file: string; name: string; month: string; employee: string; action: "create" | "update" | "replace" | "skip"; net: number | null; filled: string[]; issues: string[] };
type FileBody = { kind: "payslips"; source: string; payslips: unknown[] };

const LABEL: Record<Result["action"], string> = { create: "Add employee + payslip", update: "Add payslip", replace: "Replace payslip", skip: "Skip" };

export default function ImportPayslips({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const api = usePayroll();
  const [body, setBody] = useState<FileBody | null>(null);
  const [name, setName] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setErr(""); setResults(null); setBusy(true); setName(f.name);
    try {
      const j = JSON.parse(await f.text()) as { kind?: string; source?: string; payslips?: unknown[] };
      if (j.kind !== "payslips" || !Array.isArray(j.payslips)) throw new Error("This isn't a converted payslips file.");
      const b: FileBody = { kind: "payslips", source: j.source || f.name, payslips: j.payslips };
      setBody(b);
      setResults((await api.send<{ results: Result[] }>("/payslips/import", "POST", { ...b, apply: false })).results);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't read that file."); }
    setBusy(false);
  };

  const apply = async () => {
    if (!body) return;
    setBusy(true); setErr("");
    try {
      const r = (await api.send<{ results: Result[] }>("/payslips/import", "POST", { ...body, apply: true })).results;
      const n = r.filter((x) => x.action !== "skip").length;
      const added = r.filter((x) => x.action === "create").length;
      onDone(`Imported ${n} payslip${n === 1 ? "" : "s"}${added ? `, ${added} new employee${added === 1 ? "" : "s"}` : ""}`);
    } catch (e) { setErr(e instanceof Error ? e.message : "Import failed."); setBusy(false); }
  };

  const count = results?.filter((r) => r.action !== "skip").length || 0;
  return (
    <Modal wide title="Import payslips" onClose={onClose}
      footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn onClick={apply} disabled={busy || !count}>Import {count || ""} payslip{count === 1 ? "" : "s"}</Btn></>}>
      <p className="text-sm text-slate-600">Upload the converted payslips file (.json). Each payslip is matched to an employee by Zoho ID, UAN, bank account, then name. Missing details on the employee (Zoho ID, joining date, PF account, UAN, bank account) are filled in; details already on file are never overwritten. Importing the same month again replaces that payslip.</p>
      <label className="mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 py-6 text-sm text-slate-600 hover:border-[#8B2E3A] hover:text-[#8B2E3A]">
        <FileUp size={16} /> {name || "Choose the payslips .json file"}
        <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      {busy && !results && <p className="mt-3 text-sm text-slate-500">Reading…</p>}
      {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
      {results && (
        <div className="mt-4 max-h-80 overflow-y-auto rounded-lg border border-slate-200">
          <table className="w-full text-xs">
            <thead><tr><th className={thCls}>Payslip</th><th className={thCls}>Matched to</th><th className={thCls}>Month</th><th className={thCls}>Net pay</th><th className={thCls}>Action</th><th className={thCls}>Notes</th></tr></thead>
            <tbody>
              {results.map((r, i) => (
                <tr key={i} className="border-b border-slate-100 last:border-0 align-top">
                  <td className="px-3 py-2"><p className="font-medium text-slate-800">{r.name || "—"}</p><p className="text-slate-400">{r.file}</p></td>
                  <td className="px-3 py-2 text-slate-700">{r.employee || "—"}</td>
                  <td className="px-3 py-2 text-slate-600">{r.month}</td>
                  <td className="px-3 py-2 tabular-nums text-slate-800">{r.net != null ? inr(r.net) : "—"}</td>
                  <td className="px-3 py-2">{LABEL[r.action]}</td>
                  <td className="px-3 py-2">
                    {r.filled.length > 0 && <p className="text-emerald-700">Fills {r.filled.join(", ")}</p>}
                    {r.issues.map((x, j) => <p key={j} className="text-amber-700">{x}</p>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
