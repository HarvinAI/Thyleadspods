"use client";

import { Suspense, useCallback, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Mail, RefreshCw, UserRound, Users } from "lucide-react";
import CampaignInbox from "./campaign-inbox";
import WorkEmail from "./work-email";
import AeEmail from "@/components/enterprise/ae/inbox/ae-email";
import { useAuth } from "@/lib/auth-context";
import { isDemoCompanyUser } from "@/lib/enterprise/demo-company";
import LinkedInInboxView from "./linkedin-inbox";
import { ChannelSwitch, ViewCard, useToast } from "./parts";

type View = "campaign" | "work";

function Inner() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() || "/inbox";
  const channel = params.get("ch") === "linkedin" ? "linkedin" : "email";
  const view: View = params.get("view") === "work" ? "work" : "campaign";
  const { toast, node } = useToast();
  const { user } = useAuth();
  const demo = isDemoCompanyUser(user);
  const syncFn = useRef<(() => Promise<void>) | null>(null);
  const [syncing, setSyncing] = useState(false);

  const registerSync = useCallback((fn: () => Promise<void>) => { syncFn.current = fn; }, []);

  const go = (next: { ch?: "email" | "linkedin"; view?: View }) => {
    const q = new URLSearchParams();
    const ch = next.ch ?? channel;
    if (ch === "linkedin") q.set("ch", "linkedin");
    else if ((next.view ?? view) === "work") q.set("view", "work");
    const s = q.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  async function sync() {
    if (!syncFn.current || syncing) return;
    setSyncing(true);
    try { await syncFn.current(); }
    catch { toast("Sync didn't finish — try again", "err"); }
    finally { setSyncing(false); }
  }

  if (channel === "linkedin") {
    return (
      <div className="h-full min-h-[680px] flex flex-col gap-4 px-6 @min-[1250px]:px-8 pt-3 pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h1 className="text-[26px] font-bold text-slate-900 tracking-tight leading-tight">LinkedIn Inbox</h1>
            <p className="text-[13px] text-slate-500 mt-1">Manage conversations across your campaigns and work email, all in one place.</p>
          </div>
          <ChannelSwitch value="linkedin" onChange={(c) => go({ ch: c })} />
        </div>
        <LinkedInInboxView toast={toast} />
        {node}
      </div>
    );
  }

  return (
    <div className="h-full min-h-[720px] flex flex-col gap-4 px-6 @min-[1250px]:px-8 pt-3 pb-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 shrink-0">
        <div className="min-w-0 flex-1">
          <h1 className="text-[26px] font-bold text-slate-900 tracking-tight leading-tight">Email Inbox</h1>
          <p className="text-[13px] text-slate-500 mt-1">Manage conversations across your campaigns and work email, all in one place.</p>
          <div className="mt-4 grid grid-cols-1 @min-[620px]:grid-cols-2 @min-[820px]:flex gap-3">
            <ViewCard on={view === "campaign"} icon={Users} title="Campaign Inbox" sub="All Campaign Email Conversations" onClick={() => go({ view: "campaign" })} />
            <ViewCard on={view === "work"} icon={view === "work" ? Mail : UserRound} title="Work Email" sub="Your work inbox (company email)" onClick={() => go({ view: "work" })} />
          </div>
        </div>
        <div className="ml-auto flex flex-col items-end justify-between gap-5 self-stretch">
          <p className="text-[16px] @min-[1250px]:text-[19px] text-slate-700 whitespace-nowrap hidden @min-[1100px]:block">
            {view === "work" ? "“Stay in the loop. Move the team forward.”" : "“Stay in the loop. Move deals to pipeline”"}
          </p>
          <button type="button" onClick={() => void sync()} disabled={syncing}
            className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-[#C94C1E] hover:bg-[#A93D18] text-white text-[14.5px] font-semibold shadow-[0_6px_16px_rgba(201,76,30,0.25)] disabled:opacity-70">
            <RefreshCw size={16} className={syncing ? "animate-spin" : ""} /> {syncing ? "Syncing…" : "Sync emails"}
          </button>
        </div>
      </div>
      {view === "work"
        ? (demo
          ? <WorkEmail key="work" toast={toast} registerSync={registerSync} />
          : <div key="work" className="flex-1 min-h-0 flex flex-col"><AeEmail toast={toast} apiPath="/api/enterprise/workmail" showContact={false} /></div>)
        : <CampaignInbox key="campaign" toast={toast} registerSync={registerSync} />}
      {node}
    </div>
  );
}

export default function SdrInbox() {
  return (
    <Suspense fallback={<div className="h-full" />}>
      <Inner />
    </Suspense>
  );
}
