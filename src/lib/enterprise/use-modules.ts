"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { navAllowed, pathAllowed, type CompanyModules } from "@/lib/enterprise/modules";

export function useModules(): CompanyModules | null {
  const { user } = useAuth();
  if (!user || user.accountType !== "enterprise" || user.impersonating) return null;
  return user.company?.modules || null;
}

export function useModuleGate(pathname: string, nav: Array<{ key: string; href: string }>, homeKey = "") {
  const modules = useModules();
  const router = useRouter();
  const blocked = !!modules && (!pathAllowed(modules, pathname) || (!!homeKey && pathname === "/" && !navAllowed(modules, homeKey)));
  const fallback = nav.find((n) => navAllowed(modules, n.key) && n.href !== pathname)?.href || "/members";
  useEffect(() => {
    if (blocked) router.replace(fallback);
  }, [blocked, fallback, router]);
  return blocked;
}
