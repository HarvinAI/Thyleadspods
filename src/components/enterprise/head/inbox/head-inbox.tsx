"use client";

import { useState } from "react";
import { RefreshCw, User, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import MasterInbox from "@/components/inbox/master-inbox";
import WorkEmail from "@/components/enterprise/head/inbox/work-email";
import { HeadChannelToggle, HeadInboxFrame } from "@/components/enterprise/head/inbox/head-inbox-parts";
import type { Channel } from "@/components/channel-toggle";
import { cx } from "@/components/enterprise/head/kit";

type View = "master" | "work";

function ViewCard({ on, icon: Icon, title, sub, onClick }: { on: boolean; icon: LucideIcon; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className={cx("flex items-center gap-4 w-[340px] h-[72px] px-4 rounded-2xl border text-left transition-colors",
        on ? "bg-[#FEF3EE] border-[#C94C1E]/50" : "bg-white border-slate-200 hover:border-slate-300")}>
      <span className={cx("w-12 h-12 rounded-xl grid place-items-center shrink-0", on ? "bg-[#FDDECB] text-[#C94C1E]" : "bg-slate-100 text-slate-500")}>
        <Icon size={22} />
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-bold text-slate-900">{title}</span>
        <span className="block text-[13px] text-slate-500 truncate">{sub}</span>
      </span>
    </button>
  );
}

function Top({ view, setView, channel }: { view: View; setView: (v: View) => void; channel: Channel }) {
  const linkedin = channel === "linkedin";
  return (
    <div>
      <h1 className="text-[28px] font-bold text-slate-900 tracking-tight leading-tight">Inbox</h1>
      <p className="text-[14px] text-slate-500 mt-0.5">
        {linkedin
          ? "Manage your conversations across email and LinkedIn — all in one place."
          : view === "work"
            ? "Manage conversations across your team or your work email — all in one place."
            : "Manage conversations across your SDR team in one place."}
      </p>
      {!linkedin && (
        <div className="flex items-center gap-3 mt-4 flex-wrap">
          <ViewCard on={view === "master"} icon={Users} title="Master Inbox" sub="All SDR email conversations" onClick={() => setView("master")} />
          <ViewCard on={view === "work"} icon={User} title="Work Email" sub="Your work inbox (company email)" onClick={() => setView("work")} />
        </div>
      )}
    </div>
  );
}

export default function HeadInbox() {
  const [view, setView] = useState<View>("master");
  const [startChannel, setStartChannel] = useState<Channel>("email");
  const [syncing, setSyncing] = useState(false);

  if (view === "work") {
    return (
      <HeadInboxFrame
        top={<Top view={view} setView={setView} channel="email" />}
        toggle={<HeadChannelToggle value="email" onChange={(c) => { if (c === "linkedin") { setStartChannel("linkedin"); setView("master"); } }} />}
        sync={
          <button type="button" onClick={() => { setSyncing(true); setTimeout(() => setSyncing(false), 1200); }}
            className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[14px] font-semibold shadow-sm">
            <RefreshCw size={16} className={syncing ? "animate-spin" : ""} /> Sync emails
          </button>
        }
      >
        <WorkEmail />
      </HeadInboxFrame>
    );
  }

  return (
    <MasterInbox
      key={startChannel}
      variant="head"
      initialChannel={startChannel}
      headTop={(channel) => <Top view={view} setView={(v) => { setStartChannel("email"); setView(v); }} channel={channel} />}
    />
  );
}
