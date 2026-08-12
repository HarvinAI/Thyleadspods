"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ShieldOff, Loader2, Plus, UploadCloud, FileText, Download, Trash2, Search, Receipt, ChevronLeft, ChevronRight } from "lucide-react";

function DomainFavicon({ domain }: { domain: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || !domain) {
    return <span className="w-4 h-4 rounded-sm bg-slate-200 text-slate-500 text-[9px] font-bold flex items-center justify-center shrink-0">{(domain || "?").charAt(0).toUpperCase()}</span>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`} alt="" onError={() => setFailed(true)} className="w-4 h-4 rounded-sm object-contain shrink-0" />
  );
}

function SettingsLogo({ name, logoUrl, websiteUrl }: { name?: string; logoUrl?: string; websiteUrl?: string }) {
  const domain = (() => {
    const w = (websiteUrl || "").trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
    if (w) return w;
    const slug = (name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return slug ? `${slug}.com` : "";
  })();
  const sources = [
    ...(logoUrl ? [logoUrl] : []),
    ...(domain ? [`https://logo.clearbit.com/${domain}`, `https://www.google.com/s2/favicons?domain=${domain}&sz=128`] : []),
  ];
  const [idx, setIdx] = useState(0);
  const [failed, setFailed] = useState(false);
  const initial = (name || "?").trim().charAt(0).toUpperCase() || "?";
  if (sources.length === 0 || failed) {
    return <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#FEF3EE] to-[#FDDECB] text-[#C94C1E] flex items-center justify-center font-bold text-[18px] shrink-0 shadow-sm">{initial}</div>;
  }
  return (
    <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={sources[idx]} alt={name || ""} onError={() => { if (idx < sources.length - 1) setIdx(idx + 1); else setFailed(true); }} className="w-full h-full object-contain p-1.5" />
    </div>
  );
}

type InvoiceDoc = {
  id: string;
  name: string;
  size: number;
  category: string;
  description: string;
  uploadedAt: string;
};

const PAGE_SIZE = 20;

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

function PlanBadge({ projectId, actorEmail, isStaff }: { projectId: string; actorEmail: string; isStaff: boolean }) {
  const [plan, setPlan] = useState("");
  const [seats, setSeats] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pDraft, setPDraft] = useState("");
  const [sDraft, setSDraft] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(`/api/portal/plan?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
        const j = await r.json();
        if (!cancelled && r.ok) { setPlan(j.plan || "custom"); setSeats(j.seats || 0); }
      } catch { /* ignore */ } finally { if (!cancelled) setLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [projectId, actorEmail]);

  async function save() {
    setSaving(true);
    try {
      const r = await fetch("/api/portal/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId, plan: pDraft.trim(), seats: Number(sDraft) || 0 }) });
      const j = await r.json();
      if (r.ok) { setPlan(j.plan); setSeats(j.seats); setEditing(false); }
    } finally { setSaving(false); }
  }

  if (!loaded) return null;
  const label = plan ? plan.charAt(0).toUpperCase() + plan.slice(1) : "Custom";

  if (editing) {
    return (
      <div className="flex items-center gap-1.5 shrink-0">
        <input value={pDraft} onChange={(e) => setPDraft(e.target.value)} placeholder="Plan" className="w-28 px-2 py-1 text-[12px] border border-slate-200 rounded-md focus:outline-none focus:border-[#C94C1E]" />
        <input value={sDraft} onChange={(e) => setSDraft(e.target.value.replace(/[^0-9]/g, ""))} placeholder="Seats" className="w-16 px-2 py-1 text-[12px] border border-slate-200 rounded-md focus:outline-none focus:border-[#C94C1E]" />
        <button onClick={save} disabled={saving} className="px-2 py-1 text-[12px] font-semibold text-white bg-[#C94C1E] rounded-md disabled:opacity-50">{saving ? <Loader2 size={12} className="animate-spin" /> : "Save"}</button>
        <button onClick={() => setEditing(false)} className="px-2 py-1 text-[12px] font-semibold text-slate-500">Cancel</button>
      </div>
    );
  }

  return (
    <div className="shrink-0 text-right">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Plan</p>
      <div className="flex items-center gap-1.5 justify-end mt-0.5">
        <span className="inline-flex items-center px-2.5 py-1 text-[12px] font-semibold text-[#C94C1E] bg-[#FEF3EE] rounded-full">{label}{seats > 0 ? ` · ${seats} seats` : ""}</span>
        {isStaff && (
          <button onClick={() => { setPDraft(plan); setSDraft(String(seats)); setEditing(true); }} className="text-[11px] font-semibold text-slate-400 hover:text-[#C94C1E]">Edit</button>
        )}
      </div>
    </div>
  );
}

export default function ClientSettings({ projectId, actorEmail, isStaff, clientName, logoUrl, websiteUrl }: { projectId: string; actorEmail: string; isStaff: boolean; clientName?: string; logoUrl?: string; websiteUrl?: string }) {
  return (
    <div className="w-full space-y-5">
      <div className="flex items-center gap-3.5 bg-white border border-slate-200 rounded-xl px-5 py-4">
        <SettingsLogo name={clientName} logoUrl={logoUrl} websiteUrl={websiteUrl} />
        <div className="min-w-0 flex-1">
          <h1 className="text-[18px] font-bold text-slate-900 tracking-tight leading-tight truncate">{clientName || "Settings"}</h1>
          <p className="text-[12.5px] text-slate-500 mt-0.5">Settings &amp; preferences — invoices and Do-Not-Contact list.</p>
        </div>
        <PlanBadge projectId={projectId} actorEmail={actorEmail} isStaff={isStaff} />
      </div>
      <InvoicesSection projectId={projectId} actorEmail={actorEmail} isStaff={isStaff} />
      <DncSection projectId={projectId} actorEmail={actorEmail} />
    </div>
  );
}

function DncSection({ projectId, actorEmail }: { projectId: string; actorEmail: string }) {
  const [list, setList] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/accounts/dnc?projectId=${encodeURIComponent(projectId)}&actor=${encodeURIComponent(actorEmail)}`, { cache: "no-store" });
      const j = await r.json();
      if (r.ok && Array.isArray(j.manualDnc)) setList(j.manualDnc);
    } catch { /* ignore */ } finally { setLoading(false); }
  }, [projectId, actorEmail]);

  useEffect(() => { void load(); }, [load]);

  async function post(payload: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    setBusy(true); setErr(""); setMsg("");
    try {
      const r = await fetch("/api/accounts/dnc", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor: actorEmail, projectId, ...payload }) });
      const j = await r.json();
      if (!r.ok) { setErr(j.error || "Failed"); return null; }
      if (Array.isArray(j.manualDnc)) setList(j.manualDnc);
      return j;
    } catch (e) { setErr(e instanceof Error ? e.message : "Network error"); return null; }
    finally { setBusy(false); }
  }

  async function add() {
    const raw = input.trim();
    if (!raw) return;
    const j = await post({ add: [raw] });
    if (j) {
      const added = Number(j.added) || 0;
      setInput("");
      setMsg(added > 0 ? `Added ${added} domain${added === 1 ? "" : "s"} to the Do-Not-Contact list.` : "Those domains were already on the list.");
    }
  }

  async function onFile(file: File) {
    const text = await file.text();
    if (text.trim()) {
      const j = await post({ add: [text] });
      if (j) { const added = Number(j.added) || 0; setMsg(added > 0 ? `Added ${added} domain${added === 1 ? "" : "s"} from ${file.name}.` : "No new domains found in that file."); }
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  const detectedCount = useMemo(() => new Set(input.split(/[\s,;\n\r\t]+/g).map((t) => t.trim()).filter(Boolean)).size, [input]);
  const filtered = useMemo(() => (search ? list.filter((d) => d.includes(search.toLowerCase())) : list), [list, search]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const start = safePage * PAGE_SIZE;
  const rows = filtered.slice(start, start + PAGE_SIZE);
  useEffect(() => { setPage(0); }, [search]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex items-start gap-3">
        <span className="w-9 h-9 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0"><ShieldOff size={17} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold text-slate-900">Do-Not-Contact list</h2>
          <p className="text-[12px] text-slate-500 mt-0.5">Domains here are excluded from outreach and never enter the Verified Database.</p>
        </div>
        <span className="shrink-0 text-[11px] font-semibold text-slate-500 bg-slate-100 rounded-full px-2.5 py-1 tabular-nums">{list.length.toLocaleString()}</span>
      </div>

      <div className="px-5 py-4 space-y-3">
        <div>
          <textarea
            value={input}
            onChange={(e) => { setInput(e.target.value); if (msg) setMsg(""); }}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void add(); } }}
            rows={3}
            placeholder={"Paste one or many domains — one per line, or separated by commas/spaces.\ne.g.\ngroww.in\nacme.com, example.org"}
            className="w-full px-3 py-2.5 text-[13px] bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C94C1E] focus:ring-2 focus:ring-[#C94C1E]/10 resize-y font-mono leading-relaxed"
          />
          <div className="flex items-center justify-between gap-2 flex-wrap mt-2">
            <span className="text-[11.5px] text-slate-400">
              {detectedCount > 0 ? <><strong className="text-slate-600">{detectedCount}</strong> domain{detectedCount === 1 ? "" : "s"} detected · <span className="text-slate-400">⌘/Ctrl + Enter to add</span></> : "Paste a whole list at once — duplicates are ignored automatically."}
            </span>
            <div className="flex items-center gap-2">
              <button onClick={() => fileRef.current?.click()} disabled={busy} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg">
                <UploadCloud size={14} /> Upload file
              </button>
              <button onClick={add} disabled={busy || detectedCount === 0} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 rounded-lg">
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add{detectedCount > 0 ? ` ${detectedCount}` : ""}
              </button>
            </div>
          </div>
          <input ref={fileRef} type="file" accept=".csv,.txt" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
        </div>
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search domains…" className="w-full pl-8 pr-3 py-2 text-[12.5px] border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#C94C1E]" />
        </div>
        {err && <p className="text-[12px] text-rose-600">{err}</p>}
        {msg && <p className="text-[12px] text-emerald-600">{msg}</p>}

        {loading ? (
          <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
        ) : filtered.length === 0 ? (
          <p className="py-8 text-center text-[12.5px] text-slate-400">{search ? "No matches." : "No domains on the DNC list yet."}</p>
        ) : (
          <>
            <div className="overflow-auto rounded-lg border border-slate-200 max-h-[340px]">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-slate-50 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="px-4 py-2.5 w-14">#</th>
                    <th className="px-4 py-2.5">Domain</th>
                    <th className="px-4 py-2.5 w-28 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[13px]">
                  {rows.map((d, i) => (
                    <tr key={d} className="hover:bg-slate-50/70">
                      <td className="px-4 py-1.5 text-slate-400 tabular-nums">{start + i + 1}</td>
                      <td className="px-4 py-1.5 font-medium text-slate-800">
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <DomainFavicon domain={d} />
                          <span className="font-mono truncate">{d}</span>
                        </span>
                      </td>
                      <td className="px-4 py-1.5 text-right">
                        <button onClick={() => post({ remove: [d] })} disabled={busy} className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] font-semibold text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md disabled:opacity-50 transition-colors">
                          <Trash2 size={12} /> Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="text-[11.5px] text-slate-500 tabular-nums">
                Showing {start + 1}–{Math.min(start + PAGE_SIZE, filtered.length)} of {filtered.length.toLocaleString()}
              </p>
              {pageCount > 1 && (
                <div className="flex items-center gap-1">
                  <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={safePage === 0} className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"><ChevronLeft size={14} /></button>
                  <span className="text-[11.5px] font-semibold text-slate-600 tabular-nums px-2">{safePage + 1} / {pageCount}</span>
                  <button onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))} disabled={safePage >= pageCount - 1} className="p-1.5 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"><ChevronRight size={14} /></button>
                </div>
              )}
            </div>
          </>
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
        <span className="w-9 h-9 rounded-lg bg-[#FEF3EE] text-[#C94C1E] flex items-center justify-center shrink-0"><Receipt size={17} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold text-slate-900">Invoices</h2>
          <p className="text-[12px] text-slate-500 mt-0.5">Download your invoices here.{isStaff ? " Upload new invoices for this client below." : ""}</p>
        </div>
        {isStaff && (
          <button onClick={() => fileRef.current?.click()} disabled={uploading} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] disabled:opacity-50 rounded-lg">
            {uploading ? <Loader2 size={13} className="animate-spin" /> : <UploadCloud size={13} />} Upload invoice
          </button>
        )}
        <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg" multiple className="hidden" onChange={(e) => { if (e.target.files) void upload(e.target.files); }} />
      </div>

      <div className="px-5 py-4">
        {err && <p className="text-[12px] text-rose-600 mb-2">{err}</p>}
        {loading ? (
          <div className="p-5 space-y-3" role="status" aria-live="polite"><div className="skln h-4 w-40 rounded" /><div className="skln h-24 rounded-xl" /><div className="skln h-24 rounded-xl" /><span className="sr-only">Loading</span></div>
        ) : docs.length === 0 ? (
          <div className="py-8 text-center">
            <FileText size={26} className="text-slate-300 mx-auto mb-2" />
            <p className="text-[12.5px] text-slate-400">No invoices yet.</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-2.5">Invoice</th>
                  <th className="px-4 py-2.5 w-32">Date</th>
                  <th className="px-4 py-2.5 w-24">Size</th>
                  <th className="px-4 py-2.5 w-40 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {docs.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <FileText size={14} className="text-slate-400 shrink-0" />
                        <span className="font-medium text-slate-800 truncate">{d.name}</span>
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums">{fmtDate(d.uploadedAt)}</td>
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums">{fmtBytes(d.size)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <a href={`/api/portal/documents/${d.id}?download=1`} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-semibold text-[#C94C1E] bg-[#FEF3EE] hover:bg-[#e2d0ff] rounded-lg transition-colors">
                          <Download size={13} /> Download
                        </a>
                        {isStaff && (
                          <button onClick={() => remove(d.id)} title="Delete invoice" className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50">
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
