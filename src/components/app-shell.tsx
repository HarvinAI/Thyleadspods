"use client";

import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import LoginPage from "@/components/login-page";
import Sidebar from "@/components/thyleads/sidebar";
import ClientPortal from "@/components/agencies/client-portal";
import NotificationFlash from "@/components/notification-flash";
import WorkspaceBanner from "@/components/workspace-banner";
import HeadShell, { isHeadUser } from "@/components/enterprise/head/head-shell";
import SdrShell from "@/components/enterprise/sdr/sdr-shell";
import { isSdrUser } from "@/components/enterprise/sdr/sdr-user";
import AeShell from "@/components/enterprise/ae/ae-shell";
import SupportWidget from "@/components/support/support-widget";
import { isAeUser } from "@/components/enterprise/ae/ae-user";
import { useSdrView } from "@/lib/enterprise/sdr-view";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { user, hydrated } = useAuth();
  const pathname = usePathname();
  useSdrView(user?.email);

  const isPublic = pathname?.startsWith("/onboarding-form/") || pathname === "/privacy" || pathname === "/terms"
    || pathname === "/auth/magic" || pathname === "/extension/connect";
  if (isPublic) {
    return <main className="flex-1 overflow-auto bg-slate-50">{children}</main>;
  }

  if (!hydrated) {
    return (
      <div className="fixed inset-0 z-50 flex bg-[#F8F8F7]" aria-busy="true" aria-label="Loading">
        <aside className="theme-static side-dark hidden md:flex shrink-0 h-full w-[232px] bg-[#111111] border-r border-white/[0.09] flex-col gap-3 px-4 py-5">
          <div className="h-6 w-28 rounded bg-white/10" />
          <div className="mt-4 space-y-2.5">
            {Array.from({ length: 9 }, (_, i) => <div key={i} className="h-7 rounded-lg bg-white/[0.06]" style={{ width: `${62 + ((i * 17) % 30)}%` }} />)}
          </div>
        </aside>
        <div className="flex-1 min-w-0 px-8 py-7">
          <div className="skln h-7 w-56 rounded mb-2" />
          <div className="skln h-3.5 w-80 rounded mb-8" />
          <div className="grid grid-cols-3 gap-4 mb-6">
            {Array.from({ length: 3 }, (_, i) => <div key={i} className="skln h-24 rounded-xl" />)}
          </div>
          <div className="skln h-[45vh] rounded-xl" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="fixed inset-0 z-50">
        <LoginPage />
      </div>
    );
  }

  if (user.role === "client") {
    const isAccountDetail = !!pathname && /^\/client\/[^/]+\/accounts\/.+/.test(pathname);
    return (
      <div id="client-scroll-root" className="theme-static fixed inset-0 z-50 overflow-auto bg-[#F8F8F7]">
        {isAccountDetail ? children : <ClientPortal />}
        <NotificationFlash />
        <SupportWidget />
      </div>
    );
  }

  if (isSdrUser(user)) {
    return (
      <>
        <SdrShell>{children}</SdrShell>
        <NotificationFlash />
        <SupportWidget />
      </>
    );
  }

  if (isAeUser(user)) {
    return (
      <>
        <AeShell>{children}</AeShell>
        <NotificationFlash />
        <SupportWidget />
      </>
    );
  }

  if (isHeadUser(user)) {
    return (
      <>
        <HeadShell>{children}</HeadShell>
        <NotificationFlash />
        <SupportWidget />
      </>
    );
  }

  return (
    <>
      <Sidebar />
      <main id="app-scroll-main" className="flex-1 overflow-auto bg-[#F8F8F7]">
        <WorkspaceBanner />
        {children}
      </main>
      <NotificationFlash />
    </>
  );
}
