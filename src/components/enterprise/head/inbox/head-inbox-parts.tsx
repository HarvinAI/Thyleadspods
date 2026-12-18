"use client";

import type { ReactNode } from "react";
import { Mail, Plus, Users } from "lucide-react";
import type { Channel } from "@/components/channel-toggle";
import { Avatar, cx } from "@/components/enterprise/head/kit";
import { DEMO_INBOX_LABELS } from "@/lib/enterprise/head-demo-inbox";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import { HeadCorner } from "@/components/enterprise/head/head-corner";

export function HeadInboxFrame({ top, toggle, sync, children }: { top?: ReactNode; toggle: ReactNode; sync?: ReactNode; children: ReactNode }) {
  return (
    <div className="h-dvh min-h-[600px] flex flex-col px-8 pt-5 pb-5 gap-4">
      <div className="flex items-start justify-between gap-6 shrink-0">
        <div className="min-w-0 flex-1">{top}</div>
        <div className="flex flex-col items-end gap-3 shrink-0">
          <div className="flex items-center gap-5">
            <p className="text-[14px] italic text-slate-500 hidden @min-[1100px]:block">“Stay in the loop. Move the team forward.”</p>
            <HeadCorner />
          </div>
          <div className="flex items-center gap-3 p-2 rounded-2xl bg-white border border-slate-200/80">
            {toggle}
            {sync}
          </div>
        </div>
      </div>
      <div className="flex-1 min-h-0 bg-white rounded-2xl border border-slate-200/80 overflow-hidden flex flex-col">
        {children}
      </div>
    </div>
  );
}

export function HeadChannelToggle({ value, onChange }: { value: Channel; onChange: (c: Channel) => void }) {
  const opts: Array<{ key: Channel; label: string; icon: ReactNode }> = [
    { key: "email", label: "Email", icon: <Mail size={16} /> },
    { key: "linkedin", label: "LinkedIn", icon: <Users size={16} /> },
  ];
  return (
    <div className="inline-flex items-center p-1 rounded-xl bg-slate-50 border border-slate-200">
      {opts.map((o) => (
        <button
          key={o.key}
          type="button"
          onClick={() => onChange(o.key)}
          className={cx(
            "inline-flex items-center gap-2 h-9 px-4 rounded-lg text-[14px] font-semibold transition-colors",
            value === o.key ? "bg-white border border-[var(--select-border)] text-[var(--select)] shadow-sm" : "text-slate-600 hover:text-slate-900",
          )}
        >
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  );
}

export function HeadCustomLabels() {
  const { user } = useAuth();
  if (!isDemoCompanyUser(user)) return null;
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5 px-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Custom labels</span>
        <button type="button" title="Create label" className="text-slate-400 hover:text-slate-700"><Plus size={13} /></button>
      </div>
      <div className="space-y-0.5">
        {DEMO_INBOX_LABELS.map((l) => (
          <button key={l.name} type="button" className="w-full text-left px-2 py-1.5 rounded-lg text-[13px] flex items-center gap-2.5 text-slate-600 hover:bg-slate-50">
            <span className="w-3.5 h-2.5 rounded-sm shrink-0" style={{ background: l.color }} />
            <span className="truncate">{l.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function HeadThreadAvatar({ name }: { name: string }) {
  return <Avatar name={name} size={40} />;
}
