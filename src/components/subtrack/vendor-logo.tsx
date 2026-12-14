"use client";

import { useState } from "react";
import { LOGOS } from "@/lib/subtrack/logos";

const DOMAINS: Record<string, string> = { microsoft: "microsoft.com", linkedin: "linkedin.com", apollo: "apollo.io", smartlead: "smartlead.ai", slack: "slack.com", fireflies: "fireflies.ai" };
const COLORS = ["#8B2E3A", "#2F7D6B", "#B7791F", "#5B5BD6", "#A34A8B", "#2B7BB9"];

function domainOf(vendor: string, name: string): string | null {
  const k = vendor.toLowerCase();
  if (DOMAINS[k]) return DOMAINS[k];
  const dotted = (name || "").toLowerCase().match(/([a-z0-9-]+\.[a-z]{2,})/);
  if (dotted) return dotted[1];
  const slug = k.replace(/[^a-z0-9]/g, "");
  return slug ? `${slug}.com` : null;
}
function initials(name: string) {
  const w = name.replace(/\.(io|ai|com)/i, "").split(/[\s.]+/).filter(Boolean);
  if (!w.length) return "?";
  return (w.length === 1 ? w[0].slice(0, 2) : w[0][0] + w[1][0]).toUpperCase();
}
function colorOf(v: string) {
  let h = 0;
  for (const ch of v.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

export default function VendorLogo({ name, vendor, size = 32 }: { name: string; vendor: string; size?: number }) {
  const key = vendor.toLowerCase();
  const domain = domainOf(vendor, name);
  const sources = [...(LOGOS[key] ? [LOGOS[key]] : []), ...(domain ? [`https://www.google.com/s2/favicons?domain=${domain}&sz=128`, `https://icons.duckduckgo.com/ip3/${domain}.ico`] : [])];
  const [idx, setIdx] = useState(0);
  const box = { width: size, height: size };
  if (idx >= sources.length) {
    return <span style={{ ...box, background: colorOf(vendor || name) }} className="grid shrink-0 place-items-center rounded-lg text-[11px] font-bold text-white">{initials(name)}</span>;
  }
  return (
    <span style={box} className="grid shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1">
      <img src={sources[idx]} alt="" className="h-full w-full object-contain" onError={() => setIdx((i) => i + 1)} />
    </span>
  );
}
