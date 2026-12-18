"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CreditCard, Phone, ShieldCheck, User, Users, GraduationCap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/components/enterprise/head/kit";
import { useAuth } from "@/lib/auth-context";
import { Toast, useToast } from "@/components/enterprise/sdr/meetings/ui";
import PersonalTab from "@/components/enterprise/sdr/profile/personal-tab";
import MyAes from "@/components/enterprise/sdr/profile/my-aes";
import { BillingTab, LinkedinMark, LinkedinTab, NumbersTab, SecurityTab } from "@/components/enterprise/sdr/profile/other-tabs";
import type { ProfileData, ProfileResponse } from "@/components/enterprise/sdr/profile/profile-types";
import CoachingPlans from "@/components/enterprise/coaching/coaching-plans";

type TabKey = "personal" | "billing" | "security" | "aes" | "numbers" | "linkedin" | "coaching";

const TABS: Array<{ key: TabKey; label: string; icon: LucideIcon | "linkedin" }> = [
  { key: "personal", label: "Personal information", icon: User },
  { key: "billing", label: "Billing and subscription", icon: CreditCard },
  { key: "security", label: "Security", icon: ShieldCheck },
  { key: "aes", label: "My AEs", icon: Users },
  { key: "numbers", label: "My numbers", icon: Phone },
  { key: "linkedin", label: "My LinkedIn accounts", icon: "linkedin" },
  { key: "coaching", label: "My coaching", icon: GraduationCap },
];

function isTab(v: string | null): v is TabKey {
  return !!v && TABS.some((t) => t.key === v);
}

function ProfileInner() {
  const { user } = useAuth();
  const actor = user?.email || "";
  const router = useRouter();
  const pathname = usePathname() || "/profile";
  const params = useSearchParams();
  const urlTab = params?.get("tab") || null;
  const tab: TabKey = isTab(urlTab) ? urlTab : "personal";
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [error, setError] = useState("");
  const [msg, toast] = useToast();

  const [attempt, setAttempt] = useState(0);
  const load = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!actor) return;
    let live = true;
    fetch(`/api/sdr/profile?actor=${encodeURIComponent(actor)}`, { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!live) return;
        if (!r.ok) { setError(j.error || "Couldn't load your profile. Try again."); return; }
        setData(j as ProfileResponse);
        setError("");
      })
      .catch(() => { if (live) setError("Network error. Couldn't load your profile."); });
    return () => { live = false; };
  }, [actor, attempt]);

  const go = (k: TabKey) => router.replace(k === "personal" ? pathname : `${pathname}?tab=${k}`, { scroll: false });
  const patchLocal = (p: Partial<ProfileData>) => setData((d) => (d ? { ...d, profile: { ...d.profile, ...p } } : d));
  const readOnly = !!data?.viaImpersonation;

  if (tab === "aes") {
    return (
      <div className="px-8 pt-2 pb-10 max-w-[1680px]">
        <MyAes actor={actor} readOnly={readOnly} toast={toast} onBack={() => go("personal")} />
        <Toast msg={msg} />
      </div>
    );
  }

  return (
    <div className="px-8 pt-2 pb-10 max-w-[1680px]">
      <div className="mb-5">
        <h1 className="text-[30px] leading-tight font-bold text-slate-900 tracking-tight">Profile settings</h1>
        <p className="text-[15px] text-slate-500 mt-1">Manage your personal details, subscription, security and connected accounts.</p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)] mb-5 overflow-x-auto">
        <div role="tablist" className="flex items-stretch min-w-max px-3">
          {TABS.map((t) => {
            const on = tab === t.key;
            return (
              <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => go(t.key)}
                className={cx("relative flex-1 inline-flex items-center justify-center gap-2.5 px-6 py-5 text-[15px] whitespace-nowrap transition-colors",
                  on ? "text-[var(--select)] font-semibold" : "text-slate-700 hover:text-slate-900")}>
                {t.icon === "linkedin" ? <LinkedinMark size={19} /> : <t.icon size={20} strokeWidth={1.8} />}
                {t.label}
                {on && <span className="absolute left-3 right-3 bottom-0 h-[2.5px] bg-[#8B2E3A] rounded" />}
              </button>
            );
          })}
        </div>
      </div>

      {readOnly && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          You&apos;re viewing this SDR&apos;s settings. Changes to their profile and security can only be made by them.
        </div>
      )}

      {error && !data && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700 flex items-center justify-between gap-3">
          <span>{error}</span><button type="button" onClick={load} className="font-semibold underline">Try again</button>
        </div>
      )}

      {!data && !error && (
        <div className="grid grid-cols-1 @min-[1060px]:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] gap-5">
          <div className="h-[560px] rounded-2xl bg-white border border-slate-200/80 animate-pulse" />
          <div className="h-[320px] rounded-2xl bg-white border border-slate-200/80 animate-pulse" />
        </div>
      )}

      {data && tab === "personal" && <PersonalTab key={data.profile.email} profile={data.profile} actor={actor} readOnly={readOnly} onSaved={patchLocal} toast={toast} />}
      {data && tab === "billing" && <BillingTab company={data.company} profile={data.profile} toast={toast} />}
      {data && tab === "security" && <SecurityTab profile={data.profile} actor={actor} readOnly={readOnly} toast={toast} />}
      {tab === "numbers" && <NumbersTab actor={actor} toast={toast} />}
      {data && tab === "linkedin" && <LinkedinTab company={data.company} toast={toast} />}
      {tab === "coaching" && <CoachingPlans mode="member" title="My coaching plans" openPlanId={params?.get("plan") || undefined} />}

      <Toast msg={msg} />
    </div>
  );
}

export default function SdrProfile() {
  return (
    <Suspense fallback={<div className="px-8 pt-2 pb-10" />}>
      <ProfileInner />
    </Suspense>
  );
}
