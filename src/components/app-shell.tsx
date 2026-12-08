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
      <div className="fixed inset-0 z-50 bg-slate-950 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-[#8B2E3A] border-t-transparent rounded-full animate-spin" />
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
