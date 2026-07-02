"use client";

import { useEffect } from "react";

// After a deploy, an already-open tab holds HTML that references old, now-deleted
// chunk hashes. Loading a lazy chunk (e.g. a tab's content) then fails and the
// subtree renders blank with no visible error. Detect that and reload once.
const CHUNK_ERR = /ChunkLoadError|Loading chunk [\w./-]+ failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i;

export default function ChunkReloadGuard() {
  useEffect(() => {
    function maybeReload(msg: string) {
      if (!msg || !CHUNK_ERR.test(msg)) return;
      try {
        const key = "chunkReloadAt";
        const last = Number(sessionStorage.getItem(key) || 0);
        if (Date.now() - last < 20000) return; // already reloaded recently — avoid a loop
        sessionStorage.setItem(key, String(Date.now()));
      } catch { /* sessionStorage unavailable — reload anyway */ }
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
