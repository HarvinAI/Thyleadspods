"use client";

import { withBase } from "@/lib/base-path";
import { clearCachedFetch } from "@/lib/use-cached-fetch";

export async function reloadIntoWorkspace(email: string, href: string): Promise<void> {
  clearCachedFetch();
  try {
    const res = await fetch(`/api/auth/me?email=${encodeURIComponent(email)}`, { cache: "no-store" });
    const fresh = res.ok ? (await res.json()).user : null;
    if (fresh) {
      const raw = localStorage.getItem("thyleads_user");
      const prev = raw ? JSON.parse(raw) : {};
      localStorage.setItem("thyleads_user", JSON.stringify({ ...prev, ...fresh, email: prev.email || fresh.email }));
    }
  } catch {}
  window.location.href = withBase(href);
}
