"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function useColumnWidths(storageKey: string) {
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [isResizing, setIsResizing] = useState(false);
  const drag = useRef<{ key: string; startX: number; startW: number } | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) setWidths(JSON.parse(raw) || {});
    } catch { /* ignore */ }
  }, [storageKey]);

  const startResize = useCallback(
    (key: string, currentW: number) => (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      drag.current = { key, startX: e.clientX, startW: currentW };
      setIsResizing(true);
      const move = (ev: MouseEvent) => {
        if (!drag.current) return;
        const w = Math.max(70, drag.current.startW + (ev.clientX - drag.current.startX));
        setWidths((prev) => ({ ...prev, [drag.current!.key]: w }));
      };
      const up = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
        drag.current = null;
        setIsResizing(false);
        setWidths((prev) => {
          try { localStorage.setItem(storageKey, JSON.stringify(prev)); } catch { /* ignore */ }
          return prev;
        });
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    },
    [storageKey],
  );

  return { widths, startResize, isResizing };
}
