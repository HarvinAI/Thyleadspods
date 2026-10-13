"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, RefreshCw, AlertTriangle, Maximize2, Minimize2, Link2 } from "lucide-react";

export default function SheetEmbed({
  sheetUrl,
  spreadsheetId,
  tabSheetId,
  tabTitle,
  emptyLabel = "Connect a Google Sheet to see it here.",
}: {
  sheetUrl?: string | null;
  spreadsheetId?: string | null;
  tabSheetId?: number | null;
  tabTitle?: string | null;
  emptyLabel?: string;
}) {
  const [reloadKey, setReloadKey] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFullscreen(false); };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [fullscreen]);

  const url = useMemo(() => buildEmbedUrl({ sheetUrl, spreadsheetId, tabSheetId }), [sheetUrl, spreadsheetId, tabSheetId]);
  const openUrl = useMemo(() => buildOpenUrl({ sheetUrl, spreadsheetId, tabSheetId }), [sheetUrl, spreadsheetId, tabSheetId]);

  if (!url) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500 flex flex-col items-center gap-3">
        <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center">
          <Link2 size={20} />
        </div>
        <p>{emptyLabel}</p>
      </div>
    );
  }

  return (
    <section className={`bg-white overflow-hidden ${fullscreen ? "fixed inset-0 z-[100] flex flex-col rounded-none border-0" : "border border-slate-200 rounded-xl"}`}>
      <header className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-md bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <Link2 size={13} />
          </div>
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-slate-800 truncate">Google Sheet · live view</p>
            {tabTitle && <p className="text-[10.5px] text-slate-500 truncate">Tab: <span className="font-mono">{tabTitle}</span></p>}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => setReloadKey((k) => k + 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
            title="Reload the embedded view"
          >
            <RefreshCw size={11} /> Reload
          </button>
          <button
            onClick={() => setFullscreen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md"
            title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
          >
            {fullscreen ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
            {fullscreen ? "Exit fullscreen" : "Fullscreen"}
          </button>
          {openUrl && (
            <a
              href={openUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-semibold text-white bg-[#C94C1E] hover:bg-[#A93D18] rounded-md"
              title="Open in Google Sheets (full editor)"
            >
              <ExternalLink size={11} /> Open in Sheets
            </a>
          )}
        </div>
      </header>

      <div className="bg-amber-50/60 border-b border-amber-200 px-4 py-1.5 text-[10.5px] text-amber-800 flex items-center gap-1.5">
        <AlertTriangle size={10} className="shrink-0" />
        You&apos;ll see the sheet only if you&apos;re signed into the @thyleads.com Google account in this browser. Click <b>Open in Sheets</b> for the full editor.
      </div>

      <div className={fullscreen ? "flex-1 min-h-0" : ""} style={fullscreen ? undefined : { height: "calc(100vh - 220px)", minHeight: 480 }}>
        <iframe
          key={reloadKey}
          src={url}
          title="Embedded Google Sheet"
          className="w-full h-full block"
          loading="lazy"
          allow="clipboard-read; clipboard-write"
        />
      </div>
    </section>
  );
}

function buildEmbedUrl({ sheetUrl, spreadsheetId, tabSheetId }: { sheetUrl?: string | null; spreadsheetId?: string | null; tabSheetId?: number | null }): string {
  const id = (spreadsheetId || parseIdFromUrl(sheetUrl) || "").trim();
  if (!id) return "";
  const gid = typeof tabSheetId === "number" && Number.isFinite(tabSheetId) ? tabSheetId : parseGidFromUrl(sheetUrl);
  const params = new URLSearchParams({ widget: "true", headers: "true", chrome: "false" });
  if (gid !== null && gid !== undefined) params.set("gid", String(gid));
  return `https://docs.google.com/spreadsheets/d/${id}/edit?${params.toString()}`;
}

function buildOpenUrl({ sheetUrl, spreadsheetId, tabSheetId }: { sheetUrl?: string | null; spreadsheetId?: string | null; tabSheetId?: number | null }): string {
  if (sheetUrl && /\/spreadsheets\/d\//.test(sheetUrl)) {
    const base = sheetUrl.split("#")[0].split("?")[0];
    const gid = typeof tabSheetId === "number" && Number.isFinite(tabSheetId) ? tabSheetId : parseGidFromUrl(sheetUrl);
    return gid !== null && gid !== undefined ? `${base}#gid=${gid}` : base;
  }
  const id = (spreadsheetId || "").trim();
  if (!id) return "";
  const gid = typeof tabSheetId === "number" && Number.isFinite(tabSheetId) ? tabSheetId : null;
  return gid !== null ? `https://docs.google.com/spreadsheets/d/${id}/edit#gid=${gid}` : `https://docs.google.com/spreadsheets/d/${id}/edit`;
}

function parseIdFromUrl(u?: string | null): string | null {
  if (!u) return null;
  const m = u.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : null;
}

function parseGidFromUrl(u?: string | null): number | null {
  if (!u) return null;
  const m = u.match(/[#?&]gid=(\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}
