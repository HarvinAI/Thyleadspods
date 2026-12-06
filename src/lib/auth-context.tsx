"use client";

import { finishExtensionConnect, pendingExtension } from "@/lib/extension-connect";
import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { clearCachedFetch } from "@/lib/use-cached-fetch";
import { useRouter } from "next/navigation";
import type { CompanyModules } from "@/lib/enterprise/modules";

export type UserRole = "superadmin" | "admin" | "pod" | "client";

export interface User {
  name: string;
  email: string;
  role: UserRole;
  podId?: string;
  projectId?: string;
  avatarUrl?: string;
  approverId: string;
  accessTabs?: string[] | null;
  clientAccess?: Record<string, string>;
  orgId?: string;
  orgRole?: "org_admin" | "member" | "";
  canViewAllAttendance?: boolean;

  accountType?: "agency" | "enterprise";
  impersonating?: boolean;
  actingAs?: string;
  viewedEmail?: string;
  companyId?: string;
  entRole?: "ent_admin" | "sdr" | "ae" | "";
  company?: { companyId: string; name: string; domain: string; logoUrl: string; modules?: CompanyModules } | null;
}

interface AuthContextType {
  user: User | null;
  hydrated: boolean;
  login: (email: string, password: string) => Promise<string | null>;
  loginWithGoogle: (credential: string) => Promise<string | null>;
  loginWithMicrosoft: () => Promise<string | null>;
  logout: () => void;
  setUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

function scopeOf(u: User): string {
  return [u.email, u.accountType || "", u.companyId || "", u.entRole || "", u.impersonating ? "1" : "", u.actingAs || ""].join("|");
}

function syncScope(u: User): void {
  try {
    const next = scopeOf(u);
    const prev = sessionStorage.getItem("thyleads_scope");
    if (prev !== next) clearCachedFetch();
    sessionStorage.setItem("thyleads_scope", next);
  } catch {}
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [seeded, setSeeded] = useState(false);

  useEffect(() => {
    let stored: User | null = null;
    try {
      const raw = localStorage.getItem("thyleads_user");
      if (raw) stored = JSON.parse(raw) as User;
    } catch {}
    if (!stored) { setHydrated(true); return; }
    const settle = (u: User) => { syncScope(u); setUserState(u); setHydrated(true); };
    if (!stored.impersonating) { settle(stored); return; }
    const base = stored;
    const timer = new Promise<null>((r) => setTimeout(() => r(null), 3000));
    const me = fetch(`/api/auth/me?email=${encodeURIComponent(base.email)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null)).then((j) => (j?.user as Partial<User> | undefined) || null).catch(() => null);
    void Promise.race([me, timer]).then((fresh) => settle(fresh ? { ...base, ...fresh, email: base.email } : base));
  }, []);

  useEffect(() => {
    if (!hydrated || seeded) return;
    setSeeded(true);
    fetch("/api/auth/seed", { method: "POST" }).catch(() => {});
  }, [hydrated, seeded]);

  const scope = user ? scopeOf(user) : "";
  useEffect(() => {
    if (hydrated && user) syncScope(user);
  }, [hydrated, scope]);

  useEffect(() => {
    if (!hydrated) return;
    if (user) {
      localStorage.setItem("thyleads_user", JSON.stringify(user));
    } else {
      localStorage.removeItem("thyleads_user");
    }
  }, [user, hydrated]);

  const router = useRouter();

  useEffect(() => {
    if (!hydrated || !user?.email) return;
    let cancelled = false;

    async function refresh() {
      try {
        const res = await fetch(`/api/auth/me?email=${encodeURIComponent(user!.email)}`, { cache: "no-store" });
        if (cancelled) return;
        if (res.status === 404) {
          setUserState(null);
          router.push("/");
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        const fresh = data.user;
        if (!fresh) return;
        setUserState((prev) => {
          if (!prev) return prev;
          const merged: User = {
            ...prev,
            ...fresh,
            accessTabs: fresh.accessTabs ?? null,
            clientAccess: fresh.clientAccess ?? {},
            canViewAllAttendance: !!fresh.canViewAllAttendance,
          };
          merged.email = prev.email;
          return JSON.stringify(merged) === JSON.stringify(prev) ? prev : merged;
        });
      } catch {}
    }

    void refresh();
    const interval = setInterval(refresh, 25_000);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [hydrated, user?.email, router]);

  const setUser = useCallback((u: User) => {
    setUserState(u);
  }, []);

  async function login(email: string, password: string): Promise<string | null> {
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, extension: pendingExtension() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.needsVerification) return "NEEDS_VERIFICATION";
        return data.error || "Login failed";
      }
      if (data.needsLoginOtp) return "NEEDS_LOGIN_OTP";
      setUserState(data.user);
      if (await finishExtensionConnect(data)) return null;
      router.push("/");
      return null;
    } catch {
      return "Network error";
    }
  }

  async function loginWithGoogle(credential: string): Promise<string | null> {
    try {
      const res = await fetch("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential, extension: pendingExtension() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) return data.error || "Google login failed";
      setUserState(data.user);
      if (await finishExtensionConnect(data)) return null;
      router.push("/");
      return null;
    } catch {
      return "Network error";
    }
  }

  async function loginWithMicrosoft(): Promise<string | null> {
    const clientId = process.env.NEXT_PUBLIC_MICROSOFT_CLIENT_ID;
    if (!clientId) return "Microsoft sign-in isn't configured yet.";
    try {
      const { PublicClientApplication } = await import("@azure/msal-browser");
      const pca = new PublicClientApplication({
        auth: { clientId, authority: "https://login.microsoftonline.com/common", redirectUri: window.location.origin },
        cache: { cacheLocation: "sessionStorage" },
      });
      await pca.initialize();
      const scopes = ["User.Read"];
      const result = await pca.loginPopup({ scopes, prompt: "select_account" });
      let accessToken = result.accessToken;
      if (!accessToken && result.account) {
        try { accessToken = (await pca.acquireTokenSilent({ scopes, account: result.account })).accessToken; }
        catch { accessToken = (await pca.acquireTokenPopup({ scopes })).accessToken; }
      }
      if (!accessToken) return "Could not get a Microsoft access token";
      const res = await fetch("/api/auth/microsoft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessToken, extension: pendingExtension() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) return data.error || "Microsoft login failed";
      setUserState(data.user);
      if (await finishExtensionConnect(data)) return null;
      router.push("/");
      return null;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Microsoft sign-in failed";
      if (/user_cancelled|popup_window_error|user_canceled|interaction_in_progress/i.test(msg)) return null;
      return msg;
    }
  }

  function logout() {
    setUserState(null);
    router.push("/");
  }

  return (
    <AuthContext.Provider value={{ user, hydrated, login, loginWithGoogle, loginWithMicrosoft, logout, setUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
