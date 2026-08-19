"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldAlert, LogOut, Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";

// Always-visible reminder that you are acting inside someone else's workspace.
//
// The switch has real teeth — full control, every scoped query answering as that
// company — so the one thing it must never be is silent. It also expires, and the
// countdown here is what makes that visible rather than surprising.

type Acting = { companyId: string; name?: string; until: string } | null;

export default function WorkspaceBanner() {
  const { user } = useAuth();
  const [acting, setActing] = useState<Acting>(null);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    // Keyed on the switch itself. Checking accountType here hid the banner precisely
    // when it matters: a switched-in admin is PRESENTED as the company, so that test
    // excluded the only case the banner exists for.
    if (!user?.email) { setActing(null); return; }
    if (user.accountType === "enterprise" && !user.impersonating) { setActing(null); return; }
    try {
      const res = await fetch(`/api/admin/companies?actor=${encodeURIComponent(user.email)}`, { cache: "no-store" });
      if (!res.ok) { setActing(null); return; }
      const json = await res.json();
      if (!json.acting) { setActing(null); return; }
      const match = (json.companies || []).find((c: { companyId: string }) => c.companyId === json.acting.companyId);
      setActing({ ...json.acting, name: match?.name });
    } catch { setActing(null); }
  }, [user?.email, user?.accountType, user?.impersonating]);

  useEffect(() => { void check(); }, [check]);
  useEffect(() => {
    const t = setInterval(() => { void check(); }, 60_000);
    return () => clearInterval(t);
  }, [check]);

  if (!acting) return null;

  const minsLeft = Math.max(0, Math.round((new Date(acting.until).getTime() - Date.now()) / 60_000));

  async function leave() {
    setBusy(true);
    try {
      await fetch(`/api/admin/companies?actor=${encodeURIComponent(user?.email || "")}`, { method: "DELETE" });
      window.location.href = "/companies";
    } finally { setBusy(false); }
  }

  return (
    <div className="sticky top-0 z-40 bg-[#C94C1E] text-white px-4 py-2 flex items-center justify-between gap-3 flex-wrap">
      <span className="inline-flex items-center gap-2 text-[12.5px] font-medium">
        <ShieldAlert size={14} />
        Working inside <b>{acting.name || acting.companyId}</b> with full control
        <span className="opacity-75">· {minsLeft} min left</span>
      </span>
      <button onClick={() => void leave()} disabled={busy}
        className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 hover:bg-white/25 rounded-lg text-[12px] font-semibold disabled:opacity-50">
        {busy ? <Loader2 size={12} className="animate-spin" /> : <LogOut size={12} />} Exit
      </button>
    </div>
  );
}
