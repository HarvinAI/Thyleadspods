"use client";

import { Mail, Users } from "lucide-react";

export type Channel = "email" | "linkedin";

export function ChannelToggle({ value, onChange, size = "md" }: { value: Channel; onChange: (c: Channel) => void; size?: "sm" | "md" }) {
  const pad = size === "sm" ? "px-2.5 py-1 text-[11.5px]" : "px-3 py-1.5 text-[12.5px]";
  const opts: Array<{ key: Channel; label: string; Icon: typeof Mail; on: string }> = [
    { key: "email", label: "Email", Icon: Mail, on: "bg-white text-[#6800FF] shadow-sm" },
    { key: "linkedin", label: "LinkedIn", Icon: Users, on: "bg-white text-[#0a66c2] shadow-sm" },
  ];
  return (
    <div className="inline-flex items-center gap-0.5 bg-slate-100 rounded-lg p-0.5 shrink-0" title="Switch channel: Email (Smartlead) / LinkedIn (HeyReach)">
      {opts.map((o) => {
        const active = value === o.key;
        const Icon = o.Icon;
        return (
          <button
            key={o.key}
            onClick={() => onChange(o.key)}
            className={`inline-flex items-center gap-1.5 font-semibold rounded-md transition-colors ${pad} ${active ? o.on : "text-slate-500 hover:text-slate-700"}`}
          >
            <Icon size={size === "sm" ? 12 : 13} /> {o.label}
          </button>
        );
      })}
    </div>
  );
}
