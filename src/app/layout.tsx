import type { Metadata } from "next";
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
import ChunkReloadGuard from "@/components/chunk-reload-guard";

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
  title: "Harvin",
  description: "Harvin portal",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.png", type: "image/png" },
    ],
    apple: "/apple-icon.png",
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
      className={`${geistSans.variable} ${geistMono.variable} h-full overflow-clip antialiased`}
    >
      <body className="h-full flex overflow-clip">
        <ChunkReloadGuard />
        <MobileBlocker />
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
