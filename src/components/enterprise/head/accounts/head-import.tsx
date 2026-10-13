"use client";

import { useEffect, useState } from "react";
import { Building2, Loader2, X } from "lucide-react";
import SheetTemplateModal from "@/components/client/sheet-template-modal";

type Workspace = { id: string; name: string };

export default function HeadAccountImport({ actorEmail, onClose, onDone }: { actorEmail: string; onClose: () => void; onDone: () => void }) {
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null);
  const [picked, setPicked] = useState<Workspace | null>(null);
  const [uploading, setUploading] = useState(false);
  const [flash, setFlash] = useState("");
  const [error, setError] = useState("");
  const [rejected, setRejected] = useState(0);

  useEffect(() => {
    fetch(`/api/projects?actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        const list: Workspace[] = (Array.isArray(j.projects) ? j.projects : []).map((p: { id: string; clientName?: string }) => ({ id: p.id, name: p.clientName || p.id }));
        setWorkspaces(list);
        if (list.length === 1) setPicked(list[0]);
      })
      .catch(() => setWorkspaces([]));
  }, [actorEmail]);

  async function upload(file: File, columnsJson?: string, mappingJson?: string) {
    if (!picked) return;
    setUploading(true); setError(""); setFlash("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("actor", actorEmail);
      fd.append("projectId", picked.id);
      if (columnsJson) fd.append("columnsJson", columnsJson);
      if (mappingJson) fd.append("mappingJson", mappingJson);
      const res = await fetch("/api/accounts/upload", { method: "POST", body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json.error ? `${json.error}${json.hint ? ` ${json.hint}` : ""}` : "Upload failed"); return; }
      const parts = [`${json.rowsInFile ?? json.uploaded} rows read`, `${json.added ?? json.uploaded} new account${(json.added ?? json.uploaded) === 1 ? "" : "s"}`];
      if (Number(json.alreadyExisted) > 0) parts.push(`${json.alreadyExisted} already existed (updated)`);
      if (Number(json.duplicateInFile) > 0) parts.push(`${json.duplicateInFile} duplicate rows merged`);
      if (Number(json.skippedNoDomain) > 0) parts.push(`${json.skippedNoDomain} without a domain`);
      if (Number(json.rejectedMandatory) > 0) parts.push(`${json.rejectedMandatory} rejected (missing ${(json.mandatoryColumns || []).join(", ")})`);
      setRejected(Number(json.rejectedMandatory) || 0);
      setFlash(parts.join(" · "));
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setUploading(false);
    }
  }

  if (picked) {
    return (
      <SheetTemplateModal kind="accounts" projectId={picked.id} actorEmail={actorEmail} clientName={picked.name}
        onClose={onClose} onUpload={upload} uploading={uploading} uploadFlash={flash} uploadError={error} rejectedCount={rejected} />
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed z-[60] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(460px,92vw)] bg-white rounded-2xl shadow-2xl border border-slate-200">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[15.5px] font-bold text-slate-900">Import accounts</h3>
            <p className="text-[12px] text-slate-500 mt-0.5">Pick the SDR workspace these accounts belong to.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>
        <div className="max-h-80 overflow-y-auto p-2">
          {workspaces === null ? (
            <div className="py-8 grid place-items-center text-slate-400"><Loader2 size={18} className="animate-spin" /></div>
          ) : workspaces.length === 0 ? (
            <p className="px-3 py-8 text-center text-[13px] text-slate-500">No SDR workspaces yet. Add an SDR in Team Settings first.</p>
          ) : workspaces.map((w) => (
            <button key={w.id} type="button" onClick={() => setPicked(w)}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left hover:bg-slate-50">
              <span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] grid place-items-center"><Building2 size={16} /></span>
              <span className="text-[13.5px] font-semibold text-slate-800">{w.name}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
