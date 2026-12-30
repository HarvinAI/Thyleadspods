"use client";

import { useEffect, useState } from "react";
import { Download, FileText, X } from "lucide-react";
import type { InvoiceJSON } from "@/lib/subtrack/types";
import { viewType } from "@/lib/subtrack/invoice-files";
import { withBase } from "@/lib/base-path";
import { Empty, IconBtn, Loading, useSubtrackApi } from "@/components/subtrack/ui";

export default function InvoiceViewer({ invoice, onClose }: { invoice: InvoiceJSON; onClose: () => void }) {
  const api = useSubtrackApi();
  const [file, setFile] = useState<{ url: string; text: string } | null>(null);
  const [error, setError] = useState("");
  const type = viewType(invoice.filename, invoice.contentType);
  const path = api.withActor(`/invoices/${invoice.id}`);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  useEffect(() => {
    if (!type) return;
    let off = false, url = "";
    void (async () => {
      try {
        const r = await fetch(withBase(`${path}&view=1`), { cache: "no-store" });
        if (!r.ok) throw new Error();
        const blob = await r.blob();
        if (off) return;
        if (type.startsWith("text/")) { const text = await blob.text(); if (!off) setFile({ url: "", text }); return; }
        url = URL.createObjectURL(new Blob([blob], { type }));
        setFile({ url, text: "" });
      } catch { if (!off) setError("Couldn't open this invoice. Try again, or download it."); }
    })();
    return () => { off = true; if (url) URL.revokeObjectURL(url); };
  }, [path, type]);

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center bg-slate-900/50 p-4" onMouseDown={(e) => { e.stopPropagation(); onClose(); }}>
      <div role="dialog" aria-modal aria-label={invoice.filename} onMouseDown={(e) => e.stopPropagation()} className="flex h-[92vh] w-full max-w-[1000px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-3">
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-slate-900" title={invoice.filename}>{invoice.filename}</h2>
          <IconBtn title="Download" href={path}><Download size={15} /></IconBtn>
          <IconBtn title="Close" onClick={onClose}><X size={16} /></IconBtn>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-slate-100">
          {!type ? <Empty icon={<FileText size={20} />} title="No preview for this file type">Word and Excel files can&rsquo;t be shown here. Download it to open it.</Empty>
            : error ? <Empty icon={<FileText size={20} />} title="Not opened">{error}</Empty>
              : !file ? <Loading label="Opening…" />
                : type === "application/pdf" ? <iframe src={file.url} title={invoice.filename} className="h-full w-full border-0" />
                  : type.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={file.url} alt={invoice.filename} className="mx-auto max-w-full p-4" />
                  ) : <pre className="m-4 whitespace-pre-wrap break-words rounded-lg bg-white p-4 text-[13px] text-slate-800">{file.text}</pre>}
        </div>
      </div>
    </div>
  );
}
