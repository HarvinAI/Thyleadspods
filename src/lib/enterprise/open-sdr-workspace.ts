"use client";

import { withoutBase } from "@/lib/base-path";
import { enterSdrView } from "@/lib/enterprise/sdr-view";

export async function openSdrWorkspace(opts: { actor: string; projectId: string; path: string; navigate: (href: string) => void }): Promise<string | null> {
  if (!opts.actor || !opts.projectId) return "No SDR workspace for this item.";
  try {
    const r = await fetch(`/api/head/project-sdr?actor=${encodeURIComponent(opts.actor)}&projectId=${encodeURIComponent(opts.projectId)}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.email) return j.error || "Could not open that SDR's workspace.";
    enterSdrView({ email: j.email, name: j.name || j.email, owner: opts.actor, from: withoutBase(window.location.pathname) });
    opts.navigate(opts.path);
    return null;
  } catch {
    return "Could not open that SDR's workspace.";
  }
}
