"use client";

import { Suspense, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Plus, RefreshCw } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import LinkedInInboxView from "@/components/enterprise/sdr/inbox/linkedin-inbox";
import { MenuItem, Popover, useToast } from "@/components/enterprise/sdr/inbox/parts";
import AeEmail, { type AeEmailHandle } from "./ae-email";
import ContactPanel from "./contact-panel";

const QUICK = ["Sounds good", "Thank you", "Interested", "Let's schedule a call"];

function Inner() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() || "/ae/inbox";
  const channel = params.get("ch") === "linkedin" ? "linkedin" : "email";
  const { toast, node } = useToast();
  const emailRef = useRef<AeEmailHandle | null>(null);
  const [menu, setMenu] = useState(false);
  const [emailKey, setEmailKey] = useState(0);

  const go = (ch: "email" | "linkedin") => router.replace(ch === "linkedin" ? `${pathname}?ch=linkedin` : pathname, { scroll: false });

  return (
    <div className="h-full min-h-[720px] flex flex-col gap-4 px-6 @min-[1250px]:px-8 pt-3 pb-5">
      <div className="flex flex-wrap items-start justify-between gap-4 shrink-0">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold text-slate-900 tracking-tight leading-tight">Inbox</h1>
          <p className="text-[14px] text-slate-500 mt-1">
            {channel === "linkedin" ? "Your LinkedIn conversations with prospects, so no deal stalls waiting on a reply." : "Your email and LinkedIn conversations with prospects, so no deal stalls waiting on a reply."}
          </p>
        </div>
        {channel === "email" && (
          <div className="relative flex">
            <button type="button" onClick={() => emailRef.current?.compose()}
              className="inline-flex items-center gap-2 h-11 pl-5 pr-4 rounded-l-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white text-[14.5px] font-semibold">
              <Plus size={17} /> New email
            </button>
            <button type="button" onClick={() => setMenu((m) => !m)} aria-label="More options"
              className="h-11 px-2.5 rounded-r-xl bg-[#8B2E3A] hover:bg-[#70232E] text-white border-l border-white/25"><ChevronDown size={16} /></button>
            <Popover open={menu} onClose={() => setMenu(false)} align="right" className="top-12 w-48">
              <MenuItem icon={Plus} label="New email" onClick={() => { setMenu(false); emailRef.current?.compose(); }} />
              <MenuItem icon={RefreshCw} label="Refresh inbox" onClick={() => { setMenu(false); setEmailKey((k) => k + 1); }} />
            </Popover>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 flex gap-3">
        <div className="flex-1 min-w-0 flex flex-col gap-0 min-h-0">
          <div className="flex w-[300px] @min-[1300px]:w-[360px] bg-white rounded-t-2xl border border-b-0 border-slate-200/80 shrink-0">
            {(["email", "linkedin"] as const).map((c) => (
              <button key={c} type="button" onClick={() => go(c)}
                className={cx("flex-1 h-12 text-[14.5px] font-semibold border-b-2 transition-colors", channel === c ? "text-[var(--select)] border-[var(--select-border)]" : "text-slate-600 border-transparent hover:text-slate-900")}>
                {c === "email" ? "Email" : "LinkedIn"}
              </button>
            ))}
          </div>
          <div className="flex-1 min-h-0 flex [&>div>section:first-child]:rounded-tl-none">
            {channel === "email" ? (
              <AeEmail key={emailKey} ref={emailRef} toast={toast} />
            ) : (
              <LinkedInInboxView
                toast={toast}
                apiPath="/api/ae/inbox/linkedin"
                quickReplies={QUICK}
                heading={{ title: "LinkedIn", sub: "Conversations with your meeting prospects and opportunity contacts" }}
                renderDetails={(c) => (
                  <ContactPanel variant="linkedin" toast={toast}
                    probe={{ name: c.name, linkedin: c.profileUrl, headline: c.headline, avatar: c.avatar, company: c.headline.includes("@") ? c.headline.split("@").pop()?.trim() : "" }} />
                )}
              />
            )}
          </div>
        </div>
      </div>
      {node}
    </div>
  );
}

export default function AeInbox() {
  return (
    <Suspense fallback={<div className="h-full" />}>
      <Inner />
    </Suspense>
  );
}
