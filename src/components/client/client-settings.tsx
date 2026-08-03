"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ShieldOff, Loader2, Plus, X, UploadCloud, FileText, Download, Trash2, Search, Receipt } from "lucide-react";

type InvoiceDoc = {
  id: string;
  name: string;
  size: number;
  category: string;
  description: string;
  uploadedAt: string;
};

function fmtBytes(n: number): string {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtDate(iso: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
}

export default function ClientSettings({ projectId, actorEmail, isStaff }: { projectId: string; actorEmail: string; isStaff: boolean }) {
  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900 tracking-tight">Settings</h1>
        <p className="text-[13px] text-slate-500 mt-0.5">Manage your Do-Not-Contact list and download your invoices.</p>
      </div>
      <DncSection projectId={projectId} actorEmail={actorEmail} />
      <InvoicesSection projectId={projectId} actorEmail={actorEmail} isStaff={isStaff} />
    </div>
  );
}

function DncSection({ projectId, actorEmail }: { projectId: string; actorEmail: string }) {
  const [list, setList] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/accounts/dnc?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (r.ok && Array.isArray(j.manualDnc)) setList(j.manualDnc);
    } catch { /* ignore */ } finally { setLoading(false); }
  }, [projectId, actorEmail]);

  useEffect(() => { void load(); }, [load]);

  async function post(payload: Record<string, unknown>) {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/accounts/dnc", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId, ...payload }) });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "Failed"); return; }
      if (Array.isArray(j.manualDnc)) setList(j.manualDnc);
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); }
    finally { setBusy(false); }
  }

  async function add() {
    const raw = input.trim();
    if (!raw) return;
    await post({ add: [raw] });
    setInput("");
  }

  async function onFile(file: File) {
    const text = await file.text();
    if (text.trim()) await post({ add: [text] });
    if (fileRef.current) fileRef.current.value = "";
  }

  const filtered = useMemo(() => (search ? list.filter((d) => d.includes(search.toLowerCase())) : list), [list, search]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex items-start gap-3">
        <span className="w-9 h-9 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0"><ShieldOff size={17} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold text-slate-900">Do-Not-Contact list</h2>
          <p className="text-[12px] text-slate-500 mt-0.5">Domains here are excluded from outreach and never enter the Verified Database. Add companies you can&apos;t contact.</p>
        </div>
        <span className="shrink-0 text-[11px] font-semibold text-slate-500 bg-slate-100 rounded-full px-2.5 py-1 tabular-nums">{list.length}</span>
      </div>

      <div className="px-5 py-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void add(); }}
            placeholder="Add domains — e.g. groww.in, acme.com"
            className="flex-1 min-w-[220px] px-3 py-2 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#6800FF] focus:ring-2 focus:ring-[#6800FF]/10"
          />
          <button onClick={add} disabled={busy || !input.trim()} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add
          </button>
          <button onClick={() => fileRef.current?.click()} disabled={busy} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg">
            <UploadCloud size={14} /> Upload list
          </button>
          <input ref={fileRef} type="file" accept=".csv,.txt" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
        </div>
        {err && <p className="text-[12px] text-rose-600">{err}</p>}

        {list.length > 0 && (
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the list…" className="w-full pl-8 pr-3 py-1.5 text-[12.5px] border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#6800FF]" />
          </div>
        )}

        {loading ? (
          <div className="py-8 text-center text-slate-400"><Loader2 size={16} className="animate-spin inline" /></div>
        ) : filtered.length === 0 ? (
          <p className="py-6 text-center text-[12.5px] text-slate-400">{search ? "No matches." : "No domains on the DNC list yet."}</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {filtered.map((d) => (
              <span key={d} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 text-[12px] font-medium text-slate-700 bg-slate-100 rounded-full">
                {d}
                <button onClick={() => post({ remove: [d] })} disabled={busy} title="Remove from DNC" className="p-0.5 rounded-full text-slate-400 hover:text-rose-600 hover:bg-white disabled:opacity-50">
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function InvoicesSection({ projectId, actorEmail, isStaff }: { projectId: string; actorEmail: string; isStaff: boolean }) {
  const [docs, setDocs] = useState<InvoiceDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/portal/documents?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
      const j = await r.json();
      if (r.ok && Array.isArray(j.documents)) {
        setDocs(j.documents.filter((d: InvoiceDoc) => d.category === "invoice"));
      }
    } catch { /* ignore */ } finally { setLoading(false); }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  async function upload(files: FileList | File[]) {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    setUploading(true); setErr("");
    try {
      for (const file of arr) {
        const fd = new FormData();
        fd.set("projectId", projectId);
        fd.set("actor", actorEmail);
        fd.set("category", "invoice");
        fd.set("file", file);
        const r = await fetch("/api/portal/documents", { method: "POST", body: fd });
        if (!r.ok) { const j = await r.json().catch(() => ({})); setErr(j.error || `Upload failed for ${file.name}`); break; }
      }
      await load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Upload failed"); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  }

  async function remove(id: string) {
    if (!confirm("Delete this invoice?")) return;
    await fetch(`/api/portal/documents/${id}`, { method: "DELETE" });
    setDocs((prev) => prev.filter((d) => d.id !== id));
  }

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex items-start gap-3">
        <span className="w-9 h-9 rounded-lg bg-[#f0e6ff] text-[#6800FF] flex items-center justify-center shrink-0"><Receipt size={17} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold text-slate-900">Invoices</h2>
          <p className="text-[12px] text-slate-500 mt-0.5">Download your invoices here.{isStaff ? " Upload new invoices for this client below." : ""}</p>
        </div>
        {isStaff && (
          <button onClick={() => fileRef.current?.click()} disabled={uploading} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold text-white bg-[#6800FF] hover:bg-[#5800DD] disabled:opacity-50 rounded-lg">
            {uploading ? <Loader2 size={13} className="animate-spin" /> : <UploadCloud size={13} />} Upload invoice
          </button>
        )}
        <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg" multiple className="hidden" onChange={(e) => { if (e.target.files) void upload(e.target.files); }} />
      </div>

      <div className="px-5 py-4">
        {err && <p className="text-[12px] text-rose-600 mb-2">{err}</p>}
        {loading ? (
          <div className="py-8 text-center text-slate-400"><Loader2 size={16} className="animate-spin inline" /></div>
        ) : docs.length === 0 ? (
          <div className="py-8 text-center">
            <FileText size={26} className="text-slate-300 mx-auto mb-2" />
            <p className="text-[12.5px] text-slate-400">No invoices yet.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center gap-3 py-2.5">
                <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center shrink-0"><FileText size={15} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-slate-800 truncate">{d.name}</p>
                  <p className="text-[11px] text-slate-400">{fmtDate(d.uploadedAt)}{d.size ? ` · ${fmtBytes(d.size)}` : ""}</p>
                </div>
                <a href={`/api/portal/documents/${d.id}?download=1`} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-semibold text-[#6800FF] bg-[#f0e6ff] hover:bg-[#e2d0ff] rounded-lg transition-colors">
                  <Download size={13} /> Download
                </a>
                {isStaff && (
                  <button onClick={() => remove(d.id)} title="Delete invoice" className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50">
                    <Trash2 size={13} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
