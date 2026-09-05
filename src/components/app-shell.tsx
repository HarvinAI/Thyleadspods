"use client";

import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import LoginPage from "@/components/login-page";
import Sidebar from "@/components/sidebar";
import ClientPortal from "@/components/client-portal";
import NotificationFlash from "@/components/notification-flash";
import WorkspaceBanner from "@/components/workspace-banner";

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { user, hydrated } = useAuth();
  const pathname = usePathname();

  // /auth/magic has to be public or it can never do its job: the only person who ever
  // opens a sign-in link is signed out, and the shell would replace the page with the
  // login form before it could spend the token.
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
