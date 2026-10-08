"use client";

import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import LoginPage from "@/components/login-page";
import Sidebar from "@/components/sidebar";
import ClientPortal from "@/components/client-portal";
import NotificationFlash from "@/components/notification-flash";
import WorkspaceBanner from "@/components/workspace-banner";
import HeadShell, { isHeadUser } from "@/components/head/head-shell";
import SdrShell from "@/components/sdr/sdr-shell";
import { isSdrUser } from "@/components/sdr/sdr-user";
import AeShell from "@/components/ae/ae-shell";
import { isAeUser } from "@/components/ae/ae-user";
import { useSdrView } from "@/lib/sdr-view";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { user, hydrated } = useAuth();
  const pathname = usePathname();
  useSdrView(user?.email);

  const isPublic = pathname?.startsWith("/onboarding-form/") || pathname === "/privacy" || pathname === "/terms"
    || pathname === "/auth/magic";
  if (isPublic) {
    return <main className="flex-1 overflow-auto bg-slate-50">{children}</main>;
  }

  if (!hydrated) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-[#C94C1E] border-t-transparent rounded-full animate-spin" />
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
      <div id="client-scroll-root" className="fixed inset-0 z-50 overflow-auto bg-[#F8F8F7]">
        {isAccountDetail ? children : <ClientPortal />}
        <NotificationFlash />
      </div>
    );
  }

  if (isAeUser(user)) {
    return (
      <>
        <AeShell>{children}</AeShell>
        <NotificationFlash />
      </>
    );
  }

  if (isSdrUser(user)) {
    return (
      <>
        <SdrShell>{children}</SdrShell>
        <NotificationFlash />
      </>
    );
  }

  if (isHeadUser(user)) {
    return (
      <>
        <HeadShell>{children}</HeadShell>
        <NotificationFlash />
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
