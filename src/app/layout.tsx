import type { Metadata } from "next";
import { FETCH_BASE_SHIM, withBase } from "@/lib/base-path";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/lib/auth-context";
import { PodProvider } from "@/lib/thyleads/pod-context";
import { DataProvider } from "@/lib/data-context";
import { NotificationProvider } from "@/lib/notification-context";
import { SidebarProvider } from "@/lib/sidebar-context";
import { SoftphoneProvider } from "@/lib/softphone-context";
import AppShell from "@/components/app-shell";
import GoogleOAuthWrapper from "@/components/google-oauth-wrapper";
import MobileBlocker from "@/components/mobile-blocker";
import SystemNoticeBanner from "@/components/system-notice-banner";
import ChunkReloadGuard from "@/components/chunk-reload-guard";
import { THEME_BOOT } from "@/lib/theme-boot";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Harvin AI",
  description: "Harvin AI portal",
  icons: {
    icon: [
      { url: withBase("/favicon.ico"), sizes: "any" },
      { url: withBase("/icon.png"), type: "image/png" },
    ],
    apple: withBase("/apple-icon.png"),
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full overflow-clip antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: FETCH_BASE_SHIM }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="h-full flex overflow-clip">
        <ChunkReloadGuard />
        <MobileBlocker />
        <SystemNoticeBanner />
        <GoogleOAuthWrapper>
        <AuthProvider>
          <PodProvider>
            <NotificationProvider>
              <DataProvider>
                <SidebarProvider>
                  <SoftphoneProvider>
                    <AppShell>{children}</AppShell>
                  </SoftphoneProvider>
                </SidebarProvider>
              </DataProvider>
            </NotificationProvider>
          </PodProvider>
        </AuthProvider>
        </GoogleOAuthWrapper>
      </body>
    </html>
  );
}
