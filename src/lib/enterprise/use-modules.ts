"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { campaignsAllowed, navAllowed, pathAllowed, type CompanyModules } from "@/lib/enterprise/modules";

export function useModules(): CompanyModules | null {
  const { user } = useAuth();
  if (!user || user.accountType !== "enterprise" || user.impersonating) return null;
  return user.company?.modules || null;
}

export function useModuleGate(pathname: string, nav: Array<{ key: string; href: string }>, homeKey = "", role = "") {
  const modules = useModules();
  const router = useRouter();
  const blocked = !!modules && (!pathAllowed(modules, pathname, role) || (!!homeKey && pathname === "/" && !navAllowed(modules, homeKey, role)));
  const fallback = nav.find((n) => navAllowed(modules, n.key, role) && n.href !== pathname)?.href || "/members";
  useEffect(() => {
    if (blocked) router.replace(fallback);
  }, [blocked, fallback, router]);
  return blocked;
}

export function useCanCampaign(role = ""): boolean {
  return campaignsAllowed(useModules(), role);
}
