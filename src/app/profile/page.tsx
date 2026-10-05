"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { isHeadUser } from "@/components/head/head-shell";
import HeadProfile from "@/components/head/profile/head-profile";

export default function ProfilePage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = isHeadUser(user);
  useEffect(() => { if (hydrated && user && !allowed) router.replace("/"); }, [hydrated, user, allowed, router]);
  if (!user || !allowed) return null;
  return <HeadProfile />;
}
