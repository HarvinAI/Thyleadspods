"use client";

import { useEffect } from "react";

const CHUNK_ERR = /ChunkLoadError|Loading chunk [\w./-]+ failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i;

export default function ChunkReloadGuard() {
  useEffect(() => {
    function maybeReload(msg: string) {
      if (!msg || !CHUNK_ERR.test(msg)) return;
      try {
        const key = "chunkReloadAt";
        const last = Number(sessionStorage.getItem(key) || 0);
        if (Date.now() - last < 20000) return;
        sessionStorage.setItem(key, String(Date.now()));
      } catch {  }
      window.location.reload();
    }
    const onError = (e: ErrorEvent) => maybeReload(e?.message || (e?.error && (e.error as { message?: string }).message) || "");
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e?.reason as { message?: string; name?: string } | string | undefined;
      maybeReload(typeof r === "string" ? r : (r?.message || r?.name || ""));
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
