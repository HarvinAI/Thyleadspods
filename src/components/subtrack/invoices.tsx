"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Upload, FileText, Download, Trash2, HardDrive } from "lucide-react";
import type { InvoiceJSON } from "@/lib/subtrack/types";
import { Btn, Card, CardHeader, Empty, ErrorNote, IconBtn, Loading, Modal, Page, PageHeader, Stat, cx, fmtSize, SearchBox, thCls, useSubtrackApi, useToast } from "@/components/subtrack/ui";

export default function Invoices() {
  const api = useSubtrackApi();
  const { say, node: toast } = useToast();
  const [list, setList] = useState<InvoiceJSON[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [over, setOver] = useState(false);
  const [query, setQuery] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<InvoiceJSON | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!api.actor) return;
    try { setList((await api.get<{ invoices: InvoiceJSON[] }>("/invoices")).invoices); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't load invoices."); }
    setLoading(false);
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  async function upload(files: File[]) {
    if (!files.length) return;
    setUploading(true);
    try {
      const j = await api.upload("/invoices", files);
      const created = j.created || 0, skipped = j.skipped?.length || 0;
      say(created ? `Uploaded ${created} invoice${created === 1 ? "" : "s"}${skipped ? ` · ${skipped} skipped (empty or over 4 MB)` : ""}` : `Skipped ${skipped} file${skipped === 1 ? "" : "s"} (empty or over 4 MB)`, created > 0 && !skipped);
      await load();
    } catch (e) { say(e instanceof Error ? e.message : "Upload failed.", false); }
    setUploading(false);
  }

  async function remove(inv: InvoiceJSON) {
    try { await api.send(`/invoices/${inv.id}`, "DELETE"); setList((l) => l.filter((x) => x.id !== inv.id)); say("Invoice deleted"); } catch (e) { say(e instanceof Error ? e.message : "Couldn't delete.", false); }
    setConfirmDelete(null);
  }

  const q = query.trim().toLowerCase();
  const rows = q ? list.filter((i) => `${i.filename} ${i.subscriptionName || ""}`.toLowerCase().includes(q)) : list;
  const total = list.reduce((a, i) => a + i.size, 0);

  return (
    <Page>
      <PageHeader title="Invoices" subtitle="One place for every invoice, from any platform."
        actions={<Btn onClick={() => fileRef.current?.click()} disabled={uploading}><Upload size={15} />{uploading ? "Uploading…" : "Upload invoices"}</Btn>} />
      <input ref={fileRef} type="file" multiple hidden onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ""; void upload(f); }} accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.csv,.txt" />
      {error && <ErrorNote>{error}</ErrorNote>}

      <div className="grid grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)] gap-3 mb-4">
        <Stat label="Invoices" icon={<FileText size={15} />} value={list.length} sub="across all platforms" />
        <Stat label="Storage used" icon={<HardDrive size={15} />} value={fmtSize(total)} sub={`${list.length} file${list.length === 1 ? "" : "s"}`} />
      <button type="button" onClick={() => fileRef.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void upload(Array.from(e.dataTransfer.files || [])); }}
        className={cx("col-span-2 lg:col-span-1 flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-6 py-4 text-center transition-colors", over ? "border-[#8B2E3A] bg-[#8B2E3A]/5" : "border-slate-200 bg-white hover:border-slate-300")}>
        <span className="grid h-10 w-10 place-items-center rounded-full bg-[#8B2E3A]/10 text-[#8B2E3A]"><Upload size={18} /></span>
        <span className="text-sm font-semibold text-slate-900">{uploading ? "Uploading…" : "Drop invoices here, or click to choose files"}</span>
        <span className="text-xs text-slate-500">PDF, images or Office files · up to 4 MB each · select several at once</span>
      </button>
      </div>

      <Card>
        <CardHeader title="All invoices" subtitle={`${list.length} total`} right={<SearchBox value={query} onChange={setQuery} placeholder="Search invoices" />} />
        {loading ? <Loading /> : rows.length === 0 ? <Empty icon={<FileText size={20} />} title={list.length ? "Nothing found" : "No invoices yet"} action={list.length ? undefined : <Btn onClick={() => fileRef.current?.click()}><Upload size={15} />Upload invoices</Btn>}>{list.length ? "No invoices match your search." : "Upload invoices from any platform to keep them in one place."}</Empty> : (
          <table className="w-full text-sm">
            <thead><tr><th className={cx(thCls, "pl-5")}>File</th><th className={thCls}>Subscription</th><th className={thCls}>Size</th><th className={thCls}>Uploaded</th><th className={cx(thCls, "pr-5 text-right")}>Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50/60">
                  <td className="px-5 py-3"><div className="flex items-center gap-3 min-w-0"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500"><FileText size={15} /></span><span className="truncate font-medium text-slate-900 max-w-[360px]" title={inv.filename}>{inv.filename}</span></div></td>
                  <td className="px-3 py-3 text-slate-600">{inv.subscriptionName || "—"}</td>
                  <td className="px-3 py-3 text-slate-600 tabular-nums">{fmtSize(inv.size)}</td>
                  <td className="px-3 py-3 text-slate-600">{new Date(inv.uploadedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</td>
                  <td className="px-5 py-3"><div className="flex justify-end gap-0.5"><IconBtn title="Download" href={api.withActor(`/invoices/${inv.id}`)}><Download size={15} /></IconBtn><IconBtn title="Delete" danger onClick={() => setConfirmDelete(inv)}><Trash2 size={15} /></IconBtn></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {confirmDelete && (
        <Modal title="Delete invoice?" onClose={() => setConfirmDelete(null)}
          footer={<><Btn kind="secondary" onClick={() => setConfirmDelete(null)}>Cancel</Btn><Btn kind="danger" onClick={() => remove(confirmDelete)}>Delete</Btn></>}>
          <p className="text-sm text-slate-600"><span className="font-semibold text-slate-900">{confirmDelete.filename}</span> will be deleted permanently.</p>
        </Modal>
      )}
      {toast}
    </Page>
  );
}
